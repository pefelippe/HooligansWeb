import { type Fighter, type FighterStateName, hasArmor, isAirborne, isInvulnerable, type TraverseKind } from './combat/fsm';
import { type GasCloud, reserveOf, type SimState, type Throwable, weaponOf } from './combat/sim';
import { ammoFull } from './combat/shop';
import { DEFAULT_COMBAT_DATA } from './combat/weapons';
import type { PlayerInput } from './combat/input';
import type { VehicleKind } from './cars';
import type { PerTeam, TeamSide, Vec2 } from './combat/types';
import type { ControlPointState, DevCmd, MatchEvent, MatchMode, MatchResult, MatchState, RosterEntry } from './match';
import type { MapSize, MatchSize } from './map';
import type { CharacterVisual } from './visual';

// Protocolo cliente <-> game server (JSON por enquanto; binário depois do marco de netcode).
export const PROTOCOL_VERSION = 33;

/** Partida rápida: a cidade sem fim ou o morro (mapa compacto, uma dominação que muda de lugar). */
export const QUEUE_MODES = ['cidade', 'morro'] as const;
export type QueueMode = (typeof QUEUE_MODES)[number];
export function isQueueMode(v: unknown): v is QueueMode {
  return QUEUE_MODES.includes(v as QueueMode);
}

/** Claims do ticket JWT emitido pela API ao entrar na fila. */
export interface MatchTicketClaims {
  userId: string;
  matchId: string;
  team: TeamSide;
  nick: string;
  serverUrl: string;
  /** Visual escolhido no perfil (o game server revalida). */
  visual?: CharacterVisual;
  /** Nível da conta (destrava itens da loja). */
  level?: number;
}

// ---------------------------------------------------------------- salas (lobby)

/** Sala: o líder escolhe o tamanho (1×1 a 20×20) ao criar; o tamanho define o mapa. */
export const ROOM = { nameMin: 3, nameMax: 32, defaultSize: 10 as MatchSize } as const;

/** Claims do ticket de sala, emitido pela API ao criar/entrar. Vale para o WebSocket do lobby. */
export interface RoomTicketClaims {
  kind: 'room';
  userId: string;
  roomId: string;
  team: TeamSide;
  nick: string;
  visual?: CharacterVisual;
  level?: number;
}

export interface RoomPlayer {
  id: string;
  nick: string;
  team: TeamSide;
}

export interface RoomInfo {
  id: string;
  code: string;
  nome: string;
  publica: boolean;
  liderId: string;
  fase: 'lobby' | 'playing';
  players: RoomPlayer[];
  /** Bots configurados por time (sala: Cearalove × Lions). */
  bots: [number, number];
  /** Lutadores por torcida (humanos + bots). */
  tamanho: MatchSize;
}

/** Linha da lista de salas públicas. */
export interface RoomSummary {
  code: string;
  nome: string;
  lider: string;
  humanos: number;
  total: number;
  fase: RoomInfo['fase'];
  tamanho: MatchSize;
}

export type LobbyClientMessage =
  | { t: 'helloLobby'; v: number; ticket: string }
  | { t: 'kick'; userId: string }
  | { t: 'setBots'; team: TeamSide; count: number }
  | { t: 'start' }
  /** Saiu da tela da partida e quer voltar: pede um ticket novo. */
  | { t: 'rejoin' }
  | { t: 'setPublic'; publica: boolean }
  | { t: 'ping'; at: number };

export type LobbyServerMessage =
  | { t: 'room'; room: RoomInfo; you: string }
  | { t: 'matchStart'; ticket: string; serverUrl: string }
  | { t: 'error'; code: string }
  | { t: 'pong'; at: number };

export type ClientMessage =
  | { t: 'hello'; v: number; ticket: string }
  /** `view`: tick em que o cliente desenhava os outros (compensação de lag do tiro). */
  | { t: 'input'; seq: number; input: PlayerInput; view?: number }
  | { t: 'buy'; item: string }
  /** Garagem da sede: tira uma moto ou um carro (resposta em `buyResult` com item = kind). */
  | { t: 'garage'; kind: 'moto' | 'carro' }
  | { t: 'emote'; emote: string }
  /** Modo dev: o servidor ignora em produção. */
  | { t: 'dev'; cmd: DevCmd; kind?: VehicleKind }
  /** Chat da partida: `toTeam` só a sua torcida vê. */
  | { t: 'chat'; text: string; toTeam: boolean }
  /** Roda de itens: equipa (ou pega na loja e equipa). */
  | { t: 'equip'; item: string }
  /** Sai da cidade sem fim: o servidor responde `matchEnd` com o resultado da sessão. */
  | { t: 'leave' }
  | { t: 'ping'; at: number };

