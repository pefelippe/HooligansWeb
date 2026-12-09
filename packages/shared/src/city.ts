import { CAR } from './cars';
import type { TeamSide, Vec2 } from './combat/types';
import { type Box, type Circle, type ControlPointDef, type Decor, type GameMap, type GroundKind, type NavGraph, type Rect, segmentBoxHit, segmentCrossesDeep, type SedeDef } from './map';
import { nextRandom } from './rng';
import { sedeDuplexAt } from './sede';

// Cidade (270 × 308 m): Fortaleza como um tabuleiro de 8 × 8 quarteirões de 25 m, separados por ruas de
// 10 m. Na prática são 4 × 4 lotes de 2 × 2 quarteirões (as ruas de dentro deles somem); as ruas que sobram
// formam a grade, e as leste-oeste têm nome de avenida. O layout é fixo; a seed só sorteia os detalhes.
// Norte (+z) é o mar. Sedes nos cantos; dominações [D] no miolo e no meio das bordas, girando como um
// cata-vento (cada sede fica à mesma distância de tudo). Sem casas: todo quarteirão encosta numa sede.
//
//            c0-1              c2-3              c4-5              c6-7
//  mar ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
//  areia: Aterro · Ponte dos Ingleses · Iracema · Feirinha · Mercado dos Peixes
//  ═══════════════════════════════ Av. Beira-Mar ════════════════════════════════
//  r0-1   SEDE Jacarecanga  Dragão do Mar     Estação [D]       SEDE Aldeota
//  r2-3   Terminal [D]      Raute (balada)    C. Eventos [D]    Prefeitura+Theatro
//  r4-5   Cocó              Lagoa [D]         Castelão [D]      Ferro-Velho [D]
//  r6-7   SEDE Parangaba    Sh. Enguatemir [D] Pç. do Ferreira  SEDE Messejana
//  (o estádio fica ao sul, fora do mapa)

/** Grade: colunas e linhas de quarteirões, tamanho do quarteirão e largura das ruas (m). */
const NC = 8;
const NR = 8;
const BW = 25;
const BD = 25;
const RUA_HW = 5;
const PX = BW + 2 * RUA_HW;
const PZ = BD + 2 * RUA_HW;
/** Faixa da orla ao norte da primeira linha: Beira-Mar (10) + calçadão (6) + areia (22). */
const NORTE = 38;
export const CITY = { halfW: (NC * BW + (NC - 1) * 2 * RUA_HW) / 2, halfD: (NORTE + NR * BD + (NR - 1) * 2 * RUA_HW) / 2 } as const;
const W = CITY.halfW;
const D = CITY.halfD;

/** Colunas de quarteirões, de oeste para leste (x0, x1). */
const COLS: [number, number][] = Array.from({ length: NC }, (_, c) => [-W + c * PX, -W + c * PX + BW]);
/** Linhas de quarteirões, do norte para o sul (z0, z1). */
const ROWS: [number, number][] = Array.from({ length: NR }, (_, r) => [D - NORTE - r * PZ - BD, D - NORTE - r * PZ]);
/** Ruas norte-sul (x do eixo), entre as colunas c e c+1. */
const RUAS = COLS.slice(0, -1).map(([, x1]) => x1 + RUA_HW);
/** Ruas leste-oeste (z do eixo): a Beira-Mar e uma entre cada par de linhas. */
const TRAVESSAS = [D - NORTE + RUA_HW, ...ROWS.slice(0, -1).map(([z0]) => z0 - RUA_HW)];
// Avenidas nas ruas que nenhum lote corta: a Beira-Mar e as que passam entre as fileiras de dominações.
const NOMES: Record<number, string> = { 0: 'Av. Beira-Mar', 2: 'Av. Monsenhor Tabosa', 4: 'Av. Santos Dumont', 6: 'Av. 13 de Maio' };
/** Avenidas leste-oeste com nome: centro em z (meia largura 5). */
export const AVENIDAS = Object.entries(NOMES).map(([k, nome]) => ({ z: TRAVESSAS[Number(k)]!, nome }));
export const AV_HW = RUA_HW;
/** Calçadão e areia da orla (z). */
export const ORLA = { calcadao: D - 28, areia: D - 22 };
/** Mar: começa na borda norte do mapa, dá pé nos primeiros `raso` m; a correnteza segura em `limite`. */
export const MAR = { raso: 6, limite: D + 32 };
/** Largura da calçada em volta dos quarteirões comuns (m). */
const SIDEWALK = 2;

const CAR_COLORS = ['#c0c4cc', '#1d1f24', '#f2f2f2', '#8b1e2d', '#1f3f7a', '#5d6670', '#a8742a', '#2e5e3e', '#d9cfb6'];
const PREDIO_CORES = ['#8e9aa6', '#b9a68c', '#7f8c8d', '#a3907a', '#6f7d8c', '#c2b8a3', '#9a8c7a'];
const CASA_CORES = ['#e9c46a', '#f4a261', '#e76f51', '#8ecae6', '#90be6d', '#f2e8cf', '#e5989b', '#bde0fe', '#ffb703'];
const BARRACA_CORES = ['#e94f37', '#f6c445', '#2a9d8f', '#e76f51', '#3d5a80', '#8ac926'];

