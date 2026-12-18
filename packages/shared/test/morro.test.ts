import { describe, expect, it } from 'vitest';
import { addPlayer, BODY_H, botInput, createBrain, createMatch, inDominacao, MORRO, NEUTRAL_INPUT, stepMatch, toMatchInfo, ticksLeft, type MatchEvent } from '../src';

describe('rei do morro', () => {
  it('só o ponto ativo enche, pontua e depois muda de lugar neutro', () => {
    const m = createMatch('t', 7, MORRO.durationTicks, 'morro', 'morro', null, [2, 3]);
    expect(m.teams).toEqual([2, 3]);
    const active = m.morro!.active;
    const other = (active + 1) % m.points.length;
    const a = addPlayer(m, { id: 'a', nick: 'a', team: 2, bot: false });
    const b = addPlayer(m, { id: 'b', nick: 'b', team: 3, bot: false });
    a.pos = { ...m.map.controlPoints[active]!.label };
    b.pos = { ...m.map.controlPoints[other]!.label };
    // Só o ponto ativo vai no snapshot.
    expect(toMatchInfo(m, ticksLeft(m)).points.map((p) => p.id)).toEqual([m.points[active]!.id]);
    for (let i = 0; i < MORRO.captureTicks + 5; i++) stepMatch(m, { a: NEUTRAL_INPUT, b: NEUTRAL_INPUT });
    expect(m.points[active]!.owner).toBe(2);
    expect(m.points[other]!.progress).toBe(0); // fora do ativo não conta
    const before = m.score[2];
    for (let i = 0; i < MORRO.scoreEveryTicks; i++) stepMatch(m, { a: NEUTRAL_INPUT, b: NEUTRAL_INPUT });
    expect(m.score[2]).toBeGreaterThan(before);

    const events: MatchEvent[] = [];
    while (m.sim.tick < MORRO.moveEveryTicks + 1) events.push(...stepMatch(m, { a: NEUTRAL_INPUT, b: NEUTRAL_INPUT }));
    const moved = events.find((e) => e.type === 'pointMoved');
    expect(moved).toBeDefined();
    expect(m.morro!.active).not.toBe(active);
    expect(m.points.every((p) => p.owner === null || p.id === m.points[m.morro!.active]!.id)).toBe(true);
    expect(m.points[active]!.owner).toBeNull();
  });

  it('o mapa do morro põe as sedes das torcidas escolhidas', () => {
    const m = createMatch('t', 1, MORRO.durationTicks, 'morro', 'morro', null, [2, 3]);
    expect(m.map.sedes.map((s) => s.team)).toEqual([2, 3]);
    expect(m.sim.sedes?.map((s) => s.team)).toEqual([2, 3]);
  });
});

describe('invasão da sede', () => {
  const invadida = () => {
    const m = createMatch('t', 7, MORRO.durationTicks, 'morro', 'morro', null, [0, 1]);
    const a = addPlayer(m, { id: 'a', nick: 'a', team: 0, bot: false });
    const b = addPlayer(m, { id: 'b', nick: 'b', team: 1, bot: false });
    const run = (n: number) => Array.from({ length: n }, () => stepMatch(m, {})).flat();
    for (let i = 0; i < MORRO.dominacoesParaInvadir; i++) {
      a.pos = { ...m.map.controlPoints[m.morro!.active]!.label };
      run(MORRO.captureTicks + 5);
      expect(m.morro!.conquistas[0]).toBe(i + 1);
      if (i < MORRO.dominacoesParaInvadir - 1) {
        expect(m.sim.collision!.sedeAberta).toBeUndefined();
        m.morro!.movesAt = m.sim.tick + 1;
        run(2);
      }
    }
    return { m, a, b, run };
  };
  /** Anda da rua para dentro pelo portão de membros. */
  const passaNoPortao = (m: ReturnType<typeof createMatch>, f: ReturnType<typeof addPlayer>) => {
    const door = m.map.sedes[1]!.doors[0]!;
    f.pos = { ...door.outside };
    for (let i = 0; i < 240; i++) stepMatch(m, { a: { ...NEUTRAL_INPUT, moveX: Math.sign(door.inside.x - door.outside.x) } });
    return Math.abs(f.pos.x - door.outside.x) > Math.abs(door.inside.x - door.outside.x);
  };

  it('na 3ª dominação o portão rival cai, a sede não dá dano e tomá-la vence', () => {
    const { m, a, b, run } = invadida();
    const alvo = m.map.controlPoints[m.morro!.active]!;
    expect(alvo.sede).toBe(1);
    expect(m.points[m.morro!.active]).toMatchObject({ owner: 1, progress: 1 });
    expect(passaNoPortao(m, a)).toBe(true);
    b.pos = { ...m.map.controlPoints[0]!.label };
    a.hp = 100;
    a.protectedUntil = 0;
    a.pos = { ...m.map.sedes[1]!.spawn };
    run(60);
    expect(a.hp).toBe(100);
    const antes = [...m.score];
    a.pos = { ...alvo.label };
    const ev = run(MORRO.captureTicks + 10);
    expect(m.score).toEqual(antes); // a sede não dá placar a ninguém
    expect(m.phase).toBe('ended');
    expect(ev.find((e) => e.type === 'matchEnd')).toMatchObject({ result: { winner: 0 } });
  });

  it('se a invasão falha, o portão volta, a contagem de quem invadia zera e a sede dá dano de novo', () => {
    const { m, a, b, run } = invadida();
    b.pos = { ...m.map.controlPoints[m.morro!.active]!.label };
    run(MORRO.moveEveryTicks + 1);
    expect(m.phase).toBe('playing');
    expect(m.map.controlPoints[m.morro!.active]!.sede).toBeUndefined();
    expect(m.sim.collision!.sedeAberta).toBeUndefined();
    expect(m.morro!.conquistas[0]).toBe(0);
    expect(passaNoPortao(m, a)).toBe(false);
    a.hp = 100;
    a.protectedUntil = 0;
    a.pos = { ...m.map.sedes[1]!.spawn };
    run(30);
    expect(a.hp).toBeLessThan(100);
  });

  it('perder e retomar o mesmo lugar conta uma vez só', () => {
    const m = createMatch('t', 7, MORRO.durationTicks, 'morro', 'morro', null, [0, 1]);
    const a = addPlayer(m, { id: 'a', nick: 'a', team: 0, bot: false });
    const p = m.points[m.morro!.active]!;
    for (let i = 0; i < 3; i++) {
      a.pos = { ...m.map.controlPoints[m.morro!.active]!.label };
      Object.assign(p, { owner: null, capTeam: null, progress: 0 });
      for (let t = 0; t < MORRO.captureTicks + 5; t++) stepMatch(m, {});
      expect(p.owner).toBe(0);
    }
    expect(m.morro!.conquistas[0]).toBe(1);
  });
});

