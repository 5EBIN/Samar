# Step 2 of training the Website maker heads (Sebin, interim upgrade Part 1, 2026-12-16). Reads
# scripts/sitegen/out/rows.json (step 1: scripts/sitegen/rows.train.ts) and writes engines/sitegen/heads.json.
#   python3 scripts/sitegen/heads_train.py
# Features: features.py (blink 256 ++ hashed word 1-2-grams ++ hashed char_wb 2-4-grams ++ flags), the same code as
# engines/textheads/features.ts. One multinomial logistic head per task (sklearn, L2, lbfgs), then the KEEP columns
# with the largest weights are kept and the head is refitted on them (so the weights fit the size budget); C is picked
# by 5-fold cross-validation of that whole procedure; temperature fitted on the out-of-fold logits of the hand-written dev rows; then the lowest
# threshold whose out-of-fold precision on hand-written dev rows that no cue rule catches is at least TARGET.
# Templated rows are never used for temperature or thresholds (there are none today; anchors are short hand-written
# phrases and count as training only). Weights are stored int8 with one scale per class, only for used columns.
# Deterministic: fixed folds (row index mod 5), lbfgs from zero.
import base64, json, math, os, sys, warnings
for v in ('OMP_NUM_THREADS', 'OPENBLAS_NUM_THREADS'): os.environ.setdefault(v, '1')  # one thread is ~10x faster here
import numpy as np
from scipy.sparse import csr_matrix
from sklearn.linear_model import LogisticRegression
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import features as F

warnings.filterwarnings('ignore')
TARGET = 0.98   # Sebin's floor is 95%; 98% on cross-validated dev rows, as before (v3 fell below 95% at 97%).
CS = [0.1, 0.3, 1, 3, 10, 30, 100]
KEEPS = [800, 1500, 2500]   # columns per head (blink dims included), picked by CV with C; capped by the 100 KB budget
TS = [round(0.1 + 0.05 * i, 2) for i in range(59)]    # 0.1 .. 3.0
GRID = [round(0.25 + 0.05 * i, 2) for i in range(15)]  # 0.25 .. 0.95
TASKS = ['section', 'page']   # the plan's other heads (is_offer, sentiment, ...) have no labelled text yet

data = json.load(open('scripts/sitegen/out/rows.json', encoding='utf-8'))

def matrix(rows):
    ii, jj, vv = [], [], []
    for r, row in enumerate(rows):
        for k, v in F.features(row['text'], row['vec']).items(): ii.append(r); jj.append(k); vv.append(v)
    return csr_matrix((vv, (ii, jj)), shape=(len(rows), F.DIM), dtype=np.float64)

def masked(z, classes, allow):
    if not allow: return z
    z = z.copy()
    for k, c in enumerate(classes):
        if c not in allow: z[k] = -np.inf
    return z

def softmax(z):
    m = np.max(z); e = np.where(np.isinf(z), 0.0, np.exp(z - m)); return e / e.sum()

class Head:
    def __init__(self, cols, m): self.cols, self.m = cols, m

def _lr(X, y, C):
    m = LogisticRegression(alpha=1.0 / C, solver='lbfgs', max_iter=3000, tol=1e-6)  # sklearn 1.10: alpha = 1/C, L2
    m.fit(X, y); return m

def fit(X, y, C, KEEP):
    full = _lr(X, y, C)
    order = np.argsort(-np.abs(full.coef_).max(axis=0), kind='stable')
    cols = np.sort(order[:KEEP])
    return Head(cols, _lr(X[:, cols], y, C))

def logits(h, X, n):
    # full class axis even when a fold lacks a class
    z = np.full((X.shape[0], n), -np.inf); z[:, h.m.classes_] = X[:, h.cols] @ h.m.coef_.T + h.m.intercept_; return z