const rect = (x0: number, x1: number, z0: number, z1: number): Rect => ({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, hw: (x1 - x0) / 2, hd: (z1 - z0) / 2 });
const overlaps = (a: Rect, b: Rect, pad = 0) => Math.abs(a.x - b.x) < a.hw + b.hw + pad && Math.abs(a.z - b.z) < a.hd + b.hd + pad;
/** Quarteirão (coluna c, linha r). */
const block = (c: number, r: number): Rect => rect(COLS[c]![0], COLS[c]![1], ROWS[r]![0], ROWS[r]![1]);
/** Lote de 2 × 2 quarteirões com canto noroeste em (c, r): 60 × 60 m, ruas de dentro incluídas. */
const lot = (c: number, r: number): Rect => rect(COLS[c]![0], COLS[c + 1]![1], ROWS[r + 1]![0], ROWS[r]![1]);
/** Centro x da coluna c. */
const cx = (c: number) => (COLS[c]![0] + COLS[c]![1]) / 2;

/** Sedes nos cantos: as duas primeiras (diagonal oposta) jogam as partidas de 2 torcidas. */
export const CITY_SEDES: { x: number; z: number; side: -1 | 1; bairro: string; c: number; r: number }[] = (
  [
    [0, 6, -1, 'Parangaba'],
    [6, 0, 1, 'Aldeota'],
    [0, 0, -1, 'Jacarecanga'],
    [6, 6, 1, 'Messejana'],
  ] as const
).map(([c, r, side, bairro]) => {
  const b = lot(c, r);
  // Galpão do lado de fora (borda do mapa); o pátio, com a garagem, fica virado para o centro.
  return { x: b.x + side * 14, z: b.z, side, bairro, c, r };
});

/** Lotes 2 × 2 (canto noroeste): sedes, dominações e marcos. As ruas de dentro deles não existem. */
const LOTES: [number, number][] = [
  ...CITY_SEDES.map((s) => [s.c, s.r] as [number, number]),
  [2, 2], [4, 2], [2, 4], [4, 4], [4, 0], [6, 4], [2, 6], [0, 2], // dominações: miolo + bordas em cata-vento
  [2, 0], [6, 2], [4, 6], [0, 4], // marcos
];

/** Coluna e linha (pode cair fora da grade) do ponto. */
const cellOf = (x: number, z: number) => ({ c: Math.floor((x + W) / PX), r: Math.floor((D - NORTE - z) / PZ) });
/** Estilo do quarteirão: prédios no centro, casas nos bairros. */
const blockStyle = (x: number, z: number): 'centro' | 'bairro' => {
  const { c, r } = cellOf(x, z);
  return r >= 2 && r <= 5 && c >= 2 && c <= 5 ? 'centro' : 'bairro';
};
/** Quarteirões da orla com a parede de prédios altos virados para o mar (Iracema → Meireles). */
const isOrla = (c: number, r: number) => r === 0 && c >= 2 && c <= 5;

/** Todos os quarteirões da grade (inclusive os que viraram lote), para o mapa inteiro. */
export function cityBlocks(): (Rect & { style: 'centro' | 'bairro' })[] {
  return COLS.flatMap((_, c) =>
    ROWS.map((_, r) => {
      const b = block(c, r);
      return { ...b, style: blockStyle(b.x, b.z) };
    }),
  );
}

/** Cartão de local do HUD: bairro onde você está e a avenida mais perto. */
export function cityPlace(p: Vec2): { bairro: string; perto: string } {
  const av = AVENIDAS.reduce((a, b) => (Math.abs(b.z - p.z) < Math.abs(a.z - p.z) ? b : a));
  if (p.z > ORLA.calcadao) return { bairro: p.x > cx(4) ? 'Meireles' : 'Praia de Iracema', perto: av.nome };
  if (blockStyle(p.x, p.z) === 'centro') return { bairro: 'Centro', perto: av.nome };
  const sede = CITY_SEDES.reduce((a, b) => (Math.hypot(b.x - p.x, b.z - p.z) < Math.hypot(a.x - p.x, a.z - p.z) ? b : a));
  return { bairro: sede.bairro, perto: av.nome };
}

/** [lo, hi] sem os trechos bloqueados (pedaços com mais de 0,5 m). */
function spans(lo: number, hi: number, blocked: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  let a = lo;
  for (const [b0, b1] of [...blocked].sort((p, q) => p[0] - q[0])) {
    if (b0 > a + 0.5) out.push([a, Math.min(b0, hi)]);
    a = Math.max(a, b1);
  }
  if (hi > a + 0.5) out.push([a, hi]);
  return out;
}

