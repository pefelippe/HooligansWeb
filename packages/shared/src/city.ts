import { CAR } from './cars';
import type { TeamSide, Vec2 } from './combat/types';
import { type Box, type Circle, type ControlPointDef, type Decor, type GameMap, type GroundKind, type NavGraph, type Rect, segmentBoxHit, segmentCrossesDeep, type SedeDef } from './map';
import { nextRandom } from './rng';
import { sedeDuplexAt } from './sede';
import { TORCIDAS_ATIVAS } from './torcidas';

// Cidade (648 × 674 m): 8 × 8 quarteirões de 60 m. Todo quarteirão é cercado de rua pelos quatro lados, e toda rua é
// igual: pista de 12 m (duas mãos, com vaga de carro junto do meio-fio), calçada de 3,5 m de cada lado, faixa de
// pedestre e semáforo em cada cruzamento. O que é do quarteirão (prédio, estacionamento, dominação) fica dentro dele.
// Norte (+z) é o mar e oeste é +x: olhando para o mar, a coluna 7 fica à esquerda, como no mapa.
// O miolo 4 × 4 é Fortaleza; em volta, as regiões. Sedes [S] em cantos opostos dele, e as 4 dominações
// [D] no meio, à mesma distância média das duas. Os outros lugares não têm bandeira. O layout é fixo.
//
//        c7       c6       c5        c4        c3        c2       c1       c0
//  mar ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
//  r0  Paracuru          |  Beira-Mar                           |  Aquiraz      (r0 e r1: só torres)
//  r1  Paracuru          |  Beira-Mar                           |
//  r2  [D]SHOPPING (2 × 2) |  praça   [D]Estação Dragão  [S]Aldeota  |
//  r3  Caucaia           |  Paço      Eventos  C A S T E L Ã O [D]   |  Beach Parque
//  r4  Raimundão         |  Terminal [D]Lagoa   (2 × 2, sem rua)     |  Cocó
//  r5                    |  [S]Parang. Ferreira  praça      praça  |
//  r6  Pacajus
//  r7                                          Feira do Caju

/** Grade: quarteirões por lado, tamanho do quarteirão, calçada e meia pista (m). */
const N = 8;
const LOTE = 60;
export const CALCADA = 3.5;
export const RUA_HW = 6;
const PASSO = LOTE + 2 * (CALCADA + RUA_HW);
/** Do quarteirão da borda até o muro: calçada, rua de contorno e a calçada do muro. */
const CONTORNO = CALCADA + 2 * RUA_HW + 2;
/** Do quarteirão da borda até o mar: calçada, Beira-Mar, calçadão (6) e areia (22). */
const NORTE = CALCADA + 2 * RUA_HW + 28;
const GRADE = N * LOTE + (N - 1) * 2 * (CALCADA + RUA_HW);
export const CITY = { halfW: (GRADE + 2 * CONTORNO) / 2, halfD: (NORTE + GRADE + CONTORNO) / 2 } as const;
const W = CITY.halfW;
const D = CITY.halfD;

/** Quarteirão da coluna c (leste → oeste) e linha r (norte → sul). */
const lot = (c: number, r: number): Rect => ({ x: -W + CONTORNO + LOTE / 2 + c * PASSO, z: D - NORTE - LOTE / 2 - r * PASSO, hw: LOTE / 2, hd: LOTE / 2 });
/** Bloco de 2 × 2 quarteirões juntos, sem as ruas do meio, do quarteirão (c, r) ao (c + 1, r + 1). */
const bloco2 = (c: number, r: number) => ({ c, r, x: lot(c, r).x + PASSO / 2, z: lot(c, r).z - PASSO / 2, hw: (LOTE + PASSO) / 2, hd: (LOTE + PASSO) / 2 });
const CASTELAO = bloco2(2, 3);
/** Shopping Enguatemir: perto da orla e longe do Castelão (Caucaia). */
const SHOPPING = bloco2(6, 2);
const BLOCOS2 = [CASTELAO, SHOPPING];
const noBloco2 = (c: number, r: number) => BLOCOS2.find((b) => c >= b.c && c <= b.c + 1 && r >= b.r && r <= b.r + 1);
/** Rua `k` (de leste a oeste, RUAS) cortada no trecho do quarteirão de linha `n`? E a travessa `k` no da coluna `n`? */
const ruaCortada = (k: number, n: number) => BLOCOS2.some((b) => k === b.c + 1 && n >= b.r && n <= b.r + 1);
const travessaCortada = (k: number, n: number) => BLOCOS2.some((b) => k === b.r + 1 && n >= b.c && n <= b.c + 1);
/** Eixo das ruas: uma de cada lado de cada quarteirão, contorno incluído. */
const RUAS = Array.from({ length: N + 1 }, (_, c) => lot(0, 0).x + (c - 0.5) * PASSO);
const TRAVESSAS = Array.from({ length: N + 1 }, (_, r) => lot(0, 0).z - (r - 0.5) * PASSO);
/** Vias leste-oeste, do norte para o sul: centro em z. */
export const AVENIDAS = ['Av. Beira-Mar', 'Av. da Abolição', 'Av. Monsenhor Tabosa', 'Av. Santos Dumont', 'Av. Domingos Olímpio', 'Av. 13 de Maio', 'Av. Alberto Craveiro', 'Anel Viário', 'BR-116'].map((nome, i) => ({ z: TRAVESSAS[i]!, nome }));
/** Vias norte-sul, de leste para oeste: centro em x. */
export const RUAS_NS = ['CE-040', 'Av. Maestro Lisboa', 'Av. Washington Soares', 'Av. Barão de Studart', 'Av. Dom Manuel', 'Av. da Universidade', 'Av. José Bastos', 'BR-222', 'CE-085'].map((nome, i) => ({ x: RUAS[i]!, nome }));
/** Calçadão e areia da orla (z). */
export const ORLA = { calcadao: D - 28, areia: D - 22 };
/** Mar: começa na borda norte do mapa, dá pé nos primeiros `raso` m; a correnteza segura em `limite`. */
export const MAR = { raso: 6, limite: D + 92 }; // limite: logo depois da ponta dos espigões

const CAR_COLORS = ['#c0c4cc', '#2b2e36', '#f2f2f2', '#8b1e2d', '#1f3f7a', '#5d6670', '#a8742a', '#2e5e3e', '#d9cfb6'];
const BARRACA_CORES = ['#e94f37', '#f6c445', '#2a9d8f', '#e76f51', '#3d5a80', '#8ac926'];

const rect = (x0: number, x1: number, z0: number, z1: number): Rect => ({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, hw: (x1 - x0) / 2, hd: (z1 - z0) / 2 });

/** Barraca de praia (`decor` 'barraca-praia'): postes, balcão e mesas, os mesmos para a colisão e para o desenho. */
export function barracaPecas(b: { x: number; z: number; w: number; d: number }): { postes: Vec2[]; balcao: Rect; mesas: Vec2[] } {
  const postes: Vec2[] = [];
  for (const x of [-b.w / 2 + 0.4, 0, b.w / 2 - 0.4]) for (const z of [-b.d / 2 + 0.4, b.d / 2 - 0.4]) postes.push({ x: b.x + x, z: b.z + z });
  const mesas: Vec2[] = [];
  // Debaixo da palha (duas fileiras) e na areia da frente, entre os guarda-sóis.
  for (const z of [-0.5, 2.4]) for (const x of [-7.5, -2.5, 2.5, 7.5]) mesas.push({ x: b.x + x, z: b.z + z });
  for (const x of [-9, -3, 3, 9]) mesas.push({ x: b.x + x, z: b.z + b.d / 2 + 4.2 });
  return { postes, balcao: { x: b.x, z: b.z - b.d / 2 + 1.5, hw: 5, hd: 0.5 }, mesas };
}

