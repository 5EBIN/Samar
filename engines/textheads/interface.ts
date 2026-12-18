// The TextHeads interface (Sebin's 12-16 plan, part 5). Everything that reads text for the Website maker and the answer
// box goes through it, so a later int8 ONNX encoder (about 5–15 MB, run in the onnxruntime-web we already ship) can
// replace the part 1 heads without any caller changing. Models read text only: nothing here sees or scores a layout.
import { predictText, type TextHead } from './heads';

/** One task's verdict. `label` is 'unsure' when p is under the head's threshold (callers then ask or use their default). */
export type TaskOut = { label: string; p: number };
export type Passage = { text: string; src?: string; loc?: string };

export interface TextHeads {
  /** Every task this implementation knows, or only `tasks` when given. */
  classify(text: string, tasks?: readonly string[]): Promise<Record<string, TaskOut>>;
  /** A span copied from one passage, or null when the passages do not answer the question. Never written text. */
  answer(q: string, passages: readonly Passage[]): Promise<{ span: string | null; p: number }>;
}

export const UNSURE = 'unsure';
export type Embed = (texts: string[]) => Promise<Float32Array[]> | Float32Array[];
export type Answerer = (q: string, passages: readonly Passage[], embed: Embed) => Promise<{ span: string | null; p: number }>;

/** The part 1 implementation: blink mean vector + hashed n-grams, one logistic head per task, temperature-scaled. */
export function hashedHeads(heads: Readonly<Record<string, TextHead>>, embed: Embed, answerer?: Answerer): TextHeads {
  return {
    async classify(text, tasks) {
      const [vec] = await embed([text]);
      const out: Record<string, TaskOut> = {};
      for (const [task, h] of Object.entries(heads)) {
        if (tasks && !tasks.includes(task)) continue;
        const r = predictText(h, text, vec!);
        out[task] = r.p >= h.sure ? { label: r.label, p: r.p } : { label: UNSURE, p: r.p };
      }
      return out;
    },
    async answer(q, passages) { return answerer ? answerer(q, passages, embed) : { span: null, p: 0 }; },
  };
}