export function generateCity(seed: number, sedeCount = CITY_SEDES.length): GameMap {
  const rng = { seed };
  const rand = () => nextRandom(rng);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)] as T;
  const boxes: Box[] = [];
  const circles: Circle[] = [];
  const decor: Decor[] = [];
  const ground: NonNullable<GameMap['ground']> = [];
  // Mar: passa das pontas (x) e do limite (z) para a beira de raso existir só do lado da areia.
  const water: NonNullable<GameMap['water']> = [{ x: 0, z: D + 60, hw: W + 60, hd: 60, raso: MAR.raso }];
  const floor = (kind: GroundKind, r: Rect) => ground.push({ kind, ...r });
  /** Lugares onde o enchimento de prédios não entra. */
  const reserved: Rect[] = [];
  const box = (b: Omit<Box, 'h' | 'color'> & { h?: number; color?: string }) => boxes.push({ h: 2, color: '#888', ...b });
  const tree = (x: number, z: number) => decor.push({ kind: 'arvore', x, z, w: 4, d: 4, h: 6 });
  const banco = (x: number, z: number) => box({ x, z, hw: 1.1, hd: 0.3, h: 0.5, kind: 'banco', color: '#6b4f33' });
  const quiosque = (x: number, z: number) => box({ x, z, hw: 1.6, hd: 1.2, h: 2.6, kind: 'quiosque', color: pick(BARRACA_CORES) });
  /** Lote 2 × 2 tomado por um lugar: devolve o centro para posicionar as peças. */
  const take = (c: number, r: number, kind?: GroundKind): Rect => {
    const l = lot(c, r);
    reserved.push(l);
    if (kind) floor(kind, l);
    return l;
  };

  // ---------------------------------------------------------------- chão: calçada por baixo, ruas, orla
  // Os quarteirões comuns ficam em cima da calçada (miolo e passeio); poucos retângulos de chão no total.
  floor('calcada', rect(-W, W, -D, ORLA.calcadao));
  // Ruas leste-oeste (param nos lotes que as engolem).
  TRAVESSAS.forEach((z, k) => {
    const cut = LOTES.filter(([, r]) => r + 1 === k).map(([c]) => [COLS[c]![0], COLS[c + 1]![1]] as [number, number]);
    for (const [x0, x1] of spans(-W, W, cut)) floor('asfalto', rect(x0, x1, z - RUA_HW, z + RUA_HW));
  });
  // Ruas norte-sul, do sul até a Beira-Mar.
  RUAS.forEach((x, c) => {
    const cut = LOTES.filter(([lc]) => lc === c).map(([, r]) => [ROWS[r + 1]![0], ROWS[r]![1]] as [number, number]);
    for (const [z0, z1] of spans(-D, ROWS[0]![1], cut)) floor('asfalto', rect(x - RUA_HW, x + RUA_HW, z0, z1));
  });
  floor('calcada', rect(-W, W, ORLA.calcadao, ORLA.areia));
  floor('areia', rect(-W, W, ORLA.areia, D));
  // Faixas de pedestre nos cruzamentos das avenidas.
  for (const x of RUAS) for (const a of AVENIDAS.slice(1)) decor.push({ kind: 'faixa-pedestre', x, z: a.z + AV_HW + 1.5, w: RUA_HW * 2, d: 2.4, h: 0 });

  // ---------------------------------------------------------------- sedes (nos cantos)
  const carSpawns: NonNullable<GameMap['carSpawns']> = [];
  const sedes: SedeDef[] = CITY_SEDES.slice(0, sedeCount).map((s, i) => {
    const lote = take(s.c, s.r, 'concreto');
    // Duplex murado: galpão do lado de fora do terreno, portão de membros virado para o centro da cidade.
    return sedeDuplexAt(i as TeamSide, { boxes, decor, ground, carSpawns }, lote, s.side);
  });
  // As sedes que ainda não têm torcida ficam como praça (o lote continua reservado).
  for (const s of CITY_SEDES.slice(sedeCount)) {
    const o = take(s.c, s.r, 'praca');
    for (const x of [-20, 0, 20]) for (const z of [-20, 20]) tree(o.x + x, o.z + z);
    for (const x of [-8, 8]) banco(o.x + x, o.z);
  }

  // ---------------------------------------------------------------- dominações (miolo + bordas)
  const dominacoes: ControlPointDef[] = [];
  const dom = (id: string, nome: string, curto: string, area: Rect[], label?: Vec2) => {
    dominacoes.push({ id, nome, curto, area, label: label ?? { x: area[0]!.x, z: area[0]!.z } });
  };

  // [D] Estação João Felipe: prédio da estação, plataforma coberta e vagões parados.
  {
    const o = take(4, 0, 'concreto');
    box({ x: o.x, z: o.z + 16, hw: 22, hd: 5, h: 8, kind: 'marco', marco: 'estacao', color: '#e9d8a6' });
    decor.push({ kind: 'cobertura', x: o.x, z: o.z + 4, w: 40, d: 5, h: 4.5, color: '#8d99ae' });
    for (let x = -18; x <= 18; x += 9) box({ x: o.x + x, z: o.z + 4, hw: 0.3, hd: 0.3, h: 4.5, kind: 'muro', color: '#6c757d' });
    for (const x of [-12, 12]) box({ x: o.x + x, z: o.z - 8, hw: 9, hd: 1.4, h: 3.2, kind: 'onibus', color: '#9d0208' });
    dom('estacao', 'Estação João Felipe', 'Estação', [{ x: o.x, z: o.z - 4, hw: 24, hd: 14 }], { x: o.x, z: o.z - 2 });
  }
  /** [D] Shopping: caixa grande no fundo do lote, marquise na entrada e estacionamento na frente (sul). */
  const shopping = (c: number, r: number, id: string, nome: string, curto: string, cor: string) => {
    const o = take(c, r, 'asfalto');
    box({ x: o.x, z: o.z + 14, hw: 27, hd: 13, h: 14, kind: 'predio', color: cor });
    decor.push({ kind: 'cobertura', x: o.x, z: o.z - 1, w: 24, d: 4, h: 5, color: '#e9ecef' });
    for (const x of [-11, 11]) box({ x: o.x + x, z: o.z - 1, hw: 0.35, hd: 0.35, h: 5, kind: 'muro', color: '#e9ecef' });
    for (const dz of [-14, -22])
      for (let x = o.x - 27; x <= o.x + 27; x += 3) {
        if (Math.abs(x - o.x) < 7 || rand() < 0.4) continue;
        car(boxes, rand, x, o.z + dz, pick(CAR_COLORS));
      }
    dom(id, nome, curto, [{ x: o.x, z: o.z - 7, hw: 20, hd: 5 }, { x: o.x, z: o.z - 18, hw: 6, hd: 12 }]);
  };
  // [D] Raute: balada. Galpão escuro com letreiro neon, fila de entrada com grade e o pátio onde a galera fica do lado de fora.
  {
    const o = take(2, 2, 'asfalto');
    box({ x: o.x, z: o.z + 14, hw: 24, hd: 13, h: 10, kind: 'predio', color: '#241a33' });
    decor.push({ kind: 'cobertura', x: o.x, z: o.z, w: 18, d: 2.5, h: 4.5, color: '#ff2e88' });
    for (const x of [-8, 8]) box({ x: o.x + x, z: o.z, hw: 0.35, hd: 0.35, h: 4.5, kind: 'muro', color: '#7c3aed' });
    // Fila: duas grades baixas paralelas saindo da porta.
    for (const x of [-3, 3]) box({ x: o.x + x, z: o.z - 7, hw: 0.15, hd: 6, h: 1.1, kind: 'muro', color: '#c9ced6' });
    for (let x = o.x - 24; x <= o.x + 24; x += 3) {
      if (Math.abs(x - o.x) < 12 || rand() < 0.5) continue;
      car(boxes, rand, x, o.z - 20, pick(CAR_COLORS));
    }
    dom('raute', 'Balada Raute', 'Raute', [{ x: o.x, z: o.z - 7, hw: 20, hd: 5 }, { x: o.x, z: o.z - 18, hw: 6, hd: 12 }]);
  }
  // [D] Ferro-Velho: pilhas de sucata em corredores, muro em volta com dois portões.
  {
    const o = take(6, 4, 'terra');
    for (const z of [-24, 24]) for (const x of [-17, 17]) box({ x: o.x + x, z: o.z + z, hw: 11, hd: 0.25, h: 2.6, kind: 'muro', color: '#8d8d8d' });
    for (let x = -21; x <= 21; x += 7) for (let z = -16; z <= 16; z += 8) if (rand() > 0.2 && x !== 0 && z !== 0) box({ x: o.x + x + (rand() - 0.5), z: o.z + z, hw: 2.2, hd: 1.8, h: 1.4 + rand() * 0.15, kind: 'sucata', color: pick(CAR_COLORS) });
    dom('ferro-velho', 'Ferro-Velho', 'Ferro-Velho', [{ x: o.x, z: o.z, hw: 24, hd: 18 }]);
  }
  // [D] Lagoa da Parangaba (planta no Claude Design): lagoa "oval" (dois retângulos, beira rasa e meio fundo)
  // com pista de cooper em volta, deque e pedalinhos; no calçadão norte, onde fica a dominação, quatro bares,
  // palco do forró, mesas e a feirinha; academia ao ar livre a oeste, coco e açaí ao sul, coqueiros em volta.
  {
    const o = take(2, 4, 'calcada');
    const lz = o.z - 5;
    floor('terra', { x: o.x, z: lz, hw: 25, hd: 16.5 });
    for (const w of [{ hw: 22, hd: 10 }, { hw: 15, hd: 14 }]) {
      floor('agua', { x: o.x, z: lz, ...w });
      water.push({ x: o.x, z: lz, ...w, raso: 3 });
    }
    // Ilhota do cruzeiro: laje de grama com a cruz branca.
    box({ x: o.x - 8, z: lz - 1, hw: 2.6, hd: 2.6, h: 0.45, kind: 'laje', color: '#7fb069' });
    box({ x: o.x - 8, z: lz - 1, hw: 0.18, hd: 0.18, h: 3.4, kind: 'muro', color: '#f4f6fa' });
    box({ x: o.x - 8, z: lz - 1, hw: 0.9, hd: 0.16, h: 2.9, kind: 'muro', color: '#f4f6fa' });
    // Deque saindo do calçadão para dentro da água e os pedalinhos em volta.
    decor.push({ kind: 'pier', x: o.x + 8, z: o.z + 6.5, w: 4, d: 12, h: 0.25, color: '#8d6e63' });
    for (const [dx, dz, c] of [[3, 4, '#f4f6fa'], [13, 2, '#f4f6fa'], [5, -2, '#ffd166'], [14, -5, '#f4f6fa']] as const)
      box({ x: o.x + dx, z: lz + dz, hw: 0.8, hd: 1.1, h: 0.9, kind: 'jangada', color: c });
    // Calçadão norte (dominação): bares com mesas, palco do forró e a feirinha na beira da água.
    // O corredor do meio (x = centro) fica livre: é por onde os bots chegam da rua até a bandeira.
    for (const x of [-18, -7, 7, 18]) quiosque(o.x + x, o.z + 23);
    box({ x: o.x - 12.5, z: o.z + 24, hw: 3, hd: 2, h: 1, kind: 'marco', marco: 'palco', color: '#343a40' });
    for (let x = -20; x <= 20; x += 5) if (Math.abs(x) > 2) banco(o.x + x, o.z + 19.5);
    for (const x of [3.5, 12.5]) decor.push({ kind: 'guarda-sol', x: o.x + x, z: o.z + 20.5, w: 3, d: 3, h: 2.4, color: pick(BARRACA_CORES) });
    for (let x = -20; x <= 20; x += 5) if (x !== 0 && x !== 10) box({ x: o.x + x, z: o.z + 15.5, hw: 1.3, hd: 1.3, h: 2.4, kind: 'barraca', color: pick(BARRACA_CORES) });
    // Academia ao ar livre (oeste) e coco/açaí com bancos (sul).
    for (const dz of [-12, -6, 0]) box({ x: o.x - 27.5, z: lz + dz, hw: 0.6, hd: 1, h: 1.6, kind: 'grade', color: '#5a6068' });
    for (const x of [-12, 12]) quiosque(o.x + x, o.z - 26);
    for (const x of [-4, 0, 4]) banco(o.x + x, o.z - 26);
    for (const [dx, dz] of [[-27, 9], [27, 9], [27, -6], [27, -21], [-27, -21], [0, -28.5]] as const)
      circles.push({ x: o.x + dx, z: o.z + dz, r: 0.35, kind: 'coqueiro' });
    dom('lagoa', 'Lagoa da Parangaba', 'Lagoa', [{ x: o.x, z: o.z + 20, hw: 24, hd: 6 }]);
  }
  // Praça do Ferreira, na borda sul, com a Coluna da Hora (não é dominação: é o cruzamento de todo mundo).
  {
    const o = take(4, 6, 'praca');
    box({ x: o.x, z: o.z, hw: 1.6, hd: 1.6, h: 13, kind: 'marco', marco: 'coluna', color: '#d8d2c4' });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      quiosque(o.x + sx * 16, o.z + sz * 14);
      banco(o.x + sx * 7, o.z + sz * 6);
    }
    for (const x of [-22, -10, 10, 22]) for (const z of [-24, 24]) tree(o.x + x, o.z + z);
  }
  // [D] Centro de Eventos: pavilhão comprido com a praça de entrada.
  {
    const o = take(4, 2, 'praca');
    box({ x: o.x, z: o.z + 14, hw: 27, hd: 12, h: 12, kind: 'predio', color: '#d9d4c7' });
    decor.push({ kind: 'cobertura', x: o.x, z: o.z - 1, w: 40, d: 5, h: 6, color: '#8d99ae' });
    for (const x of [-22, -8, 8, 22]) tree(o.x + x, o.z - 24);
    dom('eventos', 'Centro de Eventos', 'Eventos', [{ x: o.x, z: o.z - 10, hw: 24, hd: 9 }]);
  }
  shopping(2, 6, 'enguatemir', 'Shopping Enguatemir', 'Enguatemir', '#7d6e83');
  // [D] Estacionamento do Castelão: fileiras de carros e um corredor em cruz (o estádio fica ao sul, fora do mapa).
  {
    const o = take(4, 4, 'asfalto');
    for (const dz of [22, 16, 8, -8, -16, -22])
      for (let x = o.x - 27; x <= o.x + 27; x += 2.7) {
        if (Math.abs(x - o.x) < 6 || rand() < 0.35) continue;
        car(boxes, rand, x, o.z + dz, pick(CAR_COLORS));
      }
    dom('castelao', 'Estacionamento do Castelão', 'Castelão', [{ x: o.x, z: o.z, hw: 26, hd: 4 }, { x: o.x, z: o.z, hw: 5, hd: 26 }]);
  }
  // [D] Terminal da Parangaba: plataformas cobertas e ônibus parados.
  {
    const o = take(0, 2, 'concreto');
    for (const z of [-12, 12]) {
      decor.push({ kind: 'cobertura', x: o.x, z: o.z + z, w: 54, d: 6, h: 4.5, color: '#adb5bd' });
      for (let x = -24; x <= 24; x += 12) box({ x: o.x + x, z: o.z + z, hw: 0.3, hd: 0.3, h: 4.5, kind: 'muro', color: '#6c757d' });
      box({ x: o.x - 14, z: o.z + z, hw: 8, hd: 0.8, h: 0.4, kind: 'banco', color: '#868e96' });
    }
    for (const [x, z] of [[-18, 0], [12, 0], [16, -22]] as const) box({ x: o.x + x, z: o.z + z, hw: 5, hd: 1.3, h: 3.4, kind: 'onibus', color: pick(['#f8f9fa', '#ffd60a', '#2a9d8f']) });
    dom('terminal', 'Terminal da Parangaba', 'Terminal', [{ x: o.x, z: o.z, hw: 26, hd: 20 }], { x: o.x - 2, z: o.z + 5 });
  }

  // ---------------------------------------------------------------- marcos (não são dominação)
  // Dragão do Mar: dois blocos ligados por passarela, praça no meio.
  {
    const o = take(2, 0, 'praca');
    for (const x of [-15, 15]) box({ x: o.x + x, z: o.z + 6, hw: 8, hd: 16, h: 10, kind: 'marco', marco: 'dragao', color: '#c1121f' });
    decor.push({ kind: 'cobertura', x: o.x, z: o.z + 6, w: 14, d: 3, h: 7, color: '#7d8597' });
    for (const x of [-20, 0, 20]) tree(o.x + x, o.z - 22);
  }
  // Prefeitura (Paço Municipal) e Theatro José de Alencar, com a praça na frente.
  {
    const o = take(6, 2, 'praca');
    box({ x: o.x - 14, z: o.z + 10, hw: 12, hd: 9, h: 12, kind: 'predio', color: '#efe9dc' });
    box({ x: o.x - 14, z: o.z - 6, hw: 0.2, hd: 0.2, h: 9, kind: 'muro', color: '#adb5bd' });
    box({ x: o.x + 14, z: o.z + 10, hw: 12, hd: 10, h: 12, kind: 'marco', marco: 'teatro', color: '#7a9e5a' });
    for (const x of [-22, -8, 8, 22]) tree(o.x + x, o.z - 20);
    for (const x of [-6, 6]) banco(o.x + x, o.z - 8);
  }
  // Parque do Cocó: mato e árvores, com uma lagoinha.
  {
    const o = take(0, 4, 'grama');
    floor('agua', { x: o.x + 14, z: o.z + 10, hw: 9, hd: 6 });
    water.push({ x: o.x + 14, z: o.z + 10, hw: 9, hd: 6, raso: 2 });
    for (let i = 0; i < 30; i++) {
      const x = o.x + (rand() - 0.5) * 2 * (o.hw - 3);
      const z = o.z + (rand() - 0.5) * 2 * (o.hd - 3);
      if (Math.abs(x - o.x) > 4 && Math.abs(z - o.z) > 4 && Math.hypot(x - o.x - 14, z - o.z - 10) > 12) tree(x, z); // fora das trilhas e da lagoinha
    }
    for (const x of [-18, -8]) banco(o.x + x, o.z - 6);
  }
  // ---------------------------------------------------------------- orla
  {
    const sea = (z: number) => ORLA.areia + z;
    // Ponte dos Ingleses: píer de madeira entrando no mar.
    const ponteX = cx(2);
    decor.push({ kind: 'pier', x: ponteX, z: sea(11), w: 8, d: 20, h: 0.25, color: '#8d6e63' });
    box({ x: ponteX, z: sea(11), hw: 4, hd: 10, h: 0.25, kind: 'banco', hidden: true, color: '#8d6e63' });
    for (const sx of [-1, 1]) box({ x: ponteX + sx * 4.1, z: sea(11), hw: 0.1, hd: 10, h: 1.1, kind: 'grade', color: '#d7ccc8' });
    // Aterro da Praia de Iracema: areião aberto com um palco de show.
    const aterroX = cx(0);
    box({ x: aterroX, z: sea(16), hw: 6, hd: 3, h: 1.2, kind: 'marco', marco: 'palco', color: '#343a40' });
    // Feirinha da Beira-Mar: barracas em fileiras com corredores.
    const feira = [cx(5) - 20, cx(5) + 20] as const;
    for (const z of [ORLA.calcadao + 2.5, ORLA.calcadao + 7.5]) for (let x = feira[0]; x <= feira[1]; x += 4) if (rand() > 0.12) box({ x, z, hw: 1.3, hd: 1.3, h: 2.4, kind: 'barraca', color: pick(BARRACA_CORES) });
    // Estátua de Iracema no pedestal, de frente para o mar.
    box({ x: cx(3) + 6, z: sea(10), hw: 2, hd: 2, h: 2.2, kind: 'marco', marco: 'iracema', color: '#adb5bd' });
    // Mercado dos Peixes (Mucuripe): bancas de peixe debaixo da cobertura, corredor no meio.
    const peixeX = cx(6) + 5;
    decor.push({ kind: 'cobertura', x: peixeX, z: sea(9), w: 30, d: 14, h: 4.5, color: '#457b9d' });
    for (const z of [sea(4), sea(14)]) for (let x = peixeX - 12; x <= peixeX + 12; x += 4) box({ x, z, hw: 1.3, hd: 1.3, h: 1.1, kind: 'barraca', color: '#e9ecef' });
    // Jangadas e guarda-sóis na areia; coqueiros no calçadão.
    const livre = (x: number) => Math.abs(x - ponteX) > 8 && Math.abs(x - aterroX) > 20 && Math.abs(x - peixeX) > 20;
    for (let x = -W + 20; x <= W - 20; x += 48) if (livre(x)) box({ x: x + rand() * 6, z: sea(16) + rand() * 4, hw: 0.9, hd: 3, h: 0.9, kind: 'jangada', color: '#f4f1de' });
    for (let x = -W + 10; x <= W - 10; x += 20) if (livre(x)) decor.push({ kind: 'guarda-sol', x: x + rand() * 6, z: sea(6) + rand() * 8, w: 3, d: 3, h: 2.4, color: pick(BARRACA_CORES) });
    for (let x = -W + 5; x <= W - 5; x += 12) if (!(x > feira[0] - 6 && x < feira[1] + 6)) circles.push({ x, z: ORLA.calcadao + 2, r: 0.35, kind: 'coqueiro' });
  }

  // ---------------------------------------------------------------- quarteirões comuns
  const avZ = new Set(AVENIDAS.map((a) => a.z));
  for (let c = 0; c < NC; c++)
    for (let r = 0; r < NR; r++) {
      const b = block(c, r);
      if (reserved.some((q) => overlaps(q, b, -1))) continue; // quarteirão dentro de um lote
      // Calçada de SIDEWALK m em volta: as construções recuam do meio-fio.
      const S = SIDEWALK;
      fillBlock(boxes, rand, { x: b.x, z: b.z, hw: b.hw - S, hd: b.hd - S }, isOrla(c, r) ? 'orla' : blockStyle(b.x, b.z), reserved);
      // Árvores na calçada das avenidas.
      for (const [z, rua] of [[b.z + b.hd - 1, b.z + b.hd + RUA_HW], [b.z - b.hd + 1, b.z - b.hd - RUA_HW]] as const) {
        if (!avZ.has(rua)) continue;
        for (const x of [b.x - 6, b.x + 6]) {
          const p = { x, z, hw: 1, hd: 1 };
          if (!boxes.some((q) => overlaps(q, p, 0.3))) decor.push({ kind: 'arvore', x, z, w: 3.2, d: 3.2, h: 5.5 });
        }
      }
    }

  // ---------------------------------------------------------------- carros dirigíveis parados nas avenidas
  AVENIDAS.slice(1).forEach((a, i) => {
    (i % 2 ? [1, 3, 5] : [1, 3, 5]).forEach((rua, j) => carSpawns.push({ x: RUAS[rua]! + (i % 2 ? -17 : 17), z: a.z + (i % 2 ? 2.5 : -2.5), yaw: i % 2 ? Math.PI / 2 : -Math.PI / 2, kind: j === 1 ? 'carro' : 'moto' }));
  });

  // ---------------------------------------------------------------- postes nas calçadas das avenidas
  for (const a of AVENIDAS)
    for (let x = -W + 10; x <= W - 10; x += 24) {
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
    stadium: { x: 0, z: -D - 70, rx: 60, rz: 48, h: 26 },
    boxes,
    circles,
    sedes,
    controlPoints: dominacoes,
    spots: [],
    ground,
    decor,
    carSpawns,
    water,
    northZ: MAR.limite,
  };
  map.nav = buildNav(map);
  return map;
}

