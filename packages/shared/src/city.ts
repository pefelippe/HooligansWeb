import type { TeamSide, Vec2 } from './combat/types';
import { type Box, type Circle, type ControlPointDef, type Decor, galpaoAt, GALPAO, type GameMap, type GroundKind, type NavGraph, type Rect, segmentBoxHit, type SedeDef } from './map';
import { nextRandom } from './rng';

// Cidade (350 × 180 m): um pedaço de Fortaleza. O layout é fixo e desenhado à mão no nível de quarteirão
// (o jogador aprende os atalhos); a seed só sorteia os detalhes (carros, barracas, alturas dos prédios).
// Norte (+z) é o mar.
//
//  z=+90 ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~ mar ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
//        areia · Ponte dos Ingleses        Feirinha da Beira-Mar        Estátua de Iracema
//  z=+62 ════════════════════════════════ Av. Beira-Mar ═════════════════════════════════
//        Catedral+Mercado │ Praça do Ferreira │ Posto 24h │ Dragão do Mar │ prédios │ casas
//  z=  0 ═════════════════════════════ Av. Domingos Olímpio ═════════════════════════════
//        prédios          │ SEDE 0            │ Gentilândia │ Ferro-Velho │ SEDE 1  │ Campinho
//  z=-48 ═════════════════════════════ Av. Alberto Craveiro ═════════════════════════════
//        Terminal da Parangaba                │ Lagoa       │ Estacionamento do Castelão
//  z=-90 ······························ Castelão (fora do mapa) ····························
//        x=-175                                                                     x=+175

export const CITY = { halfW: 175, halfD: 90 } as const;

/** Avenidas leste-oeste: centro em z e meia largura. */
const AVENIDAS = [
  { z: 57, hw: 5, nome: 'Av. Beira-Mar' },
  { z: 0, hw: 6, nome: 'Av. Domingos Olímpio' },
  { z: -48, hw: 5, nome: 'Av. Alberto Craveiro' },
];
/** Ruas norte-sul (x), meia largura 5, do sul até a Beira-Mar. */
const RUAS = [-120, -60, 0, 60, 120];
const RUA_HW = 5;
/** Colunas e linhas de quarteirões (entre ruas e avenidas). */
const COLS: [number, number][] = [
  [-175, -125],
  [-115, -65],
  [-55, -5],
  [5, 55],
  [65, 115],
  [125, 175],
];
const ROWS = { sul: [-90, -53] as [number, number], meio: [-42, -6] as [number, number], norte: [6, 52] as [number, number] };

const CAR_COLORS = ['#c0c4cc', '#1d1f24', '#f2f2f2', '#8b1e2d', '#1f3f7a', '#5d6670', '#a8742a', '#2e5e3e', '#d9cfb6'];
const PREDIO_CORES = ['#8e9aa6', '#b9a68c', '#7f8c8d', '#a3907a', '#6f7d8c', '#c2b8a3', '#9a8c7a'];
const CASA_CORES = ['#e9c46a', '#f4a261', '#e76f51', '#8ecae6', '#90be6d', '#f2e8cf', '#e5989b', '#bde0fe', '#ffb703'];
const BARRACA_CORES = ['#e94f37', '#f6c445', '#2a9d8f', '#e76f51', '#3d5a80', '#8ac926'];

const rect = (x0: number, x1: number, z0: number, z1: number): Rect => ({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, hw: (x1 - x0) / 2, hd: (z1 - z0) / 2 });
const overlaps = (a: Rect, b: Rect, pad = 0) => Math.abs(a.x - b.x) < a.hw + b.hw + pad && Math.abs(a.z - b.z) < a.hd + b.hd + pad;

/** Sedes: uma por bairro. As duas primeiras são as torcidas de hoje; as outras entram com mais torcidas. */
export const CITY_SEDES: { x: number; z: number; side: -1 | 1; bairro: string }[] = [
  { x: -90, z: -24, side: -1, bairro: 'Centro' },
  { x: 90, z: -24, side: 1, bairro: 'Benfica' },
  { x: -150, z: -24, side: -1, bairro: 'Jacarecanga' },
  { x: 150, z: 29, side: 1, bairro: 'Aldeota' },
];

