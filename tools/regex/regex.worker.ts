// One worker per run, so a pattern that backtracks for ever can be stopped by terminating it.
import { findMatches } from './match';
self.onmessage = (e: MessageEvent<{ p: string; f: string; t: string }>) => { const { p, f, t } = e.data; postMessage(findMatches(p, f, t)); };
