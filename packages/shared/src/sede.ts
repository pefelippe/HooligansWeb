import type { TeamSide, Vec2 } from './combat/types';
import type { Box, Decor, GameMap, Rect, SedeDef } from './map';
import { TORCIDAS } from './torcidas';

// Sede duplex (projeto "Complexo da sede"): terreno murado com uma única entrada, o portão só de membros.
// Coordenadas do projeto: d ao longo do terreno a partir do portão (0..len), e de norte a sul (0..dep).
//
//   d=0 portão ─ estacionamento (vagas nos muros N/S) ─ pátio (garagem, carro e moto) ─ galpão de 2 andares ─ d=len
//
// O galpão (até 48 × 40 m) encosta no fundo; vão, escadas, salas e móveis ficam relativos a ele, então o
// mesmo projeto cabe em lotes diferentes (no mínimo 58 × 44 m). O galpão fica do lado `side` em X.

/** Medidas fixas (m). O térreo vai até a laje; o andar de cima começa em `floor`. */
export const DUPLEX = {
  /** Piso do andar de cima: 16 degraus de 0,28 (abaixo do STEP_UP, sobe andando). */
  floor: 4.48,
  slab: 0.3,
  /** Topo das paredes do andar de cima (telhado vazado, só treliças). */
  top: 9,
  steps: 16,
  muro: 2.4,
  /** Guarda-corpo (dá para pular por cima). */
  rail: 1.1,
  minLen: 58,
  minDep: 44,
} as const;

type R = [d0: number, d1: number, e0: number, e1: number];

/** Planta do duplex para um lote de `len` × `dep` m (d × e). Usada pelo servidor (colisão) e pelo cliente (desenho). */
export function duplexLayout(len: number, dep: number) {
  if (len < DUPLEX.minLen || dep < DUPLEX.minDep) throw new Error(`lote pequeno para a sede: ${len} × ${dep}`);
  const ec = dep / 2;
  const GW = Math.max(30, Math.min(48, len - 28));
  const GD = 40;
  const g = { d0: len - GW, d1: len, e0: ec - GD / 2, e1: ec + GD / 2 };
  const vao = { d0: g.d0 + 0.33 * GW, d1: g.d0 + 0.69 * GW, e0: g.e0 + 11, e1: g.e1 - 11 };
  return {
    len,
    dep,
    /** Linha do meio: portão de membros, portão do galpão e nascimento. */
    ec,
    galpao: g,
    /** Portões (de membros e do galpão): 10 m. */
    gate: { e0: ec - 5, e1: ec + 5 },
    vao,
    sacada: { d0: g.d0 - 4, d1: g.d0, e0: ec - 14, e1: ec + 14 },
    /** Portas de vidro do andar de cima para a sacada. */
    vidro: { e0: ec - 9, e1: ec + 9 },
    patio: { d0: g.d0 - 12.5, d1: g.d0 },
    /** Frente das salas do fundo (diretoria ao norte, vestiário ao sul). */
    salas: Math.max(vao.d1 + 2, g.d1 - 13),
    atelie: { d1: vao.d0 - 3, e1: g.e0 + 10 },
    /** Portas de fuga nas laterais. */
    fuga: { d0: g.d0 + GW / 2 - 2, d1: g.d0 + GW / 2 + 2 },
    /** Escadas: footprint e o e do pé (degrau 0). */
    stairs: [
      { d0: vao.d0 - 6, d1: vao.d0 - 2.5, e0: vao.e1 - 1, e1: vao.e1 + 6, foot: vao.e1 - 1 },
      { d0: vao.d1 - 5, d1: vao.d1 - 1.5, e0: vao.e0 - 9, e1: vao.e0 - 2, foot: vao.e0 - 2 },
    ],
    spawn: { d: g.d1 - 12, e: ec },
    flag: { d: (vao.d0 + vao.d1) / 2, e: ec },
  };
}
export type DuplexLayout = ReturnType<typeof duplexLayout>;

