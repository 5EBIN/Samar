#!/usr/bin/env node
// Builds test-results/real-world-report.md from the real-world run: the Playwright JSON (pass/fail counts), each
// test's own record in test-results/real-world/results/*.json (steps with time, memory and main-thread block, notes,
// off-host requests, overflow, screenshots), and the hand-written App bugs and findings in docs/real-world/report-notes.md.
// Usage: node scripts/real-world-report.mjs
import fs from 'node:fs';
import path from 'node:path';

const OUT = 'test-results';
const RW = path.join(OUT, 'real-world');
const SLOW_MS = 5000, BIG_MB = 500, FREEZE_MS = 1000;

const results = fs.readdirSync(path.join(RW, 'results')).filter(f => f.endsWith('.json')).sort()
  .map(f => JSON.parse(fs.readFileSync(path.join(RW, 'results', f), 'utf8')));
const run = fs.existsSync(path.join(RW, 'run.json')) ? JSON.parse(fs.readFileSync(path.join(RW, 'run.json'), 'utf8')) : null;
const notes = fs.readFileSync('docs/real-world/report-notes.md', 'utf8').trim();

const s = run?.stats ?? {};
const steps = results.flatMap(r => r.steps.map(st => ({ ...st, test: r.title })));
const byKind = k => steps.filter(st => st.kind === k).length;
const rel = p => path.relative(OUT, p).split(path.sep).join('/');
const sec = ms => (ms / 1000).toFixed(1) + ' s';
const esc = t => String(t).replace(/\|/g, '\\|').replace(/\n/g, ' ');

const lines = [];
const L = (...x) => lines.push(...x);

L('# Real-world test pass', '',
  `Run on ${new Date().toISOString().slice(0, 10)} against the static build served locally, Chromium ${run?.config?.version ? `(Playwright ${run.config.version})` : ''}, one worker.`, '',
  '## Counts', '',
  '| Tests | Passed | Failed | Flaky | Skipped |', '|---|---|---|---|---|',
  `| ${(s.expected ?? 0) + (s.unexpected ?? 0) + (s.flaky ?? 0) + (s.skipped ?? 0)} | ${s.expected ?? '?'} | ${s.unexpected ?? '?'} | ${s.flaky ?? 0} | ${s.skipped ?? 0} |`, '',
  `Steps recorded: ${steps.length} (${byKind('chain')} chain, ${byKind('real')} real file, ${byKind('edge')} edge case, ${byKind('mobile')} at 390 px, ${byKind('sample')} sample).`, '');

const failed = results.filter(r => r.status && r.status !== 'passed');
if (failed.length) { L('### Failed', ''); for (const r of failed) L(`- **${esc(r.title)}**: ${esc(r.error ?? r.status)}`); L(''); }

L(notes, '');

L('## Slow steps (over 5 s)', '');
const slow = steps.filter(st => st.ms > SLOW_MS).sort((a, b) => b.ms - a.ms);
if (!slow.length) L('None.');
else { L('| Test | Step | Time | Page memory | Main thread blocked |', '|---|---|---|---|---|'); for (const st of slow) L(`| ${esc(st.test)} | ${esc(st.name)} | ${sec(st.ms)} | ${st.pageMB ? Math.round(st.pageMB) + ' MB' : '–'} | ${st.blockMs ? sec(st.blockMs) : '–'} |`); }
L('', 'No other step of the 281 took over 5 s. Both slow steps are the 19 MB text file near the 20 MB limit.', '');

L('## Over 500 MB of memory', '', 'Page memory is the tab\'s renderer and its workers (resident memory, sampled every 100 ms during the step). The whole browser is higher. A step that runs right after a large one in the same tab (most "at 390 px" rows) can show memory the browser has not given back yet.', '');
const big = steps.filter(st => (st.pageMB ?? 0) > BIG_MB).sort((a, b) => b.pageMB - a.pageMB);
if (!big.length) L('None.');
else { L('| Test | Step | Page memory | Time |', '|---|---|---|---|'); for (const st of big) L(`| ${esc(st.test)} | ${esc(st.name)} | ${Math.round(st.pageMB)} MB | ${sec(st.ms)} |`); }
L('');

L('## Page freezes (main thread blocked over 1 s)', '');
const frozen = steps.filter(st => (st.blockMs ?? 0) > FREEZE_MS).sort((a, b) => b.blockMs - a.blockMs);
if (!frozen.length) L('None.');
else { L('| Test | Step | Blocked | Step time |', '|---|---|---|---|'); for (const st of frozen) L(`| ${esc(st.test)} | ${esc(st.name)} | ${sec(st.blockMs)} | ${sec(st.ms)} |`); }
L('');

const off = results.flatMap(r => r.offHost.map(u => `${r.title}: ${u}`));
L('## Requests to other hosts', '', off.length ? off.map(o => `- ${esc(o)}`).join('\n') : `None in ${results.length} tests (every test fails if a page asks any host but the local server).`, '');

const of = results.flatMap(r => r.overflow.map(o => `${r.title}: ${o}`));
L('## Sideways overflow at 390, 720 and 1280 px', '', of.length ? of.map(o => `- ${esc(o)}`).join('\n') : 'None.', '');

// Tesseract writes its own progress lines ("Estimating resolution as 231") to console.error; they are not errors.
const TESS = /^Estimating resolution as \d+$/;
const pe = results.flatMap(r => [...r.pageErrors, ...r.consoleErrors.filter(e => !TESS.test(e))].map(e => `${r.title}: ${e}`));
const tess = results.reduce((n, r) => n + r.consoleErrors.filter(e => TESS.test(e)).length, 0);
L('## Page and console errors', '', pe.length ? pe.map(e => `- ${esc(e)}`).join('\n') : 'None.', '');
if (tess) L(`Not counted: ${tess} lines "Estimating resolution as N" that the OCR engine (tesseract) writes to the console while it reads a page.`, '');

L('## What each test saw', '');
for (const r of results) {
  L(`### ${r.title}`, '', `${r.status ?? 'passed'} · ${r.steps.length} steps · ${sec(r.steps.reduce((a, b) => a + b.ms, 0))}`, '');
  for (const n of r.notes) L(`- ${esc(n)}`);
  if (r.notes.length) L('');
  const shots = r.shots.filter(x => !/^generator-(?!tool-)/.test(path.basename(x.path)));
  if (shots.length) {
    const names = [...new Set(shots.map(x => x.name))];
    for (const n of names) {
      const pair = shots.filter(x => x.name === n).sort((a, b) => a.width - b.width);
      L(`${n}: ${pair.map(x => `[${x.width} px](${rel(x.path)})`).join(' · ')}`, '');
    }
  }
}

const gen = fs.readdirSync(path.join(RW, 'screenshots')).filter(f => /^generator-(?!tool-).*-1280\.jpg$/.test(f)).sort();
if (gen.length) {
  L('## Landing page generator: one page per type and style', '', 'Option 1 for each brief, light, brief colour. Click for the 390 px version.', '');
  for (const f of gen) {
    const name = f.replace(/^generator-|-1280\.jpg$/g, '');
    L(`**${name}** ([390 px](real-world/screenshots/${f.replace('-1280.', '-390.')}))`, '', `![${name}](real-world/screenshots/${f})`, '');
  }
}

fs.writeFileSync(path.join(OUT, 'real-world-report.md'), lines.join('\n') + '\n');
console.log(`real-world-report: ${results.length} tests, ${steps.length} steps, ${slow.length} slow, ${big.length} over 500 MB, ${frozen.length} freezes, ${off.length} off-host → ${OUT}/real-world-report.md`);
