import { describe, expect, it } from 'vitest';
import { shotLength } from './throwFx';

// Atirador na origem olhando +Z (yaw 0).
describe('shotLength (traço do tiro para no primeiro alvo)', () => {
  it('sem ninguém na linha, vai até o alcance (já cortado na parede)', () => {
    expect(shotLength({ x: 0, z: 0 }, 0, 12, [{ x: 3, z: 5 }], 0.8)).toBe(12);
  });
  it('para no inimigo mais perto da linha', () => {
    expect(shotLength({ x: 0, z: 0 }, 0, 20, [{ x: 0.3, z: 9 }, { x: -0.2, z: 4 }], 0.8)).toBeCloseTo(4);
  });
  it('ignora quem está atrás do atirador', () => {
    expect(shotLength({ x: 0, z: 0 }, 0, 20, [{ x: 0, z: -3 }], 0.8)).toBe(20);
  });
});
