#!/usr/bin/env node
// Localkit model files: verify what ships, fetch what is pinned, and pin new models on purpose.
// Based on Sebin's fetch-models.mjs (M0 upload); rewritten for the /models/v1 layout and the Phase 4 flag.
//
//   node models/fetch-models.mjs                  verify every shipped model file against models.lock.json (no network)
//   node models/fetch-models.mjs --fetch          download any missing shipped file at its pinned revision, then verify
//   node models/fetch-models.mjs --fetch --phase4 also download the Phase 4 models into models/phase4/ (never public/)
//   node models/fetch-models.mjs --pin <name>     record a Phase 4 model's current revision and sha256 in the lock
//                                                 (run once on a machine that can reach huggingface.co; review the diff)
//
// Rules: a file whose hash differs from the lock is refused, never re-pinned silently. Nothing unpinned is ever
// downloaded by --fetch. Phase 4 models are not served, not precached and not enabled; enabling them is Sebin's call
// after the pre-launch gate (docs/DECISIONS.md, 2026-12-11).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOCK = path.join(ROOT, 'models.lock.json');
const SERVED = path.join(ROOT, 'public');           // lock "path" values are URL paths under public/
const PHASE4_DIR = path.join(ROOT, 'models/phase4'); // gitignored, outside public/: never served
const HF = 'https://huggingface.co';
const MAX_BYTES = 400 * 1024 * 1024;

// Phase 4 models. Files are matched against the repo's listing at pin time; every pattern must match at least one file.
// Licence is checked against the model card at the pinned revision; a different licence refuses the pin.
export const PHASE4 = {
  isnet: {
    use: 'Background remover (preview until Sebin enables it)',
    license: 'apache-2.0',
    // The ONNX export of DIS ISNet general-use weights. The repo is confirmed at pin time with --repo <owner/name>
    // if this default is wrong; the weights must be the Apache-2.0 DIS ISNet release, not RMBG or another model.
    repo: 'onnx-community/ISNet-ONNX',
    keep: [/^config\.json$/, /^preprocessor_config\.json$/, /^onnx\/model\.onnx$/, /^onnx\/model_quantized\.onnx$/, /^README\.md$/],
  },
  'whisper-base': {
    use: 'Speech to text (preview until Sebin enables it)',
    license: 'mit',
    repo: 'onnx-community/whisper-base',
    // fp32 for WebGPU, q8 for CPU (wasm), plus the configs and tokenizer transformers-style loaders read.
    keep: [/^config\.json$/, /^generation_config\.json$/, /^preprocessor_config\.json$/, /^tokenizer\.json$/, /^tokenizer_config\.json$/,
      /^onnx\/encoder_model\.onnx$/, /^onnx\/decoder_model_merged\.onnx$/,
      /^onnx\/encoder_model_quantized\.onnx$/, /^onnx\/decoder_model_merged_quantized\.onnx$/, /^README\.md$/],
  },
};

const sha = buf => crypto.createHash('sha256').update(buf).digest('hex');
const readLock = () => JSON.parse(fs.readFileSync(LOCK, 'utf8'));
const writeLock = l => fs.writeFileSync(LOCK, JSON.stringify(l, null, 2) + '\n');
const safeName = f => /^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)?$/.test(f) && !f.includes('..');

export function pinned(entry) {
  return !!(entry && typeof entry.revision === 'string' && /^[0-9a-f]{40}$/.test(entry.revision)
    && entry.files && Object.keys(entry.files).length > 0
    && Object.values(entry.files).every(h => /^[0-9a-f]{64}$/.test(h)));
}

// Verify one entry's files in a directory. Returns a list of problems.
export function verifyEntry(name, entry, dir, { requirePresent = true } = {}) {
  const problems = [];
  for (const [f, h] of Object.entries(entry.files || {})) {
    if (!safeName(f)) { problems.push(`${name}/${f}: unsafe file name in lock`); continue; }
    const p = path.join(dir, f);
    if (!fs.existsSync(p)) { if (requirePresent) problems.push(`missing ${name}/${f}`); continue; }
    if (sha(fs.readFileSync(p)) !== h) problems.push(`hash mismatch ${name}/${f}`);
  }
  return problems;
}

const servedDir = entry => path.join(SERVED, entry.path.replace(/^\/+/, ''));

