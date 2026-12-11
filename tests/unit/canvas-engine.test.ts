import { describe, expect, it } from 'vitest';
import { fitSize } from '@/engines/canvas';

describe('canvas engine sizing', () => {
  it.each([
    [[400, 300], {}, [400, 300]],
    [[400, 300], { width: 200 }, [200, 150]],
    [[400, 300], { height: 150 }, [200, 150]],
    [[400, 300], { width: 10, height: 20 }, [10, 20]],
    [[4000, 3000], { maxSide: 2000 }, [2000, 1500]],
    [[400, 300], { maxSide: 2000 }, [400, 300]],
  ] as const)('%j with %j', (src, o, want) => expect(fitSize(src[0], src[1], o)).toEqual(want));
});
