import { describe, expect, it } from 'vitest';
import { addPlayer, botInput, cityBlocks, cityPlace, createBrain, createMatch, generateMap, inDominacao, MATCH, navClear, navWaypoint, type PlayerInput, resolveCircleCollision, stepMatch, type Vec2 } from '../src';

const SEEDS = [1, 42, 99991];

describe('cidade', () => {
  it('é determinística pela seed', () => {
    expect(generateMap(42, 'cidade')).toEqual(generateMap(42, 'cidade'));
  });

  it('tudo dentro do mapa; sedes e portões livres', () => {
    for (const seed of SEEDS) {
      const map = generateMap(seed, 'cidade');
      for (const b of map.boxes) {
        expect(Math.abs(b.x) - b.hw).toBeLessThan(map.halfW);
        expect(Math.abs(b.z) - b.hd).toBeLessThan(map.halfD);
      }
      for (const sd of map.sedes)
        for (const pt of [sd.spawn, sd.flag, ...sd.doors.flatMap((d) => [d.outside, d.inside])]) {
          const p = { ...pt };
          resolveCircleCollision(p, 0.35, map);
          expect(p).toEqual(pt);
        }
    }
  });

  it('cada torcida nasce olhando para o portão grande da própria sede', () => {
    const m = createMatch('t', 3, 60 * 60, 'briga', 'cidade');
    for (const t of m.teams) {
      const f = addPlayer(m, { id: `p${t}`, nick: 'p', team: t, bot: false });
      const door = m.map.sedes[t]!.doors[0]!.outside;
      const look = { x: Math.sin(f.facing), z: Math.cos(f.facing) };
      expect(look.x * (door.x - f.pos.x) + look.z * (door.z - f.pos.z), `time ${t}`).toBeGreaterThan(0);
    }
  });

  it('dominações com nome, livres no rótulo e alcançáveis pelas ruas a partir das duas sedes', () => {
    for (const seed of SEEDS) {
      const map = generateMap(seed, 'cidade');
      const nav = map.nav!;
      // Nó mais perto (a porta da sede pode ter virado o nó do lado do lote, a menos de 2 m).
      const at = (p: Vec2) => nav.nodes.reduce((b, n, i) => (Math.hypot(n.x - p.x, n.z - p.z) < Math.hypot(nav.nodes[b]!.x - p.x, nav.nodes[b]!.z - p.z) ? i : b), 0);
      expect(map.controlPoints.length).toBe(8);
      for (const d of map.controlPoints) {
        expect(inDominacao(d.label, d)).toBe(true);
        const p = { ...d.label };
        resolveCircleCollision(p, 0.35, map);
        expect(p, d.id).toEqual(d.label);
        for (const sd of map.sedes) expect(nav.dist[at(sd.doors[0]!.outside)]![at(d.label)], d.id).toBeLessThan(3000);
      }
      expect(nav.dist[at(map.sedes[0]!.doors[0]!.outside)]![at(map.sedes[1]!.doors[0]!.outside)]).toBeLessThan(3000);
    }
  });

  it('seguindo navWaypoint, um lutador chega da sede a cada dominação', () => {
    const map = generateMap(42, 'cidade');
    for (const d of map.controlPoints) {
      const p = { ...map.sedes[0]!.doors[0]!.outside };
      for (let i = 0; i < 8000 && Math.hypot(p.x - d.label.x, p.z - d.label.z) > 1; i++) {
        const wp = navWaypoint(map, p, d.label);
        const dx = wp.x - p.x;
        const dz = wp.z - p.z;
        const len = Math.hypot(dx, dz) || 1;
        const step = Math.min(0.5, len);
        p.x += (dx / len) * step;
        p.z += (dz / len) * step;
        resolveCircleCollision(p, 0.35, map);
      }
      expect(Math.hypot(p.x - d.label.x, p.z - d.label.z), d.id).toBeLessThan(1.5);
    }
    expect(navClear(map, { x: -130, z: -19 }, { x: 130, z: -19 })).toBe(true); // a avenida é reta e livre
  }, 60_000);

  it('partida só de bots na cidade, 4 torcidas: saem da sede, dominam lugares e brigam', () => {
    const m = createMatch('t', 7, 60 * 120, 'briga', 'cidade');
    const brains = [];
    expect(m.teams).toEqual([0, 1, 2, 3]);
    for (const team of m.teams)
      for (let i = 0; i < MATCH.teamSize; i++) {
        const id = `bot-${team}-${i}`;
        addPlayer(m, { id, nick: id, team, bot: true });
        brains.push(createBrain(id, 7 * 100 + team * 10 + i));
      }
    let worst = 0;
    let total = 0;
    for (let t = 0; t < 60 * 120; t++) {
      const inputs: Record<string, PlayerInput> = {};
      for (const b of brains) inputs[b.id] = botInput(m, b);
      const t0 = performance.now();
      stepMatch(m, inputs);
      worst = Math.max(worst, performance.now() - t0);
      total += performance.now() - t0;
    }
    expect(m.points.filter((p) => p.owner !== null).length).toBeGreaterThanOrEqual(3);
    // As quatro torcidas saem de casa e pontuam.
    for (const t of m.teams) expect(m.score[t], `time ${t}`).toBeGreaterThan(0);
    expect(worst).toBeLessThan(40);
    expect(total / (60 * 120), 'ms por tick').toBeLessThan(2);
  }, 120_000);
});

describe('cartão de local', () => {
  it('bairro pela sede mais perto, centro e orla; avenida mais perto', () => {
    expect(cityPlace({ x: 110, z: 75 })).toEqual({ bairro: 'Aldeota', perto: 'Av. Monsenhor Tabosa' });
    expect(cityPlace({ x: -110, z: -110 })).toEqual({ bairro: 'Parangaba', perto: 'Av. 13 de Maio' });
    expect(cityPlace({ x: 0, z: 0 }).bairro).toBe('Centro');
    expect(cityPlace({ x: 0, z: 140 })).toEqual({ bairro: 'Praia de Iracema', perto: 'Av. Beira-Mar' });
  });

  it('quarteirões cobrem a grade inteira', () => {
    expect(cityBlocks()).toHaveLength(8 * 8);
  });
});