/** Regiões: faixas de quarteirões (colunas c0..c1, linhas r0..r1) que cobrem a grade inteira. */
export const REGIOES = [
  { nome: 'Beira-Mar', c0: 2, c1: 5, r0: 0, r1: 1 },
  { nome: 'Fortaleza', c0: 2, c1: 5, r0: 2, r1: 5 },
  { nome: 'Paracuru', c0: 6, c1: 7, r0: 0, r1: 1 },
  { nome: 'Caucaia', c0: 6, c1: 7, r0: 2, r1: 5 },
  { nome: 'Aquiraz', c0: 0, c1: 1, r0: 0, r1: 5 },
  { nome: 'Pacajus', c0: 0, c1: 7, r0: 6, r1: 7 },
].map((g) => {
  const a = lot(g.c0, g.r0);
  const b = lot(g.c1, g.r1);
  return { ...g, ...rect(a.x - LOTE / 2, b.x + LOTE / 2, b.z - LOTE / 2, a.z + LOTE / 2) };
});
const regiao = (c: number, r: number) => REGIOES.find((g) => c >= g.c0 && c <= g.c1 && r >= g.r0 && r <= g.r1)!.nome;

/** Sedes nos cantos do miolo: as duas primeiras (diagonal oposta) jogam as partidas de 2 torcidas. */
export const CITY_SEDES: { x: number; z: number; side: -1 | 1; bairro: string; c: number; r: number }[] = (
  [
    [5, 5, 1, 'Parangaba'],
    [2, 2, -1, 'Aldeota'],
    [5, 2, 1, 'Jacarecanga'],
    [2, 5, -1, 'Messejana'],
  ] as const
).map(([c, r, side, bairro]) => {
  const b = lot(c, r);
  // Galpão do lado de fora do miolo; o portão fica virado para o centro.
  return { x: b.x + side * 14, z: b.z, side, bairro, c, r };
});

/** Os 2 × 2 quarteirões do meio são o Centro. */
const noCentro = (p: Vec2) => Math.abs(p.x - RUAS[N / 2]!) < PASSO && Math.abs(p.z - TRAVESSAS[N / 2]!) < PASSO;

/** Todos os quarteirões (sem a calçada em volta), para o mapa inteiro. Os blocos 2 × 2 (Castelão, shopping) valem por quatro. */
export function cityBlocks(): (Rect & { regiao: string; c: number; r: number })[] {
  return Array.from({ length: N * N }, (_, i) => {
    const [c, r] = [i % N, Math.floor(i / N)];
    return { ...lot(c, r), regiao: regiao(c, r), c, r };
  }).flatMap((q) => {
    const b = noBloco2(q.c, q.r);
    return !b ? [q] : q.c === b.c && q.r === b.r ? [{ ...q, ...b }] : [];
  });
}

/** Cartão de local do HUD: bairro (em Fortaleza) ou região onde você está e a via mais perto. */
export function cityPlace(p: Vec2): { bairro: string; perto: string } {
  const perto = [...AVENIDAS.map((a) => ({ nome: a.nome, d: Math.abs(a.z - p.z) })), ...RUAS_NS.map((r) => ({ nome: r.nome, d: Math.abs(r.x - p.x) }))].reduce((a, b) => (b.d < a.d ? b : a)).nome;
  const casa = (v: number) => Math.max(0, Math.min(N - 1, Math.floor(v / PASSO)));
  const onde = regiao(casa(p.x - RUAS[0]!), casa(TRAVESSAS[0]! - p.z));
  if (p.z > ORLA.calcadao && onde === 'Beira-Mar') return { bairro: p.x > 0 ? 'Praia de Iracema' : 'Meireles', perto: AVENIDAS[0]!.nome };
  if (onde !== 'Fortaleza') return { bairro: onde, perto };
  if (noCentro(p)) return { bairro: 'Centro', perto };
  const sede = CITY_SEDES.reduce((a, b) => (Math.hypot(b.x - p.x, b.z - p.z) < Math.hypot(a.x - p.x, a.z - p.z) ? b : a));
  return { bairro: sede.bairro, perto };
}

/** Pilares do pergolado do shopping: x a partir do meio e z a partir do centro do prédio (m). */
export const PILARES_SHOPPING = [-15, -5, 5, 15];
export const PILAR_SHOPPING_Z = -21;
/** Dragão do Mar (modelo do Tripo): lado do modelo e o meio da cúpula a partir do centro do quarteirão (m). */
export const DRAGAO = { lado: 54, x: 16.6, z: 7.4 };
/** Túneis do Castelão: um em cada ponta dos dois eixos (meia largura e altura, m); por eles se chega ao gramado. */
export const TUNEL = { hw: 4, h: 5.5 };
/** Beira do gramado e parede de fora do Castelão, em fração do raio. */
export const GRAMADO = 0.62;
const PAREDE = 1.04;

/** Castelão aberto (só colisão; o cliente desenha pelo `stadium`): anel oval em fatias, do chão ao teto, com quatro túneis até o gramado. */
export function estadioAberto(stadium: GameMap['stadium'], box: (b: Box) => void): void {
  const passo = 2;
  const fora = stadium.rz * PAREDE;
  const meiaCorda = (z: number, k: number) => stadium.rx * k * Math.sqrt(Math.max(0, 1 - (z / (stadium.rz * k)) ** 2));
  const parede = (x0: number, x1: number, z: number, y0 = 0) => {
    if (x1 - x0 > 0.1) box({ ...rect(stadium.x + x0, stadium.x + x1, stadium.z + z - passo / 2, stadium.z + z + passo / 2), ...(y0 ? { y0 } : {}), h: stadium.h, kind: 'marco', hidden: true, color: '#c9d2dc' });
  };
  for (let z = passo / 2; z < fora; z += passo)
    for (const s of [-1, 1]) {
      const x1 = meiaCorda(z, PAREDE);
      const x0 = meiaCorda(z, stadium.gramado ?? GRAMADO);
      const vao = z < TUNEL.hw ? x1 : Math.max(x0, TUNEL.hw); // túneis leste e oeste; norte e sul
      for (const l of [-1, 1]) parede(Math.min(l * vao, l * x1), Math.max(l * vao, l * x1), s * z);
      // Arquibancada por cima dos túneis.
      if (z < TUNEL.hw) for (const l of [-1, 1]) parede(Math.min(l * x0, l * x1), Math.max(l * x0, l * x1), s * z, TUNEL.h);
      else if (x0 < TUNEL.hw) for (const l of [-1, 1]) parede(Math.min(l * x0, l * TUNEL.hw), Math.max(l * x0, l * TUNEL.hw), s * z, TUNEL.h);
    }
}