export function generateCity(seed: number, sedeCount = 2): GameMap {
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

  // ---------------------------------------------------------------- chão: ruas, calçadas, orla
  floor('concreto', rect(-W, W, -D, 62));
  for (const a of AVENIDAS) floor('asfalto', rect(-W, W, a.z - a.hw, a.z + a.hw));
  for (const x of RUAS) floor('asfalto', rect(x - RUA_HW, x + RUA_HW, -D, 52));
  floor('calcada', rect(-W, W, 62, 68));
  floor('areia', rect(-W, W, 68, D));
  // Faixas de pedestre nos cruzamentos.
  for (const x of RUAS) for (const a of AVENIDAS) if (a.z < 50) decor.push({ kind: 'faixa-pedestre', x, z: a.z + a.hw + 1.5, w: RUA_HW * 2, d: 2.4, h: 0 });

  // ---------------------------------------------------------------- sedes (galpões virados para a rua)
  const sedes: SedeDef[] = CITY_SEDES.slice(0, sedeCount).map((s, i) => {
    const sd = galpaoAt(i as TeamSide, boxes, s.x, s.z, s.side);
    reserved.push({ x: s.x, z: s.z, hw: GALPAO.hw + 4, hd: GALPAO.hd + 4 });
    // Pátio na frente do portão grande até a rua.
    reserved.push({ x: s.x - s.side * (GALPAO.hw + 8), z: s.z, hw: 8, hd: 6 });
    floor('concreto', { x: s.x, z: s.z, hw: GALPAO.hw + 3, hd: GALPAO.hd + 3 });
    return sd;
  });
  // As sedes que ainda não têm torcida ficam como quarteirão comum (prédios no lugar).

  // ---------------------------------------------------------------- marcos e dominações
  const dominacoes: ControlPointDef[] = [];
  const dom = (id: string, nome: string, curto: string, area: Rect[], label?: Vec2) => {
    dominacoes.push({ id, nome, curto, area, label: label ?? { x: area[0]!.x, z: area[0]!.z } });
  };

  // Praça do Ferreira (quarteirão inteiro aberto) com a Coluna da Hora no meio.
  {
    const r = rect(-115, -65, 6, 52);
    reserved.push(r);
    floor('praca', r);
    box({ x: -90, z: 29, hw: 1.6, hd: 1.6, h: 13, kind: 'marco', marco: 'coluna', color: '#d8d2c4' });
    // Bancos e árvores em volta, quiosques nos cantos.
    for (const [x, z] of [[-104, 17], [-76, 17], [-104, 41], [-76, 41]] as const) {
      box({ x, z, hw: 1.6, hd: 1.2, h: 2.6, kind: 'quiosque', color: pick(BARRACA_CORES) });
    }
    for (const x of [-108, -98, -82, -72]) for (const z of [10, 48]) decor.push({ kind: 'arvore', x, z, w: 4, d: 4, h: 6 });
    for (const [x, z] of [[-96, 24], [-84, 24], [-96, 34], [-84, 34]] as const) box({ x, z, hw: 1.1, hd: 0.3, h: 0.5, kind: 'banco', color: '#6b4f33' });
    dom('praca-ferreira', 'Praça do Ferreira', 'Pç. Ferreira', [{ x: -90, z: 29, hw: 22, hd: 20 }], { x: -90, z: 20 });
  }
  // Catedral Metropolitana e Mercado Central, um do lado do outro.
  {
    const r = rect(-175, -125, 6, 52);
    reserved.push(r);
    floor('praca', rect(-175, -151, 6, 22));
    box({ x: -163, z: 34, hw: 10, hd: 15, h: 16, kind: 'marco', marco: 'catedral', color: '#7d7468' });
    box({ x: -137.5, z: 29, hw: 10.5, hd: 18, h: 11, kind: 'marco', marco: 'mercado', color: '#b5653a' });
    for (const x of [-170, -156]) decor.push({ kind: 'arvore', x, z: 12, w: 4, d: 4, h: 6 });
  }
  // Posto 24h: cobertura sobre as bombas, loja de conveniência ao fundo.
  {
    const r = rect(-55, -5, 6, 52);
    reserved.push(r);
    floor('concreto', r);
    decor.push({ kind: 'cobertura', x: -30, z: 22, w: 26, d: 14, h: 5.5, color: '#d62828' });
    for (const x of [-38, -30, -22]) box({ x, z: 22, hw: 0.6, hd: 1.4, h: 1.6, kind: 'marco', marco: 'bomba', color: '#e9ecef' });
    for (const [x, z] of [[-42.5, 15.5], [-17.5, 15.5], [-42.5, 28.5], [-17.5, 28.5]] as const) box({ x, z, hw: 0.35, hd: 0.35, h: 5.5, kind: 'muro', color: '#e9ecef' });
    box({ x: -30, z: 44, hw: 12, hd: 6, h: 4, kind: 'marco', marco: 'loja', color: '#f1faee' });
    for (const x of [-48, -12]) car(boxes, rand, x, 33, pick(CAR_COLORS));
    dom('posto', 'Posto 24h', 'Posto', [{ x: -30, z: 24, hw: 20, hd: 14 }]);
  }
  // Dragão do Mar: dois blocos ligados por passarela, praça no meio.
  {
    const r = rect(5, 55, 6, 52);
    reserved.push(r);
    floor('praca', r);
    box({ x: 15, z: 34, hw: 8, hd: 14, h: 10, kind: 'marco', marco: 'dragao', color: '#c1121f' });
    box({ x: 45, z: 34, hw: 8, hd: 14, h: 10, kind: 'marco', marco: 'dragao', color: '#c1121f' });
    decor.push({ kind: 'cobertura', x: 30, z: 34, w: 14, d: 3, h: 7, color: '#7d8597' });
    for (const x of [12, 30, 48]) decor.push({ kind: 'arvore', x, z: 11, w: 4, d: 4, h: 6 });
  }
  // Praça da Gentilândia.
  {
    const r = rect(-55, -5, -42, -6);
    reserved.push(r);
    floor('praca', r);
    for (const x of [-48, -38, -22, -12]) for (const z of [-36, -12]) decor.push({ kind: 'arvore', x, z, w: 4, d: 4, h: 6 });
    for (const [x, z] of [[-34, -24], [-26, -24]] as const) box({ x, z, hw: 1.1, hd: 0.3, h: 0.5, kind: 'banco', color: '#6b4f33' });
    box({ x: -30, z: -18, hw: 1.6, hd: 1.2, h: 2.6, kind: 'quiosque', color: pick(BARRACA_CORES) });
  }
  // Ferro-Velho: pilhas de sucata em corredores, muro em volta com dois portões.
  {
    const r = rect(5, 55, -42, -6);
    reserved.push(r);
    floor('terra', r);
    for (const z of [-40.5, -7.5]) {
      box({ x: 15, z, hw: 9, hd: 0.25, h: 2.6, kind: 'muro', color: '#8d8d8d' });
      box({ x: 45, z, hw: 9, hd: 0.25, h: 2.6, kind: 'muro', color: '#8d8d8d' });
    }
    for (let x = 12; x <= 48; x += 9) for (let z = -34; z <= -14; z += 10) if (rand() > 0.15 && x !== 30) box({ x: x + (rand() - 0.5), z, hw: 2.2, hd: 1.8, h: 1.4 + rand() * 0.15, kind: 'sucata', color: pick(CAR_COLORS) });
    dom('ferro-velho', 'Ferro-Velho', 'Ferro-Velho', [{ x: 30, z: -24, hw: 22, hd: 15 }]);
  }
  // Campinho do Bairro: campo de terra com traves, casas em volta.
  {
    const r = rect(125, 175, -42, -6);
    reserved.push(rect(129, 171, -38, -10));
    floor('terra', rect(129, 171, -38, -10));
    for (const x of [131, 169]) box({ x, z: -24, hw: 0.4, hd: 3, h: 2.4, kind: 'marco', marco: 'trave', color: '#f8f9fa' });
    dom('campinho', 'Campinho do Bairro', 'Campinho', [{ x: 150, z: -24, hw: 19, hd: 12 }]);
    void r;
  }
  // Terminal da Parangaba: plataformas cobertas e ônibus parados.
  {
    const r = rect(-175, -65, -90, -53);
    reserved.push(r);
    floor('concreto', r);
    for (const z of [-80, -64]) {
      decor.push({ kind: 'cobertura', x: -120, z, w: 90, d: 6, h: 4.5, color: '#adb5bd' });
      for (let x = -160; x <= -80; x += 16) box({ x, z, hw: 0.3, hd: 0.3, h: 4.5, kind: 'muro', color: '#6c757d' });
      box({ x: -140, z, hw: 12, hd: 0.8, h: 0.4, kind: 'banco', color: '#868e96' });
    }
    for (const [x, z] of [[-150, -72], [-112, -72], [-92, -86]] as const) box({ x, z, hw: 5, hd: 1.3, h: 3.4, kind: 'onibus', color: pick(['#f8f9fa', '#ffd60a', '#2a9d8f']) });
    dom('terminal', 'Terminal da Parangaba', 'Terminal', [{ x: -120, z: -71, hw: 44, hd: 15 }]);
  }
  // Lagoa da Parangaba: água no meio (não se entra), calçadão em volta.
  {
    reserved.push(rect(-55, -5, -90, -53));
    floor('calcada', rect(-55, -5, -90, -53));
    floor('agua', rect(-50, -10, -86, -60));
    box({ x: -30, z: -73, hw: 20, hd: 13, h: 1.7, kind: 'agua', hidden: true, color: '#1d3557' });
    for (const x of [-50, -10]) for (const z of [-58, -88]) decor.push({ kind: 'arvore', x, z, w: 4, d: 4, h: 6 });
  }
  // Estacionamento do Castelão: fileiras de carros, o estádio fica ao sul, fora do mapa.
  {
    const r = rect(5, 175, -90, -53);
    reserved.push(r);
    floor('asfalto', r);
    for (const z of [-60, -65, -77, -82]) {
      for (let x = 10; x <= 170; x += 2.7) {
        if (Math.abs(x - 60) < 6 || Math.abs(x - 120) < 6) continue; // ruas atravessam
        if (rand() < 0.35) continue;
        car(boxes, rand, x, z, pick(CAR_COLORS));
      }
    }
    dom('castelao', 'Estacionamento do Castelão', 'Castelão', [{ x: 90, z: -71, hw: 26, hd: 16 }]);
  }

  // ---------------------------------------------------------------- orla
  {
    // Ponte dos Ingleses: píer de madeira entrando no mar.
    decor.push({ kind: 'pier', x: -137, z: 79, w: 8, d: 22, h: 0.25, color: '#8d6e63' });
    box({ x: -137, z: 79, hw: 4, hd: 11, h: 0.25, kind: 'banco', hidden: true, color: '#8d6e63' });
    for (const sx of [-1, 1]) box({ x: -137 + sx * 4.1, z: 79, hw: 0.1, hd: 11, h: 1.1, kind: 'grade', color: '#d7ccc8' });
    dom('ponte', 'Ponte dos Ingleses', 'Ponte', [{ x: -137, z: 80, hw: 4, hd: 10 }]);
    // Feirinha da Beira-Mar: barracas em fileiras com corredores.
    for (const z of [64.5, 69.5]) for (let x = 34; x <= 96; x += 4) if (rand() > 0.12) box({ x, z, hw: 1.3, hd: 1.3, h: 2.4, kind: 'barraca', color: pick(BARRACA_CORES) });
    dom('feirinha', 'Feirinha da Beira-Mar', 'Feirinha', [{ x: 65, z: 67, hw: 33, hd: 5.5 }]);
    // Estátua de Iracema no pedestal, de frente para o mar.
    box({ x: 140, z: 78, hw: 2, hd: 2, h: 2.2, kind: 'marco', marco: 'iracema', color: '#adb5bd' });
    // Jangadas e guarda-sóis na areia; coqueiros no calçadão.
    for (const x of [-100, -60, 10, 110, 160]) box({ x: x + rand() * 6, z: 82 + rand() * 4, hw: 0.9, hd: 3, h: 0.9, kind: 'jangada', color: '#f4f1de' });
    for (let x = -165; x <= 165; x += 22) if (Math.abs(x + 137) > 8) decor.push({ kind: 'guarda-sol', x: x + rand() * 6, z: 74 + rand() * 8, w: 3, d: 3, h: 2.4, color: pick(BARRACA_CORES) });
    for (let x = -170; x <= 170; x += 12) if (!(x > 28 && x < 102)) circles.push({ x, z: 66, r: 0.35, kind: 'coqueiro' });
  }

  // ---------------------------------------------------------------- quarteirões comuns
  const style = (x: number, z: number): 'centro' | 'bairro' => (x < 60 ? 'centro' : z > 0 && x < 120 ? 'centro' : 'bairro');
  for (const [x0, x1] of COLS) {
    for (const [z0, z1] of [ROWS.meio, ROWS.norte]) {
      const block = rect(x0, x1, z0, z1);
      if (reserved.some((r) => overlaps(r, block, -1) && r.hw >= block.hw - 1 && r.hd >= block.hd - 1)) continue; // quarteirão todo é marco
      fillBlock(boxes, rand, block, style(block.x, block.z), reserved);
    }
  }

  // ---------------------------------------------------------------- postes e lixeiras nas calçadas
  for (const a of AVENIDAS)
    for (let x = -165; x <= 165; x += 18) {
      if (RUAS.some((r) => Math.abs(r - x) < 8)) continue;
      for (const sz of [-1, 1]) {
        const p = { x, z: a.z + sz * (a.hw + 1) };
        if (!boxes.some((b) => Math.abs(b.x - p.x) < b.hw + 0.8 && Math.abs(b.z - p.z) < b.hd + 0.8)) circles.push({ ...p, r: 0.25, kind: 'poste' });
      }
    }

  const map: GameMap = {
    seed,
    size: 'cidade',
    halfW: W,
    halfD: D,
    lanes: AVENIDAS.map((a) => a.z).filter((z) => z < 50),
    stadium: { x: 90, z: -D - 70, rx: 60, rz: 48, h: 26 },
    boxes,
    circles,
    sedes: sedes as [SedeDef, SedeDef],
    controlPoints: dominacoes,
    spots: [],
    ground,
    decor,
  };
  map.nav = buildNav(map);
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
function buildNav(map: GameMap): NavGraph {
  const nodes: Vec2[] = [];
  for (const a of AVENIDAS) {
    for (const x of RUAS) nodes.push({ x, z: a.z });
    for (const x of [-170, 170]) nodes.push({ x, z: a.z });
  }
  for (const x of RUAS) nodes.push({ x, z: -86 }, { x, z: 65 });
  for (const x of [-150, -90, -30, 30, 90, 150]) nodes.push({ x, z: 65 }, { x, z: 78 });
  // Corredores do estacionamento (entre as fileiras) e a entrada da Ponte dos Ingleses.
  for (const x of [10, 60, 120, 170]) nodes.push({ x, z: -71 });
  // Meio de cada quadra nas ruas (portões das sedes e entradas dos lugares dão para elas).
  for (const x of RUAS) for (const z of [-71, -24, 29]) nodes.push({ x, z });
  nodes.push({ x: -137, z: 66 }, { x: 31, z: 67 }, { x: 99, z: 67 }); // ponte; pontas do corredor da Feirinha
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
