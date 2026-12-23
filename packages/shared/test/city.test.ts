import { describe, expect, it } from 'vitest';
import { addPlayer, AVENIDAS, CALCADA, botInput, cityBlocks, cityPlace, createBrain, createMatch, generateMap, groundHeight, inDominacao, MATCH, navClear, navWaypoint, type PlayerInput, resolveCircleCollision, RUA_HW, RUAS_NS, stepMatch, type Vec2 } from '../src';

const SEEDS = [1, 42, 99991];

describe('cidade', () => {
  it('sobe no espigão pela areia e anda até a ponta em cima das pedras', () => {
    const map = generateMap(42, 'cidade');
    const esp = map.decor!.filter((d) => d.kind === 'espigao');
    expect(esp.length).toBe(3);
    for (const e of esp) {
      let y = 0;
      for (let z = e.z - e.d / 2 - 1; z <= e.z + e.d / 2 - 1; z += 0.5) y = groundHeight(map.boxes, { x: e.x, z }, y);
      expect(y).toBe(e.h);
      expect(e.z + e.d / 2).toBeLessThan(map.northZ!); // a correnteza não segura antes da ponta
    }
  });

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
      expect(map.controlPoints.map((d) => d.id).sort()).toEqual(['barraca', 'castelao', 'enguatemir', 'estacao', 'lagoa']);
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

  it('nenhuma das duas sedes fica mais longe das dominações que a outra', () => {
    const map = generateMap(42, 'cidade');
    const d = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.z - b.z);
    expect(map.sedes).toHaveLength(2);
    const soma = map.sedes.map((s) => map.controlPoints.reduce((t, c) => t + d(s.duplex!, c.label), 0) / map.controlPoints.length);
    expect(Math.max(...soma) - Math.min(...soma)).toBeLessThan(15);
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
    // Toda via é reta e livre no meio, de ponta a ponta. A que bate no shopping (bloco 2 × 2 sem túnel, ao contrário
    // do Castelão) para nele: confere os dois pedaços, antes e depois.
    const grandes = cityBlocks().filter((q) => q.hw > 40 && Math.hypot(q.x - map.stadium!.x, q.z - map.stadium!.z) > 1);
    expect(grandes).toHaveLength(1);
    for (const a of AVENIDAS) expect(navClear(map, { x: RUAS_NS[0]!.x, z: a.z }, { x: RUAS_NS.at(-1)!.x, z: a.z }, 1.5), a.nome).toBe(true);
    for (const r of RUAS_NS) {
      const q = grandes.find((g) => Math.abs(r.x - g.x) < g.hw);
      const pedacos: [number, number][] = q ? [[AVENIDAS.at(-1)!.z, q.z - q.hd - 1], [q.z + q.hd + 1, AVENIDAS[0]!.z]] : [[AVENIDAS.at(-1)!.z, AVENIDAS[0]!.z]];
      for (const [z0, z1] of pedacos) expect(navClear(map, { x: r.x, z: z0 }, { x: r.x, z: z1 }, 1.5), r.nome).toBe(true);
    }
  }, 60_000);

  it('piscina rasa não barra a rota', () => {
    const piscina = [{ x: 0, z: 0, hw: 10, hd: 6, raso: 99, redonda: true as const }];
    for (const z of [0, 60, 95]) expect(navClear({ boxes: [], circles: [], water: piscina }, { x: -40, z }, { x: 40, z: z - 1 })).toBe(true);
  });

  it('um bot sozinho de cada sede chega a uma dominação, qualquer que seja a preferida dele', () => {
    for (const team of [0, 1] as const)
      for (const seed of [3, 6, 9, 12, 15]) {
        const m = createMatch('t', 11, 60 * 200, 'briga', 'cidade');
        addPlayer(m, { id: 'b', nick: 'b', team, bot: true });
        const brain = createBrain('b', seed);
        if (brain.role === 'cacador') continue; // espera inimigo no centro, não domina
        let chegou = false;
        for (let t = 0; t < 60 * 100 && !chegou; t++) {
          stepMatch(m, { b: botInput(m, brain) });
          chegou = m.map.controlPoints.some((d) => inDominacao(m.sim.fighters[0]!.pos, d));
        }
        expect(chegou, `time ${team}, bot ${seed}`).toBe(true);
      }
  }, 60_000);

  it('partida só de bots na cidade, 2 torcidas: saem da sede, dominam lugares e brigam', () => {
    const m = createMatch('t', 7, 60 * 120, 'briga', 'cidade');
    const brains = [];
    expect(m.teams).toEqual([0, 1]);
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
    // As duas torcidas saem de casa e pontuam.
    for (const t of m.teams) expect(m.score[t], `time ${t}`).toBeGreaterThan(0);
    expect(worst).toBeLessThan(40);
    expect(total / (60 * 120), 'ms por tick').toBeLessThan(2);
  }, 120_000);
});

