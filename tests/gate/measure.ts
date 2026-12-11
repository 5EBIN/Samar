// Gate-only helpers: time and memory for a run in a real Chromium, written to test-results/gate/models.json.
// Memory is the peak resident size of every Chromium process (pages, workers, GPU) above the level before the run,
// read with `ps` for the process ids Chromium reports over CDP. Works on macOS and Linux, where the gate runs.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import type { Browser } from '@playwright/test';

export type Row = { tool: string; sample: string; device: 'cpu' | 'webgpu'; ok: boolean; seconds?: number; peakMB?: number; output?: string; note?: string };

const OUT = 'test-results/gate/models.json';
export function record(row: Row) {
  const rows: Row[] = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : [];
  rows.push(row);
  fs.mkdirSync('test-results/gate', { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(rows, null, 2) + '\n');
}

function rssMB(pids: number[]): number {
  if (!pids.length) return 0;
  try {
    const out = execFileSync('ps', ['-o', 'rss=', '-p', pids.join(',')], { encoding: 'utf8' });
    return out.split('\n').map(s => Number(s.trim())).filter(n => n > 0).reduce((a, b) => a + b, 0) / 1024;
  } catch { return 0; } // a process that ended between the list and ps
}

/** Runs fn while sampling memory; returns seconds, peak MB above the level before the run, and fn's result. */
export async function measured<T>(browser: Browser, fn: () => Promise<T>) {
  const cdp = await browser.newBrowserCDPSession();
  const ids = async () => ((await cdp.send('SystemInfo.getProcessInfo')) as { processInfo: { id: number }[] }).processInfo.map(p => p.id).filter(id => id > 0);
  const base = rssMB(await ids());
  let peak = base, done = false;
  const sampler = (async () => { while (!done) { peak = Math.max(peak, rssMB(await ids())); await new Promise(r => setTimeout(r, 200)); } })();
  const t0 = performance.now();
  try {
    const value = await fn();
    const seconds = Math.round((performance.now() - t0) / 10) / 100;
    done = true; await sampler;
    return { seconds, peakMB: Math.round(peak - base), value };
  } finally { done = true; await sampler; await cdp.detach().catch(() => {}); }
}
