import type { TeamSide, Vec2 } from './combat/types';
import { type Box, type Circle, type ControlPointDef, type Decor, galpaoAt, GALPAO, type GameMap, type GroundKind, type NavGraph, type Rect, segmentBoxHit, type SedeDef } from './map';
import { nextRandom } from './rng';

// Cidade (700 × 360 m): Fortaleza encolhida. O layout é fixo e desenhado à mão no nível de quarteirão
// (o jogador aprende os atalhos); a seed só sorteia os detalhes (carros, barracas, alturas dos prédios).
// Norte (+z) é o mar. Quarteirões de 50 × 44 m entre ruas (de 60 em 60 m) e avenidas (de 54 em 54 m).
// Colunas c0..c11 (oeste → leste), linhas r0..r5 (norte → sul). [D] = dominação.
//
//  z=+180 ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~ mar ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
//         areia: Ponte dos Ingleses [D] · Aterro da Praia de Iracema [D] · Feirinha [D] · Iracema · Mercado dos Peixes [D]
//  z=+147 ═══════════════════════════════ Av. Beira-Mar ══════════════════════════════════════
//  r0     Estação João Felipe [D] · Catedral+Mercado · Pç. do Ferreira [D] · Theatro · Dragão do Mar · Posto 24h [D] · Pç. Portugal [D]
//  r1     (sede 2)  · Gentilândia                                                  · SEDE 1
//  r2                                Parque do Cocó [D]                 · Campinho [D]
//  r3              Ferro-Velho [D]
//  r4     SEDE 0    · Lagoa da Parangaba                                           · (sede 3)
//  r5          Terminal da Parangaba [D]          Estacionamento do Castelão [D]
//  z=-180 ································· Castelão (fora do mapa) ·································
//         x=-350                                                                             x=+350

export const CITY = { halfW: 350, halfD: 180 } as const;

/** Avenidas leste-oeste: centro em z (meia largura 5). */
const AVENIDAS = [
  { z: 147, nome: 'Av. Beira-Mar' },
  { z: 93, nome: 'Av. Monsenhor Tabosa' },
  { z: 39, nome: 'Av. Santos Dumont' },
  { z: -15, nome: 'Av. Domingos Olímpio' },
  { z: -69, nome: 'Av. 13 de Maio' },
  { z: -123, nome: 'Av. Alberto Craveiro' },
];
const AV_HW = 5;
/** Ruas norte-sul (x), meia largura 5, do sul até a Beira-Mar. */
const RUAS = [-300, -240, -180, -120, -60, 0, 60, 120, 180, 240, 300];
const RUA_HW = 5;
/** Linhas de quarteirões, do norte para o sul (z0, z1). */
const ROWS: [number, number][] = [
  [98, 142],
  [44, 88],
  [-10, 34],
  [-64, -20],
  [-118, -74],
  [-180, -128],
];
/** Colunas de quarteirões, de oeste para leste (x0, x1). */
const COLS: [number, number][] = RUAS.map((x, i) => [i === 0 ? -CITY.halfW : RUAS[i - 1]! + RUA_HW, x - RUA_HW] as [number, number]).concat([[RUAS[RUAS.length - 1]! + RUA_HW, CITY.halfW]]);
/** Calçadão e areia da orla (z). */
const ORLA = { calcadao: 152, areia: 158 };

const CAR_COLORS = ['#c0c4cc', '#1d1f24', '#f2f2f2', '#8b1e2d', '#1f3f7a', '#5d6670', '#a8742a', '#2e5e3e', '#d9cfb6'];
const PREDIO_CORES = ['#8e9aa6', '#b9a68c', '#7f8c8d', '#a3907a', '#6f7d8c', '#c2b8a3', '#9a8c7a'];
const CASA_CORES = ['#e9c46a', '#f4a261', '#e76f51', '#8ecae6', '#90be6d', '#f2e8cf', '#e5989b', '#bde0fe', '#ffb703'];
const BARRACA_CORES = ['#e94f37', '#f6c445', '#2a9d8f', '#e76f51', '#3d5a80', '#8ac926'];

