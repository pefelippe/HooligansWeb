import { DEFAULT_COMBAT_DATA } from '@torcidas/shared';
import { describe, expect, it } from 'vitest';
import { weaponGeometry } from './weaponModels';

describe('modelos das armas', () => {
  it('toda arma, arremessável e o curativo têm modelo do tamanho de uma mão a um taco', () => {
    for (const id of [...Object.keys(DEFAULT_COMBAT_DATA.weapons), 'bomba', 'gas', 'curativo']) {
      if (id === 'punhos') {
        expect(weaponGeometry(id)).toBeNull();
        continue;
      }
      const g = weaponGeometry(id)!;
      expect(g, id).not.toBeNull();
      g.computeBoundingBox();
      const b = g.boundingBox!;
      const size = Math.max(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z);
      expect(size, id).toBeGreaterThan(0.06);
      expect(size, id).toBeLessThan(1);
      expect(g.attributes.position!.array.some(Number.isNaN), id).toBe(false);
    }
  });
});
