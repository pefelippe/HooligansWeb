import type { TeamSide, Vec2 } from './combat/types';
import type { Box, Decor, GameMap, Rect, SedeDef } from './map';
import { TORCIDAS } from './torcidas';

// Sede de 3 andares (projeto "Complexo da sede"): galpão no térreo, depósito de mantimentos no 2º e
// recreação a céu aberto no 3º (campinho, churrasqueira e mirante). Terreno murado com uma única entrada, o portão só de membros.
// Coordenadas do projeto: d ao longo do terreno a partir do portão (0..len), e de norte a sul (0..dep).
//
//   d=0 portão ─ estacionamento ─ pátio (garagem, carro e moto) ─ prédio de 3 andares ─ d=len
//
// O galpão (até 48 × 40 m) encosta no fundo; vão, escadas, salas e móveis ficam relativos a ele, então o
// mesmo projeto cabe em lotes diferentes (no mínimo 58 × 44 m). O galpão fica do lado `side` em X.

/** Medidas fixas (m). O térreo vai até a laje; o andar de cima começa em `floor`. */
export const DUPLEX = {
  /** Piso do andar de cima: 16 degraus de 0,28 (abaixo do STEP_UP, sobe andando). */
  floor: 4.48,
  slab: 0.3,
  /** Piso do 3º andar (laje de cobertura). */
  top: 8.96,
  /** Altura do mirante acima do 3º andar (8 degraus de 0,28). */
  mirante: 2.24,
  steps: 16,
  muro: 2.4,
  /** Guarda-corpo (dá para pular por cima). */
  rail: 1.1,
  minLen: 58,
  minDep: 44,
} as const;

/** Busto da sede (m): altura do pedestal e da peça em cima dele. */
export const BUSTO = { base: 1.1, altura: 1.7 } as const;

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
    patio: { d0: g.d0 - 12.5, d1: g.d0 },
    /** Portas de fuga nas laterais. */
    fuga: { d0: g.d0 + GW / 2 - 2, d1: g.d0 + GW / 2 + 2 },
    /** Escadas: footprint e o e do pé (degrau 0). */
    stairs: [
      { d0: vao.d0 - 6, d1: vao.d0 - 2.5, e0: vao.e1 - 1, e1: vao.e1 + 6, foot: vao.e1 - 1 },
      { d0: vao.d1 - 5, d1: vao.d1 - 1.5, e0: vao.e0 - 9, e1: vao.e0 - 2, foot: vao.e0 - 2 },
    ],
    /** Escadas do 2º para o 3º andar, uma de cada lado do vão. */
    stairs2: [
      { d0: vao.d1 - 5, d1: vao.d1 - 1.5, e0: vao.e1 + 1, e1: vao.e1 + 8, foot: vao.e1 + 1 },
      { d0: vao.d0 - 1.5, d1: vao.d0 + 2, e0: vao.e0 - 8, e1: vao.e0 - 1, foot: vao.e0 - 1 },
    ],
    /** 3º andar: campinho no meio e mirante no canto do fundo, ao sul (escada a partir do campinho). */
    campinho: { d0: g.d0 + 1.5, d1: g.d1 - 1.5, e0: ec - 8, e1: ec + 8 },
    mirante: { d0: g.d1 - 7, d1: g.d1 - 0.3, e0: g.e1 - 7, e1: g.e1 - 0.3 },
    spawn: { d: g.d1 - 12, e: ec },
    flag: { d: (vao.d0 + vao.d1) / 2, e: ec },
    /** Busto na entrada do galpão, ao lado do corredor do meio. */
    busto: { d: g.d0 + 8, e: ec + 4.2 },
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