const rect = (x0: number, x1: number, z0: number, z1: number): Rect => ({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, hw: (x1 - x0) / 2, hd: (z1 - z0) / 2 });
const overlaps = (a: Rect, b: Rect, pad = 0) => Math.abs(a.x - b.x) < a.hw + b.hw + pad && Math.abs(a.z - b.z) < a.hd + b.hd + pad;
/** Quarteirão (coluna c, linha r), ou o retângulo que vai da coluna c0 até c1 (ruas no meio incluídas). */
const block = (c0: number, r: number, c1 = c0): Rect => rect(COLS[c0]![0], COLS[c1]![1], ROWS[r]![0], ROWS[r]![1]);

/** Sedes: uma por bairro. As duas primeiras são as torcidas de hoje; as outras entram com mais torcidas. */
export const CITY_SEDES: { x: number; z: number; side: -1 | 1; bairro: string }[] = [
  { x: -270, z: -96, side: -1, bairro: 'Parangaba' },
  { x: 270, z: 66, side: 1, bairro: 'Aldeota' },
  { x: -270, z: 66, side: -1, bairro: 'Jacarecanga' },
  { x: 270, z: -96, side: 1, bairro: 'Messejana' },
];

export function generateCity(seed: number, sedeCount = CITY_SEDES.length): GameMap {
  const rng = { seed };
  const rand = () => nextRandom(rng);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)] as T;
  const boxes: Box[] = [];
  const circles: Circle[] = [];
  const decor: Decor[] = [];
  const ground: NonNullable<GameMap['ground']> = [];
  const W = CITY.halfW;
  const D = CITY.halfD;
  const floor = (kind: GroundKind, r: Rect) => ground.push({ kind, ...r });
  /** Lugares onde o enchimento de prédios não entra. */
  const reserved: Rect[] = [];
  const box = (b: Omit<Box, 'h' | 'color'> & { h?: number; color?: string }) => boxes.push({ h: 2, color: '#888', ...b });
  const tree = (x: number, z: number) => decor.push({ kind: 'arvore', x, z, w: 4, d: 4, h: 6 });
  const banco = (x: number, z: number) => box({ x, z, hw: 1.1, hd: 0.3, h: 0.5, kind: 'banco', color: '#6b4f33' });
  const quiosque = (x: number, z: number) => box({ x, z, hw: 1.6, hd: 1.2, h: 2.6, kind: 'quiosque', color: pick(BARRACA_CORES) });
  /** Quarteirão inteiro tomado por um lugar: devolve o centro para posicionar as peças. */
  const take = (r: Rect, kind?: GroundKind): Vec2 => {
    reserved.push(r);
    if (kind) floor(kind, r);
    return { x: r.x, z: r.z };
  };

  // ---------------------------------------------------------------- chão: ruas, calçadas, orla
  floor('concreto', rect(-W, W, -D, ORLA.calcadao));
  for (const a of AVENIDAS) floor('asfalto', rect(-W, W, a.z - AV_HW, a.z + AV_HW));
  for (const x of RUAS) floor('asfalto', rect(x - RUA_HW, x + RUA_HW, -D, AVENIDAS[0]!.z - AV_HW));
  floor('calcada', rect(-W, W, ORLA.calcadao, ORLA.areia));
  floor('areia', rect(-W, W, ORLA.areia, D));
  // Faixas de pedestre nos cruzamentos.
  for (const x of RUAS) for (const a of AVENIDAS.slice(1)) decor.push({ kind: 'faixa-pedestre', x, z: a.z + AV_HW + 1.5, w: RUA_HW * 2, d: 2.4, h: 0 });

  // ---------------------------------------------------------------- sedes (galpões virados para a rua)
  const carSpawns: NonNullable<GameMap['carSpawns']> = [];
  const sedes: SedeDef[] = CITY_SEDES.slice(0, sedeCount).map((s, i) => {
    const sd = galpaoAt(i as TeamSide, boxes, s.x, s.z, s.side);
    reserved.push({ x: s.x, z: s.z, hw: GALPAO.hw + 4, hd: GALPAO.hd + 4 });
    // Pátio na frente do portão grande até a rua, com os dois carros da torcida dos lados.
    reserved.push({ x: s.x - s.side * (GALPAO.hw + 8), z: s.z, hw: 8, hd: 11 });
    // Um carro e uma moto por torcida.
    for (const dz of [-8.5, 8.5]) carSpawns.push({ x: s.x - s.side * (GALPAO.hw + 9), z: s.z + dz, yaw: -s.side * (Math.PI / 2), kind: dz > 0 ? 'moto' : 'carro' });
    floor('concreto', { x: s.x, z: s.z, hw: GALPAO.hw + 3, hd: GALPAO.hd + 3 });
    return sd;
  });
  // As sedes que ainda não têm torcida ficam como quarteirão comum (prédios no lugar).

  // ---------------------------------------------------------------- marcos e dominações
  const dominacoes: ControlPointDef[] = [];
  const dom = (id: string, nome: string, curto: string, area: Rect[], label?: Vec2) => {
    dominacoes.push({ id, nome, curto, area, label: label ?? { x: area[0]!.x, z: area[0]!.z } });
  };

  // Estação João Felipe: prédio da estação, plataforma coberta e vagões parados.
  {
    const o = take(block(1, 0), 'concreto');
    box({ x: o.x, z: o.z + 12, hw: 20, hd: 5, h: 8, kind: 'marco', marco: 'estacao', color: '#e9d8a6' });
    decor.push({ kind: 'cobertura', x: o.x, z: o.z, w: 36, d: 5, h: 4.5, color: '#8d99ae' });
    for (let x = -16; x <= 16; x += 8) box({ x: o.x + x, z: o.z, hw: 0.3, hd: 0.3, h: 4.5, kind: 'muro', color: '#6c757d' });
    for (const x of [-11, 11]) box({ x: o.x + x, z: o.z - 10, hw: 9, hd: 1.4, h: 3.2, kind: 'onibus', color: '#9d0208' });
    dom('estacao', 'Estação João Felipe', 'Estação', [{ x: o.x, z: o.z - 2, hw: 22, hd: 12 }], { x: o.x, z: o.z - 4 });
  }
  // Catedral Metropolitana e Mercado Central, um do lado do outro.
  {
    const o = take(block(2, 0));
    floor('praca', { x: o.x - 12, z: o.z - 17, hw: 13, hd: 5 });
    box({ x: o.x - 12, z: o.z + 5, hw: 10, hd: 15, h: 16, kind: 'marco', marco: 'catedral', color: '#7d7468' });
    box({ x: o.x + 12.5, z: o.z, hw: 10.5, hd: 18, h: 11, kind: 'marco', marco: 'mercado', color: '#b5653a' });
    for (const x of [-19, -5]) tree(o.x + x, o.z - 18);
  }
  // Praça do Ferreira (quarteirão inteiro aberto) com a Coluna da Hora no meio.
  {
    const o = take(block(3, 0), 'praca');
    box({ x: o.x, z: o.z, hw: 1.6, hd: 1.6, h: 13, kind: 'marco', marco: 'coluna', color: '#d8d2c4' });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      quiosque(o.x + sx * 14, o.z + sz * 12);
      banco(o.x + sx * 6, o.z + sz * 5);
    }
    for (const x of [-18, -8, 8, 18]) for (const z of [-19, 19]) tree(o.x + x, o.z + z);
    dom('praca-ferreira', 'Praça do Ferreira', 'Pç. Ferreira', [{ x: o.x, z: o.z, hw: 22, hd: 19 }], { x: o.x, z: o.z - 9 });
  }
  // Theatro José de Alencar e a praça na frente.
  {
    const o = take(block(4, 0), 'praca');
    box({ x: o.x, z: o.z + 8, hw: 12, hd: 10, h: 12, kind: 'marco', marco: 'teatro', color: '#7a9e5a' });
    for (const x of [-18, -8, 8, 18]) tree(o.x + x, o.z - 15);
    for (const x of [-5, 5]) banco(o.x + x, o.z - 8);
  }
  // Dragão do Mar: dois blocos ligados por passarela, praça no meio.
  {
    const o = take(block(5, 0), 'praca');
    for (const x of [-15, 15]) box({ x: o.x + x, z: o.z + 5, hw: 8, hd: 14, h: 10, kind: 'marco', marco: 'dragao', color: '#c1121f' });
    decor.push({ kind: 'cobertura', x: o.x, z: o.z + 5, w: 14, d: 3, h: 7, color: '#7d8597' });
    for (const x of [-18, 0, 18]) tree(o.x + x, o.z - 18);
  }
  // Posto 24h: cobertura sobre as bombas, loja de conveniência ao fundo.
  {
    const o = take(block(8, 0), 'concreto');
    decor.push({ kind: 'cobertura', x: o.x, z: o.z - 7, w: 26, d: 14, h: 5.5, color: '#d62828' });
    for (const x of [-8, 0, 8]) box({ x: o.x + x, z: o.z - 7, hw: 0.6, hd: 1.4, h: 1.6, kind: 'marco', marco: 'bomba', color: '#e9ecef' });
    for (const x of [-12.5, 12.5]) for (const z of [-13.5, -0.5]) box({ x: o.x + x, z: o.z + z, hw: 0.35, hd: 0.35, h: 5.5, kind: 'muro', color: '#e9ecef' });
    box({ x: o.x, z: o.z + 15, hw: 12, hd: 5, h: 4, kind: 'marco', marco: 'loja', color: '#f1faee' });
    for (const x of [-18, 18]) car(boxes, rand, o.x + x, o.z + 4, pick(CAR_COLORS));
    dom('posto', 'Posto 24h', 'Posto', [{ x: o.x, z: o.z - 5, hw: 20, hd: 14 }]);
  }
  // Praça Portugal: rotatória com o chafariz no meio.
  {
    const o = take(block(10, 0), 'praca');
    box({ x: o.x, z: o.z, hw: 4, hd: 4, h: 1.2, kind: 'marco', marco: 'fonte', color: '#adb5bd' });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      tree(o.x + sx * 17, o.z + sz * 15);
      banco(o.x + sx * 9, o.z + sz * 9);
    }
    dom('praca-portugal', 'Praça Portugal', 'Pç. Portugal', [{ x: o.x, z: o.z, hw: 22, hd: 19 }], { x: o.x, z: o.z - 8 });
  }
  // Praça da Gentilândia.
  {
    const o = take(block(4, 1), 'praca');
    for (const x of [-18, -8, 8, 18]) for (const z of [-12, 12]) tree(o.x + x, o.z + z);
    for (const x of [-4, 4]) banco(o.x + x, o.z);
    quiosque(o.x, o.z + 6);
  }
  // Parque do Cocó: dois quarteirões de mato e árvores, com uma lagoinha.
  {
    const r = block(5, 2, 6);
    const o = take(r, 'grama');
    floor('agua', { x: o.x + 22, z: o.z + 8, hw: 8, hd: 5 });
    box({ x: o.x + 22, z: o.z + 8, hw: 8, hd: 5, h: 1.7, kind: 'agua', hidden: true, color: '#1d3557' });
    for (let i = 0; i < 36; i++) {
      const x = o.x + (rand() - 0.5) * 2 * (r.hw - 3);
      const z = o.z + (rand() - 0.5) * 2 * (r.hd - 3);
      if (Math.abs(x) > 6 && Math.hypot(x - o.x - 22, z - o.z - 8) > 11) tree(x, z); // fora da rua do meio e da lagoinha
    }
    for (const x of [-30, -15, 15]) banco(o.x + x, o.z - 4);
    dom('coco', 'Parque do Cocó', 'Cocó', [{ x: o.x - 15, z: o.z, hw: 22, hd: 18 }], { x: o.x - 15, z: o.z });
  }
  // Campinho do Bairro: campo de terra com traves, casas em volta.
  {
    const b = block(9, 2);
    const field = { x: b.x, z: b.z, hw: 21, hd: 14 };
    // Corredores do campo até as avenidas e as ruas (cruzam as casas em volta).
    reserved.push(field, { x: b.x, z: b.z, hw: 3, hd: b.hd }, { x: b.x, z: b.z, hw: b.hw, hd: 3 });
    floor('terra', field);
    for (const x of [-19, 19]) box({ x: b.x + x, z: b.z, hw: 0.4, hd: 3, h: 2.4, kind: 'marco', marco: 'trave', color: '#f8f9fa' });
    dom('campinho', 'Campinho do Bairro', 'Campinho', [{ x: b.x, z: b.z, hw: 19, hd: 12 }]);
  }
  // Ferro-Velho: pilhas de sucata em corredores, muro em volta com dois portões.
  {
    const o = take(block(3, 3), 'terra');
    for (const z of [-20.5, 20.5]) for (const x of [-15, 15]) box({ x: o.x + x, z: o.z + z, hw: 9, hd: 0.25, h: 2.6, kind: 'muro', color: '#8d8d8d' });
    for (let x = -18; x <= 18; x += 9) for (let z = -10; z <= 10; z += 10) if (rand() > 0.15 && x !== 0) box({ x: o.x + x + (rand() - 0.5), z: o.z + z, hw: 2.2, hd: 1.8, h: 1.4 + rand() * 0.15, kind: 'sucata', color: pick(CAR_COLORS) });
    dom('ferro-velho', 'Ferro-Velho', 'Ferro-Velho', [{ x: o.x, z: o.z, hw: 22, hd: 15 }]);
  }
  // Lagoa da Parangaba: água no meio (não se entra), calçadão em volta.
  {
    const o = take(block(4, 4), 'calcada');
    floor('agua', { x: o.x, z: o.z, hw: 20, hd: 15 });
    box({ x: o.x, z: o.z, hw: 20, hd: 15, h: 1.7, kind: 'agua', hidden: true, color: '#1d3557' });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) tree(o.x + sx * 21, o.z + sz * 19);
  }
  // Terminal da Parangaba: plataformas cobertas e ônibus parados.
  {
    const o = take(block(2, 5, 3), 'concreto');
    for (const z of [-9, 8]) {
      decor.push({ kind: 'cobertura', x: o.x, z: o.z + z, w: 90, d: 6, h: 4.5, color: '#adb5bd' });
      for (let x = -40; x <= 40; x += 16) box({ x: o.x + x, z: o.z + z, hw: 0.3, hd: 0.3, h: 4.5, kind: 'muro', color: '#6c757d' });
      box({ x: o.x - 20, z: o.z + z, hw: 12, hd: 0.8, h: 0.4, kind: 'banco', color: '#868e96' });
    }
    for (const [x, z] of [[-30, 0], [8, 0], [28, -16]] as const) box({ x: o.x + x, z: o.z + z, hw: 5, hd: 1.3, h: 3.4, kind: 'onibus', color: pick(['#f8f9fa', '#ffd60a', '#2a9d8f']) });
    dom('terminal', 'Terminal da Parangaba', 'Terminal', [{ x: o.x, z: o.z, hw: 44, hd: 15 }]);
  }
  // Estacionamento do Castelão: fileiras de carros, o estádio fica ao sul, fora do mapa.
  const castelaoZ = -150;
  {
    const r = block(6, 5, 9);
    take(r, 'asfalto');
    for (const dz of [11, 6, -6, -11, -22, -27]) {
      for (let x = r.x - r.hw + 5; x <= r.x + r.hw - 5; x += 2.7) {
        if (RUAS.some((s) => Math.abs(x - s) < 6)) continue; // ruas atravessam
        if (rand() < 0.35) continue;
        car(boxes, rand, x, castelaoZ + dz, pick(CAR_COLORS));
      }
    }
    dom('castelao', 'Estacionamento do Castelão', 'Castelão', [{ x: 120, z: castelaoZ, hw: 26, hd: 16 }]);
  }

  // ---------------------------------------------------------------- orla
  {
    const sea = (z: number) => ORLA.areia + z;
    // Ponte dos Ingleses: píer de madeira entrando no mar.
    decor.push({ kind: 'pier', x: -200, z: sea(11), w: 8, d: 20, h: 0.25, color: '#8d6e63' });
    box({ x: -200, z: sea(11), hw: 4, hd: 10, h: 0.25, kind: 'banco', hidden: true, color: '#8d6e63' });
    for (const sx of [-1, 1]) box({ x: -200 + sx * 4.1, z: sea(11), hw: 0.1, hd: 10, h: 1.1, kind: 'grade', color: '#d7ccc8' });
    dom('ponte', 'Ponte dos Ingleses', 'Ponte', [{ x: -200, z: sea(12), hw: 4, hd: 9 }]);
    // Aterro da Praia de Iracema: areião aberto com um palco de show.
    box({ x: -110, z: sea(16), hw: 6, hd: 3, h: 1.2, kind: 'marco', marco: 'palco', color: '#343a40' });
    dom('aterro', 'Aterro da Praia de Iracema', 'Aterro', [{ x: -110, z: sea(10), hw: 28, hd: 9 }], { x: -110, z: sea(7) });
    // Feirinha da Beira-Mar: barracas em fileiras com corredores.
    for (const z of [ORLA.calcadao + 2.5, ORLA.calcadao + 7.5]) for (let x = 34; x <= 96; x += 4) if (rand() > 0.12) box({ x, z, hw: 1.3, hd: 1.3, h: 2.4, kind: 'barraca', color: pick(BARRACA_CORES) });
    dom('feirinha', 'Feirinha da Beira-Mar', 'Feirinha', [{ x: 65, z: ORLA.calcadao + 5, hw: 33, hd: 5.5 }]);
    // Estátua de Iracema no pedestal, de frente para o mar.
    box({ x: 150, z: sea(10), hw: 2, hd: 2, h: 2.2, kind: 'marco', marco: 'iracema', color: '#adb5bd' });
    // Mercado dos Peixes (Mucuripe): bancas de peixe debaixo da cobertura, corredor no meio.
    decor.push({ kind: 'cobertura', x: 290, z: sea(9), w: 36, d: 14, h: 4.5, color: '#457b9d' });
    for (const z of [sea(4), sea(14)]) for (let x = 276; x <= 304; x += 4) box({ x, z, hw: 1.3, hd: 1.3, h: 1.1, kind: 'barraca', color: '#e9ecef' });
    dom('mercado-peixes', 'Mercado dos Peixes', 'Mercado Peixe', [{ x: 290, z: sea(9), hw: 20, hd: 8 }]);
    // Jangadas e guarda-sóis na areia; coqueiros no calçadão.
    for (const x of [-320, -260, -160, -40, 10, 120, 200, 250, 330]) box({ x: x + rand() * 6, z: sea(16) + rand() * 4, hw: 0.9, hd: 3, h: 0.9, kind: 'jangada', color: '#f4f1de' });
    for (let x = -340; x <= 340; x += 22) if (Math.abs(x + 200) > 8 && Math.abs(x + 110) > 30 && Math.abs(x - 290) > 24) decor.push({ kind: 'guarda-sol', x: x + rand() * 6, z: sea(6) + rand() * 8, w: 3, d: 3, h: 2.4, color: pick(BARRACA_CORES) });
    for (let x = -340; x <= 340; x += 12) if (!(x > 28 && x < 102)) circles.push({ x, z: ORLA.calcadao + 2, r: 0.35, kind: 'coqueiro' });
  }

  // ---------------------------------------------------------------- quarteirões comuns
  const style = (x: number, z: number): 'centro' | 'bairro' => (z > -20 && Math.abs(x) < 200 ? 'centro' : 'bairro');
  for (let c = 0; c < COLS.length; c++)
    for (let r = 0; r < ROWS.length; r++) {
      const b = block(c, r);
      if (reserved.some((q) => overlaps(q, b, -1) && q.hw >= b.hw - 1 && q.hd >= b.hd - 1)) continue; // quarteirão todo é marco
      fillBlock(boxes, rand, b, style(b.x, b.z), reserved);
    }

  // ---------------------------------------------------------------- carros dirigíveis parados nas avenidas
  AVENIDAS.slice(1).forEach((a, i) => {
    (i % 2 ? [-270, -30, 210] : [-150, 90, 330]).forEach((x, j) => carSpawns.push({ x, z: a.z + (i % 2 ? 2.5 : -2.5), yaw: i % 2 ? Math.PI / 2 : -Math.PI / 2, kind: j === 1 ? 'moto' : 'carro' }));
  });

  // ---------------------------------------------------------------- postes nas calçadas das avenidas
  for (const a of AVENIDAS)
    for (let x = -340; x <= 340; x += 24) {
      if (RUAS.some((r) => Math.abs(r - x) < 8)) continue;
      for (const sz of [-1, 1]) {
        const p = { x, z: a.z + sz * (AV_HW + 1) };
        if (!boxes.some((b) => Math.abs(b.x - p.x) < b.hw + 0.8 && Math.abs(b.z - p.z) < b.hd + 0.8)) circles.push({ ...p, r: 0.25, kind: 'poste' });
      }
    }

  const map: GameMap = {
    seed,
    size: 'cidade',
    halfW: W,
    halfD: D,
    lanes: AVENIDAS.slice(1).map((a) => a.z),
    stadium: { x: 120, z: -D - 70, rx: 60, rz: 48, h: 26 },
    boxes,
    circles,
    sedes,
    controlPoints: dominacoes,
    spots: [],
    ground,
    decor,
    carSpawns,
  };
  map.nav = buildNav(map, castelaoZ);
  return map;
}

