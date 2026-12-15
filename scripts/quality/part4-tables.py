"""Part 4 report: before/after tables from docs/quality/ui-{before,after}-*.json -> docs/quality/part4.md."""
import json, collections, statistics as st, os
Q='docs/quality'
def load(t,p):
    f=f'{Q}/ui-{t}-{p}.json'
    return json.load(open(f)) if os.path.exists(f) else None
out=[]
def P(*a): out.append(' '.join(str(x) for x in a))
def med(xs): xs=[x for x in xs if x is not None]; return round(st.median(xs),1) if xs else '–'
# PDF compress
P('# Part 4 — PDF and image quality, before and after Part 3\n')
for t in ['before','after']:
    d=load(t,'pdf'); P(f'Run "{t}": {d["cpu"]}, {len(d["items"])} items, page errors {len(d.get("errors",[]))}, off-host requests {len(d.get("offHost",[]))}.')
P('\n## PDF compress (median per mode)\n')
P('| run | mode | files | saved % (median) | saved % (total) | larger than input | kept original | text kept 100% | worst render MAD | ms (median) | peak MB (median) |')
P('|---|---|---|---|---|---|---|---|---|---|---|')
worst=[]
for t in ['before','after']:
    g=collections.defaultdict(list)
    for r in load(t,'pdf')['items']: g[r['mode']].append(r)
    for m,rs in g.items():
        b=sum(r['before'] for r in rs); a=sum(r.get('after') or r['before'] for r in rs)
        mad=max((x['mad'] for r in rs for x in r.get('render',[])),default=0)
        P(f'| {t} | {m} | {len(rs)} | {med([r.get("saved") for r in rs])} | {round(100*(1-a/b),1)} | {sum(1 for r in rs if r.get("larger"))} | {sum(1 for r in rs if r.get("keptOriginal"))} | {sum(1 for r in rs if r.get("textKept")==100)}/{len(rs)} | {mad} | {med([r.get("ms") for r in rs])} | {med([r.get("peakMB") for r in rs])} |')
        for r in rs:
            for x in r.get('render',[]):
                if x['mad']>5: worst.append((t,m,r['file'],x['page'],x['mad'],x['over40']))
if worst:
    P('\nPages with render MAD > 5 (mean absolute difference, 0–255):\n')
    P('| run | mode | file | page | MAD | % pixels > 40 |'); P('|---|---|---|---|---|---|')
    for w in sorted(worst,key=lambda w:-w[4])[:20]: P('| '+' | '.join(str(x) for x in w)+' |')
# PDF ops
P('\n## PDF merge / split / rotate / reorder / extract\n')
P('| run | op | pages = expected | second reader (poppler) agrees | text same | order ok | rotate ok | outline in→out | links in→out |')
P('|---|---|---|---|---|---|---|---|---|')
for t in ['before','after']:
    for r in load(t,'pdfops')['items']:
        if r.get('skipped'): P(f'| {t} | {r["op"]} {r["file"]} | skipped: {r["skipped"]} | | | | | | |'); continue
        if r.get('error'): P(f'| {t} | {r["op"]} {r.get("file")} | ERROR: {r["error"][:60]} | | | | | | |'); continue
        P(f'| {t} | {r["op"]} | {r.get("pages")}={r.get("expected")} | {r.get("poppler")==r.get("expected")} | {r.get("textSame","–")} | {r.get("orderOk","–")} | {r.get("rotateOk","–")} | {r.get("outline")} | {r.get("links")} |')
# Images
P('\n## Images (median per tool and setting)\n')
for t in ['before','after','after-throttled']:
    tt,suf=(t.split('-')[0],'-throttled') if '-' in t else (t,'')
    d=load(tt,'img'+suf)
    if not d: continue
    P(f'\nRun "{t}": {d["cpu"]}, {len(d["items"])} items.\n')
    P('| tool | setting | n | saved % | SSIM (min) | metadata left where promised removed | alpha kept | larger than input | ms (median) | ms (max) | peak MB (max) |')
    P('|---|---|---|---|---|---|---|---|---|---|---|')
    g=collections.defaultdict(list)
    for r in d['items']:
        if r['tool']=='convert' and r.get('formats'):
            for F,v in r['formats'].items():
                if v.get('missing'): continue
                g[('convert','to '+F)].append({**r,**v})
        elif r['tool']!='reference': g[(r['tool'],r.get('setting'))].append(r)
    for (tool,s),rs in g.items():
        ss=[r['ssim'] for r in rs if r.get('ssim') is not None]
        ml=sum(1 for r in rs if r.get('metaLeft'))
        al=[r for r in rs if r.get('alphaIn')]
        P(f'| {tool} | {s} | {len(rs)} | {med([r.get("saved") for r in rs])} | {min(ss) if ss else "–"} | {ml} | {sum(1 for r in al if r.get("alphaKept"))}/{len(al)} | {sum(1 for r in rs if (r.get("saved") or 0)<0)} | {med([r.get("ms") for r in rs])} | {max([r.get("ms") or 0 for r in rs])} | {max([r.get("peakMB") or 0 for r in rs])} |')
    errs=[r for r in d['items'] if r.get('error')]
    for r in errs: P(f'- error: {r["tool"]} {r["file"]}: {r["error"]}')
# Redact
P('\n## Blur / redact: can the hidden area be recovered?\n')
P('| run | tool | style | format | n | exact pixels left % (max) | high-pass correlation (max) | raw pixels found | outside SSIM (min) | metadata left |')
P('|---|---|---|---|---|---|---|---|---|---|')
for t in ['before','after']:
    g=collections.defaultdict(list)
    for r in load(t,'redact')['items']: g[(r['tool'],r.get('style','–'),r.get('format','–'))].append(r)
    for k,rs in g.items():
        P(f'| {t} | {k[0]} | {k[1]} | {k[2]} | {len(rs)} | {max(r.get("exactPixels") or 0 for r in rs)} | {max(r.get("hpCorr") or 0 for r in rs)} | {sum(1 for r in rs if r.get("rawFound"))} | {min(r.get("outsideSsim",1) for r in rs)} | {sum(1 for r in rs if r.get("metaLeft"))} |')
open(f'{Q}/part4.md','w').write('\n'.join(out)+'\n'); print('\n'.join(out))
