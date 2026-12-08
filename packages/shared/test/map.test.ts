import { describe, expect, it } from 'vitest';
import { createSim, type Box, GALPAO, generateMap, MAP_SIZES, mapSizeFor, MATCH_SIZES, inRect, resolveCircleCollision, segmentBoxHit, simSedes, spawnPoint, type Vec2 } from '../src';

const SEEDS = [1, 42, 1234, 99991, 2 ** 30];
const insideBox = (p: Vec2, b: Box, pad = 0) => Math.abs(p.x - b.x) < b.hw + pad && Math.abs(p.z - b.z) < b.hd + pad;

describe('galpões', () => {
  it('nenhum obstáculo solto dentro do galpão', () => {
    for (const seed of SEEDS) {
      const map = generateMap(seed);
      for (const sd of map.sedes) {
        const a = sd.area;
        const intruders = map.boxes.filter(
          (b) => b.kind !== 'galpao' && b.kind !== 'barraca' && b.kind !== 'movel' && Math.abs(b.x - a.x) < a.hw + b.hw && Math.abs(b.z - a.z) < a.hd + b.hd,
        );
        expect(intruders).toEqual([]);
      }
    }
  });

  it('portões livres por dentro e por fora', () => {
    for (const seed of SEEDS) {
      const map = generateMap(seed);
      for (const sd of map.sedes) {
        for (const door of sd.doors) {
          for (const p of [door.inside, door.outside]) expect(map.boxes.some((b) => insideBox(p, b, 0.4))).toBe(false);
        }
      }
    }
  });

  it('25 spawns por time dentro da sede, sem obstáculo e sem um em cima do outro', () => {
    const map = generateMap(7);
    const s = createSim([], { sedes: simSedes(map) });
    for (const team of [0, 1] as const) {
      const pts = Array.from({ length: 25 }, (_, i) => spawnPoint(s, team, i));
      for (const p of pts) {
        expect(inRect(p, map.sedes[team]!.area)).toBe(true);
        const moved = { ...p };
        resolveCircleCollision(moved, 0.4, map);
        expect(Math.hypot(moved.x - p.x, moved.z - p.z)).toBeLessThan(1e-6);
      }
      for (let i = 0; i < pts.length; i++)
        for (let j = i + 1; j < pts.length; j++) expect(Math.hypot(pts[i]!.x - pts[j]!.x, pts[i]!.z - pts[j]!.z)).toBeGreaterThan(1);
    }
  });
});

describe('dominações', () => {
  it('lugares com nome, dentro do mapa, fora das sedes e com espaço livre para ficar', () => {
    for (const size of ['pequeno', 'medio', 'grande'] as const) {
      for (const seed of SEEDS) {
        const map = generateMap(seed, size);
        const ids = map.controlPoints.map((d) => d.id);
        expect(new Set(ids).size).toBe(ids.length);
        expect(ids.length).toBeGreaterThanOrEqual(3);
        for (const d of map.controlPoints) {
          expect(d.nome.length).toBeGreaterThan(3);
          for (const r of d.area) {
            expect(Math.abs(r.x) + r.hw).toBeLessThanOrEqual(map.halfW);
            expect(Math.abs(r.z) + r.hd).toBeLessThanOrEqual(map.halfD);
            for (const sd of map.sedes) expect(Math.abs(r.x - sd.area.x) < r.hw + sd.area.hw && Math.abs(r.z - sd.area.z) < r.hd + sd.area.hd).toBe(false);
          }
          // Pelo menos 30 m² onde dá para ficar de pé (não é só capô de carro).
          let free = 0;
          for (const r of d.area)
            for (let x = r.x - r.hw + 0.5; x < r.x + r.hw; x += 1)
              for (let z = r.z - r.hd + 0.5; z < r.z + r.hd; z += 1) if (!map.boxes.some((b) => insideBox({ x, z }, b, 0.35))) free++;
          expect(free).toBeGreaterThanOrEqual(30);
        }
      }
    }
  });
});

describe('segmentBoxHit (câmera)', () => {
  const wall: Box = { x: 5, z: 0, hw: 0.5, hd: 5, h: 3, kind: 'muro', color: '#000' };

  it('para antes da parede', () => {
    const t = segmentBoxHit([wall], { x: 0, y: 1.5, z: 0 }, { x: 10, y: 1.5, z: 0 });
    expect(t).toBeCloseTo(0.45, 5);
  });

  it('livre quando passa por cima ou ao lado', () => {
    expect(segmentBoxHit([wall], { x: 0, y: 4, z: 0 }, { x: 10, y: 4, z: 0 })).toBe(1);
    expect(segmentBoxHit([wall], { x: 0, y: 1, z: 8 }, { x: 10, y: 1, z: 8 })).toBe(1);
    expect(segmentBoxHit([wall], { x: 0, y: 1, z: 0 }, { x: 3, y: 1, z: 0 })).toBe(1);
  });

  it('câmera no spawn não fica atrás da parede do fundo', () => {
    const map = generateMap(3);
    for (const sd of map.sedes) {
      // Câmera a 4,4 m atrás do jogador, olhando para o portão (centro do mapa).
      const back = Math.sign(sd.spawn.x);
      const t = segmentBoxHit(map.boxes, { x: sd.spawn.x, y: 1.65, z: sd.spawn.z }, { x: sd.spawn.x + back * 4.4, y: 2.7, z: sd.spawn.z });
      expect(t).toBe(1);
    }
  });
});

