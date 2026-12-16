#!/usr/bin/env node
// The id of this build (Sebin 12-16, update reload). Pages, the service worker and /version.json all carry it, so an open
// tab can tell when a new Localkit was deployed. Written once per build to .generated/build-id.json, before next build,
// so every later step reads the same id.
//   LK_BUILD_ID          set by hand (the update-reload browser test builds twice with two ids)
//   VERCEL_GIT_COMMIT_SHA on Vercel
//   git HEAD             locally, plus a hash of uncommitted changes when the tree is not clean
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const FILE = path.join(root, '.generated/build-id.json');
/** Ids go into cache names and a meta value: lower-case letters, digits and hyphens, at most 40 characters. */
export const clean = s => String(s).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

const git = (...a) => { try { return execFileSync('git', a, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return ''; } };

export function computeBuildId(env = process.env) {
  if (env.LK_BUILD_ID) return clean(env.LK_BUILD_ID);
  if (env.VERCEL_GIT_COMMIT_SHA) return clean(env.VERCEL_GIT_COMMIT_SHA.slice(0, 12));
  const head = git('rev-parse', 'HEAD').trim().slice(0, 12);
  if (!head) return clean(`dev-${Date.now().toString(36)}`);
  const diff = git('diff', 'HEAD');
  return diff ? clean(`${head}-${createHash('sha256').update(diff).digest('hex').slice(0, 8)}`) : head;
}

/** The id written by the last run of this script, or "dev" when none was (next dev without a build). */
export function readBuildId() {
  try { const v = JSON.parse(fs.readFileSync(FILE, 'utf8')).build; return typeof v === 'string' && v ? v : 'dev'; } catch { return 'dev'; }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const id = computeBuildId();
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify({ build: id }) + '\n');
  console.log(`build id: ${id}`);
}