function car(boxes: Box[], rand: () => number, x: number, z: number, color: string): void {
  boxes.push({ x: x + (rand() - 0.5) * 0.3, z: z + (rand() - 0.5) * 0.4, hw: 0.95, hd: 2.2, h: 1.45, kind: 'carro', color });
}

/**
 * Prédios (centro) ou casas (bairro) na borda do quarteirão, com becos de 3 m que levam ao miolo
 * (pátio livre, bom de briga escondida). Pula o que encosta em lugar reservado.
 */
function fillBlock(boxes: Box[], rand: () => number, b: Rect, style: 'centro' | 'bairro', reserved: Rect[]): void {
  const depth = style === 'centro' ? 9 : 7;
  const x0 = b.x - b.hw;
  const x1 = b.x + b.hw;
  const z0 = b.z - b.hd;
  const z1 = b.z + b.hd;
  const place = (r: Rect) => {
    if (r.hw < 1.5 || r.hd < 1.5) return;
    if (reserved.some((q) => overlaps(q, r, 1))) return;
    const h = style === 'centro' ? 8 + Math.floor(rand() * 5) * 3 : 3.5 + rand() * 2.5;
    boxes.push({ ...r, h, kind: style === 'centro' ? 'predio' : 'casa', color: (style === 'centro' ? PREDIO_CORES : CASA_CORES)[Math.floor(rand() * 7)] ?? '#999' });
  };
  // Norte e sul: de ponta a ponta. Leste e oeste: só o meio (os cantos já têm prédio).
  const run = (from: number, to: number, put: (a: number, c: number) => void) => {
    let a = from;
    while (a < to - 2) {
      const len = Math.min(to - a, 7 + rand() * 9);
      put(a, a + len);
      a += len + (rand() < 0.4 ? 3 : 0);
    }
  };
  run(x0, x1, (a, c) => place(rect(a, c, z1 - depth, z1)));
  run(x0, x1, (a, c) => place(rect(a, c, z0, z0 + depth)));
  run(z0 + depth + 3, z1 - depth - 3, (a, c) => place(rect(x0, x0 + depth, a, c)));
  run(z0 + depth + 3, z1 - depth - 3, (a, c) => place(rect(x1 - depth, x1, a, c)));
}

