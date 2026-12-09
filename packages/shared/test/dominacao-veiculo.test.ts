import { describe, expect, it } from 'vitest';
import { addPlayer, Buttons, createMatch, NEUTRAL_INPUT, stepMatch } from '../src';

describe('dominação e veículo', () => {
  it('parado de veículo em cima da dominação não enche a barra', () => {
    for (const kind of ['carro', 'helicoptero', 'van'] as const) {
      const m = createMatch('t', 42, null, 'briga', 'cidade');
      const f = addPlayer(m, { id: 'p', nick: 'p', team: 0, bot: false });
      const car = m.cars.find((c) => c.kind === kind && (c.team === 0 || c.team === undefined))!;
      f.pos = { ...car.pos };
      for (let i = 0; i < 400 && !f.vehicle; i++) stepMatch(m, { p: { ...NEUTRAL_INPUT, buttons: i % 2 ? Buttons.CAR : 0 } });
      expect(f.vehicle, kind).toBe(car.id);
      car.pos = { ...m.map.controlPoints[0]!.label };
      car.speed = 0;
      for (let i = 0; i < 600; i++) stepMatch(m, { p: NEUTRAL_INPUT });
      expect(m.points[0]!.progress, kind).toBe(0);
    }
  });
});
