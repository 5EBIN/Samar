// A two-level Merkle tree over a deck: slides are leaves, sections are inner nodes. Comparing two trees visits only
// sections whose hash changed, so finding what changed costs O(changes · log n) hashes, not O(n).
import { sha256Hex } from './sha256';

export type Leaf = { hash: string; group: number };
export type Tree = { root: string; groups: { hash: string; start: number; leaves: string[] }[] };

export function buildTree(leaves: readonly Leaf[]): Tree {
  const groups: Tree['groups'] = [];
  leaves.forEach((l, i) => {
    const g = groups.at(-1);
    if (!g || leaves[i - 1]!.group !== l.group) groups.push({ hash: '', start: i, leaves: [l.hash] });
    else g.leaves.push(l.hash);
  });
  for (const g of groups) g.hash = sha256Hex('g:' + g.leaves.join(''));
  return { root: sha256Hex('r:' + groups.map(g => g.hash).join('')), groups };
}

/** Positions (in `next`) of leaves that are new or differ from the same position in `prev`. */
export function diffTrees(prev: Tree | null, next: Tree): number[] {
  if (prev && prev.root === next.root) return [];
  const changed: number[] = [];
  next.groups.forEach((g, gi) => {
    const p = prev?.groups[gi];
    if (p && p.hash === g.hash && p.start === g.start) return;
    g.leaves.forEach((h, j) => { if (!p || p.leaves[j] !== h || p.start !== g.start) changed.push(g.start + j); });
  });
  return changed;
}
