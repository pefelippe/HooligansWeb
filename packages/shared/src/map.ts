import { DOMINACOES_MORRO, morroLayout } from './morroMapa';
import type { TraverseKind } from './combat/fsm';
import type { TeamSide, TraverseConstants, Vec2, Vec3 } from './combat/types';
import { generateCity } from './city';
import { DUPLEX, duplexLayout, duplexPoint, duplexRect, sedeDuplexAt } from './sede';
import { TORCIDAS } from './torcidas';
import { nextRandom } from './rng';

// Mapa: estacionamento do Castelão (o estádio fica ao norte, atrás da grade, só de cenário),
// com a sede (galpão) de cada torcida nas pontas. Gerado por seed: cliente e servidor montam
// o mesmo layout e a mesma colisão. 150 × 80 m, para 10 contra 10 se encontrarem rápido.
//
//   z = +40  ██████████████████ grade (Castelão atrás) ████████████████████
//            carros carros      bilheteria          barracas barracas
//   ─ ─ ─ ─ ─ ─ ─ ─ corredor z=22 ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─
//   ┌──────┐ carros carros      grades              barracas barracas ┌──────┐
//   │GALPÃO│=======(A)==========(B)==========(C)=======================│GALPÃO│
//   └──────┘ carros carros      grades              barracas barracas └──────┘
//   ─ ─ ─ ─ ─ ─ ─ ─ corredor z=-22 ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─
//   z = -40  carros carros carros carros carros carros carros carros
//          x = -75                                                 x = +75
// A: estacionamento (carros, cobertura baixa). B: esplanada (aberta). C: barracas (apertado, cheio de quinas).

/** Caixa alinhada aos eixos: centro e meias-medidas (m). */
export interface Box {
  x: number;
  z: number;
  hw: number;
  hd: number;
  /** Topo (m): colide de `y0` até aqui. */
  h: number;
  /** Base (m), padrão 0: laje, parede do andar de cima e guarda-corpo só colidem de y0 a h (passa-se por baixo). */
  y0?: number;
  /** Portão só de membros: esta torcida passa (a pé e de carro); tiro e visão passam para todos (é grade). */
  onlyTeam?: TeamSide;
  kind: 'carro' | 'onibus' | 'barraca' | 'muro' | 'grade' | 'estadio' | 'galpao' | 'movel' | 'quiosque' | 'barreira' | 'predio' | 'casa' | 'marco' | 'sucata' | 'jangada' | 'agua' | 'banco' | 'laje' | 'portao' | 'container' | 'foodtruck' | 'canteiro' | 'bilheteria' | 'som';
  /** Marco da cidade (kind 'marco'): qual peça o cliente desenha. */
  marco?: 'coluna' | 'catedral' | 'mercado' | 'iracema' | 'dragao' | 'loja' | 'bomba' | 'trave' | 'estacao' | 'teatro' | 'fonte' | 'palco' | 'shopping' | 'cinema' | 'igreja' | 'toboagua';
  /** Só colide (o cliente desenha a peça de outro jeito, ex.: as fatias do estádio oval). */
  hidden?: boolean;
  /** Móvel da sede: qual peça (o cliente desenha; aqui só colide). */
  movel?: 'sofa' | 'mesa' | 'engradados' | 'balcao' | 'sinuca' | 'bateria' | 'prateleira' | 'tv' | 'pedestal' | 'estante' | 'palete' | 'churrasqueira' | 'toto' | 'luneta' | 'gol';
  /** Carro estacionado (kind 'carro', modelo do Tripo) ou estilo da torre da orla (kind 'predio', feita em código). */
  modelo?: 'gol' | 'fiesta' | 'tiggo' | 'civic' | 'picape' | 'kombi' | 'torre-a' | 'torre-b' | 'torre-c';
  /** Cor (hex), só para renderização. */
  color: string;
  /** Galpão: de qual time é a parede. */
  team?: TeamSide;
}

export interface Circle {
  x: number;
  z: number;
  r: number;
  kind: 'poste' | 'lixeira' | 'coqueiro' | 'semaforo';
  /** Semáforo: para onde o braço aponta a luz (yaw de quem olha de frente para ela) e de que via ele é (0 norte-sul, 1 leste-oeste). */
  yaw?: number;
  via?: 0 | 1;
}

export interface Rect {
  x: number;
  z: number;
  hw: number;
  hd: number;
}

/** Sede = galpão entrável. */
export interface SedeDef {
  team: TeamSide;
  /** Lado do fundo do galpão em X (-1 = fundo a oeste, portão grande virado para leste). */
  side: -1 | 1;
  /** Ponto de spawn (fundo do galpão). */
  spawn: Vec2;
  /** Onde fica o bandeirão. */
  flag: Vec2;
  /** Interior do galpão (zona da sede: loja, cura, captura). */
  area: Rect;
  /** Pontos logo fora e logo dentro de cada portão (navegação dos bots). */
  doors: { outside: Vec2; inside: Vec2 }[];
  /** Garagem (pátio na frente do portão): ali a torcida tira moto ou carro; yaw = virado para a rua. Só na cidade. */
  garage?: Rect & { yaw: number };
  /** Sede duplex: o lote inteiro (o cliente desenha com duplexLayout e duplexPoint). */
  duplex?: Rect;
}

/**
 * Dominação: um lugar de verdade do mapa (parte norte do estacionamento, a bilheteria...), com nome
 * e a forma dele em retângulos. Quem fica dentro sem rival de pé domina.
 */
export interface ControlPointDef {
  /** Identificador estável (vai no protocolo). */
  id: string;
  /** Nome do lugar, como aparece no mundo e no feed. */
  nome: string;
  /** Nome curto, para o chip do HUD e o minimapa. */
  curto: string;
  /** Forma do lugar: união de retângulos. */
  area: Rect[];
  /** Onde fica o nome (no mundo e no minimapa). */
  label: Vec2;
  /** Morro: é a sede desta torcida. Só vira objetivo da rival, depois de `MORRO.dominacoesParaInvadir` dominações. */
  sede?: TeamSide;
}