function car(boxes: Box[], rand: () => number, x: number, z: number, color: string): void {
  boxes.push({ x: x + (rand() - 0.5) * 0.3, z: z + (rand() - 0.5) * 0.4, hw: CAR.hw, hd: CAR.hd, h: CAR.h, kind: 'carro', color });
}

/**
 * Prédios (centro) ou casas (bairro) nas faces norte e sul do quarteirão, com becos que levam ao miolo.
 * Na orla, a face norte é uma parede de prédios altos virados para o mar. Pula o que encosta em lugar reservado.
 */
function fillBlock(boxes: Box[], rand: () => number, b: Rect, style: 'centro' | 'bairro' | 'orla', reserved: Rect[]): void {
  const alto = style !== 'bairro';
  const depth = style === 'orla' ? 10 : alto ? 7 : 6;
  const back = alto ? 7 : 6;
  const x0 = b.x - b.hw;
  const x1 = b.x + b.hw;
  const z0 = b.z - b.hd;
  const z1 = b.z + b.hd;
  const place = (r: Rect, torre = false) => {
    if (r.hw < 1.5 || r.hd < 1.5) return;
    if (reserved.some((q) => overlaps(q, r, 1))) return;
    // Torre da orla: 14 a 32 andares de 3 m.
    const h = torre ? (14 + Math.floor(rand() * 19)) * 3 : alto ? 8 + Math.floor(rand() * 5) * 3 : 3.5 + rand() * 2.5;
    boxes.push({ ...r, h, kind: alto ? 'predio' : 'casa', color: (alto ? PREDIO_CORES : CASA_CORES)[Math.floor(rand() * 7)] ?? '#999' });
  };
  const run = (from: number, to: number, put: (a: number, c: number) => void, min = 6, extra = 6) => {
    let a = from;
    while (a < to - 2) {
      const len = Math.min(to - a, min + rand() * extra);
      put(a, a + len);
      a += len + (rand() < 0.35 ? 2.5 : 0);
    }
  };
  if (style === 'orla') run(x0, x1, (a, c) => place(rect(a, c, z1 - depth, z1), true), 9, 5);
  else run(x0, x1, (a, c) => place(rect(a, c, z1 - depth, z1)));
  run(x0, x1, (a, c) => place(rect(a, c, z0, z0 + back)));
}

