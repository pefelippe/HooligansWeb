import { describe, expect, it } from 'vitest';
import { ARMAS_MORRO } from '../src/morroMapa';
import { Buttons, throwLanding, addPlayer, KIT, matchBuy, matchEquip, BODY_H, botInput, createBrain, createMatch, DEFAULT_COMBAT_DATA, inDominacao, inSede, MORRO, NEUTRAL_INPUT, respawnTicksAt, stepMatch, toMatchInfo, ticksLeft, type MatchEvent } from '../src';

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

  it('na 3ª dominação a base rival abre, não dá dano e tomá-la vence', () => {
    const { m, a, b, run } = invadida();
    const alvo = m.map.controlPoints[m.morro!.active]!;
    expect(alvo.sede).toBe(1);
    expect(m.points[m.morro!.active]).toMatchObject({ owner: 1, progress: 1 });
    b.pos = { ...m.map.controlPoints[0]!.label };
    a.hp = 100;
    a.protectedUntil = 0;
    a.pos = { ...m.map.sedes[1]!.spawn };
    run(60);
    expect(a.hp).toBe(100);
    const antes = [...m.score];
    a.pos = { ...alvo.label };
    const ev = run(MORRO.tomarSedeTicks + 10);
    expect(m.score).toEqual(antes); // a sede não dá placar a ninguém
    expect(m.phase).toBe('ended');
    expect(ev.find((e) => e.type === 'matchEnd')).toMatchObject({ result: { winner: 0, tomouSede: true } });
  });

  it('se a invasão falha, a base fecha: quem invadia fica a uma dominação de tentar de novo e ela dá dano de novo', () => {
    const { m, a, b, run } = invadida();
    b.pos = { ...m.map.controlPoints[m.morro!.active]!.label };
    run(MORRO.moveEveryTicks + 1);
    expect(m.phase).toBe('playing');
    expect(m.map.controlPoints[m.morro!.active]!.sede).toBeUndefined();
    expect(m.sim.collision!.sedeAberta).toBeUndefined();
    expect(m.morro!.conquistas[0]).toBe(MORRO.dominacoesParaInvadir - 1);
    a.hp = 100;
    a.protectedUntil = 0;
    a.pos = { ...m.map.sedes[1]!.spawn };
    run(30);
    expect(a.hp).toBeLessThan(100);
  });

  it('no ponto, empate congela e quem tem mais gente avança', () => {
    const { m, a, b, run } = invadida();
    const p = m.points[m.morro!.active]!;
    const alvo = m.map.controlPoints[m.morro!.active]!.label;
    a.pos = { ...alvo };
    b.pos = { x: alvo.x, z: alvo.z + 3 };
    run(60);
    expect(p).toMatchObject({ contested: true, progress: 1 });
    const c = addPlayer(m, { id: 'c', nick: 'c', team: 0, bot: false });
    c.pos = { x: alvo.x, z: alvo.z - 3 };
    run(60);
    expect(p.contested).toBe(false);
    expect(p.progress).toBeLessThan(1);
  });

  it('na invasão, o ataque renasce perto da base rival e a defesa em casa, sem cura', () => {
    const { m, a, b, run } = invadida();
    b.hp = 50;
    b.lastCombatTick = m.sim.tick;
    b.pos = { ...m.map.sedes[1]!.spawn };
    run(30);
    expect(b.hp).toBe(50);
    for (const f of [a, b]) Object.assign(f, { state: 'dead', koTick: m.sim.tick });
    run(respawnTicksAt(m) + 60);
    expect(a.state).toBe('idle');
    const porta = m.map.sedes.find((sd) => sd.team === 1)!.doors[0]!.outside;
    expect(Math.hypot(a.pos.x - porta.x, a.pos.z - porta.z)).toBeLessThan(45);
    expect(inSede(m.sim, a)).toBeUndefined();
    expect(b.state).toBe('idle');
    expect(inSede(m.sim, b)?.team).toBe(1);
  });

  it('o tempo acaba no meio da invasão: ela vai até o fim', () => {
    const { m, run } = invadida();
    m.endsAtTick = m.sim.tick + 10;
    run(60);
    expect(m.phase).toBe('playing');
    m.morro!.movesAt = m.sim.tick + 1;
    run(2);
    expect(m.phase).toBe('ended');
    expect(m.result!.tomouSede).toBeUndefined();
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

describe('kit e armas do mapa', () => {
  const nova = () => {
    const m = createMatch('t', 7, MORRO.durationTicks, 'morro', 'morro', null, [0, 1]);
    const a = addPlayer(m, { id: 'a', nick: 'a', team: 0, bot: false });
    const run = (n: number) => Array.from({ length: n }, () => stepMatch(m, {})).flat();
    return { m, a, run };
  };
  const mochila = (f: { weapon: string; bag: { id: string }[] }) => [f.weapon, ...f.bag.map((w) => w.id)].sort();

  it('nasce só com o kit, e nem a loja nem a roda dão arma', () => {
    const { m, a } = nova();
    expect(a.weapon).toBe(KIT.arma);
    expect(mochila(a)).toEqual(['punhos', KIT.arma]);
    expect(a.bombas).toBe(KIT.bombas);
    expect(matchBuy(m, 'a', 'revolver')).toEqual({ ok: false, reason: 'loja_fechada' });
    expect(matchEquip(m, 'a', 'pistola')).toEqual({ ok: false, reason: 'loja_fechada' });
    expect(matchEquip(m, 'a', 'punhos')).toBeNull(); // o que é seu continua trocando
    expect(mochila(a)).toEqual(['punhos', KIT.arma]);
  });

  it('pega uma arma por vez passando por cima; ela volta depois, e morrer perde', () => {
    const { m, a, run } = nova();
    const [um, dois] = m.armas;
    const id = um!.arma;
    a.pos = { ...um!.pos };
    expect(run(1).find((e) => e.type === 'armaPega')).toMatchObject({ fighter: 'a', arma: id });
    expect(a.weapon).toBe(id);
    expect(toMatchInfo(m, null).armas).toHaveLength(1);
    a.pos = { ...dois!.pos };
    expect(run(5).some((e) => e.type === 'armaPega')).toBe(false);
    run(MORRO.armaVolta);
    expect(toMatchInfo(m, null).armas).toHaveLength(2);
    expect(um!.arma).not.toBe(id);
    Object.assign(a, { state: 'dead', koTick: -1e6 });
    run(1);
    expect(mochila(a)).toEqual(['punhos', KIT.arma]);
  });

  it('a mira da bomba aponta onde ela cai, também contra a parede', () => {
    const { m, a, run } = nova();
    const range = DEFAULT_COMBAT_DATA.constants.throwables.range;
    const jogar = (pos: { x: number; z: number }, aim: number) => {
      Object.assign(a, { pos: { ...pos }, y: 0, bombas: 1, throwReadyTick: 0, state: 'idle' });
      m.sim.throwables = [];
      const mira = throwLanding(a.pos, a.y, aim, m.sim.collision?.boxes, range);
      stepMatch(m, { a: { ...NEUTRAL_INPUT, aim, buttons: Buttons.THROW_BOMB } });
      const to = m.sim.throwables![0]!.to;
      expect(to.x).toBeCloseTo(mira.x, 5);
      expect(to.z).toBeCloseTo(mira.z, 5);
      run(1); // solta o botão
      return Math.hypot(to.x - pos.x, to.z - pos.z);
    };
    expect(jogar({ x: 0, z: 0 }, Math.PI / 2)).toBeCloseTo(range, 5);
    m.sim.collision!.boxes = [{ kind: 'predio', color: '#888', x: 5, z: 0, hw: 1, hd: 5, h: 6 }];
    expect(jogar({ x: 0, z: 0 }, Math.PI / 2)).toBeCloseTo(4 - 0.6, 1);
  });

  it('os lugares ficam livres, à mesma distância das duas sedes, e sem arma de fogo', () => {
    const { m } = nova();
    for (const a of m.armas) {
      expect(m.armas.some((o) => Math.abs(o.pos.x + a.pos.x) < 1e-6 && Math.abs(o.pos.z + a.pos.z) < 1e-6)).toBe(true);
      expect(m.map.boxes.some((b) => Math.abs(b.x - a.pos.x) < b.hw + 1 && Math.abs(b.z - a.pos.z) < b.hd + 1)).toBe(false);
    }
    for (const id of ARMAS_MORRO.ids) expect(DEFAULT_COMBAT_DATA.weapons[id]!.municao).toBeUndefined();
  });
});

describe('mapa do morro', () => {
  it('bases sem muro, no meio de vagas com carro, e dominações longe das duas', () => {
    const m = createMatch('t', 3, MORRO.durationTicks, 'morro', 'morro', null, [0, 1]);
    expect(m.map.sedes.every((sd) => sd.patio)).toBe(true);
    for (const { area } of m.map.sedes) {
      const carros = m.map.boxes.filter((b) => b.kind === 'carro' && Math.abs(b.x - area.x) < area.hw && Math.abs(b.z) < 40);
      expect(carros.length).toBeGreaterThan(10);
      expect(carros.every((b) => b.hw > b.hd), 'carro da lateral deitado').toBe(true);
      expect(carros.some((b) => Math.abs(b.z) < area.hd)).toBe(false);
    }
    expect(m.map.boxes.some((b) => b.team !== undefined && ['muro', 'galpao', 'laje'].includes(b.kind))).toBe(false);
    for (const cp of m.map.controlPoints.filter((c) => c.sede === undefined)) {
      for (const sd of m.map.sedes) {
        const gap = Math.min(...cp.area.map((r) => Math.hypot(Math.max(0, Math.abs(r.x - sd.area.x) - r.hw - sd.area.hw), Math.max(0, Math.abs(r.z - sd.area.z) - r.hd - sd.area.hd))));
        expect(gap, `${cp.id} perto da sede ${sd.team}`).toBeGreaterThan(15);
      }
    }
  });

  it('é um quadrado com o estádio no centro, igual girado meia volta, só com estacionamento fora das sedes, veículos dirigíveis nas sedes e o meio de cada ponto livre', () => {
    const { map, cars } = createMatch('t', 3, MORRO.durationTicks, 'morro', 'morro', null, [1, 2]);
    const fora = (p: { x: number; z: number }) => !map.sedes.some((s) => Math.abs(p.x - s.area.x) <= s.area.hw + 0.5 && Math.abs(p.z - s.area.z) <= s.area.hd + 0.5);
    expect([...new Set(map.boxes.filter(fora).map((b) => b.kind))].sort()).toEqual(['carro', 'grade', 'marco', 'muro']);
    expect([...map.decor!, ...map.ground!].filter(fora)).toEqual([]);
    for (const team of [1, 2]) expect(cars.filter((c) => c.team === team).map((c) => c.kind).sort()).toEqual(['carro', 'moto']);
    expect([map.halfW, map.halfD]).toEqual([105, 105]);
    expect(map.stadium).toMatchObject({ x: 0, z: 0 });
    const rua = map.boxes.filter((b) => fora(b) && !b.hidden && Math.abs(b.x) < map.halfW && Math.abs(b.z) < map.halfD);
    for (const b of rua) expect(rua.some((o) => Math.abs(o.x + b.x) < 1e-6 && Math.abs(o.z + b.z) < 1e-6 && o.hw === b.hw), `${b.kind} em ${b.x},${b.z} sem par`).toBe(true);
    for (const cp of map.controlPoints) expect(map.boxes.some((b) => (b.y0 ?? 0) < BODY_H && Math.abs(b.x - cp.label.x) < b.hw + 3 && Math.abs(b.z - cp.label.z) < b.hd + 3), cp.id).toBe(false);
  });

  it('as duas torcidas têm o mesmo caminho até as dominações, somando as três', () => {
    const { map } = createMatch('t', 3, MORRO.durationTicks, 'morro', 'morro', null, [0, 1]);
    const no = (p: { x: number; z: number }) => map.nav!.nodes.findIndex((n) => Math.hypot(n.x - p.x, n.z - p.z) < 2.1);
    const d = map.sedes.map((sd) => map.controlPoints.filter((c) => c.sede === undefined).map((c) => map.nav!.dist[no(sd.doors[0]!.outside)]![no(c.label)]!));
    for (const l of d) for (const x of l) expect(x).toBeLessThan(230);
    expect(d[0]![1]).toBeCloseTo(d[1]![1]!, 0);
    expect(d[0]![0]).toBeCloseTo(d[1]![2]!, 0);
    expect(Math.abs(d[0]![0]! - d[0]![2]!)).toBeLessThan(20);
  });

  it('rival perde vida em qualquer canto da base, e fora dela não', () => {
    const m = createMatch('t', 3, MORRO.durationTicks, 'morro', 'morro', null, [0, 1]);
    const a = addPlayer(m, { id: 'a', nick: 'a', team: 0, bot: false });
    const { area, side, doors } = m.map.sedes[1]!;
    const vida = (pos: { x: number; z: number }) => {
      Object.assign(a, { hp: 100, protectedUntil: 0, lastCombatTick: m.sim.tick, pos: { ...pos } });
      for (let i = 0; i < 30; i++) stepMatch(m, {});
      return a.hp;
    };
    expect(vida({ x: area.x - side * (area.hw - 1), z: area.z })).toBeLessThan(100);
    expect(vida(doors[0]!.outside)).toBe(100);
  });

  it('os bots saem da base e chegam em cada ponto', () => {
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