/**
 * Grafo de navegação: cruzamentos, pontas das ruas, entradas de cada lugar e portões das sedes, ligados
 * quando há caminho reto livre entre eles. O menor caminho entre todos os pares sai pronto (Floyd-Warshall).
 */
function buildNav(map: GameMap, castelaoZ: number): NavGraph {
  const nodes: Vec2[] = [];
  const W = map.halfW;
  for (const a of AVENIDAS) {
    for (const x of RUAS) nodes.push({ x, z: a.z });
    for (const x of [-W + 4, W - 4]) nodes.push({ x, z: a.z });
  }
  // Pontas das ruas no sul e meio de cada quadra (portões das sedes e entradas dos lugares dão para elas).
  for (const x of RUAS) {
    nodes.push({ x, z: -map.halfD + 4 });
    for (const [z0, z1] of ROWS) nodes.push({ x, z: (z0 + z1) / 2 });
  }
  // Calçadão e areia.
  for (let x = -330; x <= 330; x += 60) nodes.push({ x, z: ORLA.calcadao + 3 }, { x, z: ORLA.areia + 12 });
  // Corredor do estacionamento do Castelão; entrada da Ponte; pontas dos corredores da Feirinha e do Mercado dos Peixes.
  for (const x of [10, 60, 120, 180, 230]) nodes.push({ x, z: castelaoZ });
  nodes.push({ x: -200, z: ORLA.calcadao + 3 }, { x: 31, z: ORLA.calcadao + 5 }, { x: 99, z: ORLA.calcadao + 5 }, { x: 270, z: ORLA.areia + 9 }, { x: 310, z: ORLA.areia + 9 });
  for (const d of map.controlPoints) {
    nodes.push({ ...d.label });
    // Saída do lugar para as avenidas mais perto (atravessa portões e becos em linha reta).
    for (const a of AVENIDAS) if (Math.abs(a.z - d.label.z) < 60) nodes.push({ x: d.label.x, z: a.z });
  }
  for (const sd of map.sedes) for (const door of sd.doors) nodes.push({ ...door.outside });
  const free = nodes.filter((p) => !map.boxes.some((b) => !(b.kind === 'banco' && b.h < 0.3) && Math.abs(p.x - b.x) < b.hw + 0.5 && Math.abs(p.z - b.z) < b.hd + 0.5));
  const n = free.length;
  const clear = (a: Vec2, b: Vec2) => navClear(map, a, b);
  const dist = Array.from({ length: n }, () => new Array<number>(n).fill(Infinity));
  const next = Array.from({ length: n }, () => new Array<number>(n).fill(-1));
  for (let i = 0; i < n; i++) {
    dist[i]![i] = 0;
    next[i]![i] = i;
    for (let j = i + 1; j < n; j++) {
      const a = free[i]!;
      const b = free[j]!;
      const d = Math.hypot(a.x - b.x, a.z - b.z);
      if (d > 140 || !clear(a, b)) continue;
      dist[i]![j] = dist[j]![i] = d;
      next[i]![j] = j;
      next[j]![i] = i;
    }
  }
  for (let k = 0; k < n; k++)
    for (let i = 0; i < n; i++) {
      const dik = dist[i]![k]!;
      if (dik === Infinity) continue;
      for (let j = 0; j < n; j++) {
        const d = dik + dist[k]![j]!;
        if (d < dist[i]![j]!) {
          dist[i]![j] = d;
          next[i]![j] = next[i]![k]!;
        }
      }
    }
  return { nodes: free, next, dist };
}