/** O ponto está dentro da dominação? */
export function inDominacao(p: Vec2, d: Pick<ControlPointDef, 'area'>): boolean {
  return d.area.some((r) => inRect(p, r));
}

/** Dominações do estacionamento médio (150 × 80 m); o grande escala, o pequeno tem as dele. */
const DOMINACOES_MEDIO: ControlPointDef[] = [
  { id: 'est-norte', nome: 'Estacionamento Norte', curto: 'Est. Norte', area: [{ x: -29.5, z: 22, hw: 15.5, hd: 14 }], label: { x: -29.5, z: 22 } },
  { id: 'bilheteria', nome: 'Bilheteria do Castelão', curto: 'Bilheteria', area: [{ x: 0, z: 30.5, hw: 12, hd: 6.5 }], label: { x: 0, z: 30.5 } },
  { id: 'avenida', nome: 'Avenida Alberto Craveiro', curto: 'Avenida', area: [{ x: 0, z: 0, hw: 12, hd: 7 }], label: { x: 0, z: 0 } },
  { id: 'espetinho', nome: 'Barracas do Espetinho', curto: 'Espetinho', area: [{ x: 29.5, z: 22, hw: 15.5, hd: 14 }], label: { x: 29.5, z: 22 } },
  { id: 'est-sul', nome: 'Estacionamento Sul', curto: 'Est. Sul', area: [{ x: 0, z: -31, hw: 22, hd: 7 }], label: { x: 0, z: -31 } },
];
const DOMINACOES_PEQUENO: ControlPointDef[] = [
  { id: 'est-oeste', nome: 'Estacionamento Oeste', curto: 'Est. Oeste', area: [{ x: -19, z: 0, hw: 6, hd: 10 }], label: { x: -19, z: 0 } },
  { id: 'avenida', nome: 'Avenida Alberto Craveiro', curto: 'Avenida', area: [{ x: 0, z: 0, hw: 8, hd: 6 }], label: { x: 0, z: 0 } },
  { id: 'espetinho', nome: 'Barracas do Espetinho', curto: 'Espetinho', area: [{ x: 19, z: 0, hw: 6, hd: 10 }], label: { x: 19, z: 0 } },
];

function dominacoesFor(size: MapSize, W: number, D: number): ControlPointDef[] {
  if (size === 'morro') return DOMINACOES_MORRO.map((d) => ({ ...d, area: d.area.map((r) => ({ ...r })), label: { ...d.label } }));
  if (size === 'pequeno') return DOMINACOES_PEQUENO.map((d) => ({ ...d, area: d.area.map((r) => ({ ...r })), label: { ...d.label } }));
  const kx = W / MAP_SIZES.medio.halfW;
  const kz = D / MAP_SIZES.medio.halfD;
  return DOMINACOES_MEDIO.map((d) => ({
    ...d,
    area: d.area.map((r) => ({ x: r.x * kx, z: r.z * kz, hw: r.hw * kx, hd: r.hd * kz })),
    label: { x: d.label.x * kx, z: d.label.z * kz },
  }));
}

export interface GameMap {
  seed: number;
  size: MapSize;
  halfW: number;
  halfD: number;
  /** Corredores leste-oeste livres de obstáculo (z): os bots usam para atravessar o mapa. */
  lanes: number[];
  /** Castelão: oval ao norte, fora da área jogável (só cenário); na cidade, aberto, no meio do quarteirão dele. */
  stadium: { x: number; z: number; rx: number; rz: number; h: number };
  boxes: Box[];
  circles: Circle[];
  /** Uma sede por time presente no mapa; o índice é o time. */
  sedes: SedeDef[];
  controlPoints: ControlPointDef[];
  /** Vagas pintadas no chão (só renderização). */
  spots: Vec2[];
  /** Cidade: pisos (só renderização). */
  ground?: { kind: GroundKind; x: number; z: number; hw: number; hd: number }[];
  /** Cidade: peças só de cenário, sem colisão (coberturas, toldos, árvores, bancos...). */
  decor?: Decor[];
  /** Cidade: grafo de ruas para os bots (nós e próximo salto do menor caminho). */
  nav?: NavGraph;
  /** Cidade: onde os carros dirigíveis nascem (e voltam depois de destruídos). */
  carSpawns?: { x: number; z: number; yaw: number; kind?: import('./cars').VehicleKind; /** Fixo da sede desta torcida (pintado nas cores dela). */ team?: TeamSide }[];
  /** Cidade: água (mar, lagoa, lago). Dentro do retângulo, a faixa de `raso` m da borda dá pé; o resto é fundo (nada). */
  water?: Water[];
  /** Cidade: limite norte (m) quando o mar passa da borda do mapa. Quem nada longe é segurado aqui (correnteza). */
  northZ?: number;
}

/** `redonda`: lagoa de margem curva (os retângulos que se cruzam viram uma só); sem isso, o retângulo reto (mar). */
export type Water = Rect & { raso: number; redonda?: true };
export type WaterDepth = 'raso' | 'fundo' | null;

/** Distância (m) até a margem de um retângulo de cantos redondos, positiva dentro. */
function insideRound(r: Rect, p: Vec2): number {
  const c = Math.min(r.hw, r.hd) * 0.6;
  const qx = Math.abs(p.x - r.x) - r.hw + c;
  const qz = Math.abs(p.z - r.z) - r.hd + c;
  return c - Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) - Math.min(Math.max(qx, qz), 0);
}

/** Distância (m) até a margem das lagoas, positiva dentro. A mesma conta do shader (apps/web/src/game/water.ts): mudou lá, muda aqui. */
export function lagoaDepth(water: readonly Water[], p: Vec2): number {
  let a = -Infinity;
  let b = -Infinity;
  for (const w of water) {
    if (!w.redonda) continue;
    const d = insideRound(w, p);
    if (d > a) [a, b] = [d, a];
    else if (d > b) b = d;
  }
  if (a === -Infinity) return a;
  const h = Math.max(4 - (a - b), 0) / 4;
  return a + h * h + 0.22 * Math.sin(p.x * 0.9 + Math.sin(p.z * 0.7)) + 0.18 * Math.sin(p.z * 1.3 + p.x * 0.4) - 0.4;
}

