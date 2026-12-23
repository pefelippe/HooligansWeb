import { createMatch, MORRO, ticksLeft, toMatchInfo } from '@torcidas/shared';
import { describe, expect, it } from 'vitest';
import { objetivo } from './objetivo';

describe('objetivo do Rei do Morro', () => {
  const m = createMatch('t', 7, MORRO.durationTicks, 'morro', 'morro', null, [0, 1]);
  const ver = (team: 0 | 1) => objetivo(toMatchInfo(m, ticksLeft(m)), team, m.map.controlPoints);

  it('na rua: dominar, segurar e quantas faltam', () => {
    expect(ver(0)).toMatchObject({ titulo: expect.stringMatching(/^Domine: /), nota: expect.stringContaining('Faltam 3') });
    m.points[m.morro!.active]!.owner = 0;
    m.morro!.conquistas[0] = 2;
    expect(ver(0)).toMatchObject({ titulo: expect.stringMatching(/^Segure: /), nota: expect.stringContaining('Falta 1') });
    expect(ver(1)!.titulo).toMatch(/^Domine: /);
  });

  it('na invasão, cada torcida vê o seu lado', () => {
    m.morro!.active = m.map.controlPoints.findIndex((c) => c.sede === 1);
    expect(ver(0)!.titulo).toBe('Invada a base rival!');
    expect(ver(1)!.titulo).toBe('Defenda a base!');
    m.sim.tick = MORRO.durationTicks;
    expect(ver(0)!.nota).toMatch(/^Última invasão/);
  });

  it('fora do morro não aparece', () => {
    const b = createMatch('t', 7, null, 'briga');
    expect(objetivo(toMatchInfo(b, null), 0, b.map.controlPoints)).toBeNull();
  });
});