describe('mapa menor (150 × 80 m)', () => {
  /** Grade de 0,5 m: uma célula é andável se um lutador (r = 0,4) parado nela não é empurrado. */
  function reachable(map: ReturnType<typeof generateMap>, from: Vec2): (p: Vec2) => boolean {
    const cell = 0.5;
    const nx = Math.floor((map.halfW * 2) / cell);
    const nz = Math.floor((map.halfD * 2) / cell);
    const idx = (p: Vec2) => Math.floor((p.x + map.halfW) / cell) + Math.floor((p.z + map.halfD) / cell) * nx;
    const free = (i: number) => {
      const p = { x: (i % nx) * cell - map.halfW + cell / 2, z: Math.floor(i / nx) * cell - map.halfD + cell / 2 };
      const q = { ...p };
      resolveCircleCollision(q, 0.4, map);
      return Math.hypot(q.x - p.x, q.z - p.z) < 1e-6;
    };
    const seen = new Uint8Array(nx * nz);
    const queue = [idx(from)];
    seen[queue[0]!] = 1;
    while (queue.length) {
      const i = queue.pop()!;
      const x = i % nx;
      for (const j of [x > 0 ? i - 1 : -1, x < nx - 1 ? i + 1 : -1, i - nx, i + nx]) {
        if (j < 0 || j >= nx * nz || seen[j] || !free(j)) continue;
        seen[j] = 1;
        queue.push(j);
      }
    }
    return (p) => seen[idx(p)] === 1;
  }

  const someIn = (ok: (p: Vec2) => boolean, area: { x: number; z: number; hw: number; hd: number }[]) =>
    area.some((r) => {
      for (let x = r.x - r.hw + 0.5; x < r.x + r.hw; x += 1) for (let z = r.z - r.hd + 0.5; z < r.z + r.hd; z += 1) if (ok({ x, z })) return true;
      return false;
    });

  it('do spawn de cada time dá para chegar a todas as dominações e ao galpão rival', () => {
    for (const seed of SEEDS.slice(0, 3)) {
      const map = generateMap(seed);
      for (const sd of map.sedes) {
        const ok = reachable(map, sd.spawn);
        for (const cp of map.controlPoints) expect(someIn(ok, cp.area)).toBe(true);
        for (const other of map.sedes) expect(ok(other.spawn)).toBe(true);
      }
    }
  });

  it('pequeno e grande: do spawn dá para chegar às dominações e ao galpão rival', () => {
    for (const size of ['pequeno', 'grande'] as const) {
      const map = generateMap(7, size);
      for (const sd of map.sedes) {
        const ok = reachable(map, sd.spawn);
        for (const cp of map.controlPoints) expect(someIn(ok, cp.area)).toBe(true);
        for (const other of map.sedes) expect(ok(other.spawn)).toBe(true);
      }
    }
  });

  it('nenhum obstáculo fora dos limites e as três zonas são diferentes', () => {
    const map = generateMap(42);
    for (const b of map.boxes) if (b.kind !== 'grade' && b.kind !== 'muro') {
      expect(Math.abs(b.x) + b.hw).toBeLessThanOrEqual(map.halfW);
      expect(Math.abs(b.z) + b.hd).toBeLessThanOrEqual(map.halfD);
    }
    const around = (x: number, kind: string) => map.boxes.filter((b) => b.kind === kind && Math.abs(b.x - x) < 14).length;
    expect(around(-28, 'carro')).toBeGreaterThan(10);
    expect(around(28, 'barraca')).toBeGreaterThan(10);
    expect(around(0, 'carro') + around(0, 'barraca')).toBeLessThan(around(-28, 'carro'));
  });
});

describe('mapas por tamanho de sala (1×1 e 5×5 pequeno, 10×10 médio, 20×20 grande)', () => {
  it('cada tamanho de sala escolhe o mapa', () => {
    expect(MATCH_SIZES.map(mapSizeFor)).toEqual(['pequeno', 'pequeno', 'medio', 'grande']);
  });

  for (const size of ['pequeno', 'grande'] as const) {
    it(`${size}: tudo dentro dos limites, spawn/portões livres e corredores sem obstáculo`, () => {
      for (const seed of [1, 2, 3]) {
        const map = generateMap(seed, size);
        expect(map.halfW).toBe(MAP_SIZES[size].halfW);
        for (const b of map.boxes) if (b.kind !== 'grade' && b.kind !== 'muro') {
          expect(Math.abs(b.x) + b.hw).toBeLessThanOrEqual(map.halfW);
          expect(Math.abs(b.z) + b.hd).toBeLessThanOrEqual(map.halfD);
        }
        const pts = [...map.sedes.flatMap((sd) => [sd.spawn, sd.flag, ...sd.doors.flatMap((d) => [d.outside, d.inside])])];
        for (const pt of pts) {
          const p = { ...pt };
          resolveCircleCollision(p, 0.35, map);
          expect(p).toEqual(pt);
        }
        // Corredor dos bots: de uma ponta à outra das fileiras sem bater em caixa.
        const end = map.halfW - 30;
        for (const z of map.lanes) expect(segmentBoxHit(map.boxes, { x: -end, y: 1, z }, { x: end, y: 1, z })).toBe(1);
      }
    });
  }

  it('pequeno tem 3 dominações, longe do portão dos galpões; grande tem mais fileiras de carro que o médio', () => {
    const small = generateMap(1, 'pequeno');
    expect(small.controlPoints).toHaveLength(3);
    const front = small.halfW - GALPAO.hw - 3 - GALPAO.hw;
    for (const cp of small.controlPoints) for (const r of cp.area) expect(Math.abs(r.x) + r.hw).toBeLessThan(front - 2);
    const cars = (size: 'medio' | 'grande') => generateMap(1, size).boxes.filter((b) => b.kind === 'carro').length;
    expect(cars('grande')).toBeGreaterThan(cars('medio') * 1.5);
  });
});