/** Profundidade da água no ponto: null em terra, raso na faixa da margem, fundo no meio. */
export function waterAt(water: readonly Water[] | undefined, p: Vec2): WaterDepth {
  if (!water) return null;
  for (const w of water) {
    if (w.redonda) continue;
    const ex = w.hw - Math.abs(p.x - w.x);
    const ez = w.hd - Math.abs(p.z - w.z);
    if (ex >= 0 && ez >= 0) return Math.min(ex, ez) > w.raso ? 'fundo' : 'raso';
  }
  const lagoa = water.find((w) => w.redonda && Math.abs(p.x - w.x) <= w.hw + 1 && Math.abs(p.z - w.z) <= w.hd + 1);
  if (lagoa) {
    const d = lagoaDepth(water, p);
    if (d >= 0) return d > lagoa.raso ? 'fundo' : 'raso';
  }
  return null;
}

/** O segmento a→b passa pela água funda (para os bots não traçarem rota por dentro dela). */
export function segmentCrossesDeep(water: readonly Water[] | undefined, a: Vec2, b: Vec2): boolean {
  if (!water) return false;
  const d = { x: b.x - a.x, z: b.z - a.z };
  return water.some((w) => {
    if (w.raso >= Math.min(w.hw, w.hd)) return false; // dá pé em toda ela: não tem fundo
    const box: Box = { x: w.x, z: w.z, hw: w.hw - w.raso, hd: w.hd - w.raso, h: 1, kind: 'agua', color: '' };
    const span = rayBox(a, d, box, 0.5);
    return !!span && span[0] <= 1 && span[1] >= 0;
  });
}

/** Margem mais perto de quem está na água: um ponto 2 m fora da borda do retângulo, saindo pelo lado mais curto. */
export function shoreFrom(water: readonly Water[] | undefined, p: Vec2): Vec2 | null {
  const w = water?.find((r) => Math.abs(p.x - r.x) <= r.hw && Math.abs(p.z - r.z) <= r.hd);
  if (!w) return null;
  const sides = [
    { d: p.x - (w.x - w.hw), to: { x: w.x - w.hw - 2, z: p.z } },
    { d: w.x + w.hw - p.x, to: { x: w.x + w.hw + 2, z: p.z } },
    { d: p.z - (w.z - w.hd), to: { x: p.x, z: w.z - w.hd - 2 } },
    { d: w.z + w.hd - p.z, to: { x: p.x, z: w.z + w.hd + 2 } },
  ].sort((a, b) => a.d - b.d);
  return sides[0]!.to;
}

/** `asfalto` é rua (ganha meio-fio e pintura); `patio` é asfalto dentro de um lote (estacionamento). */
export type GroundKind = 'asfalto' | 'patio' | 'calcada' | 'areia' | 'grama' | 'agua' | 'praca' | 'terra' | 'concreto';

export interface Decor {
  /** campinho: grama e linhas de w × d na altura h (as traves são caixas do mapa). */
  kind: 'campinho' | 'cobertura' | 'toldo' | 'arvore' | 'guarda-sol' | 'pier' | 'faixa-pedestre' | 'placa' | 'espigao' | 'barraca-praia';
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  color?: string;
  /** Giro em Y (rad). */
  rot?: number;
}

export interface NavGraph {
  nodes: Vec2[];
  /** next[a][b]: próximo nó saindo de a para chegar em b (-1 = sem caminho). */
  next: number[][];
  /** dist[a][b]: comprimento do menor caminho (m). */
  dist: number[][];
}

const CAR_COLORS = ['#c0c4cc', '#1d1f24', '#f2f2f2', '#8b1e2d', '#1f3f7a', '#5d6670', '#a8742a', '#2e5e3e', '#d9cfb6'];
const TEAM_COLORS: [string, string][] = [
  ['#151515', '#f5f5f5'],
  ['#0033a0', '#e30613'],
  ['#1b7f3b', '#ffd60a'],
  ['#f77f00', '#5a189a'],
];

/** Jogadores por torcida que o líder escolhe ao criar a sala. */
export const MATCH_SIZES = [1, 5, 10, 20] as const;
export type MatchSize = (typeof MATCH_SIZES)[number];

export function isMatchSize(v: unknown): v is MatchSize {
  return MATCH_SIZES.includes(v as MatchSize);
}

/** Estacionamento em 3 tamanhos (o médio, 150 × 80 m, é o 10×10 original) e a cidade (350 × 180 m). */
/** morro: 200 × 80 m com uma sede de 3 andares em cada ponta e a briga no meio. */
export type MapSize = 'pequeno' | 'medio' | 'grande' | 'cidade' | 'morro';
export const MAP_SIZES: Record<MapSize, { halfW: number; halfD: number }> = {
  pequeno: { halfW: 56, halfD: 26 },
  medio: { halfW: 75, halfD: 40 },
  grande: { halfW: 110, halfD: 55 },
  cidade: { halfW: 324, halfD: 337 },
  morro: { halfW: 100, halfD: 40 },
};

/** 1×1 e 5×5 no pequeno, 10×10 no médio, 20×20 no grande. */
export function mapSizeFor(teamSize: number): MapSize {
  return teamSize <= 5 ? 'pequeno' : teamSize <= 10 ? 'medio' : 'grande';
}

/** Galpão: 24 m (x) × 20 m (z), portão grande virado para o centro e um portão em cada lateral. */
export const GALPAO = { hw: 12, hd: 10, wall: 0.3, height: 6, frontDoor: 7, sideDoor: 4 };

function galpao(team: TeamSide, side: -1 | 1, boxes: Box[], halfW: number): SedeDef {
  return galpaoAt(team, boxes, side * (halfW - GALPAO.hw - 3), 0, side); // ±60 no médio
}