/**
 * Grafo de navegação: cruzamentos, pontas das ruas, os quatro lados de cada lote, as dominações e os
 * portões das sedes, ligados quando há caminho reto livre entre eles (só vizinhos). O menor caminho de
 * cada nó para todos sai de um Dijkstra por nó (o grafo é esparso).
 */
function buildNav(map: GameMap): NavGraph {
  const nodes: Vec2[] = [];
  for (const z of TRAVESSAS) {
    for (const x of RUAS) nodes.push({ x, z });
    for (const x of [-W + 4, W - 4]) nodes.push({ x, z });
  }
  // Pontas das ruas no sul.
  for (const x of RUAS) nodes.push({ x, z: -D + 4 });
  // Calçadão e areia.
  for (let x = -W + 25; x <= W - 25; x += 50) nodes.push({ x, z: ORLA.calcadao + 3 }, { x, z: ORLA.areia + 12 });
  // Meio de cada lado dos lotes (na rua), por onde se entra.
  for (const [c, r] of LOTES) {
    const l = lot(c, r);
    nodes.push({ x: l.x, z: l.z + l.hd + RUA_HW }, { x: l.x, z: l.z - l.hd - RUA_HW }, { x: l.x - l.hw - RUA_HW, z: l.z }, { x: l.x + l.hw + RUA_HW, z: l.z });
  }
  for (const d of map.controlPoints) nodes.push({ ...d.label });
  for (const sd of map.sedes) for (const door of sd.doors) nodes.push({ ...door.outside });
  // Nós quase no mesmo lugar (porta da sede encostada no meio do lado do lote) viram um só: senão o próximo salto é o próprio ponto.
  const free = nodes.filter((p, i) => !nodes.slice(0, i).some((q) => Math.hypot(p.x - q.x, p.z - q.z) < 2) && Math.abs(p.x) < W && Math.abs(p.z) < D && !map.boxes.some((b) => !(b.kind === 'banco' && b.h < 0.3) && Math.abs(p.x - b.x) < b.hw + 0.5 && Math.abs(p.z - b.z) < b.hd + 0.5));
  const n = free.length;
  const adj: [number, number][][] = Array.from({ length: n }, () => []);
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      const a = free[i]!;
      const b = free[j]!;
      const d = Math.hypot(a.x - b.x, a.z - b.z);
      if (d > 75 || !navClear(map, a, b, 1.5)) continue; // folga: quem sai um pouco da linha ainda vê o próximo nó
      adj[i]!.push([j, d]);
      adj[j]!.push([i, d]);
    }
  const dist: number[][] = [];
  const next: number[][] = [];
  for (let s = 0; s < n; s++) {
    const ds = new Array<number>(n).fill(Infinity);
    const first = new Array<number>(n).fill(-1);
    ds[s] = 0;
    first[s] = s;
    // Heap binário de [custo, nó].
    const heap: [number, number][] = [[0, s]];
    const pop = () => {
      const top = heap[0]!;
      const last = heap.pop()!;
      if (heap.length) {
        heap[0] = last;
        for (let k = 0; ; ) {
          const l = 2 * k + 1;
          const r = l + 1;
          let m = k;
          if (l < heap.length && heap[l]![0] < heap[m]![0]) m = l;
          if (r < heap.length && heap[r]![0] < heap[m]![0]) m = r;
          if (m === k) break;
          [heap[k], heap[m]] = [heap[m]!, heap[k]!];
          k = m;
        }
      }
      return top;
    };
    const push = (e: [number, number]) => {
      heap.push(e);
      for (let k = heap.length - 1; k > 0; ) {
        const p = (k - 1) >> 1;
        if (heap[p]![0] <= heap[k]![0]) break;
        [heap[k], heap[p]] = [heap[p]!, heap[k]!];
        k = p;
      }
    };
    while (heap.length) {
      const [du, u] = pop();
      if (du > ds[u]!) continue;
      for (const [v, w] of adj[u]!) {
        const dv = du + w;
        if (dv < ds[v]!) {
          ds[v] = dv;
          first[v] = u === s ? v : first[u]!;
          push([dv, v]);
        }
      }
    }
    dist.push(ds);
    next.push(first);
  }
  return { nodes: free, next, dist };
}

