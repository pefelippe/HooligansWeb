import { describe, expect, it } from 'vitest';
import { aimDistance, shotLength } from './throwFx';

describe('aimDistance (a câmera fica no ombro: o tiro converge em quem está na mira)', () => {
  // Olhando +Z com a câmera no ombro direito (−x): o alvo na linha da câmera está em x = −0,7.
  const alvo = (x: number, z: number) => aimDistance({ x: 0, z: 0 }, 0, 0.7, [{ x, z }], 50, 25);
  it('usa a distância do rival na mira; sem ninguém na linha ou fora do alcance, a padrão', () => {
    expect(alvo(-0.7, 40)).toBeCloseTo(40);
    expect(alvo(5, 40)).toBe(25);
    expect(alvo(-0.7, 80)).toBe(25);
  });
});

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
