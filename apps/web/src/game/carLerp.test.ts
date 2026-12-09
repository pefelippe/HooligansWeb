import { describe, expect, it } from 'vitest';
import { lerpCars } from './net';

const car = (x: number, yaw: number, extra: Partial<{ dead: boolean; seats: (string | null)[] }> = {}) => ({ id: 'c', x, z: 0, yaw, speed: 10, hp: 200, color: '#fff', seats: extra.seats ?? [null], dead: extra.dead ?? false });

describe('lerpCars (carro no mesmo instante dos lutadores)', () => {
  it('interpola posição e yaw entre os snapshots', () => {
    const [c] = lerpCars([car(0, 3)], [car(2, -3)], 0.5)!;
    expect(c!.x).toBeCloseTo(1);
    // yaw pelo caminho curto (3 → -3 passa por π, não por 0)
    expect(Math.abs(Math.abs(c!.yaw) - Math.PI)).toBeLessThan(0.3);
  });
  it('assentos e vida vêm do snapshot mais novo', () => {
    const [c] = lerpCars([car(0, 0)], [car(1, 0, { seats: ['d'] })], 0.2)!;
    expect(c!.seats).toEqual(['d']);
  });
  it('salto grande (respawn na vaga) ou destruído não interpola', () => {
    expect(lerpCars([car(0, 0)], [car(50, 0)], 0.5)![0]!.x).toBe(50);
    expect(lerpCars([car(0, 0)], [car(1, 0, { dead: true })], 0.5)![0]!.x).toBe(1);
  });
});
