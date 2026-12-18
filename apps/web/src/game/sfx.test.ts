import { describe, expect, it } from 'vitest';
import { shotSamples } from './sfx';

const rms = (s: Float32Array, rate: number, a: number, b: number) => Math.sqrt(s.slice(a * rate, b * rate).reduce((x, y) => x + y * y, 0) / ((b - a) * rate));

describe('estampido', () => {
  it('bate na hora, não estoura o volume e morre no fim; o do revólver demora mais a sumir', () => {
    const rate = 24000;
    const [p, r] = [shotSamples(rate, false), shotSamples(rate, true)];
    for (const s of [p, r]) {
      expect(Math.max(...s.map(Math.abs))).toBeLessThanOrEqual(1);
      expect(rms(s, rate, 0, 0.02)).toBeGreaterThan(0.3);
      expect(rms(s, rate, 1.2, 1.3)).toBeLessThan(0.02);
    }
    expect(rms(r, rate, 0.08, 0.2)).toBeGreaterThan(rms(p, rate, 0.08, 0.2));
  });
});