/** Do projeto (d, e) para o mundo, no lote `lot` com o galpão do lado `side`. */
export function duplexPoint(lot: Rect, side: -1 | 1, d: number, e: number): Vec2 {
  return { x: lot.x + side * (d - lot.hw), z: lot.z + lot.hd - e };
}

/** Retângulo do projeto (d0..d1 × e0..e1) no mundo. */
export function duplexRect(lot: Rect, side: -1 | 1, d0: number, d1: number, e0: number, e1: number): Rect {
  const c = duplexPoint(lot, side, (d0 + d1) / 2, (e0 + e1) / 2);
  return { x: c.x, z: c.z, hw: (d1 - d0) / 2, hd: (e1 - e0) / 2 };
}

const hit = (a: R, b: R) => a[0] < b[1] && a[1] > b[0] && a[2] < b[3] && a[3] > b[2];

/** Retângulo menos os buracos (os pedaços que sobram, sem sobreposição). */
function minus(r: R, holes: readonly R[]): R[] {
  const h = holes.find((q) => hit(q, r));
  if (!h) return [r];
  const [d0, d1, e0, e1] = r;
  const a = Math.max(d0, h[0]);
  const b = Math.min(d1, h[1]);
  const parts: R[] = [
    [d0, a, e0, e1],
    [b, d1, e0, e1],
    [a, b, e0, Math.max(e0, h[2])],
    [a, b, Math.min(e1, h[3]), e1],
  ];
  return parts.filter((p) => p[1] - p[0] > 1e-6 && p[3] - p[2] > 1e-6).flatMap((p) => minus(p, holes));
}

const PARKED = ['#c0c4cc', '#1d1f24', '#f2f2f2', '#8b1e2d', '#5d6670', '#d9cfb6', '#2e5e3e', '#1f3f7a', '#a8742a'];

/**
 * Monta a sede duplex da torcida `team` no lote `lot` (inteiro), com o galpão do lado `side` em X e o portão
 * de membros do outro. Empurra caixas, decoração, piso e os veículos fixos da torcida; devolve a SedeDef.
 */
