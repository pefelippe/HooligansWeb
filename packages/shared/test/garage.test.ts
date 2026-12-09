import { describe, expect, it } from 'vitest';
import { addPlayer, Buttons, createMatch, GARAGE, matchGarage, type PlayerInput, stepMatch } from '../src';

const idle = (buttons = 0): PlayerInput => ({ moveX: 0, moveZ: 0, aim: 0, buttons });

/** Cidade com um jogador de cada torcida 0 parado na garagem da sede. */
function garage(n = 1) {
  const m = createMatch('t', 42, 60 * 600, 'briga', 'cidade');
  const g = m.map.sedes.find((sd) => sd.team === 0)!.garage!;
  const players = Array.from({ length: n }, (_, i) => {
    const f = addPlayer(m, { id: `p${i}`, nick: `p${i}`, team: 0, bot: false });
    f.pos = { x: g.x + g.hw - 0.5, z: g.z - g.hd + 0.5 + (i % 10) * 0.4 };
    return f;
  });
  return { m, g, players };
}

describe('garagem da sede', () => {
  it('tira uma moto no pátio, virada para a rua e com a cor da torcida', () => {
    const { m, g } = garage();
    const r = matchGarage(m, 'p0', 'moto');
    expect(r.ok).toBe(true);
    const car = m.cars.find((c) => c.owner === 'p0')!;
    expect(car.kind).toBe('moto');
    expect(car.yaw).toBe(g.yaw);
    expect(car.team).toBe(0);
  });

  it('fora da garagem não tira', () => {
    const { m, players } = garage();
    players[0]!.pos = { x: 0, z: 0 };
    expect(matchGarage(m, 'p0', 'carro')).toEqual({ ok: false, reason: 'fora_da_garagem' });
  });

  it('espera entre um veículo e outro; o novo troca o antigo', () => {
    const { m } = garage();
    expect(matchGarage(m, 'p0', 'moto').ok).toBe(true);
    expect(matchGarage(m, 'p0', 'carro')).toEqual({ ok: false, reason: 'espera' });
    m.sim.tick += GARAGE.cooldownTicks;
    expect(matchGarage(m, 'p0', 'carro').ok).toBe(true);
    expect(m.cars.filter((c) => c.owner === 'p0').map((c) => c.kind)).toEqual(['carro']);
  });

  it('teto por torcida', () => {
    const { m } = garage(GARAGE.perTeam + 1);
    // Sem vaga no pátio para todos de uma vez: cada um tira e o veículo sai do pátio.
    for (let i = 0; i < GARAGE.perTeam; i++) {
      expect(matchGarage(m, `p${i}`, 'moto').ok).toBe(true);
      m.cars.at(-1)!.pos.x += 50 + i * 5;
    }
    expect(matchGarage(m, `p${GARAGE.perTeam}`, 'moto')).toEqual({ ok: false, reason: 'limite_torcida' });
  });

  it('quebrou: vira sucata parada no lugar, não dá para entrar, e some quando o dono tira outro', () => {
    const { m, players } = garage();
    matchGarage(m, 'p0', 'moto');
    const moto = m.cars.find((c) => c.owner === 'p0')!;
    moto.hp = 0;
    stepMatch(m, { p0: idle() });
    const wreck = m.cars.find((c) => c.owner === 'p0')!;
    expect(wreck.wreck).toBe(true);
    expect(m.cars).not.toContain(moto);
    // Ao lado da sucata, o botão do veículo não entra.
    players[0]!.pos = { x: wreck.pos.x, z: wreck.pos.z + 1 };
    stepMatch(m, { p0: idle(Buttons.CAR) });
    expect(players[0]!.vehicle).toBeNull();
    for (let i = 0; i < 600; i++) stepMatch(m, { p0: idle() });
    expect(m.cars).toContain(wreck); // não some sozinha
    const g = m.map.sedes.find((sd) => sd.team === 0)!.garage!;
    players[0]!.pos = { x: g.x + g.hw - 0.5, z: g.z - g.hd + 0.5 };
    m.sim.tick += GARAGE.cooldownTicks;
    expect(matchGarage(m, 'p0', 'carro').ok).toBe(true);
    expect(m.cars).not.toContain(wreck);
  });
});
