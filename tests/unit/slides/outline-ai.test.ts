import { describe, expect, it } from 'vitest';
import { parseMarkdown, typedSlides } from '@/tools/slides/outline';

/** The shape an AI chat gives back for the "Write it with AI" prompt (incl. common slips: fences, bold, indents). */
const AI = [
  '```markdown',
  '# Clean water for every school',
  'What one district learned in a year',
  '',
  '## The problem',
  'Taps ran dry twice a week.',
  'Children carried water from home.',
  '> Open with the photo from the field visit.',
  '',
  '---',
  '## 95.7%',
  'of days with **running water** now',
  '> Up from 61% last year.',
  '',
  '  ## How we did it',
  '1. Fix the pumps',
  '2. Train two caretakers',
  '   > Keep it to one minute.',
  '',
  '## Where the money went',
  'chart: bar',
  '| Item | Cost |',
  '| --- | --- |',
  '| Pumps | 40 |',
  '| Training | 10 |',
  '',
  '## The new tank',
  'image: the new tank beside the school gate',
  '> Point at the overflow pipe.',
  '',
  '## "Water is the first lesson."',
  '— Head teacher',
  '```',
].join('\n');

describe('slide maker reads an AI-written outline', () => {
  const deck = parseMarkdown(AI);
  const typed = typedSlides(deck);

  it('drops code fences and keeps the title and subtitle', () => {
    expect(deck.title).toBe('Clean water for every school');
    expect(deck.subtitle).toBe('What one district learned in a year');
  });

  it('gives every ## heading a slide with the right type, and --- before a filled slide does not turn it into a section', () => {
    expect(typed.map(s => s.type)).toEqual(['title', 'text', 'number', 'steps', 'chart', 'image', 'quote']);
  });

  it('keeps each short line as its own line and strips bold markers', () => {
    expect(deck.slides[0]!.blocks).toEqual([{ kind: 'p', text: 'Taps ran dry twice a week.' }, { kind: 'p', text: 'Children carried water from home.' }]);
    expect(JSON.stringify(deck.slides[1]!.blocks)).not.toContain('**');
  });

  it('reads > notes, even indented, and the image: description', () => {
    expect(deck.slides.map(s => s.notes.length)).toEqual([1, 1, 1, 0, 1, 0]);
    expect(deck.slides[4]!.imageNote).toBe('the new tank beside the school gate');
  });

  it('still makes a section slide from --- followed by a heading with nothing under it', () => {
    const d = parseMarkdown('# T\n\n---\n## Part two\n\n## Next\nSome text');
    expect(typedSlides(d).map(s => s.type)).toEqual(['title', 'section', 'text']);
  });
});