export function generateCity(seed: number, sedeCount = TORCIDAS_ATIVAS.length): GameMap {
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
  const box = (b: Omit<Box, 'h' | 'color'> & { h?: number; color?: string }) => boxes.push({ h: 2, color: '#888', ...b });
  const tree = (x: number, z: number) => decor.push({ kind: 'arvore', x, z, w: 4, d: 4, h: 6 });
  const banco = (x: number, z: number) => box({ x, z, hw: 1.1, hd: 0.3, h: 0.5, kind: 'banco', color: '#6b4f33' });
  const quiosque = (x: number, z: number) => box({ x, z, hw: 1.6, hd: 1.2, h: 2.6, kind: 'quiosque', color: pick(BARRACA_CORES) });
  /** Piso do quarteirão (c, r): devolve o centro para posicionar as peças. */
  const take = (c: number, r: number, kind: GroundKind): Rect => {
    const l = lot(c, r);
    floor(kind, l);
    return l;
  };
  const parado = (x: number, z: number, deitado = false) => {
    const modelo = pick(['gol', 'gol', 'fiesta', 'tiggo', 'civic', 'picape', 'kombi'] as const);
    const [hw, hd] = deitado ? [CAR.hd, CAR.hw] : [CAR.hw, CAR.hd];
    box({ x, z, hw, hd, h: modelo === 'kombi' ? 2.7 : CAR.h, kind: 'carro', modelo, color: pick(CAR_COLORS) });
  };
  /** Fileira de vagas pintadas (3,2 m cada), de frente para o corredor, com `cheia` de chance de ter carro. */
  const vagas = (x0: number, x1: number, z: number, cheia: number) => {
    for (let x = x0 + 1.6; x <= x1 - 1.5; x += 3.2) {
      spots.push({ x, z });
      if (rand() < cheia) parado(x, z);
    }
  };
  /** Mureta na divisa do quarteirão com a calçada (dá para pular), aberta no meio do lado. */
  const mureta = (o: Rect, lados: readonly ('n' | 's' | 'l' | 'o')[], vao = 7) => {
    for (const l of lados)
      for (const s of [-1, 1]) {
        const meio = s * ((o.hw + vao) / 2);
        const len = (o.hw - vao) / 2;
        const borda = o.hw - 0.2;
        if (l === 'n' || l === 's') box({ x: o.x + meio, z: o.z + (l === 'n' ? borda : -borda), hw: len, hd: 0.2, h: 0.8, kind: 'muro', color: '#d4cec2' });
        else box({ x: o.x + (l === 'l' ? borda : -borda), z: o.z + meio, hw: 0.2, hd: len, h: 0.8, kind: 'muro', color: '#d4cec2' });
      }
  };
  const spots: Vec2[] = [];

  // ---------------------------------------------------------------- chão: calçada por baixo, ruas, orla
  floor('calcada', rect(-W, W, -D, ORLA.calcadao));
  // As duas vias que batem num bloco 2 × 2 param nele e continuam do outro lado.
  const meios = BLOCOS2.map((b) => ({ c: b.c + 1, r: b.r + 1 }));
  /** Trechos [de, até] (índices de cruzamento) de uma via de 0 a N, sem os cortes [m - 1, m + 1]. */
  const trechos = (cortes: number[]) => {
    const out: [number, number][] = [];
    let a = 0;
    for (const m of [...cortes].sort((x, y) => x - y)) {
      out.push([a, m - 1]);
      a = m + 1;
    }
    return [...out, [a, N] as [number, number]];
  };
  TRAVESSAS.forEach((z, j) => {
    for (const [a, b] of trechos(meios.filter((m) => m.r === j).map((m) => m.c))) floor('asfalto', rect(RUAS[a]! - RUA_HW, RUAS[b]! + RUA_HW, z - RUA_HW, z + RUA_HW));
  });
  RUAS.forEach((x, i) => {
    for (const [a, b] of trechos(meios.filter((m) => m.c === i).map((m) => m.r))) floor('asfalto', rect(x - RUA_HW, x + RUA_HW, TRAVESSAS[b]! - RUA_HW, TRAVESSAS[a]! + RUA_HW));
  });
  floor('calcada', rect(-W, W, ORLA.calcadao, ORLA.areia));
  floor('areia', rect(-W, W, ORLA.areia, D));

  // Cruzamentos: faixa em cada braço, na linha da calçada, e um semáforo por mão que chega (na esquina do outro
  // lado, à direita de quem vem). As quatro esquinas da cidade são só curva: sem semáforo.
  const esquina = RUA_HW + 0.7;
  const faixaEm = RUA_HW + CALCADA / 2;
  RUAS.forEach((x, i) =>
    TRAVESSAS.forEach((z, j) => {
      const curva = (i === 0 || i === N) && (j === 0 || j === N);
      // [dx, dz]: de que lado do cruzamento sai o braço.
      for (const [dx, dz, existe] of [[0, 1, j > 0], [0, -1, j < N], [-1, 0, i > 0], [1, 0, i < N]] as const) {
        // Dos cruzamentos em volta de um bloco 2 × 2 não sai braço para dentro dele; o do meio não existe.
        const alem = [[i, j], [i + dx, j - dz]].some(([c, r]) => meios.some((m) => c === m.c && r === m.r));
        if (!existe || alem) continue;
        decor.push({ kind: 'faixa-pedestre', x: x + dx * faixaEm, z: z + dz * faixaEm, w: RUA_HW * 2, d: 2.6, h: 0, ...(dx ? { rot: Math.PI / 2 } : {}) });
        if (curva) continue;
        // Quem chega por este braço anda para (-dx, -dz); a direita dele é (dz, -dx).
        circles.push({ x: x - dx * esquina + dz * esquina, z: z - dz * esquina - dx * esquina, r: 0.2, kind: 'semaforo', yaw: Math.atan2(dx, dz), via: dx ? 1 : 0 });
      }
    }),
  );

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
    const o = take(4, 2, 'concreto');
    box({ x: o.x, z: o.z + 16, hw: 22, hd: 5, h: 8, kind: 'marco', marco: 'estacao', color: '#e9d8a6' });
    decor.push({ kind: 'cobertura', x: o.x, z: o.z + 4, w: 40, d: 5, h: 4.5, color: '#8d99ae' });
    for (let x = -18; x <= 18; x += 9) box({ x: o.x + x, z: o.z + 4, hw: 0.3, hd: 0.3, h: 4.5, kind: 'muro', color: '#6c757d' });
    for (const x of [-12, 12]) box({ x: o.x + x, z: o.z - 8, hw: 9, hd: 1.4, h: 3.2, kind: 'onibus', color: '#9d0208' });
    dom('estacao', 'Estação João Felipe', 'Estação', [{ x: o.x, z: o.z - 4, hw: 24, hd: 14 }], { x: o.x, z: o.z - 2 });
  }
  // [D] Shopping Enguatemir (o Iguatemi de verdade): frente toda de vidro, cobertura inclinada que avança sobre a
  // entrada e o pergolado branco de pilares tortos por cima da praça. Estacionamento de vagas no sul do quarteirão.
  // Ocupa um bloco 2 × 2: prédio largo no norte, praça com o pergolado (a dominação) e estacionamento grande no sul.
  {
    const o = SHOPPING;
    floor('patio', o);
    const pz = o.z + 30; // centro do prédio
    floor('praca', rect(o.x - 48, o.x + 48, o.z - 8, pz - 13));
    box({ x: o.x, z: pz, hw: 42, hd: 13, h: 16, kind: 'marco', marco: 'shopping', color: '#e9e6df' });
    // Pé dos pilares do pergolado (o cliente desenha os pilares inclinados até a cobertura).
    for (const x of PILARES_SHOPPING) box({ x: o.x + x, z: pz + PILAR_SHOPPING_Z, hw: 0.3, hd: 0.3, h: 4, kind: 'muro', hidden: true, color: '#f4f6fa' });
    for (const x of [-44, -34, 34, 44]) for (const z of [o.z - 5, pz - 16]) circles.push({ x: o.x + x, z, r: 0.35, kind: 'coqueiro' });
    for (const z of [-20, -32, -44, -56]) {
      vagas(o.x - 62, o.x - 8, o.z + z, 0.55);
      vagas(o.x + 8, o.x + 62, o.z + z, 0.55);
    }
    // Murado, com um portão de 12 m no meio de cada lado: no eixo das vias cortadas, por onde os bots entram.
    const portoes = [0];
    const PORTAO = 6;
    for (const l of ['n', 's', 'l', 'o'] as const) {
      const borda = (l === 'n' || l === 'l' ? 1 : -1) * (o.hw - 0.25);
      const ns = l === 'n' || l === 's';
      const cortes = [-o.hw, ...portoes.flatMap((p) => [p - PORTAO, p + PORTAO]), o.hw];
      for (let k = 0; k < cortes.length; k += 2) {
        const [a, b] = [cortes[k]!, cortes[k + 1]!];
        const [m, len] = [(a + b) / 2, (b - a) / 2];
        box(ns ? { x: o.x + m, z: o.z + borda, hw: len, hd: 0.25, h: 2.4, kind: 'muro', color: '#e9e6df' } : { x: o.x + borda, z: o.z + m, hw: 0.25, hd: len, h: 2.4, kind: 'muro', color: '#e9e6df' });
      }
      // Pilares dos portões, por dentro da divisa (a calçada fica livre).
      const pilar = Math.sign(borda) * (o.hw - 0.5);
      for (const p of portoes) for (const s of [-1, 1]) box(ns ? { x: o.x + p + s * (PORTAO + 0.4), z: o.z + pilar, hw: 0.5, hd: 0.5, h: 3.2, kind: 'muro', color: '#cfc8bb' } : { x: o.x + pilar, z: o.z + p + s * (PORTAO + 0.4), hw: 0.5, hd: 0.5, h: 3.2, kind: 'muro', color: '#cfc8bb' });
    }
    dom('enguatemir', 'Shopping Enguatemir', 'Enguatemir', [{ x: o.x, z: o.z + 3, hw: 22, hd: 8 }]);
  }
  // [D] Lagoa da Parangaba (planta no Claude Design): lagoa "oval" (dois retângulos, beira rasa e meio fundo)
  // com pista de cooper em volta, deque e pedalinhos; no calçadão norte, onde fica a dominação, quatro bares,
  // palco do forró, mesas e a feirinha; academia ao ar livre a oeste, coco e açaí ao sul, coqueiros em volta.
  {
    const o = take(4, 4, 'calcada');
    const lz = o.z - 5;
    floor('terra', { x: o.x, z: lz, hw: 25, hd: 16.5 });
    for (const w of [{ hw: 22, hd: 10 }, { hw: 15, hd: 14 }]) {
      floor('agua', { x: o.x, z: lz, ...w });
      water.push({ x: o.x, z: lz, ...w, raso: 3, redonda: true });
    }
    // Ilhota do cruzeiro: laje de grama com a cruz branca.
    box({ x: o.x - 8, z: lz - 1, hw: 2.6, hd: 2.6, h: 0.45, kind: 'laje', color: '#7fb069' });
    box({ x: o.x - 8, z: lz - 1, hw: 0.18, hd: 0.18, h: 3.4, kind: 'muro', color: '#f4f6fa' });
    box({ x: o.x - 8, z: lz - 1, hw: 0.9, hd: 0.16, h: 2.9, kind: 'muro', color: '#f4f6fa' });
    // Deque saindo do calçadão para dentro da água e os pedalinhos em volta.
    decor.push({ kind: 'pier', x: o.x + 8, z: o.z + 6.5, w: 4, d: 12, h: 0.25, color: '#8d6e63' });
    box({ x: o.x + 8, z: o.z + 6.5, hw: 2, hd: 6, h: 0.25, kind: 'banco', hidden: true, color: '#8d6e63' });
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
  // Praça do Ferreira, na borda sul (não é dominação: é o cruzamento de todo mundo): Cine São Luiz entre dois prédios
  // no fundo, Coluna da Hora no meio, fonte na frente, canteiros arborizados, bancos, mesas e quiosques.
  {
    const o = take(4, 5, 'praca');
    box({ x: o.x, z: o.z, hw: 1.6, hd: 1.6, h: 13, kind: 'marco', marco: 'coluna', color: '#d8d2c4' });
    box({ x: o.x, z: o.z + 22, hw: 9, hd: 7, h: 15, kind: 'marco', marco: 'cinema', color: '#e8dcc0' });
    box({ x: o.x - 20.5, z: o.z + 22, hw: 8.5, hd: 7, h: 20, kind: 'predio', color: '#c2b8a3' });
    box({ x: o.x + 20.5, z: o.z + 22, hw: 8.5, hd: 7, h: 12, kind: 'predio', color: '#8e9aa6' });
    box({ x: o.x, z: o.z - 17, hw: 4, hd: 4, h: 0.6, kind: 'marco', marco: 'fonte', color: '#cfc8b8' });
    for (const s of [-1, 1]) {
      for (const z of [5, -13]) {
        box({ x: o.x + s * 12, z: o.z + z, hw: 4.5, hd: 1.2, h: 0.9, kind: 'canteiro', color: '#b9b2a4' });
        for (const dz of [-2, 2]) for (const dx of [-2.4, 2.4]) banco(o.x + s * 12 + dx, o.z + z + dz);
      }
      tree(o.x + s * 20, o.z + 5);
      tree(o.x + s * 20, o.z - 13);
      quiosque(o.x + s * 25, o.z - 4);
      box({ x: o.x + s * 18, z: o.z - 25, hw: 2.6, hd: 1.2, h: 2.8, kind: 'foodtruck', color: s < 0 ? '#e94f37' : '#2a9d8f' });
      // Mesas do dominó debaixo do guarda-sol.
      for (const z of [-2, -7]) {
        decor.push({ kind: 'guarda-sol', x: o.x + s * 15, z: o.z + z, w: 3.2, d: 3.2, h: 2.5, color: pick(BARRACA_CORES) });
        box({ x: o.x + s * 15, z: o.z + z, hw: 0.5, hd: 0.5, h: 0.8, kind: 'movel', movel: 'mesa', color: '#8a6b45' });
      }
      circles.push({ x: o.x + s * 6.5, z: o.z - 23, r: 0.3, kind: 'lixeira' }, { x: o.x + s * 6.5, z: o.z + 10, r: 0.3, kind: 'lixeira' });
    }
  }
  // Centro de Eventos: pavilhão comprido com a praça de entrada.
  {
    const o = take(4, 3, 'praca');
    box({ x: o.x, z: o.z + 14, hw: 27, hd: 12, h: 12, kind: 'predio', color: '#d9d4c7' });
    decor.push({ kind: 'cobertura', x: o.x, z: o.z - 1, w: 40, d: 5, h: 6, color: '#8d99ae' });
    for (const x of [-22, -8, 8, 22]) tree(o.x + x, o.z - 24);
  }
  // [D] Castelão: o cliente desenha pelo `stadium`; aqui a colisão. A arquibancada é um anel oval em fatias, do chão
  // ao teto, com quatro túneis até o gramado. Em volta, dentro do mesmo quarteirão, o estacionamento.
  const stadium = { x: CASTELAO.x, z: CASTELAO.z, rx: 60, rz: 48, h: 26 };
  {
    const o = CASTELAO;
    floor('patio', o);
    floor('grama', { x: o.x, z: o.z, hw: 30, hd: 20 });
    estadioAberto(stadium, box);
    // Vagas: uma fileira em cada rua de fora e mais uma em cada canto; os eixos dos túneis ficam livres.
    for (const s of [-1, 1]) {
      for (const [x0, x1] of [[-66, -9], [9, 66]] as const) vagas(o.x + x0, o.x + x1, o.z + s * 65.5, 0.5);
      for (const [x0, x1] of [[-66, -46], [46, 66]] as const) vagas(o.x + x0, o.x + x1, o.z + s * 52, 0.5);
    }
    mureta(o, ['n', 's', 'l', 'o']);
    dom('castelao', 'Arena Castelão', 'Castelão', [{ x: o.x, z: o.z, hw: 27, hd: 18 }]);
  }
  // Terminal da Parangaba: plataformas cobertas e ônibus parados.
  {
    const o = take(5, 4, 'concreto');
    for (const z of [-12, 12]) {
      decor.push({ kind: 'cobertura', x: o.x, z: o.z + z, w: 54, d: 6, h: 4.5, color: '#adb5bd' });
      for (let x = -24; x <= 24; x += 12) box({ x: o.x + x, z: o.z + z, hw: 0.3, hd: 0.3, h: 4.5, kind: 'muro', color: '#6c757d' });
      box({ x: o.x - 14, z: o.z + z, hw: 8, hd: 0.8, h: 0.4, kind: 'banco', color: '#868e96' });
    }
    for (const [x, z] of [[-18, 0], [12, 0], [16, -22]] as const) box({ x: o.x + x, z: o.z + z, hw: 5, hd: 1.3, h: 3.4, kind: 'onibus', color: pick(['#f8f9fa', '#ffd60a', '#2a9d8f']) });
  }

  // ---------------------------------------------------------------- marcos (não são dominação)
  // Dragão do Mar: planetário, museu e passarela vermelha (modelo do Tripo; aqui só o que colide).
  {
    const o = take(3, 2, 'praca');
    box({ x: o.x + DRAGAO.x, z: o.z + DRAGAO.z, hw: 9, hd: 9, h: 14, kind: 'marco', marco: 'dragao', hidden: true, color: '#f4f6fa' });
    box({ x: o.x - 16.8, z: o.z + 14, hw: 9, hd: 12.5, h: 8, kind: 'marco', hidden: true, color: '#f4f6fa' });
    for (const x of [-20, 0, 20]) tree(o.x + x, o.z - 24);
  }
  // Prefeitura (Paço Municipal) e Theatro José de Alencar, com a praça na frente.
  {
    const o = take(5, 3, 'praca');
    box({ x: o.x - 14, z: o.z + 10, hw: 12, hd: 9, h: 12, kind: 'predio', color: '#efe9dc' });
    box({ x: o.x - 14, z: o.z - 6, hw: 0.2, hd: 0.2, h: 9, kind: 'muro', color: '#adb5bd' });
    box({ x: o.x + 14, z: o.z + 10, hw: 12, hd: 10, h: 12, kind: 'marco', marco: 'teatro', color: '#7a9e5a' });
    for (const x of [-22, -8, 8, 22]) tree(o.x + x, o.z - 20);
    for (const x of [-6, 6]) banco(o.x + x, o.z - 8);
  }
  // Parque do Cocó: mato e árvores, com uma lagoinha.
  {
    const o = take(1, 4, 'grama');
    floor('agua', { x: o.x + 14, z: o.z + 10, hw: 9, hd: 6 });
    water.push({ x: o.x + 14, z: o.z + 10, hw: 9, hd: 6, raso: 2, redonda: true });
    for (let i = 0; i < 30; i++) {
      const x = o.x + (rand() - 0.5) * 2 * (o.hw - 3);
      const z = o.z + (rand() - 0.5) * 2 * (o.hd - 3);
      if (Math.abs(x - o.x) > 4 && Math.abs(z - o.z) > 4 && Math.hypot(x - o.x - 14, z - o.z - 10) > 12) tree(x, z); // fora das trilhas e da lagoinha
    }
    for (const x of [-18, -8]) banco(o.x + x, o.z - 6);
  }
  // ---------------------------------------------------------------- regiões em volta do miolo
  const piscina = (x: number, z: number, hw: number, hd: number) => {
    floor('agua', { x, z, hw, hd });
    water.push({ x, z, hw, hd, raso: 99, redonda: true }); // dá pé em toda ela
  };
  const palmeira = (x: number, z: number) => circles.push({ x, z, r: 0.35, kind: 'coqueiro' });
  const sombra = (x: number, z: number) => decor.push({ kind: 'guarda-sol', x, z, w: 3, d: 3, h: 2.4, color: pick(BARRACA_CORES) });
  /** Campo com as duas traves (nas pontas leste e oeste). */
  const campo = (x: number, z: number, w: number, d: number) => {
    decor.push({ kind: 'campinho', x, z, w, d, h: 0 });
    for (const s of [-1, 1]) {
      const gx = x + s * (w / 2 - 0.3);
      for (const t of [-1, 1]) box({ x: gx, z: z + t * 2.4, hw: 0.08, hd: 0.08, h: 2.2, kind: 'muro', color: '#f4f6fa' });
      box({ x: gx, z, hw: 0.08, hd: 2.48, y0: 2.1, h: 2.26, kind: 'muro', color: '#f4f6fa' });
    }
  };
  campo(CASTELAO.x, CASTELAO.z, 54, 36);
  // Caucaia: Campo do Raimundão, com arquibancada dos dois lados.
  {
    const o = take(7, 4, 'grama');
    campo(o.x, o.z, 44, 28);
    for (const s of [-1, 1]) for (const k of [0, 1, 2]) box({ x: o.x, z: o.z + s * (19 + k * 1.6), hw: 18, hd: 0.8, h: 0.5 + k * 0.5, kind: 'laje', color: k % 2 ? '#f6c445' : '#2a9d8f' });
    for (const x of [-27, 27]) for (const z of [-27, 27]) tree(o.x + x, o.z + z);
    for (const x of [-24, 24]) quiosque(o.x + x, o.z + 21);
  }
  // Pacajus: Feira do Caju na praça da igreja matriz.
  {
    const o = take(3, 7, 'praca');
    box({ x: o.x, z: o.z + 17, hw: 6.5, hd: 11, h: 9, kind: 'marco', marco: 'igreja', color: '#f6e7b8' });
    for (const s of [-1, 1]) {
      for (const z of [-3, -12, -21]) for (const x of [7, 12, 17, 22]) box({ x: o.x + s * x, z: o.z + z, hw: 1.3, hd: 1.3, h: 2.4, kind: 'barraca', color: pick(BARRACA_CORES) });
      for (const z of [8, 17, 26]) tree(o.x + s * 18, o.z + z);
      banco(o.x + s * 11, o.z + 10);
    }
  }
  // Aquiraz: parque aquático, com o toboágua caindo na piscina.
  {
    const o = take(0, 3, 'calcada');
    piscina(o.x, o.z + 12, 20, 11);
    box({ x: o.x - 24, z: o.z + 12, hw: 2, hd: 2, h: 10, kind: 'marco', marco: 'toboagua', color: '#ffd166' });
    for (const x of [-18, -9, 9, 18]) sombra(o.x + x, o.z - 2.5);
    for (const x of [-27, 27]) for (const z of [-26, 0, 27]) palmeira(o.x + x, o.z + z);
    for (const x of [-12, 12]) quiosque(o.x + x, o.z - 26);
  }
  /** Quarteirões comuns: cada região alterna os dela, para dois vizinhos nunca saírem iguais. */
  const torres = (o: Rect) => {
    for (const s of [-1, 1]) {
      box({ x: o.x + s * 17, z: o.z + 13, hw: 9, hd: 9, h: 23 + Math.floor(rand() * 4) * 3, kind: 'predio', color: '#d9d4c7' });
      for (const z of [-26, -4]) palmeira(o.x + s * 25, o.z + z);
      sombra(o.x + s * 15, o.z - 15);
      banco(o.x + s * 18, o.z - 24);
    }
    piscina(o.x, o.z - 14, 10, 6);
  };
  /** Beira-Mar: só torres, uma fila alta de frente para o mar e outra atrás (`modelo` é o estilo que o cliente desenha). */
  const TORRES = ['torre-a', 'torre-b', 'torre-c'] as const;
  const torresMar = (o: Rect) => {
    const torre = (x: number, z: number, h: number) => {
      const hw = 6.5 + rand() * 2.5;
      const hd = 6.5 + rand() * 2.5;
      box({ x: x + (rand() - 0.5) * (9 - hw), z: z + (rand() - 0.5) * (9 - hd), hw, hd, h, kind: 'predio', color: '#e9e6df', modelo: pick(TORRES) });
    };
    for (const x of [-20, 0, 20]) {
      torre(o.x + x, o.z + 14, 50 + Math.floor(rand() * 9) * 5);
      torre(o.x + x, o.z - 14, 30 + Math.floor(rand() * 7) * 4);
    }
  };
  const comercio = (o: Rect) => {
    for (const x of [-20, 0, 20]) box({ x: o.x + x, z: o.z + 19, hw: 9.5, hd: 9, h: 6.2 + Math.floor(rand() * 4) * 3, kind: 'predio', color: '#c2b8a3' });
    for (const x of [-12, 12]) quiosque(o.x + x, o.z);
    vagas(o.x - 28, o.x - 7, o.z - 25.5, 0.5);
    vagas(o.x + 7, o.x + 28, o.z - 25.5, 0.5);
    mureta(o, ['s']);
  };
  const casas = (o: Rect) => {
    for (const s of [-1, 1])
      for (const x of [-21.5, -7.5, 7.5, 21.5]) {
        box({ x: o.x + x, z: o.z + s * 20, hw: 5.2, hd: 5.5, h: rand() < 0.3 ? 5.4 : 3.2, kind: 'casa', color: '#d9cfb6' });
        if (rand() < 0.5) tree(o.x + x, o.z + s * 8);
      }
    for (const x of [-14, 14]) parado(o.x + x, o.z + 20);
    for (const x of [-8, 8]) banco(o.x + x, o.z);
  };
  const campinho = (o: Rect) => {
    campo(o.x, o.z - 6, 40, 26);
    for (const x of [-18, -6, 6, 18]) banco(o.x + x, o.z + 10);
    for (const x of [-24, -12, 0, 12, 24]) tree(o.x + x, o.z + 24);
    for (const x of [-15, 15]) quiosque(o.x + x, o.z + 16);
  };
  const dunas = (o: Rect) => {
    piscina(o.x + 6, o.z + 4, 14, 9);
    for (const [x, z] of [[-26, 24], [-14, 26], [10, 25], [26, 20], [27, -8], [12, -25], [-8, -26], [-26, -14]] as const) palmeira(o.x + x, o.z + z);
    for (const z of [-12, 0, 12]) sombra(o.x - 17, o.z + z);
    for (const x of [-20, 18]) quiosque(o.x + x, o.z - 19);
    for (const x of [-2, 5]) box({ x: o.x + x, z: o.z - 16, hw: 0.9, hd: 3, h: 0.9, kind: 'jangada', color: '#f4f1de' });
  };
  /** Pousada de praia: chalés em volta da piscina. */
  const pousada = (o: Rect) => {
    piscina(o.x, o.z, 11, 7);
    for (const s of [-1, 1]) {
      for (const z of [-19, 0, 19]) box({ x: o.x + s * 22, z: o.z + z, hw: 5, hd: 5.5, h: 3.2, kind: 'casa', color: '#d9cfb6' });
      for (const z of [-12, 12]) palmeira(o.x + s * 13, o.z + z);
      sombra(o.x + s * 6, o.z + 11);
      banco(o.x + s * 6, o.z - 12);
    }
    quiosque(o.x, o.z + 22);
  };
  /** Feira livre: três corredores de barracas debaixo da cobertura e os food trucks na frente. */
  const mercado = (o: Rect) => {
    decor.push({ kind: 'cobertura', x: o.x, z: o.z + 8, w: 46, d: 30, h: 5, color: '#e76f51' });
    for (const x of [-22, 22]) for (const z of [-6, 22]) box({ x: o.x + x, z: o.z + z, hw: 0.3, hd: 0.3, h: 5, kind: 'muro', color: '#6c757d' });
    for (const z of [-2, 8, 18]) for (const x of [-18, -13, -8, 8, 13, 18]) box({ x: o.x + x, z: o.z + z, hw: 1.3, hd: 1.3, h: 2.4, kind: 'barraca', color: pick(BARRACA_CORES) });
    for (const s of [-1, 1]) {
      box({ x: o.x + s * 15, z: o.z - 20, hw: 2.6, hd: 1.2, h: 2.8, kind: 'foodtruck', color: pick(BARRACA_CORES) });
      banco(o.x + s * 7, o.z - 15);
      tree(o.x + s * 25, o.z - 25);
    }
  };
  /** Pracinha do interior: fonte no meio, canteiros, bancos e árvores em volta. */
  const pracinha = (o: Rect) => {
    box({ x: o.x, z: o.z, hw: 4, hd: 4, h: 0.6, kind: 'marco', marco: 'fonte', color: '#cfc8b8' });
    for (const s of [-1, 1]) {
      for (const z of [-14, 14]) {
        box({ x: o.x + s * 14, z: o.z + z, hw: 5, hd: 1.2, h: 0.9, kind: 'canteiro', color: '#b9b2a4' });
        banco(o.x + s * 14, o.z + z * 0.8);
      }
      for (const z of [-24, 0, 24]) tree(o.x + s * 23, o.z + z);
      quiosque(o.x + s * 12, o.z + 24);
    }
  };
  const galpoes = (o: Rect) => {
    for (const s of [-1, 1]) {
      box({ x: o.x + s * 15, z: o.z + 17, hw: 12, hd: 11, h: 9.2, kind: 'predio', color: s < 0 ? '#9c5a3c' : '#3d5a80' });
      for (const z of [-8, -14, -22]) box({ x: o.x + s * 18, z: o.z + z, hw: 6, hd: 1.25, h: 2.6, kind: 'container', color: pick(BARRACA_CORES) });
      parado(o.x + s * 6, o.z - 18);
    }
    mureta(o, ['s', 'l', 'o']);
  };
  const COMUNS: Record<string, readonly (readonly [GroundKind, (o: Rect) => void])[]> = {
    'Beira-Mar': [['praca', torresMar]],
    Paracuru: [['areia', dunas], ['areia', pousada]],
    Caucaia: [['patio', comercio], ['concreto', casas], ['concreto', mercado]],
    Aquiraz: [['concreto', casas], ['grama', casas], ['praca', torres]],
    Pacajus: [['concreto', casas], ['grama', casas], ['concreto', galpoes], ['praca', pracinha]],
  };
  // Onde era o shopping, no miolo: pracinha.
  pracinha(take(3, 5, 'praca'));
  const feitos = new Set(ground.map((g) => `${g.x}|${g.z}`));
  for (let r = 0; r < N; r++)
    for (let c = 0; c < N; c++) {
      const l = lot(c, r);
      const tipos = COMUNS[regiao(c, r)];
      if (!tipos || feitos.has(`${l.x}|${l.z}`) || noBloco2(c, r)) continue;
      // Campinho de bairro: só este (fora as sedes, o Castelão e o Raimundão).
      // As duas fileiras da orla, de ponta a ponta, são só torres (como a Beira-Mar de verdade).
      let [piso, monta] = r <= 1 ? (['praca', torresMar] as const) : c === 5 && r === 6 ? (['terra', campinho] as const) : tipos[(c + r) % tipos.length]!;
      // Casa não encosta em quarteirão de sede.
      if (monta === casas && CITY_SEDES.some((s) => Math.abs(s.c - c) <= 1 && Math.abs(s.r - r) <= 1)) [piso, monta] = ['patio', comercio];
      monta(take(c, r, piso));
    }
  // ---------------------------------------------------------------- orla
  {
    const sea = (z: number) => ORLA.areia + z;
    // Ponte dos Ingleses: píer de madeira entrando no mar.
    const ponteX = lot(4, 0).x + 8;
    decor.push({ kind: 'pier', x: ponteX, z: sea(11), w: 8, d: 20, h: 0.25, color: '#8d6e63' });
    box({ x: ponteX, z: sea(11), hw: 4, hd: 10, h: 0.25, kind: 'banco', hidden: true, color: '#8d6e63' });
    for (const sx of [-1, 1]) box({ x: ponteX + sx * 4.1, z: sea(11), hw: 0.1, hd: 10, h: 1.1, kind: 'grade', color: '#d7ccc8' });
    // Aterro da Praia de Iracema: areião aberto com um palco de show.
    const aterroX = lot(5, 0).x;
    box({ x: aterroX, z: sea(16), hw: 6, hd: 3, h: 1.2, kind: 'marco', marco: 'palco', color: '#343a40' });
    // Feirinha da Beira-Mar: barracas em fileiras com corredores.
    const feira = [lot(3, 0).x - 20, lot(3, 0).x + 20] as const;
    for (const z of [ORLA.calcadao + 2.5, ORLA.calcadao + 7.5]) for (let x = feira[0]; x <= feira[1]; x += 4) if (rand() > 0.12) box({ x, z, hw: 1.3, hd: 1.3, h: 2.4, kind: 'barraca', color: pick(BARRACA_CORES) });
    // Estátua de Iracema no pedestal, de frente para o mar.
    box({ x: 0, z: sea(10), hw: 2, hd: 2, h: 2.2, kind: 'marco', marco: 'iracema', color: '#adb5bd' });
    // Mercado dos Peixes (Mucuripe): bancas de peixe debaixo da cobertura, corredor no meio.
    const peixeX = lot(2, 0).x;
    decor.push({ kind: 'cobertura', x: peixeX, z: sea(9), w: 30, d: 14, h: 4.5, color: '#457b9d' });
    for (const z of [sea(4), sea(14)]) for (let x = peixeX - 12; x <= peixeX + 12; x += 4) box({ x, z, hw: 1.3, hd: 1.3, h: 1.1, kind: 'barraca', color: '#e9ecef' });
    // Espigões: pedras saindo da areia mar adentro, com caminho em cima (dá para andar até a ponta).
    const espigoes = [lot(1, 0).x, lot(3, 0).x + 12, lot(7, 0).x + 6];
    // [D] Barraca do Espigão: palhoça com balcão e mesas na areia, colada no espigão oeste (fica a uma distância
    // parecida das duas sedes; a Aldeota é a mais perto do mar).
    const barraca = { x: espigoes[2]! - 24, z: D - 16, w: 22, d: 9, h: 3.6 };
    decor.push({ kind: 'barraca-praia', ...barraca });
    const pecas = barracaPecas(barraca);
    for (const p of pecas.postes) box({ ...p, hw: 0.2, hd: 0.2, h: barraca.h, kind: 'muro', hidden: true, color: '#6b4f33' });
    box({ ...pecas.balcao, h: 1.1, kind: 'barraca', hidden: true, color: '#6b4f33' });
    for (const m of pecas.mesas) box({ ...m, hw: 0.45, hd: 0.45, h: 0.75, kind: 'banco', hidden: true, color: '#f4f4f4' });
    for (const x of [-9, -3, 3, 9]) decor.push({ kind: 'guarda-sol', x: barraca.x + x, z: barraca.z + barraca.d / 2 + 4.2, w: 3, d: 3, h: 2.4, color: pick(BARRACA_CORES) });
    dom('barraca', 'Barraca do Espigão', 'Barraca', [{ x: barraca.x, z: barraca.z + 3, hw: 13, hd: 8 }], { x: barraca.x, z: barraca.z + 2 });
    const ESP = { w: 14, d: 100, h: 1.5, raiz: D - 12 }; // raiz: onde começa, na areia
    for (const x of espigoes) {
      decor.push({ kind: 'espigao', x, z: ESP.raiz + ESP.d / 2, w: ESP.w, d: ESP.d, h: ESP.h });
      // Em cima das pedras, com degraus de 0,3 m (STEP_UP) na ponta da areia para subir.
      const degraus = Math.ceil(ESP.h / 0.3) - 1;
      box({ x, z: ESP.raiz + degraus + (ESP.d - degraus) / 2, hw: ESP.w / 2 - 1, hd: (ESP.d - degraus) / 2, h: ESP.h, kind: 'banco', hidden: true, color: '#8a8378' });
      for (let k = 0; k < degraus; k++) box({ x, z: ESP.raiz + k + 0.5, hw: ESP.w / 2 - 1, hd: 0.5, h: 0.3 * (k + 1), kind: 'banco', hidden: true, color: '#8a8378' });
    }
    // Areia cheia, como a Beira-Mar no domingo: jangadas a cada ~12 m, guarda-sóis (com cadeiras e canga) a cada
    // ~5 m em duas faixas, quiosques na beira do calçadão; coqueiros no calçadão. Jangada de sea(14) em diante:
    // a fileira de nós da areia (sea(12)) fica livre.
    const livre = (x: number) => Math.abs(x - ponteX) > 8 && Math.abs(x - aterroX) > 20 && Math.abs(x - peixeX) > 20 && espigoes.every((e) => Math.abs(x - e) > 11) && Math.abs(x - barraca.x) > 16;
    for (let x = -W + 8; x <= W - 8; x += 12) if (livre(x)) box({ x: x + rand() * 4, z: sea(17) + rand() * 3, hw: 0.9, hd: 3, h: 0.9, kind: 'jangada', color: '#f4f1de' });
    for (let x = -W + 4, i = 0; x <= W - 4; x += 5, i++) if (livre(x)) decor.push({ kind: 'guarda-sol', x: x + rand() * 2, z: sea(i % 2 ? 4.5 : 9.5) + rand() * 2.5, w: 3, d: 3, h: 2.4, color: pick(BARRACA_CORES), rot: rand() * Math.PI * 2 });
    for (let x = -W + 30; x <= W - 30; x += 36) if (livre(x)) quiosque(x + rand() * 4, sea(1.6));
    for (let x = -W + 5; x <= W - 5; x += 12) if (!(x > feira[0] - 6 && x < feira[1] + 6)) circles.push({ x, z: ORLA.calcadao + 2, r: 0.35, kind: 'coqueiro' });
  }

  // ---------------------------------------------------------------- ruas: vagas junto do meio-fio, árvores e postes
  // Dirigíveis primeiro (motos e carros nas avenidas de dentro); o resto das vagas é sorteado com os estacionados.
  const guia = RUA_HW - CAR.hw - 0.25;
  const ocupada = new Set<string>();
  [1, 2, 3, 4, 5, 6, 7].forEach((j) =>
    [(j * 3) % N, (j * 3 + 4) % N].forEach((c, k) => {
      const s = j % 2 ? -1 : 1;
      const x = lot(c, 0).x + 14;
      carSpawns.push({ x, z: TRAVESSAS[j]! + s * guia, yaw: (s * Math.PI) / 2, kind: k === 1 ? 'carro' : 'moto' });
      ocupada.add(`x|${j}|${s}|${c}|14`);
    }),
  );
  for (let k = 0; k <= N; k++)
    for (let n = 0; n < N; n++)
      for (const s of [-1, 1])
        for (const v of [-22, -14, 14, 22]) {
          const livreX = !ruaCortada(k, n); // sem rua no meio dos blocos 2 × 2
          const livreZ = !travessaCortada(k, n);
          if (rand() < 0.14 && livreZ && !ocupada.has(`x|${k}|${s}|${n}|${v}`)) parado(lot(n, 0).x + v, TRAVESSAS[k]! + s * guia, true);
          if (rand() < 0.14 && livreX) parado(RUAS[k]! + s * guia, lot(0, n).z + v);
        }
  // Faixa na frente do portão de cada sede: quem sai da sede atravessa por ela.
  for (const [i, sd] of sedes.entries()) decor.push({ kind: 'faixa-pedestre', x: lot(CITY_SEDES[i]!.c, 0).x - sd.side * (LOTE / 2 + CALCADA + RUA_HW), z: sd.doors[0]!.outside.z, w: RUA_HW * 2, d: 3.5, h: 0 });
  // Postes das avenidas na beira da calçada, do lado da pista. Sem árvore: a calçada fica livre.
  for (let n = 0; n < N; n++)
    for (let k = 0; k <= N; k++)
      for (const s of travessaCortada(k, n) ? [] : [-1, 1]) for (const v of [-20, 20]) circles.push({ x: lot(n, 0).x + v, z: TRAVESSAS[k]! + s * (RUA_HW + 0.8), r: 0.25, kind: 'poste' });

  const map: GameMap = {
    seed,
    size: 'cidade',
    halfW: W,
    halfD: D,
    lanes: AVENIDAS.slice(1).map((a) => a.z),
    stadium,
    boxes,
    circles,
    sedes,
    controlPoints: dominacoes,
    spots,
    ground,
    decor,
    carSpawns,
    water,
    northZ: MAR.limite,
  };
  map.nav = buildNav(map);
  return map;
}

