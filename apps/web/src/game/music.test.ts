import { createMatch, MORRO, TORCIDAS_ATIVAS } from '@torcidas/shared';
import { describe, expect, it } from 'vitest';
import { CANTOS, cantoDe, cenaDaPartida } from './music';

describe('trilha da partida', () => {
  const { map } = createMatch('t', 1, MORRO.durationTicks, 'morro', 'morro', null, [0, 1]);

  it('a cena segue as dominações e a invasão, vista de cada lado', () => {
    expect(cenaDaPartida({ conquistas: { 0: 1, 1: 0 } }, 0, undefined)).toBe('base');
    expect(cenaDaPartida({ conquistas: { 0: 0, 1: 2 } }, 0, undefined)).toBe('vespera');
    expect(cenaDaPartida({ conquistas: { 0: 3, 1: 2 } }, 0, 1)).toBe('ataque');
    expect(cenaDaPartida({ conquistas: { 0: 3, 1: 2 } }, 1, 1)).toBe('defesa');
  });

  it('canta a dona da base mais perto, ninguém no meio do campo, e a sua torcida na invasão', () => {
    for (const sd of map.sedes) expect(cantoDe(map.sedes, sd.spawn, 0, 'base')).toMatchObject({ time: sd.team, vol: expect.closeTo(0.67, 1) });
    expect(cantoDe(map.sedes, { x: 0, z: 0 }, 0, 'vespera').vol).toBe(0);
    expect(cantoDe(map.sedes, { x: 0, z: 0 }, 1, 'defesa')).toEqual({ time: 1, vol: 1 });
  });

  it('toda torcida em jogo tem canto, sem uma sílaba em cima da outra', () => {
    for (const { team } of TORCIDAS_ATIVAS) {
      const s = Object.entries(CANTOS[team]!).map(([i, [, n]]) => [+i, +i + n]);
      expect(s.length).toBeGreaterThan(5);
      s.forEach(([, fim], k) => expect(fim).toBeLessThanOrEqual(s[k + 1]?.[0] ?? 64));
    }
  });
});
