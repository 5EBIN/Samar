# Same features as engines/textheads/features.ts (Sebin, interim upgrade Part 1). Keep the two files in step:
# tests/unit/textheads/hash-parity.test.ts compares them on 200 fixed strings (tests/fixtures/sitemaker/hash-parity.json,
# written by `python3 scripts/sitegen/features.py --parity`).
import json, math, re, sys, unicodedata

BUCKETS = 1 << 14
BLINK_DIM = 256
FLAG_NAMES = ['has_price', 'has_time', 'has_contact', 'ends_q', 'has_q', 'digit_ratio', 'len_0_5', 'len_6_12', 'len_13_25', 'len_26_up']
WORD0 = BLINK_DIM; CHAR0 = WORD0 + BUCKETS; FLAG0 = CHAR0 + BUCKETS; DIM = FLAG0 + len(FLAG_NAMES)
M32 = 0xFFFFFFFF

def murmur3(s, seed=0):
    k = s.encode('utf-8'); n = len(k); nb = n >> 2; h = seed & M32
    c1, c2 = 0xcc9e2d51, 0x1b873593
    rotl = lambda x, r: ((x << r) | (x >> (32 - r))) & M32
    for i in range(nb):
        x = int.from_bytes(k[i * 4:i * 4 + 4], 'little')
        x = (x * c1) & M32; x = rotl(x, 15); x = (x * c2) & M32
        h ^= x; h = rotl(h, 13); h = (h * 5 + 0xe6546b64) & M32
    x = 0; t = nb * 4; r = n & 3
    if r == 3: x ^= k[t + 2] << 16
    if r >= 2: x ^= k[t + 1] << 8
    if r >= 1:
        x ^= k[t]; x = (x * c1) & M32; x = rotl(x, 15); x = (x * c2) & M32; h ^= x
    h ^= n; h ^= h >> 16; h = (h * 0x85ebca6b) & M32; h ^= h >> 13; h = (h * 0xc2b2ae35) & M32; h ^= h >> 16
    return h

def norm(t): return unicodedata.normalize('NFKC', t).lower()
def tokens(t):
    out, cur = [], []
    for ch in norm(t):
        if unicodedata.category(ch)[0] in 'LMN': cur.append(ch)
        elif cur: out.append(''.join(cur)); cur = []
    if cur: out.append(''.join(cur))
    return out

def _add(m, key, base):
    h = murmur3(key); i = base + (h & (BUCKETS - 1))
    m[i] = m.get(i, 0) + (-1 if h & 0x80000000 else 1)
def _l2(m):
    s = sum(v * v for v in m.values()); r = 1 / math.sqrt(s) if s > 0 else 0
    for k in m: m[k] *= r

A = re.ASCII
PRICE = re.compile(r'(\$|€|£|₹|\b(aed|dhs?|dirhams?|usd|eur|inr|rs)\b|\bper (month|year|hour|session|person|user|night)\b|\b\d+([.,]\d+)? ?(dollars?|euros?|pounds?)\b)', A)
TIME = re.compile(r'(\b\d{1,2}([:.]\d\d)? ?(am|pm)\b|\b\d{1,2}:\d\d\b|\b(mon|tue|wed|thu|fri|sat|sun)(day)?s?\b|\b(weekdays?|weekends?|noon|midnight)\b)', A)
CONTACT = re.compile(r'([^ \t\n\r@]+@[^ \t\n\r@]+\.[a-z]{2,}|\+?[0-9][0-9 \-]{6,}[0-9]|\bwhatsapp\b)', A)

def flags(text):
    t = norm(text); n = len(tokens(text)); digits = sum(1 for c in text if '0' <= c <= '9')
    return [int(bool(PRICE.search(t))), int(bool(TIME.search(t))), int(bool(CONTACT.search(t))), int(bool(re.search(r'\?[ \t\n\r]*$', t))), int('?' in t),
            round(digits / len(text), 6) if text else 0, int(n <= 5), int(6 <= n <= 12), int(13 <= n <= 25), int(n >= 26)]

def hashed(text):
    ts = tokens(text); w, c = {}, {}
    for i, x in enumerate(ts):
        _add(w, x, WORD0)
        if i + 1 < len(ts): _add(w, x + ' ' + ts[i + 1], WORD0)
    for x in ts:
        s = ' ' + x + ' '
        for n in (2, 3, 4):
            for i in range(len(s) - n + 1): _add(c, s[i:i + n], CHAR0)
    _l2(w); _l2(c)
    out = {**w, **c}
    for i, v in enumerate(flags(text)):
        if v: out[FLAG0 + i] = v
    return out

def features(text, vec):
    assert len(vec) == BLINK_DIM
    out = {i: v for i, v in enumerate(vec) if v}
    out.update(hashed(text)); return out

def parity_strings():
    base = [x['text'] for f in ('sections-dev.json', 'routing-dev.json') for x in json.load(open('tests/fixtures/sitemaker/' + f, encoding='utf-8'))['items']]
    extra = ['', ' ', '?', 'a', 'ab', 'abc', 'abcd', 'abcde', 'Café crème brûlée', 'ÉCOLE Straße', 'Ｆｕｌｌｗｉｄｔｈ ＡＢＣ １２３', 'ﬁne ligature',
             'مرحبا بكم في عيادتنا', 'हमारे क्लिनिक में आपका स्वागत है', 'നിങ്ങളുടെ സേവനത്തിന്', '日本語のテキスト', '😀 emoji 🎉 party', 'ΣΟΦΙΑΣ σοφία',
             'Call +971 50 123 4567 today', 'Email hello@example.com', 'Open Mon–Fri 9am–6pm', 'AED 120 per session', '$49/month, billed yearly',
             'Is it free?', 'Is it free?  ', 'Line one\nline two?\n', 'snake_case and kebab-case', "don't won't it's", '100% 2-for-1 deals',
             'x' * 300, 'The quick brown fox jumps over the lazy dog. ' * 4]
    out = (extra + base)[:200]
    assert len(out) == 200, len(out)
    return out

if __name__ == '__main__' and '--parity' in sys.argv:
    rows = []
    for n, s in enumerate(parity_strings()):
        f = hashed(s); keys = sorted(f)
        row = {'text': s, 'hash': murmur3(s), 'tokens': tokens(s), 'flags': flags(s), 'keys': murmur3(','.join(map(str, keys))), 'n': len(keys),
               'sumsq': round(sum(v * v for v in f.values()), 6)}
        if n < 40: row['features'] = [[k, round(f[k], 6)] for k in keys]
        rows.append(row)
    json.dump({'written': 'scripts/sitegen/features.py --parity (MurmurHash3 x86_32, seed 0, UTF-8)', 'items': rows},
              open('tests/fixtures/sitemaker/hash-parity.json', 'w', encoding='utf-8'), ensure_ascii=False)
    print('wrote', len(rows))
