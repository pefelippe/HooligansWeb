import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_CONSTANTS, findTraverse, generateMap, groundHeight, resolveCircleCollision, segmentBoxHit, setBoxGridThreshold } from '../src';
import { nextRandom } from '../src/rng';

// A grade espacial tem que dar exatamente o resultado da busca linear (cliente e servidor batem).
describe('grade espacial das caixas', () => {
  afterEach(() => setBoxGridThreshold(48));

  it('colisão, chão, linha de visão e travessia iguais à busca linear', () => {
    for (const size of ['pequeno', 'medio', 'grande'] as const) {
      const map = generateMap(7, size);
      const rng = { seed: 99 };
      const r = () => nextRandom(rng);
      for (let n = 0; n < 2000; n++) {
        const p = { x: (r() * 2 - 1) * map.halfW, z: (r() * 2 - 1) * map.halfD };
        const y = r() < 0.2 ? 1.5 : 0;
        const ang = r() * Math.PI * 2;
        const dir = { x: Math.cos(ang), z: Math.sin(ang) };
        const b = { x: p.x + dir.x * r() * 30, y: 1.2, z: p.z + dir.z * r() * 30 };
        const run = () => {
          const q = { ...p };
          const pushed = resolveCircleCollision(q, 0.4, map, y);
          return {
            q,
            pushed,
            ground: groundHeight(map.boxes, p, y),
            hit: segmentBoxHit(map.boxes, { x: p.x, y: 1.2, z: p.z }, b),
            trav: findTraverse(map, p, y, dir, 0.4, r() < 0.5, DEFAULT_CONSTANTS.traverse),
          };
        };
        const seed = rng.seed;
        setBoxGridThreshold(Infinity);
        const linear = run();
        rng.seed = seed;
        setBoxGridThreshold(0);
        const grid = run();
        expect(grid).toEqual(linear);
      }
    }
  });
});
