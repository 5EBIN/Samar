// The combined rule (Sebin, round 13, answer 3): Unsure only when VADER and the review head pick opposite sides, or
// both are weak. Sides are 0 Positive, 1 Negative, 2 no side (weak, or the head's own Unsure class).
export const pick = (vader: number, head: number): number => (vader === 2 ? head : head === 2 || head === vader ? vader : 2);
