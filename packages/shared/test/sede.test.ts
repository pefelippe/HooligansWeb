import { describe, expect, it } from 'vitest';
import {
  addPlayer,
  botInput,
  type Box,
  type Car,
  CAR,
  createBrain,
  createFighter,
  createMatch,
  createSim,
  DEFAULT_COMBAT_DATA,
  DUPLEX,
  duplexLayout,
  duplexPoint,
  generateMap,
  groundHeight,
  inDominacao,
  inRect,
  navClear,
  type PlayerInput,
  resolveCircleCollision,
  sedeDuplexAt,
  type Solids,
  stepCars,
  stepMatch,
  type Vec2,
} from '../src';
import { run } from './helpers';

// Sede duplex num lote de 60 × 60 m (o da cidade), galpão a oeste (side -1): portão de membros a leste.
const LOT = { x: 0, z: 0, hw: 30, hd: 30 };
const SIDE = -1;
const L = duplexLayout(60, 60);
const F = DUPLEX.floor;

function build(lot = LOT, side: -1 | 1 = SIDE) {
  const out = { boxes: [] as Box[], decor: [], ground: [], carSpawns: [] as NonNullable<ReturnType<typeof generateMap>['carSpawns']> };
  const sede = sedeDuplexAt(0, out, lot, side);
  const solids: Solids = { boxes: out.boxes, circles: [], halfW: 200, halfD: 200 };
  return { sede, solids, out };
}
const P = (d: number, e: number) => duplexPoint(LOT, SIDE, d, e);
/** Input andando de `from` para `to`. */
const walk = (from: Vec2, to: Vec2, buttons = 0): PlayerInput => {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const n = Math.hypot(dx, dz) || 1;
  return { moveX: dx / n, moveZ: dz / n, aim: Math.atan2(dx, dz), buttons };
};

function solo(at: Vec2, y: number, team: 0 | 1 = 0) {
  const { solids } = build();
  const s = createSim([{ id: 'a', team, pos: { ...at }, facing: 0 }], { collision: solids });
  const f = s.fighters[0]!;
  f.y = f.ground = f.fallFrom = y;
  return { s, f, solids };
}

