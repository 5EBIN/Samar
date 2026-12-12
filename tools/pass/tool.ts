// Password generator: the browser's cryptographic random generator, with rejection sampling so every
// character or word is equally likely. Nothing is stored or sent; a password is made only in the browser.
import { z } from 'zod';
import { ToolError, type ToolDef, type ToolResult } from '../types';

/** Look-alike characters (0/O, 1/l/I) are left out, as in the demo. */
export const SETS = { up: 'ABCDEFGHJKLMNPQRSTUVWXYZ', lo: 'abcdefghijkmnopqrstuvwxyz', nu: '23456789', sy: '!@#$%^&*-_=+' } as const;
export type SetId = keyof typeof SETS;
/** The demo's 40 words first, then more short, plain words: 8 bits a word instead of 5.3. */
export const WORDS = `
  orbit maple tiger cobalt harbor lemon piano velvet comet falcon garden pixel river saffron atlas canyon ember
  glacier honey island jasmine kettle lantern meadow nectar olive pepper quartz rocket summit tundra umber violet
  willow zephyr anchor bamboo cedar dune acorn agate alpine amber apple apricot arrow aspen autumn badge bagel banjo
  barley basil beacon berry birch biscuit blossom bobcat bonfire border breeze brick bridge brook bucket buffalo
  bugle butter cabin cactus camel candle canoe canvas carbon carrot castle cello chalk cherry chess chimney cinder
  citrus clover cocoa coconut compass copper coral cotton cougar crane crater cricket crystal cupcake daisy delta
  denim desert dolphin donkey dragon drum eagle echo elbow elm emerald engine fable feather fern fiddle field fig
  fjord flannel flint forest fossil fountain fox frost galaxy garnet gazelle gecko geyser ginger giraffe globe goose
  granite grape gravel guitar gull hammock hazel heron hickory hill holly horizon husky igloo indigo iris ivory
  jacket jaguar jelly jigsaw juniper kayak kiwi koala ladder lagoon lake lark lava leaf lilac lily linen lion lobster
  lotus lynx magnet mango marble meteor mint mirror mitten monsoon moose mosaic moss mountain muffin nickel noodle
  nutmeg oak oasis ocean onyx opal orange orchid otter owl paddle palm panda papaya parrot peach peanut pebble
  pelican penguin pigeon pine planet plum pony poppy prairie puffin pumpkin quail quill rabbit radish rain raven reef
  ribbon robin ruby saddle sage salmon sandal satin scarf seashell shadow sierra silver sky sled snow sparrow spruce
  squash star stone storm sugar sunset swan teapot thistle thunder timber toast topaz tulip turtle valley vanilla
  walnut walrus whale wheat wind wolf yarrow yogurt zebra zinc
`.trim().split(/\s+/);
export const MIN_LEN = 8, MAX_LEN = 64, MIN_WORDS = 3, MAX_WORDS = 12;

type Rand = (a: Uint32Array<ArrayBuffer>) => Uint32Array<ArrayBuffer>;
const cryptoRand: Rand = a => crypto.getRandomValues(a);
/** A uniform integer in [0, n), rejecting the top of the range so no value is favoured. */
export function rnd(n: number, rand: Rand = cryptoRand): number {
  if (!(n >= 1 && n <= 2 ** 32)) throw new ToolError('Bad range');
  const a = new Uint32Array(1), lim = Math.floor(4294967296 / n) * n;
  do rand(a); while (a[0]! >= lim);
  return a[0]! % n;
}

/** Bits of entropy for n characters that must use every chosen set at least once (inclusion-exclusion). */
export function charsEntropy(n: number, sets: SetId[]): number {
  const sizes = sets.map(s => SETS[s].length), pool = sizes.reduce((a, b) => a + b, 0);
  let frac = 0;
  for (let m = 0; m < 1 << sizes.length; m++) {
    let out = 0, k = 0;
    sizes.forEach((sz, i) => { if (m & (1 << i)) { out += sz; k++; } });
    frac += (k % 2 ? -1 : 1) * ((pool - out) / pool) ** n;
  }
  return n * Math.log2(pool) + Math.log2(frac);
}
export const wordsEntropy = (n: number) => n * Math.log2(WORDS.length) + Math.log2(100);
export const strengthWord = (bits: number) => bits >= 100 ? 'Excellent' : bits >= 72 ? 'Strong' : bits >= 50 ? 'Fair' : 'Weak';

export type Made = { password: string; bits: number };
/** n characters from the chosen sets, with at least one from each (redrawn until it has). */
export function makeChars(n: number, sets: SetId[], rand: Rand = cryptoRand): Made {
  if (!(Number.isInteger(n) && n >= MIN_LEN && n <= MAX_LEN)) throw new ToolError(`Length must be ${MIN_LEN} to ${MAX_LEN}.`);
  const use: SetId[] = sets.length ? [...new Set(sets)] : ['lo'];
  const pool = use.map(s => SETS[s]).join('');
  for (;;) {
    const p = Array.from({ length: n }, () => pool[rnd(pool.length, rand)]!).join('');
    if (use.every(s => [...SETS[s]].some(c => p.includes(c)))) return { password: p, bits: charsEntropy(n, use) };
  }
}
/** n words joined by hyphens, then a number from 0 to 99, as in the demo. */
export function makeWords(n: number, rand: Rand = cryptoRand): Made {
  if (!(Number.isInteger(n) && n >= MIN_WORDS && n <= MAX_WORDS)) throw new ToolError(`Use ${MIN_WORDS} to ${MAX_WORDS} words.`);
  return { password: Array.from({ length: n }, () => WORDS[rnd(WORDS.length, rand)]).join('-') + '-' + rnd(100, rand), bits: wordsEntropy(n) };
}

const Options = z.object({
  mode: z.enum(['chars', 'words']).default('chars'),
  length: z.number().int().min(MIN_LEN).max(MAX_LEN).default(20),
  sets: z.array(z.enum(['up', 'lo', 'nu', 'sy'])).default(['up', 'lo', 'nu', 'sy']),
  words: z.number().int().min(MIN_WORDS).max(MAX_WORDS).default(6),
}).strict();
type Options = z.input<typeof Options>;

export const pass: ToolDef<Options> = {
  id: 'pass',
  engines: [],
  accepts: [],
  limits: { maxBytes: 1, maxFiles: 1 },
  optionsSchema: Options as z.ZodType<Options>,
  async pipeline(_ctx, files, opts): Promise<ToolResult> {
    if (files.length) throw new ToolError('This tool takes no files.');
    const o = Options.parse(opts);
    const m = o.mode === 'chars' ? makeChars(o.length, o.sets) : makeWords(o.words);
    return { files: [{ name: 'password.txt', type: 'text/plain', bytes: new TextEncoder().encode(m.password) }], message: `${Math.round(m.bits)} bits: ${strengthWord(m.bits)}.`, stats: { bits: Math.round(m.bits), length: m.password.length } };
  },
};