describe('ruas', () => {
  const map = generateMap(42, 'cidade');
  const hits = (a: { x: number; z: number; hw: number; hd: number }, b: { x: number; z: number; hw: number; hd: number }) => Math.abs(a.x - b.x) < a.hw + b.hw && Math.abs(a.z - b.z) < a.hd + b.hd;

  it('todo quarteirão tem calçada livre e rua nos quatro lados; nada do quarteirão sai dele', () => {
    const ruas = map.ground!.filter((g) => g.kind === 'asfalto');
    for (const q of cityBlocks())
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const faixa = { x: q.x + dx * (q.hw + CALCADA / 2), z: q.z + dz * (q.hd + CALCADA / 2), hw: dx ? CALCADA / 2 - 0.01 : q.hw, hd: dz ? CALCADA / 2 - 0.01 : q.hd };
        expect(map.boxes.filter((b) => hits(b, faixa)).map((b) => b.kind)).toEqual([]);
        for (const d of map.controlPoints) for (const r of d.area) expect(hits(r, faixa), d.id).toBe(false);
        expect(ruas.some((r) => hits(r, faixa))).toBe(false);
        const pista = { x: q.x + dx * (q.hw + CALCADA + RUA_HW), z: q.z + dz * (q.hd + CALCADA + RUA_HW) };
        expect(ruas.some((r) => hits(r, { ...pista, hw: 0, hd: 0 }))).toBe(true);
      }
  });

  it('semáforo em todo cruzamento (menos nas quatro curvas) e carro parado fora das faixas de pedestre', () => {
    // 39 cruzamentos de 4 braços e 36 de 3 (cada bloco 2 × 2, Castelão e shopping, come um e corta um braço de quatro).
    expect(map.circles.filter((c) => c.kind === 'semaforo')).toHaveLength(39 * 4 + 36 * 3);
    const carros = map.boxes.filter((b) => b.kind === 'carro');
    expect(carros.length).toBeGreaterThan(40);
    for (const f of map.decor!.filter((d) => d.kind === 'faixa-pedestre')) {
      const area = { x: f.x, z: f.z, hw: (f.rot ? f.d : f.w) / 2, hd: (f.rot ? f.w : f.d) / 2 };
      for (const c of [...carros, ...map.carSpawns!.map((v) => ({ ...v, hw: 1.3, hd: 1.3 }))]) expect(hits(c, area)).toBe(false);
    }
    for (const v of map.carSpawns!) expect(carros.some((c) => hits(c, { ...v, hw: 1, hd: 1 }))).toBe(false);
  });
});

describe('cartão de local', () => {
  it('bairro pela sede mais perto, centro, orla e regiões: oeste (+x) é Caucaia, sul é Pacajus', () => {
    expect(cityPlace({ x: -110, z: 100 }).bairro).toBe('Aldeota');
    expect(cityPlace({ x: 110, z: -125 }).bairro).toBe('Parangaba');
    expect(cityPlace({ x: 0, z: 0 }).bairro).toBe('Centro');
    expect(cityPlace({ x: 20, z: 320 })).toEqual({ bairro: 'Praia de Iracema', perto: 'Av. Beira-Mar' });
    expect(cityPlace({ x: 60, z: 200 }).bairro).toBe('Beira-Mar');
    expect(cityPlace({ x: 280, z: 0 }).bairro).toBe('Caucaia');
    expect(cityPlace({ x: 280, z: 250 }).bairro).toBe('Paracuru');
    expect(cityPlace({ x: -280, z: 0 }).bairro).toBe('Aquiraz');
    expect(cityPlace({ x: 0, z: -280 }).bairro).toBe('Pacajus');
  });

  it('campo de futebol só no Castelão, no Raimundão e num quarteirão comum, fora as sedes', () => {
    const noChao = generateMap(42, 'cidade').decor!.filter((d) => d.kind === 'campinho' && d.h === 0);
    expect(noChao).toHaveLength(3);
  });

  it('dá para entrar no Castelão pelos quatro túneis, e só por eles', () => {
    const { stadium: st, boxes, circles, water } = generateMap(42, 'cidade');
    const livre = (dx: number, dz: number) => navClear({ boxes, circles, water }, { x: st.x + dx, z: st.z + dz }, st, 1.5);
    for (const [dx, dz] of [[68, 0], [-68, 0], [0, 68], [0, -68]] as const) expect(livre(dx, dz), `${dx},${dz}`).toBe(true);
    for (const [dx, dz] of [[50, 50], [-50, 50], [60, 20], [20, -60]] as const) expect(livre(dx, dz), `${dx},${dz}`).toBe(false);
  });

  it('quarteirões cobrem a grade inteira', () => {
    expect(cityBlocks()).toHaveLength(8 * 8 - 6); // o Castelão e o shopping valem por quatro cada
  });
});