export function sedeDuplexAt(
  team: TeamSide,
  out: { boxes: Box[]; decor: Decor[]; ground: NonNullable<GameMap['ground']>; carSpawns: NonNullable<GameMap['carSpawns']> },
  lot: Rect,
  side: -1 | 1,
): SedeDef {
  const L = duplexLayout(lot.hw * 2, lot.hd * 2);
  const { floor: F, slab, top, muro: M } = DUPLEX;
  const { len, dep, ec, galpao: G, gate, vao, sacada: S, patio, salas: rd } = L;
  const P = (d: number, e: number) => duplexPoint(lot, side, d, e);
  const add = (r: R, h: number, kind: Box['kind'], color: string, extra: Partial<Box> = {}) =>
    out.boxes.push({ ...duplexRect(lot, side, ...r), h, kind, color, team, ...extra });
  const up = (r: R, h: number, kind: Box['kind'], color: string, extra: Partial<Box> = {}) => add(r, F + h, kind, color, { y0: F, ...extra });
  const parede = TORCIDAS[team]?.cores[0] ?? '#777777';
  const reboco = '#e6e0d3';
  /** Térreo ocupado (móveis, carros, ônibus): peça que bateria em outra fica de fora. */
  const used: R[] = [
    [G.d0, G.d1, G.e0, G.e0 + 0.6], [G.d0, G.d1, G.e1 - 0.6, G.e1], [G.d0, G.d0 + 0.6, G.e0, G.e1],
    ...L.stairs.map((s): R => [s.d0, s.d1, s.e0, s.e1]),
    // Corredor do meio (portão → nascimento), portas de fuga e garagem ficam livres.
    [0, len, ec - 3, ec + 3],
    [L.fuga.d0 - 1, L.fuga.d1 + 1, 0, dep],
    [patio.d0, patio.d1, 0, dep],
  ];
  const place = (r: R, h: number, kind: Box['kind'], color: string, extra: Partial<Box> = {}): boolean => {
    if (used.some((u) => hit(u, r))) return false;
    used.push(r);
    add(r, h, kind, color, extra);
    return true;
  };
  const movel = (rs: R[], h: number, m: Box['movel']) => rs.some((r) => place(r, h, 'movel', '#555', { movel: m }));

  // ------------------------------------------------ muro do complexo e o portão de membros
  add([0, len, 0, 0.6], M, 'muro', '#d4cec2');
  add([0, len, dep - 0.6, dep], M, 'muro', '#d4cec2');
  add([len - 0.6, len, 0.6, dep - 0.6], M, 'muro', '#d4cec2');
  add([0, 0.6, 0.6, gate.e0], M, 'muro', '#d4cec2');
  add([0, 0.6, gate.e1, dep - 0.6], M, 'muro', '#d4cec2');
  // Portão de correr: sólido para as outras torcidas; a desta passa (a pé e de carro). Tiro e visão passam (é grade).
  add([0, 0.6, gate.e0, gate.e1], M, 'portao', '#f2c94c', { onlyTeam: team });
  // Guarita com o leitor, do lado de dentro.
  place([1, 5, ec - 10.5, ec - 6], 2.8, 'muro', '#e9e4d8');

  // ------------------------------------------------ galpão: térreo (paredes até a laje; o fundo vai até o telhado)
  const g = F - slab;
  add([G.d0, G.d0 + 0.6, G.e0, gate.e0], g, 'galpao', parede);
  add([G.d0, G.d0 + 0.6, gate.e1, G.e1], g, 'galpao', parede);
  for (const [e0, e1] of [[G.e0, G.e0 + 0.6], [G.e1 - 0.6, G.e1]] as const) {
    add([G.d0 + 0.6, L.fuga.d0, e0, e1], g, 'galpao', parede);
    add([L.fuga.d1, G.d1 - 0.6, e0, e1], g, 'galpao', parede);
  }
  add([G.d1 - 0.6, G.d1, G.e0, G.e1], top, 'galpao', parede);

  // Laje: o galpão menos o vão e as escadas; a sacada sai para o pátio, em duas colunas.
  const holes: R[] = [[vao.d0, vao.d1, vao.e0, vao.e1], ...L.stairs.map((s): R => [s.d0, s.d1, s.e0, s.e1])];
  for (const r of minus([G.d0, G.d1 - 0.6, G.e0, G.e1], holes)) add(r, F, 'laje', '#b9b3a7', { y0: g });
  add([S.d0, S.d1, S.e0, S.e1], F, 'laje', '#b9b3a7', { y0: g });
  for (const e of [S.e0, S.e1 - 0.3]) add([S.d0, S.d0 + 0.3, e, e + 0.3], g, 'muro', '#b9b3a7');

  // Escadas: degraus maciços de 0,28 m, do pé até a laje.
  for (const s of L.stairs) {
    const n = DUPLEX.steps;
    const t = (s.e1 - s.e0) / n;
    const dir = s.foot === s.e0 ? 1 : -1;
    for (let k = 0; k < n; k++) {
      const a = s.foot + dir * k * t;
      const b = a + dir * t;
      add([s.d0, s.d1, Math.min(a, b), Math.max(a, b)], ((k + 1) * F) / n, 'laje', '#b9b3a7');
    }
  }

  // Guarda-corpo da sacada e do vão.
  const rail = (r: R) => up(r, DUPLEX.rail, 'grade', '#2b303a');
  rail([S.d0, S.d0 + 0.1, S.e0, S.e1]);
  rail([S.d0 + 0.1, S.d1, S.e0, S.e0 + 0.1]);
  rail([S.d0 + 0.1, S.d1, S.e1 - 0.1, S.e1]);
  rail([vao.d0, vao.d1, vao.e0, vao.e0 + 0.1]);
  rail([vao.d0, vao.d1, vao.e1 - 0.1, vao.e1]);
  rail([vao.d0, vao.d0 + 0.1, vao.e0 + 0.1, vao.e1 - 0.1]);
  rail([vao.d1 - 0.1, vao.d1, vao.e0 + 0.1, vao.e1 - 0.1]);

  // ------------------------------------------------ andar de cima: paredes, portas de vidro para a sacada e as salas
  const H = top - F;
  up([G.d0, G.d0 + 0.6, G.e0, L.vidro.e0], H, 'galpao', parede);
  up([G.d0, G.d0 + 0.6, L.vidro.e1, G.e1], H, 'galpao', parede);
  up([G.d0 + 0.6, G.d1 - 0.6, G.e0, G.e0 + 0.6], H, 'galpao', parede);
  up([G.d0 + 0.6, G.d1 - 0.6, G.e1 - 0.6, G.e1], H, 'galpao', parede);
  const sala = (r: R) => up(r, 3, 'muro', reboco);
  // Diretoria (fundo, norte) e vestiário (fundo, sul), porta de 2,5 m para o meio.
  sala([rd, rd + 0.3, G.e0 + 0.6, G.e0 + 4]);
  sala([rd, rd + 0.3, G.e0 + 6.5, vao.e0 - 0.5]);
  sala([rd, G.d1 - 0.6, vao.e0 - 0.5, vao.e0 - 0.2]);
  sala([rd, rd + 0.3, vao.e1 + 0.2, G.e1 - 7]);
  sala([rd, rd + 0.3, G.e1 - 4.5, G.e1 - 0.6]);
  sala([rd, G.d1 - 0.6, vao.e1 + 0.2, vao.e1 + 0.5]);
  // Ateliê de faixas (frente, norte).
  const at = L.atelie;
  const mid = (G.d0 + at.d1) / 2;
  sala([G.d0 + 0.6, mid - 1.25, at.e1, at.e1 + 0.3]);
  sala([mid + 1.25, at.d1, at.e1, at.e1 + 0.3]);
  sala([at.d1, at.d1 + 0.3, G.e0 + 0.6, at.e1 + 0.3]);
  up([rd + 3, Math.min(rd + 9, G.d1 - 2), G.e0 + 3.5, G.e0 + 6.5], 0.8, 'movel', '#555', { movel: 'mesa' });
  up([rd + 1.5, G.d1 - 0.6, G.e1 - 2, G.e1 - 0.6], 2, 'movel', '#555', { movel: 'armario' });

  // ------------------------------------------------ móveis do térreo (o cliente desenha cada peça)
  movel([[G.d0 + 3.5, Math.min(G.d0 + 15, vao.d1 - 6), G.e0 + 2.5, G.e0 + 7]], 0.9, 'bateria');
  movel([[G.d0 + 2, G.d0 + 9, G.e1 - 3.8, G.e1 - 1.2]], 2.2, 'prateleira');
  const s1 = L.stairs[0]!;
  movel([[s1.d0 - 5.6, s1.d0 - 1, vao.e1 - 1.5, vao.e1 + 1.1], [vao.d0, vao.d0 + 4.6, vao.e1 - 3.6, vao.e1 - 1]], 0.85, 'sinuca');
  movel([[G.d0 + 1.4, G.d0 + 3, ec - 9.4, ec - 7.8]], 1.2, 'engradados');
  movel([[G.d0 + 3.2, G.d0 + 4.8, ec - 9.4, ec - 7.8]], 1.2, 'engradados');
  movel([[G.d0 + 1.4, G.d0 + 3, ec + 6.2, ec + 7.8]], 1.2, 'engradados');
  // Loja · bar (balcão em L, fundo norte) e descanso (sofás em U e TV, fundo sul).
  movel([[G.d1 - 11, G.d1 - 2.5, G.e0 + 2, G.e0 + 3.6]], 1.1, 'balcao');
  movel([[G.d1 - 4.1, G.d1 - 2.5, G.e0 + 3.6, G.e0 + 11]], 1.1, 'balcao');
  movel([[G.d1 - 13, G.d1 - 3.5, G.e1 - 3.4, G.e1 - 1.8]], 0.85, 'sofa');
  movel([[G.d1 - 13, G.d1 - 11.4, G.e1 - 11, G.e1 - 3.4]], 0.85, 'sofa');
  movel([[G.d1 - 5.1, G.d1 - 3.5, G.e1 - 11, G.e1 - 3.4]], 0.85, 'sofa');
  movel([[G.d1 - 10, G.d1 - 6.5, G.e1 - 11.8, G.e1 - 11.3]], 1.7, 'tv');

  // ------------------------------------------------ estacionamento: ônibus no fundo, vagas nos muros N e S
  const busAt: R[] = [[patio.d0 - 19.5, patio.d0 - 2.5, dep - 5, dep - 1], [len - 19, len - 2, dep - 5, dep - 1]];
  busAt.some((r) => r[0] > 6 && (r[0] > G.d0 - 1 ? dep - G.e1 >= 6 : true) && place(r, 3.4, 'onibus', parede));
  out.ground.push({ kind: 'asfalto', ...duplexRect(lot, side, 0.6, patio.d0, 0.6, dep - 0.6) });
  for (let i = 0, d = 8.4; d + 1.4 <= patio.d0 - 1; i++, d += 2.8) {
    if (i % 4 !== 2) place([d - 0.95, d + 0.95, 1.6, 6], 1.45, 'carro', PARKED[i % PARKED.length]!);
    if (i % 3 !== 1) place([d - 0.95, d + 0.95, dep - 6, dep - 1.6], 1.45, 'carro', PARKED[(i + 5) % PARKED.length]!);
  }
  for (const e of [dep - 3, dep - 3.5]) out.decor.push({ kind: 'arvore', ...P(patio.d0 + (e === dep - 3 ? 3.5 : 9), e), w: 4, d: 4, h: 6 });

  // ------------------------------------------------ veículos fixos e garagem (no pátio, fora do corredor do meio)
  const yaw = -side * (Math.PI / 2); // de frente para o portão de membros
  const pd = (patio.d0 + patio.d1 - 4) / 2;
  out.carSpawns.push({ ...P(pd, ec - 14), yaw, kind: 'carro', team }, { ...P(pd, ec - 8.5), yaw, kind: 'moto', team });
  // No estacionamento, fora das vagas, da guarita e do corredor: tanque e Kombi, o heliponto (com folga para o
  // rotor, sem laje em cima) e a bicicleta junto do portão. Meias-medidas (hd ao longo de d, hw em e) com folga.
  const extra: [NonNullable<typeof out.carSpawns[number]['kind']>, number, number, number, number][] = [
    ['tanque', 10.5, ec - 17, 3.2, 1.8],
    ['helicoptero', 9.5, ec + 10, 4, 3],
    ['van', 10, ec + 18, 2.6, 1.1],
    ['bicicleta', 3, ec + 6.5, 0.9, 0.35],
  ];
  for (const [kind, d, e, hd, hw] of extra) {
    const r: R = [d - hd, d + hd, e - hw, e + hw];
    if (r[2] < 0.6 || r[3] > dep - 0.6 || used.some((u) => hit(u, r))) continue;
    used.push(r);
    out.carSpawns.push({ ...P(d, e), yaw, kind, team });
  }

  return {
    team,
    side,
    spawn: P(L.spawn.d, L.spawn.e),
    flag: P(L.flag.d, L.flag.e),
    // O complexo murado inteiro é a sede (loja, cura; bots não caçam quem está na própria); o dano fica perto do nascimento.
    area: duplexRect(lot, side, 0.6, len - 0.6, 0.6, dep - 0.6),
    // Uma entrada só: o portão de membros, na linha do meio (a mesma do portão do galpão e do nascimento).
    doors: [{ outside: P(-4, ec), inside: P(6, ec) }],
    garage: { ...duplexRect(lot, side, patio.d0 + 0.5, patio.d1 - 4.5, ec + 6.5, ec + 15.5), yaw },
    duplex: { x: lot.x, z: lot.z, hw: lot.hw, hd: lot.hd },
  };
}