/** Galpão com centro em (cx, cz) e o fundo do lado `side` em X (portão grande virado para o outro lado). */
export function galpaoAt(team: TeamSide, boxes: Box[], cx: number, cz: number, side: -1 | 1): SedeDef {
  const { hw, hd, wall: t, height: h } = GALPAO;
  const [wallColor] = TEAM_COLORS[team] ?? ['#777', '#999'];
  const add = (x: number, z: number, bhw: number, bhd: number) => boxes.push({ x, z, hw: bhw, hd: bhd, h, kind: 'galpao', color: wallColor, team });
  const front = cx - side * hw; // parede virada para o centro do mapa
  const back = cx + side * hw;
  // Fundo inteiro.
  add(back, cz, t, hd + t);
  // Frente com portão central.
  const fd = GALPAO.frontDoor / 2;
  const seg = (hd - fd) / 2;
  add(front, cz + fd + seg, t, seg);
  add(front, cz - fd - seg, t, seg);
  // Laterais com portão no meio.
  const sd = GALPAO.sideDoor / 2;
  const sseg = (hw - sd) / 2;
  for (const z of [cz - hd, cz + hd]) {
    add(cx - sd - sseg, z, sseg, t);
    add(cx + sd + sseg, z, sseg, t);
  }
  // Balcão da loja (barraca) encostado no fundo, de lado.
  boxes.push({ x: back - side * 1.6, z: cz + hd - 2.2, hw: 1.2, hd: 1.6, h: 1.1, kind: 'barraca', color: TEAM_COLORS[team]?.[1] ?? '#ccc', team });
  // Móveis encostados nas paredes (longe do spawn e dos portões).
  const movel = (x: number, z: number, bhw: number, bhd: number, mh: number, m: Box['movel']) => boxes.push({ x, z, hw: bhw, hd: bhd, h: mh, kind: 'movel', color: '#555', team, movel: m });
  movel(back - side * 0.75, cz, 0.45, 2.3, 0.9, 'sofa');
  movel(back - side * 6.5, cz - hd + 2.2, 0.8, 0.6, 0.75, 'mesa');
  for (const sz of [-1, 1]) movel(front + side * 1.6, cz + sz * (hd - 1.4), 0.7, 0.7, 1.2, 'engradados');
  return {
    team,
    side,
    // Spawn entre o centro e o fundo: a câmera (atrás do jogador, olhando para o portão) cabe lá dentro.
    spawn: { x: cx + side * 4, z: cz },
    flag: { x: cx - side * 1, z: cz },
    area: { x: cx, z: cz, hw: hw - t, hd: hd - t },
    doors: [
      { outside: { x: front - side * 2, z: cz }, inside: { x: front + side * 2, z: cz } },
      { outside: { x: cx, z: cz - hd - 2 }, inside: { x: cx, z: cz - hd + 2 } },
      { outside: { x: cx, z: cz + hd + 2 }, inside: { x: cx, z: cz + hd - 2 } },
    ],
  };
}

