import { describe, expect, it } from 'vitest';
import { ScreenMarkers } from './markers';

const pt = (id: string, owner: 0 | 1 | null, capTeam: 0 | 1 | null, progress: number, contested = false) => ({ id, owner, capTeam, progress, contested });

describe('marcadores de dominação', () => {
  it('marca o local que o time está dominando e os seus sob ataque; ignora o resto', () => {
    const match = {
      capturing: ['b', null, null, null] as ['b', null, null, null],
      points: [
        pt('a', 0, 0, 1), // seu, tranquilo
        pt('b', null, 0, 0.4), // seu time dominando
        pt('c', 0, 1, 0.3), // seu, rival neutralizando
        pt('d', 0, 0, 1, true), // seu, em disputa
        pt('e', 1, 1, 1), // do rival, parado
      ],
    };
    expect(ScreenMarkers.pick(match, 0)).toEqual([
      { id: 'b', kind: 'capturing' },
      { id: 'c', kind: 'attack' },
      { id: 'd', kind: 'attack' },
    ]);
  });
});