describe('mapa do morro', () => {
  it('sedes duplex (2 andares) e dominações longe das duas', () => {
    const m = createMatch('t', 3, MORRO.durationTicks, 'morro', 'morro', null, [0, 1]);
    for (const sd of m.map.sedes) expect(sd.duplex).toBeDefined();
    for (const cp of m.map.controlPoints.filter((c) => c.sede === undefined)) {
      for (const sd of m.map.sedes) {
        const gap = Math.min(...cp.area.map((r) => Math.abs(r.x - sd.area.x) - r.hw - sd.area.hw));
        expect(gap, `${cp.id} perto da sede ${sd.team}`).toBeGreaterThan(15);
      }
    }
  });

  it('é espelhado, com poucos carros parados, veículos dirigíveis nas sedes e o meio de cada ponto livre', () => {
    const { map, cars } = createMatch('t', 3, MORRO.durationTicks, 'morro', 'morro', null, [1, 2]);
    expect(map.boxes.filter((b) => b.kind === 'carro').length).toBeLessThanOrEqual(4);
    for (const team of [1, 2]) expect(cars.filter((c) => c.team === team).map((c) => c.kind).sort()).toEqual(['carro', 'moto']);
    const rua = map.boxes.filter((b) => Math.abs(b.x) < 40 && !b.hidden);
    for (const b of rua) expect(rua.some((o) => Math.abs(o.x + b.x) < 1e-6 && o.z === b.z && o.hw === b.hw), `${b.kind} em ${b.x},${b.z} sem par`).toBe(true);
    for (const cp of map.controlPoints) expect(map.boxes.some((b) => (b.y0 ?? 0) < BODY_H && Math.abs(b.x - cp.label.x) < b.hw + 3 && Math.abs(b.z - cp.label.z) < b.hd + 3), cp.id).toBe(false);
  });

  it('os bots saem do duplex e chegam em cada ponto', () => {
    for (let ativo = 0; ativo < 3; ativo++) {
    const m = createMatch('t', ativo, MORRO.durationTicks, 'morro', 'morro', null, [0, 1]);
    m.morro!.movesAt = Infinity;
    const brains: Record<string, ReturnType<typeof createBrain>> = {};
    for (const team of [0, 1] as const) for (let i = 0; i < 3; i++) {
      const id = `b${team}${i}`;
      addPlayer(m, { id, nick: id, team, bot: true });
      brains[id] = createBrain(id, i + team * 10);
    }
    const cp = m.map.controlPoints[m.morro!.active]!;
    const reached = new Set<number>();
    for (let t = 0; t < 60 * 60 && reached.size < 2; t++) {
      const inputs = Object.fromEntries(Object.entries(brains).map(([id, b]) => [id, botInput(m, b)]));
      stepMatch(m, inputs);
      for (const f of m.sim.fighters) if (inDominacao(f.pos, cp)) reached.add(f.team);
    }
    expect([...reached].sort(), cp.id).toEqual([0, 1]);
    }
  });
});
