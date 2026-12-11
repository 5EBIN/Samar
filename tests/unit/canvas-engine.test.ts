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

describe('canvas engine crop', () => {
  it('clamps the source rectangle to the image and refuses one outside it', async () => {
    const { clampCrop } = await import('@/engines/canvas');
    expect(clampCrop(400, 300)).toEqual([0, 0, 400, 300]);
    expect(clampCrop(400, 300, [50, 0, 300, 300])).toEqual([50, 0, 300, 300]);
    expect(clampCrop(400, 300, [350, -10, 100, 500])).toEqual([350, 0, 50, 300]);
    expect(() => clampCrop(400, 300, [500, 0, 10, 10])).toThrow('outside the image');
    expect(() => clampCrop(400, 300, [0, 0, 0.5, 10])).toThrow('outside the image');
  });
});