/**
 * Grafo de navegação: cruzamentos, pontas das ruas, os quatro lados de cada lote, as dominações e os
 * portões das sedes, ligados quando há caminho reto livre entre eles (só vizinhos). O menor caminho de
 * cada nó para todos sai de um Dijkstra por nó (o grafo é esparso).
 */
function buildNav(map: GameMap): NavGraph {
  const nodes: Vec2[] = [];
  for (const z of TRAVESSAS) for (const x of RUAS) nodes.push({ x, z });
  // Calçadão e areia.
  for (let x = -W + 25; x <= W - 25; x += 50) nodes.push({ x, z: ORLA.calcadao + 3 }, { x, z: ORLA.areia + 12 });
  // Meio de cada lado dos quarteirões (na rua), por onde se entra. Os quatro de dentro do Castelão caem nos túneis.
  for (let i = 0; i < N * N; i++) {
    const q = lot(i % N, Math.floor(i / N));
    const e = LOTE / 2 + CALCADA + RUA_HW;
    nodes.push({ x: q.x, z: q.z + e }, { x: q.x, z: q.z - e }, { x: q.x - e, z: q.z }, { x: q.x + e, z: q.z });
  }
  for (const d of map.controlPoints) nodes.push({ ...d.label });
  for (const sd of map.sedes) for (const door of sd.doors) nodes.push({ ...door.outside });
  return navGraph(map, nodes);
}