export interface FighterSnapshot {
  id: string;
  team: TeamSide;
  pos: Vec2;
  y: number;
  running: boolean;
  facing: number;
  hp: number;
  stamina: number;
  state: FighterStateName;
  stateTick: number;
  stateDuration: number;
  move: string | null;
  charge: number;
  weapon: string;
  /** Nível da conta (a loja trava itens por nível). */
  level: number;
  durability: number | null;
  /** Balas na mochila para a arma da mão, e se a mochila está cheia (loja). */
  reserva: number;
  municaoCheia: boolean;
  /** Ids das armas na mochila, na ordem da roda. */
  bag: string[];
  /** Proteção de spawn ativa ou i-frames. */
  invulnerable: boolean;
  /** Bloqueio dentro da janela de parry. */
  parryLive: boolean;
  armored: boolean;
  bleeding: number;
  hitstop: number;
  lockTarget: string | null;
  money: number;
  kos: number;
  deaths: number;
  assists: number;
  curativos: number;
  bandagens: number;
  bombas: number;
  gases: number;
  colete: number;
  inHand: 'bomba' | 'gas' | null;
  koTick: number;
  raca: number;
  /** Fúria 0..100 (cheia = pronta para ativar). */
  fury: number;
  /** Modo fúria ligado e o combo de acertos dentro dele. */
  furyMode: boolean;
  furyCombo: number;
  /** Lento por ter levado golpe (sem correr). */
  slowed: boolean;
  buffed: boolean;
  /** Janela de contra-golpe aberta. */
  counter: boolean;
  /** Mirando com arma de fogo. */
  aiming: boolean;
  dodgeKind: 'step' | 'roll' | 'land';
  /** No ar em relação ao chão debaixo do pé (em cima do carro não conta). */
  airborne: boolean;
  /** Travessia em curso (estado traverse). */
  traverse: TraverseKind | null;
  /** Progresso 0..1 de canalização (curativo, levantando) ou do caído. */
  channel: number;
  /** Na água: raso dá pé, fundo nada. */
  water: 'raso' | 'fundo' | null;
  /** Provocação tocando (id de EMOTES). */
  emote: string | null;
  /** Ar para nadar (0..agua.ar). */
  ar: number;
}

export interface MatchSnapshotInfo {
  score: PerTeam;
  /** null = sem fim. */
  ticksLeft: number | null;
  /** Meta de placar (briga de sala); ausente = só o tempo. */
  scoreToWin?: number;
  phase: MatchState['phase'];
  /** Respawn atual (ticks): cresce ao longo da partida. */
  respawnTicks: number;
  /** Morro: ticks até o ponto ativo mudar de lugar. */
  pointMovesIn?: number;
  /** Morro: dominações de cada time rumo à sede rival. */
  conquistas?: PerTeam;
  /** Morro: armas no chão agora. */
  armas?: { arma: string; x: number; z: number }[];
  /** Dominações (nome e forma vêm do mapa). No morro, só a ativa. */
  points: Pick<ControlPointState, 'id' | 'owner' | 'capTeam' | 'progress' | 'contested'>[];
  /** Parte do placar que veio dos pontos. */
  pointScore: PerTeam;
  /** O local que cada time está dominando agora (um por vez). */
  capturing: MatchState['capturing'];
  /** Carros dirigíveis (cidade); destruídos vêm com `dead`. */
  cars?: { id: string; /** Ausente = carro. */ kind?: VehicleKind; x: number; z: number; /** Helicóptero: altura (m). */ y?: number; yaw: number; /** Tanque: yaw da torre. */ turret?: number; speed: number; /** Helicóptero: deslize lateral (m/s), subida (m/s) e giro (rad/s). */ side?: number; vy?: number; spin?: number; hp: number; color: string; seats: (string | null)[]; dead: boolean; wreck?: true; /** Torcida dona (fixo da sede ou tirado na garagem): faixa e escudo. */ team?: number }[];
}

const r2 = (v: number) => Math.round(v * 100) / 100;

export function toMatchInfo(m: MatchState, ticksLeft: number | null): MatchSnapshotInfo {
  return {
    score: m.score,
    ticksLeft,
    ...(m.scoreToWin !== null ? { scoreToWin: m.scoreToWin } : {}),
    phase: m.phase,
    respawnTicks: m.sim.respawnTicks,
    // Morro: só o ponto ativo (o cliente esconde os outros) e quanto falta para ele mudar de lugar.
    ...(m.morro ? { pointMovesIn: Math.max(0, m.morro.movesAt - m.sim.tick), conquistas: m.morro.conquistas, armas: m.armas.filter((a) => m.sim.tick >= a.volta).map((a) => ({ arma: a.arma, ...a.pos })) } : {}),
    points: m.points.filter((_, i) => !m.morro || i === m.morro.active).map((p) => ({ id: p.id, owner: p.owner, capTeam: p.capTeam, progress: Math.round(p.progress * 1000) / 1000, contested: p.contested })),
    pointScore: m.pointScore,
    capturing: m.capturing,
    ...(m.cars.length ? { cars: m.cars.map((c) => ({ id: c.id, ...(c.kind !== 'carro' ? { kind: c.kind } : {}), x: r2(c.pos.x), z: r2(c.pos.z), ...(c.y ? { y: r2(c.y) } : {}), yaw: r2(c.yaw), ...(c.turret !== undefined ? { turret: r2(c.turret) } : {}), speed: r2(c.speed), ...(c.side ? { side: r2(c.side) } : {}), ...(c.vy ? { vy: r2(c.vy) } : {}), ...(c.spin ? { spin: Math.round(c.spin * 1000) / 1000 } : {}), hp: Math.max(0, Math.round(c.hp)), color: c.color, seats: c.seats, dead: c.deadUntil > 0, ...(c.wreck ? { wreck: true as const } : {}), ...(c.team !== undefined ? { team: c.team } : {}) })) } : {}),
  };
}

