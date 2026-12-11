// Pre-launch gate: real runs of the model tools in Chromium (Sebin, 2026-12-11). Speed on CPU and WebGPU, memory,
// and output on sample files, written to test-results/gate/models.json. Run by scripts/run-browser-checks.sh.
// OCR runs on the site itself. The background remover (ISNet) and speech to text (Whisper base) run on a gate-only
// page; they fail here, naming what is missing, until their models are pinned and fetched: the gate must not pass
// without their numbers, because Sebin decides whether to enable them from these results.
import fs from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { measured, record } from './measure';
import type { Server } from 'node:http';
import { pinned, verifyEntry } from '../../models/fetch-models.mjs';
import { createGateServer } from '../../scripts/serve-gate.mjs';
import { PASS, wer } from './phase4/score';
import type { HarnessResult } from './phase4/harness';

const OCR_ROUTE = '/pdf/ocr-image-or-scan-to-text';
const OCR_SAMPLES: { file: string; langs: string[]; expect: string[] }[] = [
  { file: 'english.png', langs: ['English'], expect: ['INVOICE 1042', 'Thank you for your business'] },
  { file: 'arabic.png', langs: ['Arabic'], expect: ['فاتورة', 'شكرا'] },
  { file: 'hindi.png', langs: ['Hindi'], expect: ['नमस्ते', 'रुपये'] },
  { file: 'rotated-scan.png', langs: ['English'], expect: ['INVOICE 1042'] },
  { file: 'blank.png', langs: ['English'], expect: [] },
];

async function setLangs(page: Page, want: string[]) {
  const names = ['English', 'Arabic', 'Hindi'];
  const pressed = async (n: string) => (await page.getByRole('button', { name: n, exact: true }).getAttribute('aria-pressed')) === 'true';
  // Turn the wanted ones on first: the page keeps at least one language on.
  for (const n of names) if (want.includes(n) && !(await pressed(n))) await page.getByRole('button', { name: n, exact: true }).click();
  for (const n of names) if (!want.includes(n) && (await pressed(n))) await page.getByRole('button', { name: n, exact: true }).click();
}

test.describe('gate: OCR (Tesseract)', () => {
  for (const s of OCR_SAMPLES) {
    test(`OCR ${s.file}: CPU speed, memory and output`, async ({ page, browser }) => {
      test.setTimeout(240_000);
      await page.goto(OCR_ROUTE);
      await setLangs(page, s.langs);
      const { seconds, peakMB, value: text } = await measured(browser, async () => {
        await page.locator('input[type=file]').setInputFiles(`tests/fixtures/ocr/${s.file}`);
        if (!s.expect.length) { await expect(page.getByText('No text found', { exact: false })).toBeVisible({ timeout: 180_000 }); return ''; }
        await expect(page.locator('.out')).toContainText(s.expect[0]!, { timeout: 180_000 });
        return (await page.locator('.out').innerText()).trim();
      });
      const ok = s.expect.every(w => text.includes(w));
      record({ tool: 'ocr', sample: s.file, device: 'cpu', ok, seconds, peakMB, output: text.slice(0, 200) });
      expect(ok, `expected ${JSON.stringify(s.expect)} in: ${text}`).toBe(true);
    });
  }
  test('OCR on WebGPU: not applicable', () => {
    // tesseract.js has no GPU path; recorded so the table has the row Sebin asked for.
    record({ tool: 'ocr', sample: '-', device: 'webgpu', ok: true, note: 'Tesseract has no WebGPU path; CPU only.' });
  });
});

// ---- Phase 4: background remover and speech to text ----
// The models run on a gate-only page (tests/gate/phase4, built by scripts/build-gate-harness.mjs) served by
// scripts/serve-gate.mjs on its own port, never through the site: the tools stay switched off until Sebin enables them.
const lock = JSON.parse(fs.readFileSync('models.lock.json', 'utf8')) as { phase4?: Record<string, { enabled: boolean; files: Record<string, string> }> };
const RUNTIME = 'public/vendor/onnxruntime-web';
const GATE_PORT = 4174;
let server: Server | undefined;