/** O caminho passa por dentro de uma base do morro (sem muro, mas rival ali perde vida)? Uma amostra por metro. */
function cruzaBase(map: GameMap, a: Vec2, b: Vec2): boolean {
  const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z));
  return map.sedes.some(({ patio, area }) => patio && Array.from({ length: n + 1 }, (_, i) => i / n).some((t) => Math.abs(a.x + (b.x - a.x) * t - area.x) <= area.hw && Math.abs(a.z + (b.z - a.z) * t - area.z) <= area.hd));
}

/** Liga os `nodes` que se enxergam (os que caem numa caixa saem) e calcula o menor caminho entre todos. */
export function navGraph(map: GameMap, nodes: readonly Vec2[]): NavGraph {
  // Nós quase no mesmo lugar (porta da sede encostada no meio do lado do lote) viram um só: senão o próximo salto é o próprio ponto.
  const free = nodes.filter((p, i) => !nodes.slice(0, i).some((q) => Math.hypot(p.x - q.x, p.z - q.z) < 2) && Math.abs(p.x) < map.halfW && Math.abs(p.z) < map.halfD && !map.boxes.some((b) => (b.y0 ?? 0) < 2 && !(b.kind === 'banco' && b.h < 0.3) && Math.abs(p.x - b.x) < b.hw + 0.5 && Math.abs(p.z - b.z) < b.hd + 0.5));
  const n = free.length;
  const adj: [number, number][][] = Array.from({ length: n }, () => []);
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      const a = free[i]!;
      const b = free[j]!;
      const d = Math.hypot(a.x - b.x, a.z - b.z);
      if (d > 75 || cruzaBase(map, a, b) || !navClear(map, a, b, 1.5)) continue; // folga: quem sai um pouco da linha ainda vê o próximo nó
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
  const perto = nearest(nav.nodes, to, 12);
  const vistos = perto.filter((c) => navClear(map, to, nav.nodes[c.i]!));
  // Destino encostado num banco ou carro: nenhum nó o vê; vai pelas ruas até o mais perto e de lá direto.
  const ends = vistos.length ? vistos : perto.slice(0, 1);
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
