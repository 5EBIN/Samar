// The prompt templates (prompts/*.json), in the demo's order. Each is checked against the schema and the HANDOFF §7 rules on import;
// build-content.mjs checks the same at build, and a unit test checks this list matches the folder.
import { promptProblems, PromptSchema, type Prompt } from './content/schema';
import p_code_review from '@/prompts/code-review.json';
import p_commit from '@/prompts/commit.json';
import p_sql from '@/prompts/sql.json';
import p_cold_email from '@/prompts/cold-email.json';
import p_follow_up from '@/prompts/follow-up.json';
import p_tutor from '@/prompts/tutor.json';
import p_flashcards from '@/prompts/flashcards.json';
import p_essay from '@/prompts/essay.json';
import p_resume from '@/prompts/resume.json';
import p_interview from '@/prompts/interview.json';
import p_meeting from '@/prompts/meeting.json';
import p_summary from '@/prompts/summary.json';
import p_loop_code from '@/prompts/loop-code.json';
import p_loop_research from '@/prompts/loop-research.json';
import p_loop_write from '@/prompts/loop-write.json';

export type { Prompt };
export const PROMPTS: readonly Prompt[] = [p_code_review, p_commit, p_sql, p_cold_email, p_follow_up, p_tutor, p_flashcards, p_essay, p_resume, p_interview, p_meeting, p_summary, p_loop_code, p_loop_research, p_loop_write].map(raw => {
  const p = PromptSchema.parse(raw), bad = promptProblems(p);
  if (bad.length) throw new Error(`Prompt ${p.id}: ${bad.join('; ')}`);
  return p;
});