describe('sede duplex', () => {
  it('cabe em lotes diferentes, com spawn, bandeirão e portões livres', () => {
    for (const [lot, side] of [[LOT, -1], [{ x: 100, z: -50, hw: 55, hd: 22 }, 1], [{ x: 0, z: 0, hw: 40, hd: 30 }, 1]] as const) {
      const { sede, solids } = build(lot, side);
      for (const pt of [sede.spawn, sede.flag, ...sede.doors.flatMap((d) => [d.outside, d.inside])]) {
        const p = { ...pt };
        resolveCircleCollision(p, 0.35, solids);
        expect(p).toEqual(pt);
      }
      // Busto da Cearalove: cabe em todo lote (o que bate em outra peça fica de fora).
      expect(solids.boxes.filter((b) => b.movel === 'pedestal')).toHaveLength(1);
      for (const b of solids.boxes) expect(Math.abs(b.x - lot.x) - b.hw).toBeLessThanOrEqual(lot.hw + 1e-9);
      // Linha do meio livre: do nascimento ao portão de membros (é por ela que os bots saem).
      expect(navClear({ ...solids, water: undefined }, sede.spawn, sede.doors[0]!.inside)).toBe(true);
      expect(inRect(sede.spawn, sede.area) && inRect(sede.garage!, sede.area)).toBe(true);
    }
    expect(() => duplexLayout(50, 60)).toThrow();
  });

  it('em cima da laje é chão; embaixo dela não puxa para cima nem bate a cabeça', () => {
    const { solids } = build();
    const p = P(L.galpao.d0 + 3, L.ec - 15); // sob o ateliê
    expect(groundHeight(solids.boxes, p, F)).toBeCloseTo(F);
    expect(groundHeight(solids.boxes, p, 0)).toBe(0);
    for (const y of [0, F]) {
      const q = { ...p };
      expect(resolveCircleCollision(q, 0.35, solids, y)).toBe(0);
    }
  });

  it('anda pelo térreo debaixo da laje, do nascimento até o pátio, sem subir', () => {
    const { sede } = build();
    const { s, f } = solo(sede.spawn, 0);
    const out = P(L.patio.d0 + 3, L.ec);
    let maxY = 0;
    run(s, DEFAULT_COMBAT_DATA, 60 * 8, () => {
      maxY = Math.max(maxY, f.y);
      return { a: walk(f.pos, out) };
    });
    expect(Math.hypot(f.pos.x - out.x, f.pos.z - out.z)).toBeLessThan(1);
    expect(maxY).toBe(0);
  });

  it('sobe a escada andando e chega no andar de cima', () => {
    const st = L.stairs[0]!;
    const dm = (st.d0 + st.d1) / 2;
    const dir = st.foot === st.e0 ? 1 : -1;
    const { s, f } = solo(P(dm, st.foot - dir * 1.5), 0);
    const goal = P(dm, st.foot + dir * (st.e1 - st.e0 + 2));
    run(s, DEFAULT_COMBAT_DATA, 60 * 6, () => ({ a: walk(f.pos, goal) }));
    expect(f.y).toBeCloseTo(F);
    expect(Math.hypot(f.pos.x - goal.x, f.pos.z - goal.z)).toBeLessThan(1);
  });

  it('do 2º andar sobe ao 3º por qualquer escada, e do campinho ao mirante', () => {
    for (const st of L.stairs2) {
      const dm = (st.d0 + st.d1) / 2;
      const dir = st.foot === st.e0 ? 1 : -1;
      const { s, f } = solo(P(dm, st.foot - dir * 0.5), F);
      const goal = P(dm, st.foot + dir * (st.e1 - st.e0 + 1));
      run(s, DEFAULT_COMBAT_DATA, 60 * 6, () => ({ a: walk(f.pos, goal) }));
      expect(f.y).toBeCloseTo(DUPLEX.top);
    }
    const mi = L.mirante;
    const { s, f } = solo(P(mi.d0 + 2.2, mi.e0 - 5), DUPLEX.top);
    run(s, DEFAULT_COMBAT_DATA, 60 * 5, () => ({ a: walk(f.pos, P(mi.d0 + 2.2, mi.e0 + 2)) }));
    expect(f.y).toBeCloseTo(DUPLEX.top + DUPLEX.mirante);
  });

  it('andando para fora da laje (beira da escada), cai pela gravidade', () => {
    const st = L.stairs[0]!;
    const e = (st.e0 + st.e1) / 2;
    const { s, f } = solo(P(st.d0 - 0.6, e), F);
    const into = P(st.d1 - 0.5, e);
    let fell = false;
    run(s, DEFAULT_COMBAT_DATA, 90, () => {
      if (f.vy < 0) fell = true;
      return { a: walk(f.pos, into) };
    });
    expect(fell).toBe(true);
    expect(f.y).toBeLessThan(F - 1);
    expect(f.y).toBe(f.ground); // no degrau, parado
  });

  it('portão de membros: a torcida da sede passa a pé, a rival fica de fora', () => {
    const outside = P(-3, L.ec);
    const inside = P(4, L.ec);
    for (const [team, enters] of [[0, true], [1, false]] as const) {
      const { s, f } = solo(outside, 0, team);
      run(s, DEFAULT_COMBAT_DATA, 60 * 3, () => ({ a: walk(f.pos, inside) }));
      expect(f.pos.x < P(0.6, L.ec).x, `time ${team}`).toBe(enters);
    }
  });

  it('portão de membros: carro dirigido pela torcida passa, o da rival bate', () => {
    const { solids } = build();
    for (const [team, enters] of [[0, true], [1, false]] as const) {
      const start = P(-6, L.ec);
      const yaw = -Math.PI / 2; // para -x (para dentro: portão a leste)
      const car: Car = { id: 'c', kind: 'carro', pos: { ...start }, yaw, speed: 0, hp: CAR.hp, color: '#fff', seats: [null, null, null, null], home: { ...start, yaw }, deadUntil: 0, hits: {} };
      const d = createFighter({ id: 'd', team, pos: { ...start }, facing: yaw });
      d.vehicle = 'c';
      car.seats[0] = 'd';
      const w = { tick: 0, fighters: [d], collision: solids };
      for (let i = 0; i < 180; i++) {
        w.tick++;
        stepCars(w, [car], { d: { moveX: -1, moveZ: 0, aim: 0, buttons: 0 } }, { d: false });
      }
      expect(car.pos.x < P(4, L.ec).x, `time ${team}`).toBe(enters);
    }
  });

  it('na cidade, bot sai da sede pelo portão e chega a uma dominação', () => {
    const m = createMatch('t', 11, 60 * 120, 'briga', 'cidade');
    const sede = m.map.sedes[0]!;
    expect(sede.duplex).toBeDefined();
    addPlayer(m, { id: 'b', nick: 'b', team: 0, bot: true });
    const brain = createBrain('b', 3);
    const f = m.sim.fighters[0]!;
    let left = false;
    let reached = false;
    for (let t = 0; t < 60 * 100 && !reached; t++) {
      stepMatch(m, { b: botInput(m, brain) });
      if (!inRect(f.pos, sede.area)) left = true;
      reached = m.map.controlPoints.some((d) => inDominacao(f.pos, d));
    }
    expect(left).toBe(true);
    expect(reached).toBe(true);
  }, 60_000);
});