out = {'written': 'scripts/sitegen/heads_train.py', 'features': {'kind': 'blink256+word12+charwb24+flags', 'buckets': F.BUCKETS, 'hash': 'murmur3_x86_32 seed 0 utf-8', 'dim': F.DIM, 'flags': F.FLAG_NAMES}}
report = {}
for task in TASKS:
    classes = list(data['classes'][task]); rows = [r for r in data['rows'] if r['task'] == task]
    X = matrix(rows); used = np.unique(X.indices); X = X[:, used]   # fit on the columns the rows use, map back after
    y = np.array([classes.index(r['label']) for r in rows]); n = len(classes)
    fold = np.arange(len(rows)) % 5
    best = None
    for C, K in [(c, k) for c in CS for k in KEEPS]:
        Z = np.zeros((len(rows), n))
        for f in range(5):
            tr, te = fold != f, fold == f
            m = fit(X[tr], y[tr], C, K); Z[te] = logits(m, X[te], n)
        Z = np.array([masked(Z[i], classes, rows[i].get('set')) for i in range(len(rows))])
        dev = [i for i, r in enumerate(rows) if r['real']]
        acc = np.mean([np.argmax(Z[i]) == y[i] for i in dev])
        print(task, 'C', C, 'keep', K, 'CV accuracy on dev rows', round(acc * 100, 1))
        if best is None or acc > best[1]: best = (C, acc, Z, K)
    C, acc, Z, K = best
    dev = [i for i, r in enumerate(rows) if r['real']]
    def nll(T): return -np.mean([math.log(max(softmax(Z[i] / T)[y[i]], 1e-12)) for i in dev])
    T = min(TS, key=nll)
    left = [i for i in dev if not rows[i]['caught']]
    P = [(softmax(Z[i] / T), y[i]) for i in left]
    table = []
    for t in GRID:
        a = [(p, yy) for p, yy in P if p.max() >= t]
        table.append((t, (sum(int(np.argmax(p) == yy) for p, yy in a) / len(a)) if a else 1.0, len(a) / len(P)))
    sure = next((t for t, pr, cv in table if pr >= TARGET), 0.95)
    print(task, 'chosen C', C, 'keep', K, 'T', T, 'sure', sure, 'table', '  '.join(f'{t}:{pr*100:.0f}%/{cv*100:.0f}%' for t, pr, cv in table))
    h = fit(X, y, C, K)
    cols = used[h.cols]
    Wc = np.zeros((n, len(cols))); Wc[h.m.classes_] = h.m.coef_; b = np.full(n, -30.0); b[h.m.classes_] = h.m.intercept_
    scale = np.maximum(np.abs(Wc).max(axis=1), 1e-12) / 127
    q = np.clip(np.round(Wc / scale[:, None]), -127, 127).astype(np.int8)
    deltas = np.diff(np.concatenate([[-1], cols])).tolist()
    out[task] = {'name': task, 'classes': classes, 'cols': deltas, 'q': base64.b64encode(q.tobytes()).decode('ascii'),
                 'scale': [float(f'{s:.6g}') for s in scale], 'b': [round(float(x), 5) for x in b], 'T': T, 'sure': sure}
    report[task] = {'C': C, 'keep': K, 'cv_acc_dev': round(acc * 100, 1), 'T': T, 'sure': sure, 'cols': int(len(cols)), 'rows': len(rows), 'dev_rows': len(dev),
                    'table': [[t, round(pr * 100, 1), round(cv * 100, 1)] for t, pr, cv in table]}

s = json.dumps(out, separators=(',', ':')) + '\n'
open('engines/sitegen/heads.json', 'w').write(s)
json.dump(report, open('scripts/sitegen/out/report.json', 'w'), indent=1)
print('heads.json bytes', len(s.encode()), {k: v['cols'] for k, v in report.items()})

# JS parity fixture: probabilities of the stored (int8) heads on a few dev rows, computed the way heads.ts does.
def stored(task):
    h = out[task]; n = len(h['classes']); cols = np.cumsum(h['cols']) - 1
    q = np.frombuffer(base64.b64decode(h['q']), dtype=np.int8).reshape(n, len(cols)).astype(np.float64)
    return cols, q * np.array(h['scale'])[:, None], np.array(h['b']), h['T'], h['classes']
par = []
for task in TASKS:
    cols, W, b, T, classes = stored(task)
    rows = [r for r in data['rows'] if r['task'] == task and r['real']][::5][:20]
    for r in rows:
        f = F.features(r['text'], r['vec']); x = np.array([f.get(int(c), 0.0) for c in cols])
        z = masked((W @ x + b) / T, classes, r.get('set'))
        par.append({'task': task, 'text': r['text'], 'allow': r.get('set'), 'probs': [round(float(p), 6) for p in softmax(z)]})
json.dump({'written': 'scripts/sitegen/heads_train.py', 'items': par}, open('tests/fixtures/sitemaker/heads-parity.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
print('parity rows', len(par))