async function download(repo, rev, f, dest, expect) {
  const r = await fetch(`${HF}/${repo}/resolve/${rev}/${f}`);
  if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`);
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > MAX_BYTES) throw new Error(`${f}: larger than ${MAX_BYTES} bytes`);
  const h = sha(buf);
  if (expect && h !== expect) throw new Error(`${f}: hash differs from the lock, refusing`);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, buf);
  return h;
}

async function fetchMissing(name, entry, dir) {
  if (!entry.repo) return; // e.g. tesseract: shipped in the repo, nothing to download
  if (!pinned(entry)) throw new Error(`${name} is not pinned (revision and sha256 missing in models.lock.json); run --pin ${name} first`);
  for (const [f, h] of Object.entries(entry.files)) {
    if (!safeName(f)) throw new Error(`${name}/${f}: unsafe file name in lock`);
    const dest = path.join(dir, f);
    if (!fs.existsSync(dest)) { await download(entry.repo, entry.revision, f, dest, h); console.log(`got ${name}/${f}`); }
  }
}

async function pin(name, repoOverride) {
  const spec = PHASE4[name];
  if (!spec) throw new Error(`unknown Phase 4 model: ${name} (known: ${Object.keys(PHASE4).join(', ')})`);
  const lock = readLock();
  const prev = lock.phase4?.[name];
  if (pinned(prev)) throw new Error(`${name} is already pinned at ${prev.revision.slice(0, 10)}; delete its files and revision in the lock on purpose to re-pin`);
  const repo = repoOverride || spec.repo;
  const meta = await (await fetch(`${HF}/api/models/${repo}`)).json();
  const rev = meta.sha;
  if (!/^[0-9a-f]{40}$/.test(rev || '')) throw new Error(`${repo}: no revision from the API`);
  const info = await (await fetch(`${HF}/api/models/${repo}/revision/${rev}`)).json();
  const license = String(info.cardData?.license || '').toLowerCase();
  if (license !== spec.license) throw new Error(`${repo}@${rev.slice(0, 10)}: model card licence is "${license || 'none'}", expected ${spec.license}; refusing`);
  const all = (info.siblings || []).map(s => s.rfilename);
  const files = all.filter(f => spec.keep.some(re => re.test(f)));
  const unmatched = spec.keep.filter(re => !files.some(f => re.test(f)));
  if (unmatched.length) throw new Error(`${repo}: no file for ${unmatched.join(', ')}; check the repo or the keep list`);
  const out = path.join(PHASE4_DIR, name);
  const hashes = {};
  for (const f of files) { if (!safeName(f)) throw new Error(`${f}: unsafe name`); hashes[f] = await download(repo, rev, f, path.join(out, f)); console.log(`pinned ${name}/${f}`); }
  lock.phase4 ??= {};
  lock.phase4[name] = { ...prev, repo, revision: rev, license: spec.license, use: spec.use, enabled: false, files: hashes };
  writeLock(lock);
  console.log(`\n${name} pinned at ${rev}. Review the models.lock.json diff before committing it.`);
}

async function main(argv) {
  const has = f => argv.includes(f);
  const arg = f => { const i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : undefined; };
  if (has('--pin')) { await pin(arg('--pin'), arg('--repo')); return 0; }

  const lock = readLock();
  const problems = [];
  const shipped = Object.entries(lock).filter(([k, v]) => !k.startsWith('_') && k !== 'phase4' && v && v.path);
  for (const [name, entry] of shipped) {
    const dir = servedDir(entry);
    if (has('--fetch')) { try { await fetchMissing(name, entry, dir); } catch (e) { problems.push(`${name}: ${e.message}`); } }
    problems.push(...verifyEntry(name, entry, dir));
    if (!problems.length) console.log(`ok  ${name}  ${Object.keys(entry.files).length} files`);
  }

  for (const [name, entry] of Object.entries(lock.phase4 || {})) {
    if (entry.enabled !== false) problems.push(`phase4 ${name}: must stay enabled:false until Sebin enables it`);
    const dir = path.join(PHASE4_DIR, name);
    if (has('--phase4') && has('--fetch')) {
      try { await fetchMissing(name, entry, dir); } catch (e) { problems.push(`phase4 ${name}: ${e.message}`); continue; }
    }
    if (!pinned(entry)) { console.log(`--  ${name}: Phase 4, not pinned yet (run --pin ${name} where huggingface.co is reachable)`); continue; }
    const p = verifyEntry(name, entry, dir, { requirePresent: has('--phase4') });
    problems.push(...p.map(x => `phase4 ${x}`));
    if (!p.length) console.log(`ok  ${name}  Phase 4, pinned at ${entry.revision.slice(0, 10)}${fs.existsSync(dir) ? '' : ' (not downloaded)'}`);
  }

  for (const p of problems) console.error(p);
  console.log(problems.length ? `\n${problems.length} problem(s)` : '\nall model files verified');
  return problems.length ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(c => process.exit(c), e => { console.error(e.message); process.exit(1); });
}
