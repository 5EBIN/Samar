// models/fetch-models.mjs: shipped models verify offline; Phase 4 models stay unpinned-safe, unshipped and off.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PHASE4, pinned, verifyEntry } from '../../models/fetch-models.mjs';

const lock = JSON.parse(fs.readFileSync('models.lock.json', 'utf8'));
const run = (...args: string[]) => {
  try { return { code: 0, out: execFileSync('node', ['models/fetch-models.mjs', ...args], { encoding: 'utf8', stdio: 'pipe' }) }; }
  catch (e) { const x = e as { status: number; stdout: string; stderr: string }; return { code: x.status, out: x.stdout + x.stderr }; }
};

describe('fetch-models', () => {
  it('verifies every shipped model file offline', () => {
    const r = run();
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain('ok  blink-8M');
    expect(r.out).toContain('ok  tesseract');
  });
  it('lists ISNet (Apache-2.0) and Whisper base (MIT) as Phase 4, off', () => {
    expect(Object.keys(PHASE4).sort()).toEqual(['isnet', 'whisper-base']);
    expect(PHASE4.isnet.license).toBe('apache-2.0');
    expect(PHASE4['whisper-base'].license).toBe('mit');
    for (const k of Object.keys(PHASE4)) {
      expect(lock.phase4[k].enabled).toBe(false);
      expect(lock.phase4[k].license).toBe(PHASE4[k as keyof typeof PHASE4].license);
    }
  });
  it('ships nothing for Phase 4: no files under public/, none in the build list', () => {
    const all: string[] = [];
    const walk = (d: string) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) e.isDirectory() ? walk(path.join(d, e.name)) : all.push(path.join(d, e.name)); };
    walk('public');
    expect(all.filter(f => /isnet|whisper|silueta/i.test(f))).toEqual([]);
    // The model files shipped as .onnx are u2netp (group 11, outside Phase 4), the Person-mode selfie model
    // (round 13) and PaddleOCR's three (Sebin 12-17); nothing else.
    const ppocr = ['det.onnx', 'rec-deva.onnx', 'rec-latin.onnx'].map(f => path.join('public', 'models', 'v1', 'ppocr', f));
    expect(all.filter(f => /\.onnx$/i.test(f)).sort()).toEqual([...ppocr, path.join('public', 'models', 'v1', 'selfie', 'selfie_segmenter.onnx'), path.join('public', 'models', 'v1', 'u2netp', 'u2netp.onnx')]);
    expect(fs.readFileSync('.gitignore', 'utf8')).toMatch(/^models\/phase4\/$/m);
  });
  it('refuses to fetch an unpinned model, and says how to pin it', () => {
    if (pinned(lock.phase4.isnet)) return; // once pinned, this case no longer applies
    const r = run('--fetch', '--phase4');
    expect(r.code).toBe(1);
    expect(r.out).toContain('isnet: isnet is not pinned');
    expect(r.out).toContain('run --pin isnet first');
  });
  it('pinned() needs a full commit id and a sha256 for every file', () => {
    const h = 'a'.repeat(64), rev = 'b'.repeat(40);
    expect(pinned({ revision: rev, files: { 'x.onnx': h } })).toBe(true);
    expect(pinned({ revision: null, files: { 'x.onnx': h } })).toBe(false);
    expect(pinned({ revision: 'main', files: { 'x.onnx': h } })).toBe(false);
    expect(pinned({ revision: rev, files: {} })).toBe(false);
    expect(pinned({ revision: rev, files: { 'x.onnx': 'abc' } })).toBe(false);
  });
  it('verifyEntry() refuses a changed file and an unsafe name', () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'lk-models-'));
    fs.mkdirSync(path.join(d, 'onnx'));
    fs.writeFileSync(path.join(d, 'onnx/model.onnx'), 'one');
    const good = crypto.createHash('sha256').update('one').digest('hex');
    expect(verifyEntry('m', { files: { 'onnx/model.onnx': good } }, d)).toEqual([]);
    expect(verifyEntry('m', { files: { 'onnx/model.onnx': 'c'.repeat(64) } }, d)).toEqual(['hash mismatch m/onnx/model.onnx']);
    expect(verifyEntry('m', { files: { 'gone.onnx': good } }, d)).toEqual(['missing m/gone.onnx']);
    expect(verifyEntry('m', { files: { 'gone.onnx': good } }, d, { requirePresent: false })).toEqual([]);
    expect(verifyEntry('m', { files: { '../x': good } }, d)).toEqual(['m/../x: unsafe file name in lock']);
  });
  it('a Phase 4 entry set to enabled is a failure', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lk-lock-'));
    // Run a copy of the script against a copied repo layout with whisper-base switched on.
    fs.mkdirSync(path.join(tmp, 'models'));
    fs.copyFileSync('models/fetch-models.mjs', path.join(tmp, 'models/fetch-models.mjs'));
    const l = structuredClone(lock);
    for (const k of Object.keys(l)) if (k !== 'phase4' && !k.startsWith('_')) delete l[k];
    l.phase4['whisper-base'].enabled = true;
    fs.writeFileSync(path.join(tmp, 'models.lock.json'), JSON.stringify(l));
    let out = '', code = 0;
    try { out = execFileSync('node', [path.join(tmp, 'models/fetch-models.mjs')], { encoding: 'utf8', stdio: 'pipe' }); }
    catch (e) { const x = e as { status: number; stdout: string; stderr: string }; code = x.status; out = x.stdout + x.stderr; }
    expect(code).toBe(1);
    expect(out).toContain('phase4 whisper-base: must stay enabled:false until Sebin enables it');
  });
});