/**
 * Monta a sede da torcida `team` no lote `lot` (inteiro), com o galpão do lado `side` em X e o portão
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
  const { len, dep, ec, galpao: G, gate, vao, patio } = L;
  const P = (d: number, e: number) => duplexPoint(lot, side, d, e);
  const add = (r: R, h: number, kind: Box['kind'], color: string, extra: Partial<Box> = {}) =>
    out.boxes.push({ ...duplexRect(lot, side, ...r), h, kind, color, team, ...extra });
  const up = (r: R, h: number, kind: Box['kind'], color: string, extra: Partial<Box> = {}) => add(r, F + h, kind, color, { y0: F, ...extra });
  const parede = TORCIDAS[team]?.cores[0] ?? '#777777';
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
  // No fundo, só dos lados do prédio: atrás dele o muro ocuparia o mesmo lugar da parede (piscava).
  add([len - 0.6, len, 0.6, G.e0], M, 'muro', '#d4cec2');
  add([len - 0.6, len, G.e1, dep - 0.6], M, 'muro', '#d4cec2');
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
  add([G.d1 - 0.6, G.d1, G.e0, G.e1], top - slab, 'galpao', parede);

  // Laje: o galpão menos o vão e as escadas (sem sacada: a fachada do 2º andar é parede).
  const holes: R[] = [[vao.d0, vao.d1, vao.e0, vao.e1], ...L.stairs.map((s): R => [s.d0, s.d1, s.e0, s.e1])];
  for (const r of minus([G.d0, G.d1 - 0.6, G.e0, G.e1], holes)) add(r, F, 'laje', '#b9b3a7', { y0: g });

  // Escadas: degraus maciços de 0,28 m, do pé até a laje.
  const escada = (s: { d0: number; d1: number; e0: number; e1: number; foot: number }, base: number, rise: number, n: number) => {
    const t = (s.e1 - s.e0) / n;
    const dir = s.foot === s.e0 ? 1 : -1;
    for (let k = 0; k < n; k++) {
      const a = s.foot + dir * k * t;
      const b = a + dir * t;
      add([s.d0, s.d1, Math.min(a, b), Math.max(a, b)], base + ((k + 1) * rise) / n, 'laje', '#b9b3a7', base ? { y0: base } : {});
    }
  };
  for (const s of L.stairs) escada(s, 0, F, DUPLEX.steps);
  for (const s of L.stairs2) escada(s, F, top - F, DUPLEX.steps);

  // Guarda-corpo do vão.
  const rail = (r: R) => up(r, DUPLEX.rail, 'grade', '#2b303a');
  rail([vao.d0, vao.d1, vao.e0, vao.e0 + 0.1]);
  rail([vao.d0, vao.d1, vao.e1 - 0.1, vao.e1]);
  rail([vao.d0, vao.d0 + 0.1, vao.e0 + 0.1, vao.e1 - 0.1]);
  rail([vao.d1 - 0.1, vao.d1, vao.e0 + 0.1, vao.e1 - 0.1]);

  // ------------------------------------------------ 2º andar: depósito de mantimentos
  const H = top - slab - F;
  up([G.d0, G.d0 + 0.6, G.e0, G.e1], H, 'galpao', parede);
  up([G.d0 + 0.6, G.d1 - 0.6, G.e0, G.e0 + 0.6], H, 'galpao', parede);
  up([G.d0 + 0.6, G.d1 - 0.6, G.e1 - 0.6, G.e1], H, 'galpao', parede);
  const guardado = (r: R, h: number, m: Box['movel']) => up(r, h, 'movel', '#555', { movel: m });
  // Corredores de estantes no fundo; mais estantes e paletes na frente, longe das escadas e das portas.
  for (let e = G.e0 + 3; e + 1.3 < G.e1 - 1; e += 4.1) guardado([G.d1 - 5.4, G.d1 - 1.4, e, e + 1.3], 2.4, 'estante');
  for (const e of [G.e1 - 10, G.e1 - 5.5]) guardado([G.d0 + 0.8, G.d0 + 2.1, e, e + 4], 2.4, 'estante');
  for (const [d, e] of [[1, 1], [2.9, 1], [1, 2.9], [1, 8.5]] as const) guardado([G.d0 + d, G.d0 + d + 1.5, G.e0 + e, G.e0 + e + 1.5], 1.3, 'palete');

  // ------------------------------------------------ 3º andar: recreação a céu aberto
  for (const r of minus([G.d0, G.d1, G.e0, G.e1], L.stairs2.map((s): R => [s.d0, s.d1, s.e0, s.e1]))) add(r, top, 'laje', '#b9b3a7', { y0: top - slab });
  const alto = (r: R, h: number, kind: Box['kind'], color: string, extra: Partial<Box> = {}) => add(r, top + h, kind, color, { y0: top, ...extra });
  const mureta = (r: R) => alto(r, DUPLEX.rail, 'galpao', parede);
  const mi = L.mirante;
  mureta([G.d0, G.d0 + 0.3, G.e0, G.e1]);
  mureta([G.d1 - 0.3, G.d1, G.e0, G.e1]);
  mureta([G.d0 + 0.3, G.d1 - 0.3, G.e0, G.e0 + 0.3]);
  mureta([G.d0 + 0.3, G.d1 - 0.3, G.e1 - 0.3, G.e1]);
  // Guarda-corpo das escadas, aberto só na chegada.
  for (const s of L.stairs2) {
    alto([s.d0 - 0.1, s.d0, s.e0, s.e1], DUPLEX.rail, 'grade', '#2b303a');
    alto([s.d1, s.d1 + 0.1, s.e0, s.e1], DUPLEX.rail, 'grade', '#2b303a');
    alto(s.foot === s.e0 ? [s.d0, s.d1, s.e0 - 0.1, s.e0] : [s.d0, s.d1, s.e1, s.e1 + 0.1], DUPLEX.rail, 'grade', '#2b303a');
  }
  // Campinho (só pintura e grama, o cliente desenha) com uma trave em cada ponta.
  const ca = L.campinho;
  out.decor.push({ kind: 'campinho', ...P((ca.d0 + ca.d1) / 2, (ca.e0 + ca.e1) / 2), w: ca.d1 - ca.d0, d: ca.e1 - ca.e0, h: top });
  for (const d of [ca.d0, ca.d1 - 1]) alto([d, d + 1, ec - 2, ec + 2], 2, 'movel', '#555', { movel: 'gol' });
  // Mirante: plataforma com escada, guarda-corpo e duas lunetas viradas para fora.
  const mh = DUPLEX.mirante;
  alto([mi.d0, mi.d1, mi.e0, mi.e1], mh, 'galpao', parede);
  escada({ d0: mi.d0 + 1, d1: mi.d0 + 3.5, e0: mi.e0 - 3.5, e1: mi.e0, foot: mi.e0 - 3.5 }, top, mh, 8);
  const noMirante = (r: R, h: number, kind: Box['kind'], color: string, extra: Partial<Box> = {}) => add(r, top + mh + h, kind, color, { y0: top + mh, ...extra });
  noMirante([mi.d0, mi.d0 + 0.1, mi.e0, mi.e1], DUPLEX.rail, 'grade', '#2b303a');
  noMirante([mi.d1 - 0.1, mi.d1, mi.e0, mi.e1], DUPLEX.rail, 'grade', '#2b303a');
  noMirante([mi.d0 + 0.1, mi.d1 - 0.1, mi.e1 - 0.1, mi.e1], DUPLEX.rail, 'grade', '#2b303a');
  noMirante([mi.d0 + 3.5, mi.d1 - 0.1, mi.e0, mi.e0 + 0.1], DUPLEX.rail, 'grade', '#2b303a');
  for (const d of [mi.d0 + 1.2, mi.d1 - 2]) noMirante([d, d + 0.8, mi.e1 - 1.2, mi.e1 - 0.4], 1.6, 'movel', '#555', { movel: 'luneta' });
  // Churrasco (norte, fundo) e jogos (norte e sul, frente).
  const lazer = (r: R, h: number, m: Box['movel']) => alto(r, h, 'movel', '#555', { movel: m });
  lazer([G.d1 - 6, G.d1 - 3.2, G.e0 + 0.5, G.e0 + 1.9], 2.4, 'churrasqueira');
  lazer([G.d1 - 9, G.d1 - 7.4, G.e0 + 4, G.e0 + 5.6], 0.8, 'mesa');
  lazer([G.d1 - 4.6, G.d1 - 3, G.e0 + 5.5, G.e0 + 7.1], 0.8, 'mesa');
  lazer([G.d1 - 8.6, G.d1 - 7.2, G.e0 + 0.6, G.e0 + 2], 1.2, 'engradados');
  lazer([G.d0 + 2, G.d0 + 3.8, G.e0 + 3, G.e0 + 4], 1, 'toto');
  lazer([G.d0 + 2, G.d0 + 3.8, G.e0 + 7, G.e0 + 8], 1, 'toto');
  lazer([G.d0 + 2, G.d0 + 6.6, G.e1 - 7, G.e1 - 4.4], 0.85, 'sinuca');

  // ------------------------------------------------ móveis do térreo (o cliente desenha cada peça)
  // Busto do Gei: só na sede da Cearalove. A colisão vai até o alto do busto.
  if (team === 0) place([L.busto.d - 0.65, L.busto.d + 0.65, L.busto.e - 0.85, L.busto.e + 0.85], BUSTO.base + BUSTO.altura, 'movel', '#555', { movel: 'pedestal' });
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

  // ------------------------------------------------ estacionamento: ônibus da torcida no fundo
  const busAt: R[] = [[patio.d0 - 19.5, patio.d0 - 2.5, dep - 5, dep - 1], [len - 19, len - 2, dep - 5, dep - 1]];
  busAt.some((r) => r[0] > 6 && (r[0] > G.d0 - 1 ? dep - G.e1 >= 6 : true) && place(r, 3.4, 'onibus', parede));
  out.ground.push({ kind: 'patio', ...duplexRect(lot, side, 0.6, patio.d0, 0.6, dep - 0.6) });
  // Árvores ao longo dos muros, no lugar das vagas.
  for (let d = 9; d <= patio.d0 - 2; d += 8) for (const e of [2.2, dep - 2.2]) if (!used.some((u) => hit(u, [d - 1, d + 1, e - 1, e + 1]))) out.decor.push({ kind: 'arvore', ...P(d, e), w: 4, d: 4, h: 6 });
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