/** Tamanho máximo de uma mensagem do chat. */
export const CHAT_MAX = 120;

/** Texto do chat limpo: sem caracteres de controle, espaços juntados e no máximo CHAT_MAX. Vazio = não manda. */
export function cleanChat(text: string): string {
  // eslint-disable-next-line no-control-regex
  return [...text.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e]/g, '').replace(/\s+/g, ' ').trim()].slice(0, CHAT_MAX).join('');
}

export type ServerMessage =
  | { t: 'chat'; from: string; nick: string; team: TeamSide; text: string; toTeam: boolean }
  /** `teams`: as duas torcidas do estacionamento (ausente = 0 e 1). */
  | { t: 'welcome'; you: string; matchId: string; team: TeamSide; tick: number; seed: number; mapSize: MapSize; mode?: MatchMode; teams?: [TeamSide, TeamSide] }
  | { t: 'roster'; players: RosterEntry[] }
  /** `self`: estado completo do seu lutador, para a predição reconciliar. */
  | { t: 'snapshot'; tick: number; ackSeq: number; match: MatchSnapshotInfo; fighters: FighterSnapshot[]; self?: Fighter; throws?: Throwable[]; clouds?: GasCloud[] }
  | { t: 'events'; events: MatchEvent[] }
  | { t: 'buyResult'; ok: boolean; item: string; reason?: string }
  | { t: 'matchEnd'; result: MatchResult }
  | { t: 'pong'; at: number }
  | { t: 'error'; code: string };

export function toSnapshot(s: SimState, f: Fighter, data = DEFAULT_COMBAT_DATA): FighterSnapshot {
  const c = data.constants;
  return {
    id: f.id,
    team: f.team,
    pos: { x: round(f.pos.x), z: round(f.pos.z) },
    y: round(f.y),
    running: f.running,
    facing: round(f.facing),
    hp: round(f.hp),
    stamina: round(f.stamina),
    state: f.state,
    stateTick: f.stateTick,
    stateDuration: f.stateDuration,
    move: f.move?.def.id ?? null,
    charge: f.state === 'charging' ? f.stateTick : round(f.move?.charge ?? 0),
    weapon: f.weapon,
    level: f.level,
    durability: f.durability,
    reserva: reserveOf(f, weaponOf(f, data)),
    municaoCheia: ammoFull(f, data),
    bag: f.bag.map((w) => w.id),
    invulnerable: f.state !== 'ko' && f.state !== 'dead' && isInvulnerable(f, s.tick, c),
    parryLive: f.state === 'block' && f.parryEligible && s.tick - f.blockStartTick <= c.parryWindow,
    armored: hasArmor(f) || s.tick < f.furyArmorUntil,
    bleeding: f.bleeds.length,
    hitstop: f.hitstop,
    lockTarget: f.lockTarget,
    money: f.money,
    kos: f.kos,
    deaths: f.deaths,
    assists: f.assists,
    curativos: f.curativos,
    bandagens: f.bandagens,
    bombas: f.bombas,
    gases: f.gases,
    colete: Math.round(f.colete),
    inHand: f.inHand,
    koTick: f.koTick,
    raca: round(f.raca),
    fury: round(f.fury),
    furyMode: s.tick < f.furyArmorUntil,
    furyCombo: f.furyCombo,
    slowed: s.tick < f.slowUntil,
    buffed: s.tick <= f.buffUntil,
    counter: s.tick <= f.counterUntil,
    aiming: f.aiming,
    dodgeKind: f.dodgeKind,
    airborne: isAirborne(f),
    traverse: f.traverse?.kind ?? null,
    channel:
      f.state === 'healing' || f.state === 'reloading'
        ? round(Math.min(1, f.stateTick / Math.max(1, f.stateDuration)))
        : 0,
    water: f.water,
    emote: f.emote ?? null,
    ar: round(f.ar),
  };
}

const round = (v: number) => Math.round(v * 1000) / 1000;
