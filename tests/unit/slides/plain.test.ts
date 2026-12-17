import { describe, expect, it } from 'vitest';
import { parseOutline, typedSlides } from '@/tools/slides/outline';
import { keyphrase, plainToMarkdown, sentences } from '@/tools/slides/plain';

// A made-up typed report in the usual shape: centred ALL-CAPS title, rules, numbered and ALL-CAPS headings,
// wrapped paragraphs, lists, "Label:  value" rows, steps, a dashed table, "name  number" rows and references.
const REPORT = `
                 A RAIN SENSOR FOR SMALL FARMS
                     FIELD TRIAL REPORT

        Pilot project   |   Water team
        Authors: A. Writer, B. Writer

----------------------------------------------------------------------

SUMMARY

    Small farms often water on a fixed timer. Because rain is uneven,
    a timer wastes water on wet days. We call this timer waste.

1.  INTRODUCTION

    1.1  Background

         Farm plots differ in soil and slope. Each plot needs its own
         schedule.

         Water use varies because of:
              - soil type
              - slope
              - crop

    1.2  Scope

         * Input: a rain reading, a soil reading
         * Output: a watering plan (ON / OFF)

                                                               Page 1

----------------------------------------------------------------------

2.  SETUP

    Farms:              12
    Sensors per farm:   3
    Reading interval:   10 minutes, all day
    Radio:              LoRa, 868 MHz band,
                        one gateway per village

3.  HOW IT WORKS

    The controller has three stages:

        Step 1 - SENSE
            Read rain and soil every ten minutes.

        Step 2 - DECIDE
            Skip watering when the soil is wet.

        Step 3 - REPORT
            Send a daily summary.

4.  RESULTS

    4.1  Water used per week

         Farm type        Timer     Sensor     Saved
         --------------   -------   --------   ------
         Vegetables       120       84         36
         Orchard          200       150        50
         Grain            90        70         20

         Savings were similar on every farm type, so the sensor is the cause.

    4.2  Days skipped

         Vegetables       11
         Orchard          9
         Grain            7

    LIMITATIONS
        1. Only one season was measured. A second season starts in spring.
        2. Sensors were new.

[1] Doe et al., "Rain and soil," Soil Journal, 2020.
`;

describe('slide maker reads a typed plain-text report', () => {
  const md = plainToMarkdown(REPORT);
  const deck = parseOutline(REPORT, 'text');
  const typed = typedSlides(deck);
  const slide = (t: string) => deck.slides.find(s => s.title === t)!;

  it('takes the title from the ALL-CAPS lines and the subtitle from the lines under it', () => {
    expect(deck.title).toBe('A rain sensor for small farms field trial report');
    expect(deck.subtitle).toBe('Pilot project | Water team · Authors: A. Writer, B. Writer');
  });

  it('makes a slide per heading, a section for a heading with only headings under it, and drops rules and page numbers', () => {
    expect(typed.map(s => `${s.type}:${s.title}`)).toEqual([
      'title:A rain sensor for small farms field trial report', 'text:Summary', 'section:Introduction', 'list:Background', 'list:Scope',
      'list:Setup', 'steps:How it works', 'section:Results', 'chart:Water used per week', 'chart:Days skipped', 'steps:Limitations', 'list:References',
    ]);
    expect(md).not.toMatch(/Page 1|-{10}/);
  });

  it('keeps slide text light: first sentence on the slide, the rest and table commentary in the notes', () => {
    expect(slide('Summary').blocks).toEqual([{ kind: 'p', text: 'Small farms often water on a fixed timer.' }]);
    expect(slide('Summary').notes).toEqual(['Because rain is uneven, a timer wastes water on wet days. We call this timer waste.']);
    expect(slide('Water used per week').notes).toEqual(['Savings were similar on every farm type, so the sensor is the cause.']);
    expect(slide('Limitations').notes).toEqual(['A second season starts in spring.']);
  });

  it('reads "Label:  value" rows with wrapped values, steps with their detail, and dashed tables by column', () => {
    expect(slide('Setup').blocks[0]).toEqual({ kind: 'ul', items: ['Farms: 12', 'Sensors per farm: 3', 'Reading interval: 10 minutes, all day', 'Radio: LoRa, 868 MHz band, one gateway per village'] });
    expect(slide('How it works').blocks.find(b => b.kind === 'ol')).toEqual({ kind: 'ol', items: ['Sense', 'Decide', 'Report'] });
    expect(slide('How it works').notes).toContain('Sense: Read rain and soil every ten minutes.');
    expect(slide('Water used per week').blocks[0]).toEqual({ kind: 'table', rows: [['Farm type', 'Timer', 'Sensor', 'Saved'], ['Vegetables', '120', '84', '36'], ['Orchard', '200', '150', '50'], ['Grain', '90', '70', '20']] });
  });

  it('gives ALL-CAPS headings the casing their words have elsewhere (LoRa, ON / OFF stay as written)', () => {
    expect(plainToMarkdown('NOTES ON LORA RADIOS\n\nWe used LoRa radios. LoRa is long range.')).toMatch(/^# Notes on LoRa radios/);
  });

  it('still reads the simple "title line, then body" plain outline', () => {
    const plain = parseOutline('My deck\nA subtitle\n\nFirst slide\nhello\n\nSecond\n- a\n- b', 'text');
    expect([plain.title, plain.subtitle, plain.slides.map(x => x.title)]).toEqual(['My deck', 'A subtitle', ['First slide', 'Second']]);
  });

  it('names a paragraph with no heading by its strongest word run', () => {
    const d = parseOutline('Garden plan\n\nTomatoes need sun. Stake tomatoes early.\n\nCompost feeds the soil. Turn the compost often.', 'text');
    expect(d.slides.map(s => s.title)).toEqual(['Tomatoes', 'Compost']);
    expect(keyphrase('', new Map())).toBe('Notes');
  });

  it('does not end a sentence at an initial or an abbreviation', () => {
    expect(sentences('Dr. K Rao led it, e.g. on farms. It worked.')).toEqual(['Dr. K Rao led it, e.g. on farms.', 'It worked.']);
  });
});