/** `teams`: as duas torcidas do estacionamento (oeste, leste). A cidade tem as sedes fixas e ignora. */
export function generateMap(seed: number, size: MapSize = 'medio', teams: readonly [TeamSide, TeamSide] = [0, 1]): GameMap {
  if (size === 'cidade') return generateCity(seed);
  const rng = { seed };
  const rand = () => nextRandom(rng);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)] as T;
  const boxes: Box[] = [];
  const circles: Circle[] = [];
  const spots: Vec2[] = [];
  const { halfW: W, halfD: D } = MAP_SIZES[size];
  /** Fileiras de carros em pares de 5 m, de 16 em 16 m, enquanto couberem antes da grade. */
  const rows = (z0: number) => {
    const zs: number[] = [];
    for (let z = Math.abs(z0); z + 5 + 2.2 <= D - 2; z += 16) zs.push(Math.sign(z0) * z, Math.sign(z0) * (z + 5));
    return zs;
  };
  const north = rows(28);
  const south = rows(-29);

  // Limites: grade ao norte e ao sul, muros nas laterais.
  boxes.push({ x: 0, z: D + 0.5, hw: W + 1, hd: 0.5, h: 2.2, kind: 'grade', color: '#5a6068' });
  boxes.push({ x: 0, z: -D - 0.5, hw: W + 1, hd: 0.5, h: 2.2, kind: 'grade', color: '#5a6068' });
  boxes.push({ x: -W - 0.5, z: 0, hw: 0.5, hd: D + 1, h: 2.5, kind: 'muro', color: '#7b7f86' });
  boxes.push({ x: W + 0.5, z: 0, hw: 0.5, hd: D + 1, h: 2.5, kind: 'muro', color: '#7b7f86' });

  const morro = size === 'morro';
  const decor: Decor[] = [];
  const ground: NonNullable<GameMap['ground']> = [];
  // Morro: duplex de 58 × 44 m encostado em cada ponta, galpão para fora e o portão virado para o meio.
  // Dos veículos da sede, só um carro e uma moto por torcida: o resto sobra num mapa deste tamanho.
  const carSpawns: NonNullable<GameMap['carSpawns']> = [];
  const duplexLot = (side: -1 | 1): Rect => ({ x: side * (W - 1 - DUPLEX.minLen / 2), z: 0, hw: DUPLEX.minLen / 2, hd: DUPLEX.minDep / 2 });
  const sedes: [SedeDef, SedeDef] = morro
    ? [sedeDuplexAt(teams[0], { boxes, decor, ground, carSpawns }, duplexLot(-1), -1), sedeDuplexAt(teams[1], { boxes, decor, ground, carSpawns }, duplexLot(1), 1)]
    : [galpao(teams[0], -1, boxes, W), galpao(teams[1], 1, boxes, W)];
  // As ruas e os quiosques das laterais ficam só nos mapas maiores.
  const small = size === 'pequeno';
  const PX = small ? 16 : Math.round((28 * W) / 75);
  const sides = small ? [] : [-PX, PX];
  const controlPoints = dominacoesFor(size, W, D);
  const lanes = [-(D - 18), 0, D - 18];
  if (morro) {
    morroLayout({ boxes, circles, decor, ground });
    // Invasão: a entrada do galpão, do portão até perto de onde a torcida nasce.
    for (const sd of sedes) {
      const L = duplexLayout(sd.duplex!.hw * 2, sd.duplex!.hd * 2);
      const area = duplexRect(sd.duplex!, sd.side, L.galpao.d0 + 1, L.spawn.d - 6, L.gate.e0 - 4, L.gate.e1 + 4);
      controlPoints.push({ id: `sede-${sd.team}`, nome: `Sede ${TORCIDAS[sd.team]!.nome}`, curto: 'Sede', area: [area], label: duplexPoint(sd.duplex!, sd.side, L.galpao.d0 + 4, L.ec), sede: sd.team });
    }
    const leves = carSpawns.filter((c) => c.kind === 'carro' || c.kind === 'moto');
    return { seed, size, halfW: W, halfD: D, lanes, stadium: { x: 0, z: D + 52, rx: 62, rz: 45, h: 24 }, boxes, circles, sedes, controlPoints, spots, decor, ground, carSpawns: leves };
  }
  /** Canteiros da avenida (antigas praças): sem poste, coqueiro ou barraca no meio. */
  const inPlaza = (x: number, z: number, pad = 1.5) => [-PX, 0, PX].some((px) => Math.hypot(x - px, z) < 6 + pad);
  /** Até onde vão as fileiras: antes da frente dos galpões (x = ±48). */
  const rowEnd = W - 30;
  /** Ruas transversais (cortes nas fileiras), em x: dos lados de cada praça e no meio. */
  const streets = [0, ...sides.flatMap((x) => [x - 12, x + 12])].sort((a, b) => a - b);
  const onStreet = (x: number, pad = 4) => streets.some((sx) => Math.abs(x - sx) < pad);

  // Carros (comprimento no eixo Z); vagas vazias viram passagens.
  const addCar = (x: number, z: number) => {
    spots.push({ x, z });
    if (rand() < 0.15) return;
    boxes.push({ x: x + (rand() - 0.5) * 0.3, z: z + (rand() - 0.5) * 0.4, hw: 0.95, hd: 2.2, h: 1.45, kind: 'carro', color: pick(CAR_COLORS) });
  };
  const carRow = (x0: number, x1: number, z: number) => {
    for (let x = x0; x <= x1; x += 2.7) if (!onStreet(x)) addCar(x, z);
  };
  // A (oeste) e o sul inteiro: estacionamento.
  for (const z of [-11, -16]) carRow(-rowEnd, -14, z);
  for (const z of south) carRow(-rowEnd, rowEnd, z);
  for (const z of [11, 16, ...north]) carRow(-rowEnd, -14, z);

  // C (leste): barracas de churrasquinho em grade apertada, com becos.
  const BARRACA_CORES = ['#e94f37', '#f6c445', '#2a9d8f', '#e76f51', '#3d5a80', '#8ac926'];
  for (const z of [-11, -16, 11, 16, ...north]) {
    for (let x = 16; x <= rowEnd; x += 5) {
      if (onStreet(x, 2.6) || inPlaza(x, z, 3) || rand() < 0.2) continue;
      boxes.push({ x, z, hw: 1.4, hd: 1.4, h: 2.4, kind: 'barraca', color: pick(BARRACA_CORES) });
    }
  }

  // B (centro): esplanada aberta, filas de grades com aberturas e a bilheteria encostada na grade norte.
  for (const z of [11, 17]) {
    for (const x of [-7, 7]) boxes.push({ x, z, hw: 2.5, hd: 0.12, h: 1.1, kind: 'barreira', color: '#aab2bd' });
  }
  for (const z of [-11, -16]) for (const x of [-7, 7]) boxes.push({ x, z, hw: 2.5, hd: 0.12, h: 1.1, kind: 'barreira', color: '#aab2bd' });
  const QUIOSQUE_CORES = ['#e94f37', '#f6c445', '#2a9d8f', '#3d5a80'];
  for (const x of [-9, -4.5, 4.5, 9]) boxes.push({ x, z: D - 7, hw: 1.6, hd: 1.2, h: 2.6, kind: 'quiosque', color: pick(QUIOSQUE_CORES) });
  // Quiosques na beira da avenida, entre as praças (no pequeno ocupariam o corredor).
  if (sides.length) for (const x of [-14, 14]) for (const z of [-7, 7]) boxes.push({ x, z, hw: 1.6, hd: 1.2, h: 2.6, kind: 'quiosque', color: pick(QUIOSQUE_CORES) });

  // Ônibus das torcidas do lado de fora de cada galpão (entre o corredor e a grade).
  const busX = W - 18;
  const busZ = D - 8;
  boxes.push({ x: -busX, z: busZ, hw: 1.3, hd: 5, h: 3.4, kind: 'onibus', color: '#f5f5f5' });
  boxes.push({ x: busX, z: busZ, hw: 1.3, hd: 5, h: 3.4, kind: 'onibus', color: '#0033a0' });
  boxes.push({ x: -busX, z: -busZ, hw: 1.3, hd: 5, h: 3.4, kind: 'onibus', color: '#222222' });
  boxes.push({ x: busX, z: -busZ, hw: 1.3, hd: 5, h: 3.4, kind: 'onibus', color: '#e30613' });

  // Avenida: postes e coqueiros nos canteiros (fora das praças e longe das caixas).
  const nearBox = (x: number, z: number, pad: number) => boxes.some((b) => Math.abs(b.x - x) < b.hw + pad && Math.abs(b.z - z) < b.hd + pad);
  // Poste no canteiro, entre dois coqueiros e alternando de lado: a pista fica livre.
  for (let k = 14, s = 1; k <= rowEnd - 3; k += 10, s = -s) {
    for (const x of [-k, k]) if (!inPlaza(x, s * 5, 1) && !nearBox(x, s * 5, 0.5)) circles.push({ x, z: s * 5, r: 0.25, kind: 'poste' });
  }
  // Coqueiros só nos canteiros, aos pares e iguais dos dois lados.
  for (let k = 9; k <= rowEnd - 3; k += 10) {
    for (const x of [-k, k]) for (const z of [-5, 5]) if (!inPlaza(x, z, 2) && !nearBox(x, z, 1)) circles.push({ x, z, r: 0.35, kind: 'coqueiro' });
  }
  // Postes do estacionamento e lixeiras, fora dos corredores.
  for (let x = -rowEnd + 4; x <= rowEnd - 4; x += 16) circles.push({ x, z: -(D - 2), r: 0.25, kind: 'poste' });
  for (let i = 0; i < 16; i++) {
    const x = (rand() - 0.5) * 2 * (rowEnd - 2);
    const z = pick([-(D - 2), -5, 5, D - 2]);
    if (!inPlaza(x, z) && !nearBox(x, z, 0.8)) circles.push({ x, z, r: 0.45, kind: 'lixeira' });
  }

  const stadium = { x: 0, z: D + 26, rx: (58 * W) / 75, rz: 20, h: 24 };
  return { seed, size, halfW: W, halfD: D, lanes, stadium, boxes, circles, sedes, controlPoints, spots };
}

