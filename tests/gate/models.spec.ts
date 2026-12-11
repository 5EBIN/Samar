// Pre-launch gate: real runs of the model tools in Chromium (Sebin, 2026-12-11). Speed on CPU and WebGPU, memory,
// and output on sample files, written to test-results/gate/models.json. Run by scripts/run-browser-checks.sh.
// OCR runs today. The background remover (ISNet) and speech to text (Whisper base) fail here, naming what is
// missing, until their models are pinned and fetched and their runtime is approved and vendored: the gate must not
// pass without their numbers, because Sebin decides whether to enable them from these results.
import fs from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { measured, record } from './measure';
import { pinned, verifyEntry } from '../../models/fetch-models.mjs';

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
const lock = JSON.parse(fs.readFileSync('models.lock.json', 'utf8')) as { phase4?: Record<string, { enabled: boolean; files: Record<string, string> }> };
const RUNTIME = 'public/vendor/onnxruntime-web';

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
  if (!fs.existsSync(RUNTIME)) m.push('no ONNX runtime is vendored yet (needs Sebin\'s yes to install one)');
  if (!fs.existsSync('tests/gate/phase4-harness.html')) m.push('the gate harness page for Phase 4 runs is not written yet (it needs the runtime)');
  for (const f of samples) if (!fs.existsSync(f)) m.push(`sample file missing: ${f}`);
  return m;
}

for (const [tool, model, samples] of [
  ['bgremove', 'isnet', ['tests/fixtures/phase4/product.jpg', 'tests/fixtures/phase4/product.mask.png']],
  ['stt', 'whisper-base', ['tests/fixtures/phase4/speech-en.wav', 'tests/fixtures/phase4/speech-en.txt']],
] as const) {
  test.describe(`gate: ${tool} (${model}, Phase 4 preview)`, () => {
    for (const device of ['cpu', 'webgpu'] as const) {
      test(`${tool} on ${device}: speed, memory and output`, () => {
        const m = missing(model, [...samples]);
        record({ tool, sample: samples[0]!, device, ok: false, note: m.length ? `not ready: ${m.join('; ')}` : 'ready but not run' });
        expect(m, `${tool} on ${device} cannot run yet`).toEqual([]);
        // When everything above exists, the real run replaces this line: load the harness, run the model on the
        // sample with executionProviders [device === 'cpu' ? 'wasm' : 'webgpu'], time it with measured(), and score
        // the output (mask IoU against product.mask.png; word error rate against speech-en.txt).
        throw new Error(`${tool} on ${device}: the real run is not written yet`);
      });
    }
  });
}
