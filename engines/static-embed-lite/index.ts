// Engine adapter: blink-8M-lite, blink-8M pruned to 16,755 tokens and stored int8 with one scale per row (Sebin,
// interim upgrade Part 2), made by scripts/sitegen/blink-lite.train.ts. Used by the Website maker to read the user's
// text; file search keeps the full blink-8M (static-embed). Same tokenizer and pooling code as static-embed.
import lock from '../../models.lock.json';
import { makeEngine } from '../static-embed';

export const BLINK_LITE = lock['blink-8M-lite'];
export const staticEmbedLite = makeEngine('static-embed-lite', BLINK_LITE, 'MIT (blink-8M-lite, pruned from blink-8M here; tokenizer and pooling written here)');
