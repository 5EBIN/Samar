// Types for vader.cjs (the MIT VADER port, golden-tested against Python vaderSentiment).
declare function VADER(lexicon: Record<string, number>): { score(text: string): { compound: number; why: [string, number][] } };
export = VADER;
