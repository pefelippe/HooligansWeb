import { describe, expect, it } from 'vitest';
import { addPlayer, Buttons, createMatch, matchDev, type PlayerInput, Predictor, simSedes, mapCollision, stepMatch } from '../src';

const inp = (buttons = 0, moveX = 0, moveZ = 0): PlayerInput => ({ moveX, moveZ, aim: 0, buttons });

describe('modo dev', () => {
  it('voa: sobe, atravessa parede, não leva gravidade; desligado, pousa sem dano', () => {
    const m = createMatch('t', 42, null, 'briga', 'cidade');
    const f = addPlayer(m, { id: 'p', nick: 'p', team: 0, bot: false });
    f.pos = { x: 0, z: 0 };
    matchDev(m, 'p', 'voar');
    for (let i = 0; i < 60; i++) stepMatch(m, { p: inp(Buttons.JUMP) });
    const y = f.y;
    expect(y).toBeGreaterThan(8);
    for (let i = 0; i < 60; i++) stepMatch(m, { p: inp(Buttons.RUN, 1, 0) });
    expect(f.y).toBeCloseTo(y, 5);
    expect(f.pos.x).toBeCloseTo(45, 0);
    const hp = f.hp;
    matchDev(m, 'p', 'voar');
    for (let i = 0; i < 30; i++) stepMatch(m, { p: inp() });
    expect(f.hp).toBe(hp);
    expect(f.y).toBe(f.ground);
  });

  it('a predição do cliente voa igual ao servidor', () => {
    const m = createMatch('t', 42, null, 'briga', 'cidade');
    const f = addPlayer(m, { id: 'p', nick: 'p', team: 0, bot: false });
    matchDev(m, 'p', 'voar');
    const pred = new Predictor('p', { sedes: simSedes(m.map), arenaHalfSize: 350, collision: mapCollision(m.map) });
    pred.reconcile(m.sim.tick, 0, JSON.parse(JSON.stringify(f)), []);
    for (let i = 1; i <= 40; i++) {
      pred.applyLocal(i, inp(Buttons.JUMP, 0.6, 0.8));
      stepMatch(m, { p: inp(Buttons.JUMP, 0.6, 0.8) });
    }
    expect(pred.self!.y).toBeCloseTo(f.y, 5);
    expect(pred.self!.pos.x).toBeCloseTo(f.pos.x, 5);
  });

  it('veículo aparece na frente e troca o anterior', () => {
    const m = createMatch('t', 42, null, 'briga', 'cidade');
    addPlayer(m, { id: 'p', nick: 'p', team: 0, bot: false });
    matchDev(m, 'p', 'veiculo', 'tanque');
    matchDev(m, 'p', 'veiculo', 'helicoptero');
    expect(m.cars.filter((c) => c.owner === 'p').map((c) => c.kind)).toEqual(['helicoptero']);
  });
});