export function inRect(p: Vec2, r: Rect): boolean {
  return Math.abs(p.x - r.x) <= r.hw && Math.abs(p.z - r.z) <= r.hd;
}

// ------------------------------------------------------------ grade espacial das caixas
// Com o mapa grande, testar toda caixa a cada passo pesa. A grade devolve só as caixas perto de uma
// região, **na ordem original do array**: empurrões em sequência e desempates dão o mesmo resultado
// da busca linear (cliente e servidor precisam bater).

const CELL = 8;
const CELL_SPAN = 4096;
interface BoxGrid {
  n: number;
  cells: Map<number, number[]>;
  stamp: Uint32Array;
  epoch: number;
}
const grids = new WeakMap<readonly Box[], BoxGrid>();
/** Abaixo disso, a busca linear é mais barata que a grade. */
let gridMin = 48;
/** Só para testes: força (0) ou desliga (Infinity) a grade. */
export function setBoxGridThreshold(n: number): void {
  gridMin = n;
}

const cellOf = (v: number) => Math.floor(v / CELL);
const key = (cx: number, cz: number) => (cx + CELL_SPAN / 2) * CELL_SPAN + (cz + CELL_SPAN / 2);

function gridOf(boxes: readonly Box[]): BoxGrid {
  let g = grids.get(boxes);
  if (g && g.n === boxes.length) return g;
  const cells = new Map<number, number[]>();
  boxes.forEach((b, i) => {
    for (let cx = cellOf(b.x - b.hw); cx <= cellOf(b.x + b.hw); cx++)
      for (let cz = cellOf(b.z - b.hd); cz <= cellOf(b.z + b.hd); cz++) {
        const k = key(cx, cz);
        const list = cells.get(k);
        if (list) list.push(i);
        else cells.set(k, [i]);
      }
  });
  g = { n: boxes.length, cells, stamp: new Uint32Array(boxes.length), epoch: 0 };
  grids.set(boxes, g);
  return g;
}

const ALL: number[] = [];
/** Índices (em ordem crescente) das caixas que podem tocar o retângulo [x0, x1] × [z0, z1]. */
function boxesNear(boxes: readonly Box[], x0: number, z0: number, x1: number, z1: number): readonly number[] {
  if (boxes.length < gridMin) {
    while (ALL.length < boxes.length) ALL.push(ALL.length);
    return ALL.length === boxes.length ? ALL : ALL.slice(0, boxes.length);
  }
  const g = gridOf(boxes);
  if (++g.epoch === 0xffffffff) {
    g.stamp.fill(0);
    g.epoch = 1;
  }
  const out: number[] = [];
  for (let cx = cellOf(x0); cx <= cellOf(x1); cx++)
    for (let cz = cellOf(z0); cz <= cellOf(z1); cz++) {
      const list = g.cells.get(key(cx, cz));
      if (!list) continue;
      for (const i of list) {
        if (g.stamp[i] === g.epoch) continue;
        g.stamp[i] = g.epoch;
        out.push(i);
      }
    }
  return out.sort((a, b) => a - b);
}

/**
 * Fração [0, 1] do segmento a→b até o primeiro obstáculo (caixas do chão até `h`); 1 = livre.
 * Usado pela câmera para não atravessar paredes.
 */
export function segmentBoxHit(boxes: readonly Box[], a: Vec3, b: Vec3): number {
  const d = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
  let best = 1;
  for (const i of boxesNear(boxes, Math.min(a.x, b.x), Math.min(a.z, b.z), Math.max(a.x, b.x), Math.max(a.z, b.z))) {
    const box = boxes[i]!;
    if (box.onlyTeam !== undefined) continue; // portão de grade: não tapa tiro, visão nem câmera
    let t0 = 0;
    let t1 = best;
    const slabs: [number, number, number, number][] = [
      [a.x, d.x, box.x - box.hw, box.x + box.hw],
      [a.y, d.y, box.y0 ?? 0, box.h],
      [a.z, d.z, box.z - box.hd, box.z + box.hd],
    ];
    let hit = true;
    for (const [o, dir, lo, hi] of slabs) {
      if (Math.abs(dir) < 1e-9) {
        if (o < lo || o > hi) {
          hit = false;
          break;
        }
        continue;
      }
      let ta = (lo - o) / dir;
      let tb = (hi - o) / dir;
      if (ta > tb) [ta, tb] = [tb, ta];
      t0 = Math.max(t0, ta);
      t1 = Math.min(t1, tb);
      if (t0 > t1) {
        hit = false;
        break;
      }
    }
    if (hit) best = Math.min(best, t0);
  }
  return best;
}

/** Degrau que se sobe andando; caixa até esta altura abaixo do pé não colide. */
export const STEP_UP = 0.3;
/** Topo mais alto (acima do chão) que dá para escalar: carro sim; barraca, quiosque e grade não. */
export const CLIMB_MAX = 1.6;

/** Altura do corpo: caixa com a base acima da cabeça (laje do andar de cima) não encosta. */
export const BODY_H = 1.8;

/** A caixa não encosta em quem tem o pé em `y`: topo até o degrau, ou base acima da cabeça. */
const clears = (b: Box, y: number) => b.h <= y + STEP_UP || (b.y0 ?? 0) >= y + BODY_H;