/** Caminho reto livre (da largura de um lutador, na altura do pé: banco baixo também barra) entre dois pontos. */
export function navClear(map: Pick<GameMap, 'boxes' | 'circles' | 'water'>, a: Vec2, b: Vec2, half = 0.5): boolean {
  if (segmentCrossesDeep(map.water, a, b)) return false;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dz) || 1;
  const minX = Math.min(a.x, b.x) - half - 0.5;
  const maxX = Math.max(a.x, b.x) + half + 0.5;
  const minZ = Math.min(a.z, b.z) - half - 0.5;
  const maxZ = Math.max(a.z, b.z) + half + 0.5;
  for (const c of map.circles) {
    if (c.x < minX || c.x > maxX || c.z < minZ || c.z > maxZ) continue;
    const t = Math.max(0, Math.min(1, ((c.x - a.x) * dx + (c.z - a.z) * dz) / (len * len)));
    if (Math.hypot(a.x + dx * t - c.x, a.z + dz * t - c.z) < c.r + half - 0.05) return false;
  }
  const ox = (-dz / len) * half;
  const oz = (dx / len) * half;
  return [-1, 0, 1].every((k) => segmentBoxHit(map.boxes, { x: a.x + ox * k, y: 0.35, z: a.z + oz * k }, { x: b.x + ox * k, y: 0.35, z: b.z + oz * k }) >= 1);
}