function missing(model: string, samples: string[]): string[] {
  const m: string[] = [];
  const entry = lock.phase4?.[model];
  if (!entry) m.push(`${model} is not in models.lock.json`);
  else if (!pinned(entry)) m.push(`${model} is not pinned: run node models/fetch-models.mjs --pin ${model} where huggingface.co is reachable`);
  else {
    const p = verifyEntry(model, entry, `models/phase4/${model}`);
    if (p.length) m.push(`${model} files not fetched or not matching: run node models/fetch-models.mjs --fetch --phase4 (${p.join('; ')})`);
  }
  if (entry && entry.enabled !== false) m.push(`${model} must stay enabled:false until Sebin enables it`);
  if (!fs.existsSync(RUNTIME)) m.push('onnxruntime-web is not vendored: run npm run build');
  for (const f of ['.cache/gate/cpu.js', '.cache/gate/webgpu.js', '.cache/gate-vendor/onnxruntime-web'])
    if (!fs.existsSync(f)) m.push(`${f} is missing: run npm run build and node scripts/build-gate-harness.mjs`);
  for (const f of samples) if (!fs.existsSync(f)) m.push(`sample file missing: ${f}`);
  return m;
}

test.describe('gate: Phase 4 model runs', () => {
  test.beforeAll(async () => {
    server = createGateServer();
    await new Promise<void>(r => server!.listen(GATE_PORT, '127.0.0.1', r));
  });
  test.afterAll(async () => { await new Promise(r => server?.close(r)); });

  // Background remover: three synthetic scenes with exact masks, and Sebin's real photo (scored only if it has a mask).
  // Speech to text: Sebin's recording and its transcript.
  const RUNS: { tool: 'bgremove' | 'stt'; model: string; sample: string; files: string[]; optional?: string }[] = [
    ...(['bg-plain', 'bg-gradient', 'bg-busy'] as const).map(n => ({ tool: 'bgremove' as const, model: 'isnet', sample: n, files: [`tests/fixtures/phase4/${n}.png`, `tests/fixtures/phase4/${n}.mask.png`] })),
    { tool: 'bgremove', model: 'isnet', sample: 'person', files: ['tests/fixtures/images/person.jpg'], optional: 'tests/fixtures/images/person.mask.png' },
    { tool: 'stt', model: 'whisper-base', sample: 'speech-en', files: ['tests/fixtures/phase4/speech-en.wav', 'tests/fixtures/phase4/speech-en.txt'] },
  ];
  for (const { tool, model, sample, files, optional } of RUNS) {
    for (const device of ['cpu', 'webgpu'] as const) {
      test(`${tool} (${model}) on ${sample}, ${device}: speed, memory and output`, async ({ page, browser }) => {
        test.setTimeout(600_000);
        const m = missing(model, files);
        if (m.length) record({ tool, sample: files[0]!, device, ok: false, note: `not ready: ${m.join('; ')}` });
        expect(m, `${tool} on ${sample}, ${device} cannot run yet`).toEqual([]);
        const hasMask = !optional || fs.existsSync(optional);

        const errors: string[] = [];
        page.on('pageerror', e => errors.push(e.message));
        page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
        await page.goto(`http://127.0.0.1:${GATE_PORT}/gate/${device}.html`);
        if (device === 'webgpu') {
          const gpu = await page.evaluate(async () => {
            const g = (navigator as unknown as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
            return !!g && !!(await g.requestAdapter());
          });
          if (!gpu) record({ tool, sample: files[0]!, device, ok: false, note: 'no WebGPU adapter in this browser: run the gate on a machine with a GPU' });
          expect(gpu, 'WebGPU adapter').toBe(true);
        }
        await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true, null, { timeout: 30_000 });
        const { seconds, peakMB, value } = await measured(browser, () =>
          page.evaluate(([t, s, k]) => (window as unknown as { __run(t: string, s: string, k: boolean): Promise<HarnessResult> }).__run(t, s, k), [tool, sample, hasMask] as const));

        let ok: boolean, score: string;
        if (tool === 'stt') {
          const w = wer(fs.readFileSync(files[1]!, 'utf8'), value.output.text ?? '');
          ok = w <= PASS.sttWer; score = `WER ${w}`;
        } else if (hasMask) { ok = (value.output.iou ?? 0) >= PASS.bgremoveIou; score = `mask IoU ${value.output.iou}, kept ${value.output.coverage}`; }
        else { ok = true; score = `no true mask, so not scored: kept ${value.output.coverage} of the pixels; check the cut-out by eye`; }
        record({ tool, sample: files[0]!, device, ok, seconds, peakMB, output: `${score}; load ${value.loadSeconds}s, run ${value.runSeconds}s${value.output.text ? `; ${value.output.text.slice(0, 160)}` : ''}` });
        expect(errors, 'page errors').toEqual([]);
        expect(ok, `${tool} on ${sample}, ${device}: ${score}`).toBe(true);
      });
    }
  }
});