/** O que a simulação precisa do mapa: colisão, bordas e água. */
export type Solids = Pick<GameMap, 'boxes' | 'circles' | 'halfW' | 'halfD' | 'water' | 'northZ'> & {
  /** Sede invadida: o portão dela caiu (qualquer um passa) e ela não dá mais dano. */
  sedeAberta?: TeamSide | undefined;
};

/** Colisão da simulação a partir do mapa (mesmo objeto no servidor e na predição). */
export function mapCollision(map: GameMap): Solids {
  return { boxes: map.boxes, circles: map.circles, halfW: map.halfW, halfD: map.halfD, water: map.water, northZ: map.northZ };
}

/** Altura do chão debaixo do ponto: o topo mais alto alcançável (até `y + STEP_UP`) com o ponto em cima. */
export function groundHeight(boxes: readonly Box[], p: Vec2, y: number): number {
  let g = 0;
  for (const i of boxesNear(boxes, p.x, p.z, p.x, p.z)) {
    const b = boxes[i]!;
    if (b.h > g && b.h <= y + STEP_UP && Math.abs(p.x - b.x) <= b.hw && Math.abs(p.z - b.z) <= b.hd) g = b.h;
  }
  return g;
}

/**
 * Empurra um círculo (lutador) para fora dos obstáculos. Determinístico.
 * Caixa com o topo abaixo do pé (`y`) não colide: dá para andar em cima do carro.
 * Laje acima da cabeça também não; `team` passa pelo portão de membros da própria sede.
 * Devolve quanto empurrou (m), para detectar o impacto contra a parede.
 */
export function resolveCircleCollision(pos: Vec2, radius: number, map: Solids, y = 0, team?: number): number {
  const x0 = pos.x;
  const z0 = pos.z;
  const near = () => boxesNear(map.boxes, pos.x - radius, pos.z - radius, pos.x + radius, pos.z + radius);
  let cand: readonly number[] = near();
  for (let k = 0; k < cand.length; k++) {
    const i = cand[k]!;
    const b = map.boxes[i]!;
    if (clears(b, y) || (b.onlyTeam !== undefined && (b.onlyTeam === team || b.onlyTeam === map.sedeAberta))) continue;
    // Descarte rápido: longe da caixa.
    if (Math.abs(pos.x - b.x) > b.hw + radius || Math.abs(pos.z - b.z) > b.hd + radius) continue;
    const cx = Math.max(b.x - b.hw, Math.min(b.x + b.hw, pos.x));
    const cz = Math.max(b.z - b.hd, Math.min(b.z + b.hd, pos.z));
    const dx = pos.x - cx;
    const dz = pos.z - cz;
    const d2 = dx * dx + dz * dz;
    if (d2 >= radius * radius) continue;
    if (d2 > 1e-12) {
      const d = Math.sqrt(d2);
      pos.x = cx + (dx / d) * radius;
      pos.z = cz + (dz / d) * radius;
    } else {
      // Centro dentro da caixa: sai pelo lado mais próximo.
      const pushes = [
        { ax: 'x' as const, v: b.x - b.hw - radius, dist: pos.x - (b.x - b.hw) },
        { ax: 'x' as const, v: b.x + b.hw + radius, dist: b.x + b.hw - pos.x },
        { ax: 'z' as const, v: b.z - b.hd - radius, dist: pos.z - (b.z - b.hd) },
        { ax: 'z' as const, v: b.z + b.hd + radius, dist: b.z + b.hd - pos.z },
      ].sort((p, q) => p.dist - q.dist);
      const p = pushes[0];
      if (p) pos[p.ax] = p.v;
    }
    // Empurrado: caixas que ficaram perto agora e ainda não foram vistas entram na fila, em ordem.
    const seen = new Set(cand);
    const more = near().filter((j) => j > i && !seen.has(j));
    if (more.length) cand = [...cand.slice(0, k + 1), ...[...cand.slice(k + 1), ...more].sort((x, z) => x - z)];
  }
  for (const c of map.circles) {
    const dx = pos.x - c.x;
    const dz = pos.z - c.z;
    const min = radius + c.r;
    const d2 = dx * dx + dz * dz;
    if (d2 >= min * min) continue;
    const d = Math.sqrt(d2) || 1e-6;
    pos.x = c.x + (dx / d) * min;
    pos.z = c.z + (dz / d) * min;
  }
  pos.x = Math.max(-map.halfW + radius, Math.min(map.halfW - radius, pos.x));
  pos.z = Math.max(-map.halfD + radius, Math.min((map.northZ ?? map.halfD) - radius, pos.z));
  return Math.hypot(pos.x - x0, pos.z - z0);
}

export interface TraversePlan {
  kind: TraverseKind;
  to: Vec3;
  /** Topo do obstáculo (o arco passa por cima). */
  top: number;
  ticks: number;
}

/** Entrada e saída [t0, t1] do raio p + d·t na caixa engordada por r (plano XZ), ou null. */
function rayBox(p: Vec2, d: Vec2, b: Box, r: number): [number, number] | null {
  let t0 = -Infinity;
  let t1 = Infinity;
  const slabs: [number, number, number, number][] = [
    [p.x, d.x, b.x - b.hw - r, b.x + b.hw + r],
    [p.z, d.z, b.z - b.hd - r, b.z + b.hd + r],
  ];
  for (const [o, v, lo, hi] of slabs) {
    if (Math.abs(v) < 1e-9) {
      if (o < lo || o > hi) return null;
      continue;
    }
    let a = (lo - o) / v;
    let c = (hi - o) / v;
    if (a > c) [a, c] = [c, a];
    t0 = Math.max(t0, a);
    t1 = Math.min(t1, c);
  }
  return t0 <= t1 ? [t0, t1] : null;
}

/**
 * Travessia possível andando em `dir` (normalizada) a partir de `p`, com o pé em `level`:
 * pular por cima (baixo e fino), deslizar no capô (carro, correndo) ou subir (cabe o pé em cima).
 * `air`: no ar, só sobe, e só se a borda está ao alcance da mão. A saída é validada (sem colisão).
 */