/**
 * Próximo ponto para ir de `from` até `to` pelas ruas: o próprio `to` se o caminho reto está livre,
 * senão o nó visível que começa o menor caminho (nó visível de `from` → grafo → nó visível de `to`).
 */
export function navWaypoint(map: Pick<GameMap, 'boxes' | 'circles' | 'nav' | 'water'>, from: Vec2, to: Vec2): Vec2 {
  const nav = map.nav;
  const d = (p: Vec2, q: Vec2) => Math.hypot(p.x - q.x, p.z - q.z);
  // Linha reta longa na grade quase nunca é livre (e testar custa caro): o grafo resolve.
  if (!nav || (d(from, to) < NAV_RETO && navClear(map, from, to))) return to;
  // Nós de chegada: os mais perto do destino com caminho reto até ele.
  const ends = nearest(nav.nodes, to, 12).filter((c) => navClear(map, to, nav.nodes[c.i]!));
  if (!ends.length) return to;
  // Nós de saída: os 24 mais perto de `from`, por custo total; o primeiro visível ganha.
  // (Na grade grande, os mais baratos no total ficam atrás de prédios.)
  const starts = nearest(nav.nodes, from, 24)
    .map(({ i, d: dn }) => {
      let best = ends[0]!;
      for (const e of ends) if (nav.dist[i]![e.i]! + e.d < nav.dist[i]![best.i]! + best.d) best = e;
      return { i, dn, end: best.i, cost: dn + nav.dist[i]![best.i]! + best.d };
    })
    .filter((c) => c.cost < Infinity)
    .sort((a, b) => a.cost - b.cost);
  // Entre os primeiros nós visíveis, mira o alvo de menor custo de verdade: o nó ou, se já dá para ver
  // com folga, o salto seguinte (cortar caminho). Custo geométrico, então andar para o alvo não vira o jogo
  // para o outro lado no passo seguinte (era o que fazia o bot ricochetear entre dois nós).
  let best: { p: Vec2; cost: number } | null = null;
  for (const s of starts) {
    // Cota: o salto economiza no máximo a ida até o nó e volta (desigualdade triangular).
    if (best && s.cost - 2 * s.dn >= best.cost) break;
    const n = nav.nodes[s.i]!;
    const e = ends.find((c) => c.i === s.end)!;
    const hop = s.i === s.end ? to : nav.nodes[nav.next[s.i]![s.end]!]!;
    const hopCost = s.i === s.end ? d(from, to) : d(from, hop) + nav.dist[nav.next[s.i]![s.end]!]![s.end]! + e.d;
    // O salto vale mesmo sem ver o nó (senão a opção some e volta conforme o nó pisca atrás de um banco).
    if ((!best || hopCost < best.cost) && (d(n, from) < 1.5 || (hopCost < s.cost && navClear(map, from, hop, 1.5)))) best = { p: hop, cost: hopCost };
    else if ((!best || s.cost < best.cost) && navClear(map, from, n)) best = { p: n, cost: s.cost };
  }
  if (best) return best.p;
  return to;
}

/** Até onde navWaypoint tenta a linha reta direto ao destino (m). */
const NAV_RETO = 120;

/** Os `k` nós mais perto de `p` (índice e distância), do mais perto ao mais longe, sem ordenar a lista toda. */
function nearest(nodes: readonly Vec2[], p: Vec2, k: number): { i: number; d: number }[] {
  const out: { i: number; d: number }[] = [];
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]!;
    const dd = Math.hypot(n.x - p.x, n.z - p.z);
    if (out.length === k && dd >= out[k - 1]!.d) continue;
    let j = Math.min(out.length, k - 1);
    if (out.length < k) out.push({ i, d: dd });
    while (j > 0 && out[j - 1]!.d > dd) {
      out[j] = out[j - 1]!;
      j--;
    }
    out[j] = { i, d: dd };
  }
  return out;
}