/** Caminho reto livre (da largura de um lutador) entre dois pontos. */
export function navClear(map: Pick<GameMap, 'boxes' | 'circles'>, a: Vec2, b: Vec2): boolean {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dz) || 1;
  for (const c of map.circles) {
    const t = Math.max(0, Math.min(1, ((c.x - a.x) * dx + (c.z - a.z) * dz) / (len * len)));
    if (Math.hypot(a.x + dx * t - c.x, a.z + dz * t - c.z) < c.r + 0.45) return false;
  }
  const ox = (-dz / len) * 0.5;
  const oz = (dx / len) * 0.5;
  return [-1, 0, 1].every((k) => segmentBoxHit(map.boxes, { x: a.x + ox * k, y: 1, z: a.z + oz * k }, { x: b.x + ox * k, y: 1, z: b.z + oz * k }) >= 1);
}

/**
 * Próximo ponto para ir de `from` até `to` pelas ruas: o próprio `to` se o caminho reto está livre,
 * senão o nó visível que começa o menor caminho (nó visível de `from` → grafo → nó visível de `to`).
 */
export function navWaypoint(map: Pick<GameMap, 'boxes' | 'circles' | 'nav'>, from: Vec2, to: Vec2): Vec2 {
  const nav = map.nav;
  if (!nav || navClear(map, from, to)) return to;
  const d = (p: Vec2, q: Vec2) => Math.hypot(p.x - q.x, p.z - q.z);
  // Nós de chegada: os mais perto do destino com caminho reto até ele.
  const ends = nav.nodes
    .map((n, i) => ({ i, d: d(n, to) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, 12)
    .filter((c) => navClear(map, to, nav.nodes[c.i]!));
  if (!ends.length) return to;
  // Nós de saída por custo total (sem olhar visibilidade); o primeiro visível de `from` ganha.
  const starts = nav.nodes
    .map((n, i) => {
      let best = ends[0]!;
      for (const e of ends) if (nav.dist[i]![e.i]! + e.d < nav.dist[i]![best.i]! + best.d) best = e;
      return { i, end: best.i, cost: d(n, from) + nav.dist[i]![best.i]! + best.d };
    })
    .filter((c) => c.cost < Infinity)
    .sort((a, b) => a.cost - b.cost);
  for (const s of starts.slice(0, 24)) {
    const n = nav.nodes[s.i]!;
    if (!navClear(map, from, n)) continue;
    // Já em cima do nó: mira o próximo salto (ou o destino, se é o último nó).
    if (d(n, from) >= 1.5) return n;
    return s.i === s.end ? to : nav.nodes[nav.next[s.i]![s.end]!]!;
  }
  return to;
}