export function findTraverse(map: Solids, p: Vec2, level: number, dir: Vec2, r: number, running: boolean, t: TraverseConstants, air = false): TraversePlan | null {
  let hit: Box | undefined;
  let tIn = Infinity;
  let tOut = 0;
  const reach = t.probe + r;
  for (const i of boxesNear(map.boxes, p.x - reach, p.z - reach, p.x + reach, p.z + reach)) {
    const b = map.boxes[i]!;
    if (clears(b, level)) continue;
    const span = rayBox(p, dir, b, r);
    if (!span || span[0] > t.probe || span[1] < 0 || span[0] >= tIn) continue;
    hit = b;
    [tIn, tOut] = span;
  }
  if (!hit) return null;
  const box = hit;
  const alto = box.h - level;
  if (alto > (air ? t.airMantleReach : CLIMB_MAX)) return null;
  const at = (d: number, y: number): Vec3 => ({ x: p.x + dir.x * d, y, z: p.z + dir.z * d });
  const free = (q: Vec3) => resolveCircleCollision({ x: q.x, z: q.z }, r, map, q.y) < 1e-6;
  if (!air) {
    const depth = 2 * (Math.abs(dir.x) * box.hw + Math.abs(dir.z) * box.hd);
    const over = (kind: TraverseKind, ticks: number): TraversePlan | null => {
      const to = at(tOut + 0.35, 0);
      to.y = groundHeight(map.boxes, to, level);
      return free(to) ? { kind, to, top: box.h, ticks } : null;
    };
    const vault = alto <= t.vaultMaxHeight && depth <= t.vaultMaxDepth ? over('pular', running ? t.vaultRunTicks : t.vaultTicks) : null;
    if (vault) return vault;
    const hood = box.kind === 'carro' && running && depth <= t.hoodMaxDepth ? over('capo', t.hoodTicks) : null;
    if (hood) return hood;
  }
  if (Math.min(box.hw, box.hd) < r) return null;
  // 0,5 m para dentro da borda, em cima.
  const to = at(tIn + r + 0.5, box.h);
  if (Math.abs(to.x - box.x) > box.hw || Math.abs(to.z - box.z) > box.hd || !free(to)) return null;
  return { kind: 'subir', to, top: box.h, ticks: air ? t.airMantleTicks : Math.round(t.climbBaseTicks + t.climbTicksPerMeter * alto) };
}

/** Obstáculo que se move (carro dirigível): retângulo girado. Dado simples: vai no SimState e na predição. */
export interface Mover {
  x: number;
  z: number;
  yaw: number;
  hw: number;
  hd: number;
  h: number;
}

/** Para o referencial do mover (x para a direita, z para a frente). */
function toLocal(m: Mover, v: Vec2, point: boolean): Vec2 {
  const dx = point ? v.x - m.x : v.x;
  const dz = point ? v.z - m.z : v.z;
  const s = Math.sin(m.yaw);
  const c = Math.cos(m.yaw);
  return { x: dx * c - dz * s, z: dx * s + dz * c };
}

/** Empurra para fora do retângulo do mover (engordado por r) pelo lado mais curto. Devolve se empurrou. */
export function pushOutOfMover(m: Mover, pos: Vec2, r: number): boolean {
  const l = toLocal(m, pos, true);
  const penX = m.hw + r - Math.abs(l.x);
  const penZ = m.hd + r - Math.abs(l.z);
  if (penX <= 0 || penZ <= 0) return false;
  const s = Math.sin(m.yaw);
  const c = Math.cos(m.yaw);
  // Eixos do mover no mundo: direita = (c, -s), frente = (s, c).
  if (penX < penZ) {
    const k = (l.x >= 0 ? 1 : -1) * penX;
    pos.x += c * k;
    pos.z -= s * k;
  } else {
    const k = (l.z >= 0 ? 1 : -1) * penZ;
    pos.x += s * k;
    pos.z += c * k;
  }
  return true;
}

/**
 * Pular por cima de um carro dirigível: correndo, desliza no capô; andando, passa por cima mais devagar.
 * shortcut: não dá para ficar em pé no teto de carro dirigível (o chão não acompanha o carro); vale quando der para "surfar".
 */
export function moverTraverse(map: Solids, movers: readonly Mover[], p: Vec2, level: number, dir: Vec2, r: number, running: boolean, t: TraverseConstants): TraversePlan | null {
  let best: { m: Mover; tIn: number; tOut: number } | null = null;
  for (const m of movers) {
    if (m.h <= level + STEP_UP) continue;
    const span = rayBox(toLocal(m, p, true), toLocal(m, dir, false), { x: 0, z: 0, hw: m.hw, hd: m.hd, h: m.h, kind: 'carro', color: '' }, r);
    if (!span || span[0] > t.probe || span[1] < 0 || (best && span[0] >= best.tIn)) continue;
    best = { m, tIn: span[0], tOut: span[1] };
  }
  if (!best || best.m.h - level > CLIMB_MAX) return null;
  const ld = toLocal(best.m, dir, false);
  const depth = 2 * (Math.abs(ld.x) * best.m.hw + Math.abs(ld.z) * best.m.hd);
  if (depth > t.hoodMaxDepth + 0.6) return null; // de comprido não passa: contorna
  const to = { x: p.x + dir.x * (best.tOut + 0.35), y: 0, z: p.z + dir.z * (best.tOut + 0.35) };
  to.y = groundHeight(map.boxes, to, level);
  if (resolveCircleCollision({ x: to.x, z: to.z }, r, map, to.y) > 1e-6) return null;
  if (movers.some((m) => pushOutOfMover(m, { x: to.x, z: to.z }, r))) return null;
  const low = best.m.h - level <= t.vaultMaxHeight;
  const kind: TraverseKind = running && !low ? 'capo' : 'pular';
  const ticks = running ? (low ? t.vaultRunTicks : t.hoodTicks) : Math.round((low ? t.vaultTicks : t.hoodTicks) * 1.4);
  return { kind, to, top: best.m.h, ticks };
}
