import { addMoney, bounty, ECONOMY, streakBonus } from './economy';
import {
  type ActiveMove,
  type BufferedAction,
  type Fighter,
  attackPhase,
  enterState,
  hasArmor,
  inCancelWindow,
  isActionable,
  isAirborne,
  isAlive,
  isInvulnerable,
  isSwimming,
  timedTransition,
} from './fsm';
import { angleDiff, dirFromYaw, dist, hitboxOverlaps, relativeAngleDeg, turnToward, yawTo } from './geometry';
import { Buttons, NEUTRAL_INPUT, type PlayerInput, sanitizeInput } from './input';
import type { CombatConstants, CombatData, MoveDef, TeamSide, Vec2, WeaponDef } from './types';
import { TICK_RATE } from './types';
import { DEFAULT_COMBAT_DATA } from './weapons';
import { type Box, findTraverse, groundHeight, type Mover, moverTraverse, pushOutOfMover, resolveCircleCollision, segmentBoxHit, type Solids, type TraversePlan, waterAt } from '../map';

// Simulação de combate com tick fixo de 60 Hz. Determinística: mesmo estado + mesmos
// inputs = mesmo resultado. Roda igual no servidor (autoritativo), no cliente
// (predição) e no combat lab. O estado é um objeto JSON simples, mutado no lugar;
// use cloneSim() para predição/rollback.

export interface Sede {
  team: TeamSide;
  /** Spawn (e centro da zona, se não houver área). */
  pos: Vec2;
  /** Interior do galpão: loja, cura e captura. */
  area?: { x: number; z: number; hw: number; hd: number };
  /** Sem muro: o inimigo perde vida na área toda. */
  patio?: boolean;
}

export interface SimRules {
  /** Todo mundo nasce (e renasce) com todas as armas, trocando na roda. */
  allWeapons?: boolean;
  /** Rei do Morro: nasce (e renasce) só com o `KIT`; arma melhor se pega no mapa. */
  kit?: boolean;
}

export interface SimState {
  tick: number;
  fighters: Fighter[];
  sedes: Sede[];
  /** Meia-largura da arena quadrada (m). */
  arenaHalfSize: number;
  /** Tempo de respawn atual (ticks). A partida aumenta conforme avança; lab e testes usam a constante. */
  respawnTicks: number;
  /** Obstáculos do mapa (opcional: o combat lab roda numa arena vazia). Estático. */
  collision?: Solids;
  rules?: SimRules;
  /** Bombas e gás em voo (opcional: a predição do cliente não carrega). */
  throwables?: Throwable[];
  clouds?: GasCloud[];
  /** Carros dirigíveis deste tick (a partida preenche; a predição copia do snapshot). Sólidos para quem está a pé. */
  movers?: Mover[];
}

export interface Throwable {
  kind: 'bomba' | 'gas';
  owner: string;
  team: TeamSide;
  from: Vec2;
  to: Vec2;
  /** Tick do arremesso e do impacto. */
  t0: number;
  t1: number;
}

export interface GasCloud {
  x: number;
  z: number;
  team: TeamSide;
  owner: string;
  until: number;
}

export type SimEvent =
  | {
      type: 'hit';
      tick: number;
      attacker: string;
      target: string;
      move: string;
      damage: number;
      backstab: boolean;
      armored: boolean;
      knockdown: boolean;
      counter: boolean;
      /** Golpe no modo fúria: o combo de fúria do atacante contando este acerto. */
      furyCombo?: number;
    }
  | { type: 'block'; tick: number; attacker: string; target: string; move: string; chip: number; staminaDrain: number }
  | { type: 'parry'; tick: number; attacker: string; target: string; move: string }
  | { type: 'perfectDodge'; tick: number; attacker: string; target: string; move: string }
  | { type: 'guardbreak'; tick: number; attacker: string; target: string }
  | { type: 'whiff'; tick: number; attacker: string; move: string }
  | { type: 'bleed'; tick: number; target: string; source: string; damage: number }
  | { type: 'weaponBreak'; tick: number; fighter: string; weapon: string; into: string }
  | { type: 'weaponDrop'; tick: number; fighter: string; weapon: string; pos: Vec2 }
  | { type: 'special'; tick: number; fighter: string; move: string }
  | { type: 'shout'; tick: number; fighter: string; buffed: string[] }
  | { type: 'heal'; tick: number; fighter: string; source: 'curativo' | 'bandagem'; amount: number }
  | { type: 'ko'; tick: number; target: string; killer: string | null; assists: string[] }
  | { type: 'respawn'; tick: number; fighter: string }
  | { type: 'stunbreak'; tick: number; fighter: string }
  /** Fúria cheia: pronta para ativar. */
  | { type: 'furyReady'; tick: number; fighter: string }
  /** Ativou a fúria: explosão (`hit` = derrubados) e começa o modo fúria. */
  | { type: 'furyStart'; tick: number; fighter: string; hit: string[] }
  | { type: 'furyEnd'; tick: number; fighter: string }
  | { type: 'throw'; tick: number; fighter: string; kind: Throwable['kind'] }
  /** `fonte`: canhão do tanque ou helicóptero caindo (sem fonte = bomba). */
  | { type: 'explosion'; tick: number; fighter: string; pos: Vec2; hit: string[]; fonte?: 'canhao' | 'queda' }
  | { type: 'gas'; tick: number; fighter: string; pos: Vec2 }
  | { type: 'vestBreak'; tick: number; fighter: string }
  /** Arremessado contra carro/parede. */
  | { type: 'splat'; tick: number; fighter: string; attacker: string | null }
  /** Caiu do alto atordoado. */
  | { type: 'fall'; tick: number; fighter: string; damage: number };

/** Ganchos do servidor (a predição do cliente não usa). */
export interface StepHooks {
  /**
   * Compensação de lag do tiro: posições dos outros lutadores como o atirador as via na tela
   * quando atirou. undefined = posições atuais.
   */
  shotView?(shooterId: string): ReadonlyMap<string, Vec2> | undefined;
}

export interface NewFighter {
  id: string;
  team: TeamSide;
  pos?: Vec2;
  facing?: number;
  weapon?: string;
  /** Nível da conta (loja). Bots e testes: 1. */
  level?: number;
}

/** "Nunca aconteceu": tick bem no passado. Finito para o estado sobreviver a JSON (rede/predição). */
export const NEVER = -1e9;

export function createFighter(nf: NewFighter, data: CombatData = DEFAULT_COMBAT_DATA): Fighter {
  const c = data.constants;
  const weapon = nf.weapon ?? 'punhos';
  return {
    id: nf.id,
    team: nf.team,
    level: nf.level ?? 1,
    pos: { ...(nf.pos ?? { x: 0, z: 0 }) },
    y: 0,
    vy: 0,
    ground: 0,
    groundedTick: 0,
    fallFrom: 0,
    traverse: null,
    running: false,
    carrying: false,
    vehicle: null,
    vel: { x: 0, z: 0 },
    momentum: 0,
    facing: nf.facing ?? 0,
    moveDir: { x: 0, z: 0 },
    hp: c.maxHp,
    stamina: c.maxStamina,
    lastStaminaSpendTick: NEVER,
    state: 'idle',
    stateTick: 0,
    stateDuration: 0,
    move: null,
    dodgeDir: { x: 0, z: 0 },
    dodgeKind: 'step',
    raca: 0,
    counterUntil: -1,
    buffUntil: -1,
    lastCombatTick: 0,
    blockStartTick: NEVER,
    lastBlockEndTick: NEVER,
    parryEligible: false,
    hitstop: 0,
    protectedUntil: 0,
    weapon,
    durability: freshDurability(data.weapons[weapon]),
    reserva: {},
    bag: weapon === 'punhos' ? [] : [{ id: 'punhos', durability: null }],
    bleeds: [],
    damagedBy: {},
    prevButtons: 0,
    buffer: null,
    lockTarget: null,
    koTick: NEVER,
    money: ECONOMY.startMoney,
    kos: 0,
    deaths: 0,
    assists: 0,
    streak: 0,
    curativos: c.startCurativos,
    bandagens: c.bandagem.start,
    bandagemReadyTick: 0,
    bombas: 0,
    gases: 0,
    throwReadyTick: 0,
    dodgeReadyTick: 0,
    aiming: false,
    jumpReadyTick: 0,
    inHand: null,
    shotReadyTick: 0,
    colete: 0,
    slowUntil: 0,
    comboHits: 0,
    lastHitTakenTick: NEVER,
    fury: 0,
    furyArmorUntil: 0,
    furyCombo: 0,
    furyComboTick: 0,
    water: null,
    ar: c.agua.ar,
  };
}

export function createSim(
  fighters: NewFighter[],
  opts: { sedes?: Sede[]; arenaHalfSize?: number; collision?: SimState['collision']; rules?: SimRules } = {},
  data: CombatData = DEFAULT_COMBAT_DATA,
): SimState {
  return {
    tick: 0,
    fighters: fighters.map((f) => createFighter(f, data)),
    sedes: opts.sedes ?? [],
    arenaHalfSize: opts.arenaHalfSize ?? 40,
    respawnTicks: data.constants.respawnTicks,
    ...(opts.collision ? { collision: opts.collision } : {}),
    ...(opts.rules ? { rules: opts.rules } : {}),
  };
}

/**
 * Ponto de spawn dentro da sede, espalhado pelo índice para ninguém nascer em cima do outro.
 * Durante a invasão, quem ataca renasce no meio do mapa (da própria sede, chegaria tarde demais).
 */
export function spawnPoint(s: SimState, team: TeamSide, index: number): Vec2 {
  const aberta = s.collision?.sedeAberta;
  const sede = aberta !== undefined && aberta !== team ? undefined : s.sedes.find((sd) => sd.team === team);
  // Invasão: o ataque renasce no estacionamento, no corredor a uns 40 m da base aberta.
  const alvo = s.sedes.find((sd) => sd.team === aberta)?.area;
  const base = sede ? sede.pos : alvo ? { x: alvo.x - Math.sign(alvo.x) * (alvo.hw + 4), z: alvo.z + Math.sign(alvo.x) * 40 } : { x: 0, z: 0 };
  if (sede?.area) {
    // Galpão: grade 5×5 com 1,3 m entre vagas (cabe um time de 25).
    const slot = index % 25;
    return { x: base.x + (Math.floor(slot / 5) - 2) * 1.3, z: base.z + ((slot % 5) - 2) * 1.3 };
  }
  const ang = index * 2.399963; // ângulo áureo
  const r = 0.8 + (index % 4) * 0.7;
  return { x: base.x + Math.cos(ang) * r, z: base.z + Math.sin(ang) * r };
}

export function cloneSim(s: SimState): SimState {
  return structuredClone(s);
}

export function inSede(s: SimState, f: Fighter, data: CombatData = DEFAULT_COMBAT_DATA): Sede | undefined {
  return s.sedes.find((sd) =>
    sd.area ? Math.abs(f.pos.x - sd.area.x) <= sd.area.hw && Math.abs(f.pos.z - sd.area.z) <= sd.area.hd : dist(sd.pos, f.pos) <= data.constants.sedeRadius,
  );
}

/** Núcleo do spawn de uma sede (onde o inimigo perde vida). */
function inSedeCore(s: SimState, f: Fighter, data: CombatData): Sede | undefined {
  const c = data.constants;
  const dentro = inSede(s, f, data);
  if (dentro?.patio) return dentro;
  return s.sedes.find((sd) => dist(sd.pos, f.pos) <= (sd.area ? c.sedeCoreRadius : c.sedeRadius));
}

/** Avança a simulação um tick. Muta `s` e devolve os eventos do tick. */
export function step(s: SimState, inputs: Readonly<Record<string, PlayerInput | undefined>>, data: CombatData = DEFAULT_COMBAT_DATA, hooks?: StepHooks): SimEvent[] {
  s.tick++;
  const events: SimEvent[] = [];
  // Quem está num carro sai da briga neste tick: não anda, não bate, não apanha, não entra em gás.
  const all = s.fighters;
  const voando = (f: Fighter) => !!f.voo && !f.vehicle && isAlive(f);
  for (const f of all) if (voando(f)) fly(s, f, sanitizeInput(inputs[f.id] ?? { ...NEUTRAL_INPUT, aim: f.facing }, f.facing));
  if (all.some((f) => f.vehicle || voando(f))) s.fighters = all.filter((f) => !f.vehicle && !voando(f));
  try {
    stepFighters(s, inputs, data, events, hooks);
  } finally {
    s.fighters = all;
  }
  return events;
}

/** Voo do modo dev: sem gravidade nem colisão. Pulo sobe, esquiva desce, correr acelera. */
function fly(s: SimState, f: Fighter, input: PlayerInput): void {
  const v = (input.buttons & Buttons.RUN ? 45 : 14) / TICK_RATE;
  const m = s.collision;
  const [hw, hd, north] = m ? [m.halfW, m.halfD, m.northZ ?? m.halfD] : [s.arenaHalfSize, s.arenaHalfSize, s.arenaHalfSize];
  f.pos.x = Math.max(-hw, Math.min(hw, f.pos.x + input.moveX * v));
  f.pos.z = Math.max(-hd, Math.min(north, f.pos.z + input.moveZ * v));
  const up = (input.buttons & Buttons.JUMP ? 1 : 0) - (input.buttons & Buttons.DODGE ? 1 : 0);
  f.y = Math.max(0, Math.min(110, f.y + up * v * 0.8));
  f.facing = input.aim;
  f.state = 'idle';
  f.vel = { x: 0, z: 0 };
  f.vy = f.ground = 0;
  f.fallFrom = f.y;
  f.water = null;
}

function stepFighters(s: SimState, inputs: Readonly<Record<string, PlayerInput | undefined>>, data: CombatData, events: SimEvent[], hooks?: StepHooks): void {
  for (const f of s.fighters) advance(s, f, data, events);
  for (const f of s.fighters) processInput(s, f, sanitizeInput(inputs[f.id] ?? { ...NEUTRAL_INPUT, aim: f.facing }, f.facing), data, events);
  resolveHits(s, data, events, hooks);
  updateThrowables(s, data, events);
  for (const f of s.fighters) endOfTick(s, f, data, events);
  separate(s, data, events);
  if (s.movers?.length) pushOutOfMovers(s, s.movers, data.constants.hurtRadius);
}

/** Lataria sólida: quem ficou dentro de um carro sai pelo lado mais curto (no meio da travessia, não). */
function pushOutOfMovers(s: SimState, movers: readonly Mover[], r: number): void {
  for (const f of s.fighters) {
    if (f.state === 'traverse') continue;
    for (const m of movers) if (f.y < m.h - 0.2) pushOutOfMover(m, f.pos, r);
  }
}

// ---------------------------------------------------------------- avanço de estado

function advance(s: SimState, f: Fighter, data: CombatData, events: SimEvent[]): void {
  const c = data.constants;
  if (f.hitstop > 0) {
    f.hitstop--;
    return;
  }
  // Gravidade (vale em qualquer estado menos travessia, inclusive para quem cai nocauteado do carro).
  if (f.state !== 'traverse' && isAirborne(f)) {
    f.vy -= c.gravity / TICK_RATE;
    f.y += f.vy / TICK_RATE;
    f.fallFrom = Math.max(f.fallFrom, f.y);
    const g = groundOf(s, f);
    if (f.y <= g) land(s, f, g, data, events);
  }
  f.stateTick++;
  // Pisão: o startup segura no ar até tocar o chão.
  if (f.state === 'attack' && f.move?.def.plunge && isAirborne(f)) f.stateTick = Math.min(f.stateTick, f.move.def.startup);
  // Cura canalizada em etapas, antes de o estado terminar (assim a última etapa conta).
  // Interrompido por um acerto = fica o que já curou.
  if (f.state === 'healing' && f.stateTick % c.curativo.interval === 0) heal(s, f, c.curativo.amount, 'curativo', data, events);
  if (f.state === 'reloading' && f.stateTick >= f.stateDuration) fillClip(f, weaponOf(f, data));
  const wasAttack = f.state === 'attack' ? f.move : null;
  timedTransition(f, c);
  if (wasAttack && f.state !== 'attack' && wasAttack.hitIds.length === 0 && wasAttack.segment === 0) {
    events.push({ type: 'whiff', tick: s.tick, attacker: f.id, move: wasAttack.def.id });
  }
  if (f.state === 'dead' && s.tick - f.koTick >= s.respawnTicks) respawn(s, f, data, events);

  const dt = 1 / TICK_RATE;
  switch (f.state) {
    case 'idle': {
      // Nadando: braçada (Shift = forte); no raso, anda devagar.
      const a = c.agua;
      const base = f.water === 'fundo' ? (f.running ? a.strokeSpeed : a.swimSpeed) : (f.running ? c.runSpeed : f.aiming ? c.aimWalkSpeed : c.walkSpeed) * (f.water === 'raso' ? a.rasoSpeedMultiplier : 1);
      translate(f, f.moveDir, base * (f.carrying ? c.flag.carrierSpeed : 1) * (s.tick < f.slowUntil ? c.hitSlow.speedMultiplier : 1) * dt);
      break;
    }
    case 'block':
      translate(f, f.moveDir, c.blockWalkSpeed * dt);
      break;
    case 'charging':
      translate(f, f.moveDir, c.chargeWalkSpeed * dt);
      break;
    case 'healing':
    case 'reloading':
      // Dá para aplicar o curativo e recarregar correndo.
      translate(f, f.moveDir, (f.running ? c.runSpeed : c.curativo.walkSpeed) * dt);
      break;
    case 'attack': {
      const fwd = dirFromYaw(f.facing);
      if (f.move && attackPhase(f.move.def, f.stateTick) !== 'recovery') {
        const frames = f.move.def.startup + f.move.def.active;
        translate(f, fwd, (f.move.def.lunge + f.move.extraLunge) / frames);
      }
      // Golpe saindo da corrida leva o embalo; o input ainda desloca um pouco (dá para bater andando).
      translate(f, fwd, f.momentum * dt);
      f.momentum *= c.runAttack.decay;
      translate(f, f.moveDir, c.attackMoveSpeed * dt);
      break;
    }
    case 'dodge': {
      // Desloca nos frames 2..duration-1 (o 1º é a entrada; no último o estado já termina).
      const d = c.dodge[f.dodgeKind];
      translate(f, f.dodgeDir, d.distance / Math.max(1, d.duration - 2));
      break;
    }
    case 'traverse':
      advanceTraverse(s, f, data);
      break;
    default:
      break;
  }
  if (f.state !== 'attack') f.momentum = 0;
  f.pos.x += f.vel.x * dt;
  f.pos.z += f.vel.z * dt;
  f.vel.x *= c.knockbackFriction;
  f.vel.z *= c.knockbackFriction;
  const h = s.arenaHalfSize;
  f.pos.x = Math.max(-h, Math.min(h, f.pos.x));
  f.pos.z = Math.max(-h, Math.min(h, f.pos.z));
}

function heal(s: SimState, f: Fighter, amount: number, source: 'curativo' | 'bandagem', data: CombatData, events: SimEvent[]): void {
  const before = f.hp;
  f.hp = Math.min(data.constants.maxHp, f.hp + amount);
  if (f.hp > before) events.push({ type: 'heal', tick: s.tick, fighter: f.id, source, amount: f.hp - before });
}

function translate(f: Fighter, dir: Vec2, amount: number): void {
  f.pos.x += dir.x * amount;
  f.pos.z += dir.z * amount;
}

// ---------------------------------------------------------------- altura e travessias

/** Chão debaixo do pé (teto do carro, ou 0). Sem mapa (lab), sempre 0. */
function groundOf(s: SimState, f: Fighter): number {
  return s.collision ? groundHeight(s.collision.boxes, f.pos, f.y) : 0;
}

/** Quem bateu por último (crédito do splat e da queda). */
function lastAttacker(s: SimState, f: Fighter): Fighter | null {
  let best: string | null = null;
  for (const [id, tick] of Object.entries(f.damagedBy)) if (best === null || tick > (f.damagedBy[best] ?? NEVER)) best = id;
  return fighterById(s, best);
}

const STUNNED: ReadonlySet<string> = new Set(['hitstun', 'staggered', 'guardbreak', 'knockdown']);
const STRIKES: ReadonlySet<BufferedAction> = new Set(['light', 'heavy', 'kick']);
const QUEUED_IN_ATTACK: ReadonlySet<BufferedAction> = new Set(['light', 'heavy', 'kick', 'shove']);

/** Tocou o chão: pisão explode, queda atordoado machuca, correndo rola, queda alta parado fica lento. */
function land(s: SimState, f: Fighter, g: number, data: CombatData, events: SimEvent[]): void {
  const c = data.constants;
  const fall = f.fallFrom - g;
  f.y = g;
  f.vy = 0;
  f.ground = g;
  f.fallFrom = g;
  f.groundedTick = s.tick;
  const m = f.move;
  if (f.state === 'attack' && m?.def.plunge) {
    // O bônus da altura entra como carga (chargeDamageBonus é o teto).
    m.charge = Math.min(1, (Math.max(0, fall - c.plunge.minHeight) * c.plunge.bonusPerMeter) / (m.def.chargeDamageBonus || 1));
  } else if (fall >= c.fall.minHeight && STUNNED.has(f.state)) {
    const by = lastAttacker(s, f);
    f.hp -= c.fall.damage;
    events.push({ type: 'fall', tick: s.tick, fighter: f.id, damage: c.fall.damage });
    if (f.hp <= 0) knockOut(s, f, by, data, events);
    else if (f.state !== 'knockdown') enterState(f, 'knockdown', c.knockdownTicks);
  } else if (f.state === 'idle' && fall >= c.landing.rollMinFall && f.running && Math.hypot(f.moveDir.x, f.moveDir.z) > 0.1) {
    const len = Math.hypot(f.moveDir.x, f.moveDir.z);
    f.dodgeDir = { x: f.moveDir.x / len, z: f.moveDir.z / len };
    f.dodgeKind = 'land';
    enterState(f, 'dodge');
  } else if (f.state === 'idle' && fall >= c.landing.lagMinFall) {
    f.slowUntil = Math.max(f.slowUntil, s.tick + c.landing.lagSlowTicks);
  }
}

function enterTraverse(f: Fighter, plan: TraversePlan, c: CombatConstants): void {
  enterState(f, 'traverse', Math.round(plan.ticks * (f.carrying ? c.traverse.carrierTicksMultiplier : 1)));
  f.traverse = { kind: plan.kind, from: { x: f.pos.x, y: f.y, z: f.pos.z }, to: plan.to, top: plan.top, strike: false };
  f.vy = 0;
  f.vel = { x: 0, z: 0 };
  f.running = false;
  f.protectedUntil = 0;
}

/** Travessia roteirizada: subir = o corpo sobe e depois entra; pular/capô = arco por cima. */
function advanceTraverse(s: SimState, f: Fighter, data: CombatData): void {
  const tr = f.traverse;
  if (!tr) return;
  const k = Math.min(1, f.stateTick / Math.max(1, f.stateDuration));
  const climb = tr.kind === 'subir';
  const kxz = climb ? Math.max(0, (k - 0.4) / 0.6) : k;
  const e = kxz * kxz * (3 - 2 * kxz);
  const ky = climb ? Math.min(1, k / 0.6) : k;
  // Capô: o corpo desliza deitado, mais baixo que o teto do carro.
  const clear = climb ? 0 : Math.max(0, tr.top + (tr.kind === 'capo' ? -0.35 : 0.25) - Math.max(tr.from.y, tr.to.y));
  f.pos.x = tr.from.x + (tr.to.x - tr.from.x) * e;
  f.pos.z = tr.from.z + (tr.to.z - tr.from.z) * e;
  f.y = tr.from.y + (tr.to.y - tr.from.y) * ky + Math.sin(Math.PI * k) * clear;
  if (k < 1) return;
  f.pos = { x: tr.to.x, z: tr.to.z };
  f.y = f.ground = f.fallFrom = tr.to.y;
  f.groundedTick = s.tick;
  const strike = tr.strike;
  enterState(f, 'idle');
  // Golpe apertado no meio do pulo/capô: sai de voadora.
  if (strike && startAttack(s, f, data.common.voadora, -1, data)) f.vy = 3;
}

/** O alvo está na faixa de altura que o golpe alcança (ninguém soca quem está em cima do carro). */
function inVerticalReach(a: Fighter, t: Fighter, def: MoveDef, c: CombatConstants): boolean {
  const dy = t.y - a.y;
  return dy <= (def.vReach ?? c.vReachUp) && dy >= -c.vReachDown;
}

function fighterById(s: SimState, id: string | null): Fighter | null {
  return id ? (s.fighters.find((o) => o.id === id) ?? null) : null;
}

/**
 * Mochila inicial: por enquanto todo mundo nasce com todas as armas (troca na roda, Z), cada uma nova.
 * shortcut: sem economia de armas; quando a loja voltar a vender arma, volta a ser só os punhos.
 */
export function giveAllWeapons(f: Fighter, data: CombatData = DEFAULT_COMBAT_DATA): void {
  f.reserva = {};
  f.durability = freshDurability(data.weapons[f.weapon]);
  f.bag = Object.values(data.weapons)
    .filter((w) => w.id !== f.weapon)
    .map((w) => ({ id: w.id, durability: freshDurability(w) }));
}

/** Mochila de quem nasce no Rei do Morro, além dos punhos. */
export const KIT = { arma: 'soqueira', bombas: 1 } as const;

/** Mochila de quem nasce ou renasce, pela regra da partida. */
export function giveLoadout(s: SimState, f: Fighter, data: CombatData = DEFAULT_COMBAT_DATA): void {
  if (s.rules?.allWeapons) giveAllWeapons(f, data);
  if (!s.rules?.kit) return;
  f.weapon = KIT.arma;
  f.durability = freshDurability(data.weapons[KIT.arma]);
  f.bag = [{ id: 'punhos', durability: null }];
  f.bombas = KIT.bombas;
  f.gases = 0;
  f.inHand = null;
}

/** Já tem uma arma do mapa (uma por vez: não dá para juntar nem esconder as outras do rival). */
export function temArmaDoMapa(f: Fighter): boolean {
  return [f.weapon, ...f.bag.map((w) => w.id)].some((id) => id !== 'punhos' && id !== KIT.arma);
}

/** Pega do chão: vai para a mão, e a que estava nela vai para a mochila. */
export function pegarArma(f: Fighter, id: string, data: CombatData = DEFAULT_COMBAT_DATA): void {
  f.bag.push({ id: f.weapon, durability: f.durability });
  f.weapon = id;
  f.durability = freshDurability(data.weapons[id]);
  f.inHand = null;
}

function respawn(s: SimState, f: Fighter, data: CombatData, events: SimEvent[]): void {
  const c = data.constants;
  // Volta com a mochila inicial (as que quebraram também).
  giveLoadout(s, f, data);
  f.pos = spawnPoint(s, f.team, s.fighters.indexOf(f));
  f.vel = { x: 0, z: 0 };
  f.momentum = 0;
  f.y = 0;
  f.vy = 0;
  f.ground = 0;
  f.fallFrom = 0;
  f.groundedTick = s.tick;
  f.hp = c.maxHp;
  f.stamina = c.maxStamina;
  f.ar = c.agua.ar;
  f.water = null;
  f.protectedUntil = s.tick + c.spawnProtectionTicks;
  f.lastCombatTick = s.tick;
  f.buffer = null;
  f.curativos = Math.max(f.curativos, c.startCurativos);
  f.bandagens = Math.max(f.bandagens, c.bandagem.start);
  enterState(f, 'idle');
  events.push({ type: 'respawn', tick: s.tick, fighter: f.id });
}

// ---------------------------------------------------------------- input

const ACTION_BUTTONS: [BufferedAction, number][] = [
  ['dodge', Buttons.DODGE],
  ['jump', Buttons.JUMP],
  ['special', Buttons.SPECIAL],
  ['shout', Buttons.SHOUT],
  ['heal', Buttons.HEAL],
  ['shove', Buttons.SHOVE],
  ['kick', Buttons.KICK],
  ['heavy', Buttons.HEAVY],
  ['light', Buttons.LIGHT],
];

function processInput(s: SimState, f: Fighter, input: PlayerInput, data: CombatData, events: SimEvent[]): void {
  const c = data.constants;
  let pressed = input.buttons & ~f.prevButtons;
  const held = input.buttons;
  f.prevButtons = input.buttons;
  // Nocauteado ou caído: não anda, não gira, não age (só um aliado levanta o caído).
  if (!isAlive(f)) {
    f.moveDir = { x: 0, z: 0 };
    f.running = false;
    f.aiming = false;
    return;
  }
  f.moveDir = { x: input.moveX, z: input.moveZ };
  if (isSwimming(f)) {
    swimInput(f, input);
    return;
  }

  // Arremessável na mão: o clique esquerdo arremessa em vez de bater.
  if (f.inHand && pressed & Buttons.LIGHT) pressed = (pressed & ~Buttons.LIGHT) | (f.inHand === 'bomba' ? Buttons.THROW_BOMB : Buttons.THROW_GAS);
  for (const [action, bit] of ACTION_BUTTONS) {
    if (pressed & bit) {
      f.buffer = { action, tick: s.tick };
      break;
    }
  }
  // O buffer não envelhece durante o hitstop (apertar no impacto ainda vale depois dele), nem um golpe
  // apertado no meio de outro golpe: sai no cancel window ou no fim dele, em vez de sumir num golpe longo.
  // Esquiva e pulo continuam com a janela curta (defesa atrasada é pior que nenhuma).
  if (f.buffer && f.buffer.tick < s.tick && (f.hitstop > 0 || (f.state === 'attack' && QUEUED_IN_ATTACK.has(f.buffer.action)))) f.buffer.tick++;
  if (f.buffer && s.tick - f.buffer.tick > c.inputBufferTicks) f.buffer = null;

  if (pressed & Buttons.LOCK) f.lockTarget = f.lockTarget ? null : findLockTarget(s, f, input.aim, data);
  else if (pressed & Buttons.LOCK_NEXT) f.lockTarget = nextLockTarget(s, f, input.aim, data);
  const target = f.lockTarget ? s.fighters.find((o) => o.id === f.lockTarget) : undefined;
  if (f.lockTarget && (!target || !isAlive(target) || dist(target.pos, f.pos) > c.lockOnRange * 1.25)) f.lockTarget = null;
  const desiredYaw = target && f.lockTarget ? yawTo(f.pos, target.pos) : input.aim;

  // Fúria vale até apanhando (hitstun, hitstop): é a saída do cerco.
  if (pressed & Buttons.FURY && f.fury >= c.fury.max && f.state !== 'traverse') activateFury(s, f, data, events);
  if (f.hitstop > 0) return;
  // Bandagem: instantânea, fora da fila de ações (não interrompe andar nem bloquear).
  if (pressed & Buttons.QUICK_HEAL && isActionable(f) && f.bandagens > 0 && s.tick >= f.bandagemReadyTick && f.hp < c.maxHp) {
    f.bandagens--;
    f.bandagemReadyTick = s.tick + c.bandagem.cooldown;
    heal(s, f, c.bandagem.amount, 'bandagem', data, events);
  }
  if (pressed & (Buttons.WEAPON_NEXT | Buttons.WEAPON_PREV) && isActionable(f)) switchWeapon(f, pressed & Buttons.WEAPON_NEXT ? 1 : -1, data);
  const throwKind = pressed & Buttons.THROW_BOMB ? 'bomba' : pressed & Buttons.THROW_GAS ? 'gas' : null;
  if (throwKind && isActionable(f) && !isAirborne(f) && s.tick >= f.throwReadyTick && (throwKind === 'bomba' ? f.bombas : f.gases) > 0) {
    throwItem(s, f, throwKind, desiredYaw, data, events);
  }
  const grounded = !isAirborne(f);
  const moving = Math.hypot(input.moveX, input.moveZ) > 0.1;
  // Mirar: só com arma de fogo na mão (não com arremessável); não corre.
  f.aiming = !!(held & Buttons.AIM) && !!weaponOf(f, data).municao && !f.inHand;
  f.running = (f.state === 'idle' || f.state === 'healing' || f.state === 'reloading') && moving && !!(held & Buttons.RUN) && !f.aiming && f.stamina >= 1 && s.tick >= f.slowUntil && f.water !== 'raso';
  if (f.running && f.state !== 'idle') {
    f.stamina = Math.max(0, f.stamina - c.runStaminaPerTick);
    f.lastStaminaSpendTick = s.tick;
  }

  // Recarga: no R, ou sozinha quando o pente esvazia.
  if (f.state === 'idle' && grounded && !f.inHand && (pressed & Buttons.RELOAD || f.durability === 0) && canReload(f, weaponOf(f, data))) {
    enterState(f, 'reloading', weaponOf(f, data).recarga);
    f.stateTick = 1;
  }

  switch (f.state) {
    case 'reloading':
      f.facing = f.running && !f.lockTarget ? Math.atan2(input.moveX, input.moveZ) : desiredYaw;
      if (f.buffer && tryStart(s, f, f.buffer.action, data, events)) f.buffer = null;
      else if (held & Buttons.BLOCK && grounded) enterBlock(s, f, data);
      break;
    case 'idle':
      // Correndo, o corpo vira para onde está indo; andando, para onde mira.
      f.facing = f.running && !f.lockTarget ? Math.atan2(input.moveX, input.moveZ) : desiredYaw;
      if (f.running) {
        f.stamina = Math.max(0, f.stamina - c.runStaminaPerTick);
        f.lastStaminaSpendTick = s.tick;
      }
      if (f.buffer && tryStart(s, f, f.buffer.action, data, events)) f.buffer = null;
      else if (!grounded && moving && f.vy <= 2 && s.collision) {
        // No ar, encostando numa borda ao alcance da mão: sobe sozinho.
        const len = Math.hypot(input.moveX, input.moveZ);
        const plan = findTraverse(s.collision, f.pos, f.y, { x: input.moveX / len, z: input.moveZ / len }, c.hurtRadius, false, c.traverse, true);
        if (plan && spendStamina(s, f, c.traverse.cost)) enterTraverse(f, plan, c);
      } else if (held & Buttons.BLOCK && grounded) enterBlock(s, f, data);
      break;
    case 'traverse':
      // Golpe na segunda metade do pulo/capô: vira voadora na saída.
      if (f.traverse && f.traverse.kind !== 'subir' && f.stateTick * 2 >= f.stateDuration && f.buffer && STRIKES.has(f.buffer.action)) {
        f.traverse.strike = true;
        f.buffer = null;
      }
      break;
    case 'block':
      f.facing = desiredYaw;
      if (f.buffer && tryStart(s, f, f.buffer.action, data, events)) f.buffer = null;
      else if (!(held & Buttons.BLOCK)) {
        f.lastBlockEndTick = s.tick;
        enterState(f, 'idle');
      }
      break;
    case 'hitstun':
      // Escapar do combo: a partir do 2º golpe seguido, o C rola para fora.
      if (f.buffer?.action === 'dodge' && f.comboHits >= c.escape.afterHits && startDodge(s, f, 'roll', c.escape.staminaCost, c)) {
        f.buffer = null;
        f.vel = { x: 0, z: 0 };
        f.comboHits = 0;
      }
      break;
    case 'blockstun': {
      // Contra-ataque do bloqueio: leve cancela o blockstun pagando estamina extra.
      const first = weaponOf(f, data).moves.light[0];
      if (f.buffer?.action === 'light' && first && f.stamina >= c.blockCounterCost + first.staminaCost) {
        spendStamina(s, f, c.blockCounterCost);
        f.facing = desiredYaw;
        if (startAttack(s, f, first, 0, data)) {
          f.buffer = null;
        }
      }
      break;
    }
    case 'charging': {
      f.facing = desiredYaw;
      const m = f.move;
      if (!m) break;
      if (f.buffer?.action === 'dodge' && tryStart(s, f, 'dodge', data, events)) {
        f.buffer = null;
        break;
      }
      const maxCharge = m.def.chargeTicks ?? 0;
      if (!(held & Buttons.HEAVY) || f.stateTick >= maxCharge) {
        m.charge = maxCharge > 0 ? Math.min(1, f.stateTick / maxCharge) : 0;
        startAttack(s, f, m.def, -1, data, m.charge, false);
      }
      break;
    }
    case 'attack': {
      const m = f.move;
      if (!m) break;
      const phase = attackPhase(m.def, f.stateTick);
      // Com alvo travado, o corpo gruda nele no startup e no ativo; sem trava, gira devagar
      // (para o alvo do magnetismo, se houver: dá para sair de lado e fazer o golpe errar).
      // Arma de tiro (com cooldown) mira na hora, como com alvo travado.
      const pull = !f.lockTarget && m.magnet ? fighterById(s, m.magnet) : null;
      const turnTo = pull && isAlive(pull) ? yawTo(f.pos, pull.pos) : desiredYaw;
      if ((f.lockTarget || weaponOf(f, data).cooldown) && phase !== 'recovery') f.facing = desiredYaw;
      else if (f.lockTarget || phase !== 'recovery') f.facing = turnToward(f.facing, turnTo, c.attackTurnRate);
      if (f.buffer) {
        const a = f.buffer.action;
        if (a === 'light' && inCancelWindow(f)) {
          const next = weaponOf(f, data).moves.light[m.chainIndex + 1];
          if (next && m.def.canChainInto.includes(next.id)) {
            f.facing = desiredYaw;
            if (startAttack(s, f, next, m.chainIndex + 1, data)) f.buffer = null;
          }
        } else if ((a === 'dodge' || a === 'special' || a === 'jump') && tryStart(s, f, a, data, events)) {
          f.buffer = null;
        } else if (a === 'heavy' && m.def.kind === 'light' && inCancelWindow(f)) {
          // Leve → pesado no cancel window: armadilha de frame (o alvo sai do hitstun a tempo de bloquear).
          // Chute e empurrão ficam de fora: saindo daqui acertam ainda no hitstun (knockdown garantido).
          f.facing = desiredYaw;
          if (tryStart(s, f, a, data, events)) f.buffer = null;
        }
      }
      // Leve na recuperação: segurar bloqueio cancela direto na guarda.
      if (f.state === 'attack' && phase === 'recovery' && m.def.kind === 'light' && held & Buttons.BLOCK && grounded) enterBlock(s, f, data);
      break;
    }
    default:
      break;
  }
}

/** Nadando: só se mexe (Shift = braçada forte, sem gastar estamina). Golpe, item, arma, pulo e esquiva ficam para fora d'água. */
function swimInput(f: Fighter, input: PlayerInput): void {
  f.buffer = null;
  f.aiming = false;
  if (f.state === 'block' || f.state === 'charging' || f.state === 'healing' || f.state === 'reloading') {
    enterState(f, 'idle');
  }
  const moving = Math.hypot(input.moveX, input.moveZ) > 0.1;
  f.running = f.state === 'idle' && moving && !!(input.buttons & Buttons.RUN);
  if (f.state === 'idle' && moving) f.facing = Math.atan2(input.moveX, input.moveZ);
}

function lockCandidates(s: SimState, f: Fighter, data: CombatData): Fighter[] {
  return s.fighters.filter((o) => o.team !== f.team && isAlive(o) && dist(o.pos, f.pos) <= data.constants.lockOnRange);
}

/** Alvo do lock-on: o inimigo mais perto da direção da mira (dentro do cone); senão, o mais próximo. */
function findLockTarget(s: SimState, f: Fighter, aim: number, data: CombatData): string | null {
  const c = data.constants;
  const cands = lockCandidates(s, f, data);
  const off = (o: Fighter) => Math.abs(angleDiff(yawTo(f.pos, o.pos), aim));
  const near = (a: Fighter, b: Fighter) => dist(a.pos, f.pos) - dist(b.pos, f.pos);
  const inCone = cands.filter((o) => off(o) <= (c.lockOnConeDeg * Math.PI) / 180);
  const pick = inCone.length ? inCone.sort((a, b) => off(a) - off(b) || near(a, b))[0] : cands.sort(near)[0];
  return pick?.id ?? null;
}

/** Troca de alvo: o próximo inimigo no sentido horário a partir do alvo atual (ou da mira). */
function nextLockTarget(s: SimState, f: Fighter, aim: number, data: CombatData): string | null {
  const cur = f.lockTarget ? s.fighters.find((o) => o.id === f.lockTarget) : undefined;
  const from = cur ? yawTo(f.pos, cur.pos) : aim;
  const cands = lockCandidates(s, f, data).filter((o) => o.id !== f.lockTarget);
  if (!cands.length) return f.lockTarget;
  const cw = (o: Fighter) => {
    const d = angleDiff(yawTo(f.pos, o.pos), from);
    return d > 0 ? d : d + 2 * Math.PI;
  };
  return cands.sort((a, b) => cw(a) - cw(b))[0]?.id ?? null;
}

export function weaponOf(f: Fighter, data: CombatData) {
  // Com o bandeirão nas mãos, só dá para brigar de punhos.
  const w = (f.carrying ? undefined : data.weapons[f.weapon]) ?? data.weapons.punhos;
  if (!w) throw new Error('arma "punhos" ausente dos dados de combate');
  return w;
}

function spendStamina(s: SimState, f: Fighter, cost: number): boolean {
  if (f.stamina < cost) return false;
  f.stamina -= cost;
  f.lastStaminaSpendTick = s.tick;
  return true;
}

function addRaca(f: Fighter, amount: number, data: CombatData): void {
  f.raca = Math.max(0, Math.min(data.constants.raca.max, f.raca + amount));
}

/** Acabou de apanhar: sair do combo (bloqueio segurado, fuga) defende, mas não vale como parry nem esquiva perfeita. */
function justHit(s: SimState, f: Fighter, c: CombatConstants): boolean {
  return s.tick - f.lastHitTakenTick <= c.parryLockout;
}

function enterBlock(s: SimState, f: Fighter, data: CombatData): void {
  const c = data.constants;
  // Entrar no bloqueio custa estamina; sem estamina ainda dá para bloquear (e levar guard break).
  f.stamina = Math.max(0, f.stamina - c.blockEnterCost);
  f.lastStaminaSpendTick = s.tick;
  f.parryEligible = s.tick - f.lastBlockEndTick > c.parryLockout && !justHit(s, f, c);
  enterState(f, 'block');
  f.blockStartTick = s.tick;
}

function startDodge(s: SimState, f: Fighter, kind: 'step' | 'roll', cost: number, c: CombatConstants): boolean {
  if (isAirborne(f) || s.tick < f.dodgeReadyTick || !spendStamina(s, f, cost)) return false;
  const len = Math.hypot(f.moveDir.x, f.moveDir.z);
  // Sem direção: para trás.
  const back = dirFromYaw(f.facing);
  f.dodgeDir = len > 0.1 ? { x: f.moveDir.x / len, z: f.moveDir.z / len } : { x: -back.x, z: -back.z };
  f.dodgeKind = kind;
  f.dodgeReadyTick = s.tick + c.dodge[kind].cooldownTicks;
  enterState(f, 'dodge');
  f.stateTick = 1;
  return true;
}

/** Rolamento lateral (pular mirando): mesma regra do rolamento do C (fôlego e recarga), sem virar o corpo. */
function sideRoll(s: SimState, f: Fighter, c: CombatData['constants']): boolean {
  const d = c.dodge.roll;
  if (s.tick < f.dodgeReadyTick || !spendStamina(s, f, d.staminaCost)) return false;
  const right = dirFromYaw(f.facing - Math.PI / 2);
  const side = f.moveDir.x * right.x + f.moveDir.z * right.z < -0.1 ? -1 : 1;
  f.dodgeDir = { x: right.x * side, z: right.z * side };
  f.dodgeKind = 'roll';
  f.dodgeReadyTick = s.tick + d.cooldownTicks;
  enterState(f, 'dodge');
  f.stateTick = 1;
  return true;
}

function tryStart(s: SimState, f: Fighter, action: BufferedAction, data: CombatData, events: SimEvent[]): boolean {
  // Esquiva e pulo cancelam a recuperação de qualquer golpe.
  const recoveryDodge = (action === 'dodge' || action === 'jump') && f.state === 'attack' && !!f.move && attackPhase(f.move.def, f.stateTick) === 'recovery';
  if (!isActionable(f) && !(f.state === 'attack' && inCancelWindow(f)) && f.state !== 'charging' && !recoveryDodge) return false;
  const c = data.constants;
  const w = weaponOf(f, data);
  const airborne = isAirborne(f);
  // Caindo do alto (de cima do carro): chute e pesado viram pisão.
  const plunging = airborne && f.y - f.ground >= c.plunge.minHeight;
  switch (action) {
    case 'light': {
      // Pente vazio: com bala na mochila espera a recarga; sem nenhuma, dá coronhada.
      if (w.municao && !f.durability) return canReload(f, w) ? false : tryStart(s, f, 'heavy', data, events);
      const first = w.moves.light[0];
      if (w.cooldown && s.tick < f.shotReadyTick) return false;
      const ok = first ? startAttack(s, f, first, 0, data) : false;
      if (ok && w.cooldown) f.shotReadyTick = s.tick + w.cooldown;
      // Arma de fogo: gasta a bala no disparo. O tiro em curso continua (o golpe já está em f.move).
      if (ok && w.municao && f.durability) f.durability--;
      return ok;
    }
    case 'heavy': {
      if (plunging) return startAttack(s, f, data.common.pisao, -1, data);
      const def = w.moves.heavy;
      if (!spendStamina(s, f, def.staminaCost)) return false;
      f.protectedUntil = 0;
      enterState(f, 'charging');
      f.stateTick = 1;
      f.move = newMove(def, -1);
      return true;
    }
    case 'kick':
      // No ar o chute vira voadora (pisão, caindo do alto); correndo, carrinho.
      return startAttack(s, f, plunging ? data.common.pisao : airborne ? data.common.voadora : f.running ? data.common.carrinho : data.common.kick, -1, data);
    case 'jump': {
      // Mirando no chão: pular vira rolamento para o lado (o do strafe; parado, para a direita).
      if (f.aiming && !airborne) return sideRoll(s, f, c);
      const coyote = s.tick - f.groundedTick <= c.coyoteTicks && f.vy <= 0;
      if (airborne && !coyote) return false; // fica no buffer: pula ao aterrissar
      const len = Math.hypot(f.moveDir.x, f.moveDir.z);
      const dir = len > 0.1 ? { x: f.moveDir.x / len, z: f.moveDir.z / len } : dirFromYaw(f.facing);
      const run = f.running && !f.carrying;
      // Carro dirigível primeiro: é o que está colado em quem aperta o pulo.
      const plan = s.collision
        ? ((s.movers?.length ? moverTraverse(s.collision, s.movers, f.pos, f.y, dir, c.hurtRadius, run, c.traverse) : null) ?? findTraverse(s.collision, f.pos, f.y, dir, c.hurtRadius, run, c.traverse))
        : null;
      if (plan) {
        // Correndo, pular e deslizar são de graça (a corrida não quebra).
        if (!(f.running && plan.kind !== 'subir') && !spendStamina(s, f, c.traverse.cost)) return false;
        enterTraverse(f, plan, c);
        return true;
      }
      if (s.tick < f.jumpReadyTick || !spendStamina(s, f, c.jumpStaminaCost)) return false;
      f.jumpReadyTick = s.tick + c.jumpCooldownTicks;
      if (f.state !== 'idle') enterState(f, 'idle');
      f.vy = c.jumpVelocity;
      f.groundedTick = NEVER;
      return true;
    }
    case 'shove': {
      // Inimigo atordoado na frente: cabeçada em vez de empurrão.
      const dazed = s.fighters.find(
        (o) =>
          o.team !== f.team &&
          (o.state === 'staggered' || o.state === 'guardbreak') &&
          dist(o.pos, f.pos) <= c.headbuttRange &&
          relativeAngleDeg(f.pos, f.facing, o.pos) <= 60,
      );
      return startAttack(s, f, dazed ? data.common.cabecada : data.common.shove, -1, data);
    }
    case 'special': {
      if (f.carrying || f.raca < c.raca.specialCost) return false;
      if (!startAttack(s, f, w.moves.special, -1, data)) return false;
      f.raca -= c.raca.specialCost;
      events.push({ type: 'special', tick: s.tick, fighter: f.id, move: w.moves.special.id });
      return true;
    }
    case 'shout': {
      if (airborne || f.raca < c.raca.shoutCost) return false;
      f.raca -= c.raca.shoutCost;
      f.protectedUntil = 0;
      enterState(f, 'shout', c.shout.duration);
      f.stateTick = 1;
      const buffed: string[] = [];
      for (const o of s.fighters) {
        if (o.team !== f.team || !isAlive(o) || dist(o.pos, f.pos) > c.shout.radius) continue;
        o.buffUntil = s.tick + c.shout.buffTicks;
        buffed.push(o.id);
      }
      events.push({ type: 'shout', tick: s.tick, fighter: f.id, buffed });
      return true;
    }
    case 'heal': {
      if (airborne || f.curativos <= 0 || (f.hp >= c.maxHp && f.bleeds.length === 0)) return false;
      f.curativos--;
      f.bleeds = []; // o curativo estanca o sangramento
      enterState(f, 'healing', c.curativo.ticks);
      f.stateTick = 1;
      return true;
    }
    case 'dodge': {
      // Correndo: rolamento longo; senão: passo curto e barato. Os dois têm recarga.
      const kind = f.running || f.prevButtons & Buttons.RUN ? 'roll' : 'step';
      return startDodge(s, f, kind, c.dodge[kind].staminaCost, c);
    }
  }
}

function newMove(def: MoveDef, chainIndex: number, charge = 0): ActiveMove {
  return { def, chainIndex, charge, hitIds: [], dodgedIds: [], segment: 0, magnet: null, extraLunge: 0 };
}

function startAttack(s: SimState, f: Fighter, def: MoveDef, chainIndex: number, data: CombatData, charge = 0, payStamina = true): boolean {
  if (payStamina && !spendStamina(s, f, def.staminaCost)) return false;
  // Saindo da corrida: o golpe leva o embalo (numa corrente, o embalo que sobrou continua).
  if (f.running) f.momentum = data.constants.runSpeed * data.constants.runAttack.momentum;
  f.running = false;
  f.protectedUntil = 0; // atacar cancela a proteção de spawn
  enterState(f, 'attack');
  f.stateTick = 1;
  f.move = newMove(def, chainIndex, charge);
  if (def.plunge) f.vy = Math.min(f.vy, -4); // desce em cima
  else if (!f.lockTarget && !def.shot && !def.multiHit) magnetize(s, f, f.move, data);
  return true;
}

/** Magnetismo sem lock-on: o golpe gira até o inimigo mais perto no cone e avança o que falta para alcançar. */
function magnetize(s: SimState, f: Fighter, m: ActiveMove, data: CombatData): void {
  const c = data.constants;
  const g = c.magnet;
  const hb = m.def.hitbox;
  const reach = hb.shape === 'arc' ? hb.range : hb.to;
  let best: Fighter | undefined;
  let bestD = g.range;
  for (const o of s.fighters) {
    if (o.team === f.team || !isAlive(o) || !inVerticalReach(f, o, m.def, c)) continue;
    const d = dist(f.pos, o.pos);
    if (d > bestD || Math.abs(angleDiff(yawTo(f.pos, o.pos), f.facing)) > (g.coneDeg * Math.PI) / 180) continue;
    if (s.collision && segmentBoxHit(s.collision.boxes, { x: f.pos.x, y: f.y + 1.2, z: f.pos.z }, { x: o.pos.x, y: o.y + 1.2, z: o.pos.z }) < 1) continue;
    best = o;
    bestD = d;
  }
  if (!best) return;
  f.facing = yawTo(f.pos, best.pos);
  m.magnet = best.id;
  m.extraLunge = Math.max(0, Math.min(g.maxExtraLunge, bestD - reach + 0.2));
}

// ---------------------------------------------------------------- acertos

interface PendingHit {
  attacker: Fighter;
  target: Fighter;
  move: ActiveMove;
}

function resolveHits(s: SimState, data: CombatData, events: SimEvent[], hooks?: StepHooks): void {
  const c = data.constants;
  // Coleta antes de aplicar: dois golpes ativos no mesmo tick trocam (trade) em vez de
  // depender da ordem dos jogadores no array.
  const pending: PendingHit[] = [];
  for (const a of s.fighters) {
    const m = a.move;
    if (a.state !== 'attack' || !m || attackPhase(m.def, a.stateTick) !== 'active') continue;
    if (m.def.multiHit) {
      // Cada segmento do active é um acerto novo.
      const seg = Math.floor((a.stateTick - m.def.startup - 1) / m.def.multiHit.interval);
      if (seg !== m.segment) {
        m.segment = seg;
        m.hitIds = [];
      }
    }
    // Tiro: uma bala, um alvo (o mais perto na linha), e só se nenhum obstáculo estiver no caminho.
    const reachable: Fighter[] = [];
    const shotTarget = m.def.shot ? firstInLine(s, a, m, c.hurtRadius, hooks?.shotView?.(a.id)) : undefined;
    for (const t of s.fighters) {
      if (m.def.shot && t !== shotTarget) continue;
      if (t === a || t.team === a.team || m.hitIds.includes(t.id) || !isAlive(t)) continue;
      if (m.def.low && t.y - t.ground > c.kickMaxTargetHeight) continue; // pulou o golpe baixo
      if (!m.def.shot && !inVerticalReach(a, t, m.def, c)) continue; // alto ou baixo demais (carro)
      // Carrinho: o corpo rente ao chão passa por baixo de golpe alto.
      const lp = t.state === 'attack' ? t.move?.def.lowProfile : undefined;
      if (lp && !m.def.low && !m.def.shot && t.stateTick >= lp[0] && t.stateTick <= lp[1]) continue;
      // O tiro já foi conferido em firstInLine (com as posições que o atirador via).
      if (!m.def.shot && !hitboxOverlaps(m.def.hitbox, a.pos, a.facing, t.pos, c.hurtRadius)) continue;
      if (isInvulnerable(t, s.tick, c)) {
        // Esquiva perfeita: o golpe passou pelos i-frames logo no começo da esquiva.
        if (t.state === 'dodge' && t.stateTick <= c.dodge.perfectWindow && !justHit(s, t, c) && !m.dodgedIds.includes(t.id)) {
          m.dodgedIds.push(t.id);
          t.stamina = Math.min(c.maxStamina, t.stamina + c.dodge.perfectStaminaRefund);
          t.counterUntil = s.tick + c.counter.window;
          addRaca(t, c.raca.perfectDodge, data);
          events.push({ type: 'perfectDodge', tick: s.tick, attacker: a.id, target: t.id, move: m.def.id });
        }
        continue;
      }
      reachable.push(t);
    }
    // Um golpe pega uma pessoa: a que ele foi buscar, senão a mais perto. Arma longa varre mais (`cleave`).
    const first = a.lockTarget ?? m.magnet;
    reachable.sort((x, y) => Number(y.id === first) - Number(x.id === first) || dist(x.pos, a.pos) - dist(y.pos, a.pos));
    for (const t of reachable.slice(0, Math.max(0, (m.def.cleave?.targets ?? 1) - m.hitIds.length))) pending.push({ attacker: a, target: t, move: m });
  }
  for (const p of pending) applyHit(s, p, data, events);
}

/** Altura do cano e do peito para o teste de obstáculo do tiro (m). */
export const SHOT_FROM_Y = 1.35;
export const SHOT_TO_Y = 1.2;

function firstInLine(s: SimState, a: Fighter, m: ActiveMove, hurtRadius: number, view?: ReadonlyMap<string, Vec2>): Fighter | undefined {
  if (m.hitIds.length) return undefined; // a bala já acertou alguém
  const at = (t: Fighter) => view?.get(t.id) ?? t.pos;
  let best: Fighter | undefined;
  for (const t of s.fighters) {
    if (t === a || t.team === a.team || !isAlive(t)) continue;
    const to = at(t);
    if (!hitboxOverlaps(m.def.hitbox, a.pos, a.facing, to, hurtRadius)) continue;
    if (best && dist(a.pos, to) >= dist(a.pos, at(best))) continue;
    // Atrás de parede ou laje (outro andar) não conta: senão taparia o tiro em quem está à vista.
    if (s.collision && segmentBoxHit(s.collision.boxes, { x: a.pos.x, y: a.y + SHOT_FROM_Y, z: a.pos.z }, { x: to.x, y: t.y + SHOT_TO_Y, z: to.z }) < 1) continue;
    best = t;
  }
  return best;
}

function applyHit(s: SimState, { attacker: a, target: t, move: m }: PendingHit, data: CombatData, events: SimEvent[]): void {
  const c = data.constants;
  if (!isAlive(t)) return;
  m.hitIds.push(t.id);
  const def = m.def;
  const facingTarget = relativeAngleDeg(t.pos, t.facing, a.pos) <= c.blockHalfAngleDeg;
  const pushDir = dirFromYaw(yawTo(a.pos, t.pos));
  a.lastCombatTick = t.lastCombatTick = s.tick;

  if (t.state === 'block' && facingTarget && !def.unblockable) {
    if (def.breaksGuard) {
      guardBreak(s, a, t, data, events);
      t.vel = { x: pushDir.x * def.knockback, z: pushDir.z * def.knockback };
      return;
    }
    if (t.parryEligible && s.tick - t.blockStartTick <= c.parryWindow) {
      enterState(a, 'staggered', c.parryStagger);
      a.hitstop = c.parryHitstop;
      t.hitstop = c.parryHitstop;
      t.stamina = Math.min(c.maxStamina, t.stamina + c.parryStaminaRefund);
      t.counterUntil = s.tick + c.counter.window;
      addRaca(t, c.raca.parry, data);
      events.push({ type: 'parry', tick: s.tick, attacker: a.id, target: t.id, move: def.id });
      return;
    }
    const tw = weaponOf(t, data);
    const raw = rawDamage(a, t, m, s.tick, data).damage;
    // Bloquear faca/caco de mão vazia corta a mão.
    const bareCut = !!def.bleed && tw.id === 'punhos';
    const chip = raw * (1 - tw.blockAbsorb) * (bareCut ? c.bareHandCutChipMultiplier : 1);
    const drain = (def.damage * c.blockStaminaPerDamage * (def.guardDamage ?? 1)) / tw.blockStability;
    t.stamina -= drain;
    t.lastStaminaSpendTick = s.tick;
    t.hp -= chip;
    if (bareCut) addBleed(t, a.id, data);
    if (chip > 0) t.damagedBy[a.id] = s.tick;
    addRaca(t, c.raca.block, data);
    a.hitstop = t.hitstop = Math.max(2, def.hitstop - 2);
    t.vel = { x: pushDir.x * def.knockback * 0.5, z: pushDir.z * def.knockback * 0.5 };
    events.push({ type: 'block', tick: s.tick, attacker: a.id, target: t.id, move: def.id, chip, staminaDrain: drain });
    wearWeapon(s, a, data, events);
    if (t.stamina <= 0) {
      t.stamina = 0;
      guardBreak(s, a, t, data, events);
    } else {
      enterState(t, 'blockstun', def.blockstun);
    }
    if (t.hp <= 0) knockOut(s, t, a, data, events);
    return;
  }

  const { damage, backstab, counter } = rawDamage(a, t, m, s.tick, data);
  if (counter) a.counterUntil = -1; // o contra-golpe vale um acerto
  const armored = hasArmor(t) || s.tick < t.furyArmorUntil;
  let dealt = armored ? damage * c.armorDamageMultiplier : damage;
  if (t.colete > 0) {
    const absorbed = Math.min(t.colete, dealt * c.colete.absorb);
    t.colete -= absorbed;
    dealt -= absorbed;
    if (t.colete <= 0) events.push({ type: 'vestBreak', tick: s.tick, fighter: t.id });
  }
  t.hp -= dealt;
  t.damagedBy[a.id] = s.tick;
  addRaca(a, dealt * c.raca.perDamageDealt, data);
  addRaca(t, dealt * c.raca.perDamageTaken, data);
  const furyOn = s.tick < a.furyArmorUntil;
  a.hitstop = t.hitstop = def.hitstop + (furyOn ? c.fury.hitstopBonus : 0);
  a.money = addMoney(a.money, ECONOMY.hit);
  // Antes do golpe fatal: o acerto que nocauteia também conta no combo e enche a fúria de quem bateu.
  if (furyOn) {
    a.furyCombo = a.furyCombo > 0 && s.tick - a.furyComboTick <= c.fury.comboWindow ? a.furyCombo + 1 : 1;
    a.furyComboTick = s.tick;
  } else addFury(s, a, dealt * c.fury.perDamageDealt, data, events);

  const lastSegment = def.multiHit ? Math.floor((def.active - 1) / def.multiHit.interval) : 0;
  const finalBlow = !!def.multiHit?.finalKnockdown && m.segment === lastSegment;
  const knockdown = !armored && (!!def.knockdown || finalBlow);
  if (!armored) {
    t.vel = { x: pushDir.x * def.knockback, z: pushDir.z * def.knockback };
    if (knockdown) enterState(t, 'knockdown', c.knockdownTicks);
    else if (def.stunTicks) enterState(t, 'staggered', def.stunTicks);
    else enterState(t, 'hitstun', counter ? Math.max(def.hitstun, c.counter.minHitstun) : def.hitstun);
  }
  if (def.bleed) for (let i = 0; i < (def.bleedStacks ?? 1); i++) addBleed(t, a.id, data);
  events.push({ type: 'hit', tick: s.tick, attacker: a.id, target: t.id, move: def.id, damage: dealt, backstab, armored, knockdown, counter, ...(furyOn ? { furyCombo: a.furyCombo } : {}) });
  wearWeapon(s, a, data, events);
  if (t.hp <= 0) {
    knockOut(s, t, a, data, events);
    return;
  }
  // Os segmentos de um golpe múltiplo contam como um só para o quebra-trava.
  afterHitTaken(s, t, a.id, dealt, armored, !def.multiHit || m.segment === 0, data, events);
}

/** Lentidão, quebra-trava e fúria de quem acabou de apanhar. */
function afterHitTaken(s: SimState, t: Fighter, attackerId: string, dealt: number, armored: boolean, newHit: boolean, data: CombatData, events: SimEvent[]): void {
  const c = data.constants;
  if (!armored) {
    t.slowUntil = s.tick + c.hitSlow.ticks;
    t.running = false;
    if (newHit) t.comboHits = s.tick - t.lastHitTakenTick <= c.stunBreak.window ? t.comboHits + 1 : 1;
    if (t.comboHits >= c.stunBreak.hits && isAlive(t)) {
      t.comboHits = 0;
      t.protectedUntil = Math.max(t.protectedUntil, s.tick + t.stateDuration + c.stunBreak.protectTicks);
      events.push({ type: 'stunbreak', tick: s.tick, fighter: t.id });
    }
  }
  t.lastHitTakenTick = s.tick;
  // Fúria: no cerco (outro atacante bateu há pouco) enche bem mais rápido que no x1.
  addFury(s, t, dealt * (recentAttackers(t, attackerId, s.tick, data) > 0 ? c.fury.perDamage : c.fury.perDamageSolo), data, events);
}

/** Enche a fúria (não no modo fúria); avisa uma vez quando fica cheia. */
function addFury(s: SimState, f: Fighter, amount: number, data: CombatData, events: SimEvent[]): void {
  const max = data.constants.fury.max;
  if (amount <= 0 || f.fury >= max || s.tick < f.furyArmorUntil) return;
  f.fury = Math.min(max, f.fury + amount);
  if (f.fury >= max) events.push({ type: 'furyReady', tick: s.tick, fighter: f.id });
}

/** Botão da fúria (cheia): explode derrubando quem está perto e liga o modo fúria. */
function activateFury(s: SimState, t: Fighter, data: CombatData, events: SimEvent[]): void {
  const c = data.constants;
  t.fury = 0;
  t.furyArmorUntil = s.tick + c.fury.ticks;
  t.furyCombo = 0;
  t.comboHits = 0;
  if (t.state === 'hitstun' || t.state === 'staggered' || t.state === 'blockstun') enterState(t, 'idle');
  const hit: string[] = [];
  for (const e of s.fighters) {
    if (e.team === t.team || !isAlive(e) || isInvulnerable(e, s.tick, c)) continue;
    if (dist(e.pos, t.pos) > c.fury.radius) continue;
    knockAway(e, t.pos, c.fury.knockback, data);
    hit.push(e.id);
  }
  events.push({ type: 'furyStart', tick: s.tick, fighter: t.id, hit });
}

/** Roda: armas que você tem (na ordem da loja) e depois os arremessáveis com estoque. */
export function wheelOf(f: Fighter, data: CombatData = DEFAULT_COMBAT_DATA): string[] {
  const owned = new Set([f.weapon, ...f.bag.map((w) => w.id)]);
  return [...Object.keys(data.weapons).filter((id) => owned.has(id)), ...(f.bombas > 0 ? ['bomba'] : []), ...(f.gases > 0 ? ['gas'] : [])];
}

/** Gira a roda: arremessável vai para a mão; arma troca de lugar com a da mochila. */
export function switchWeapon(f: Fighter, dir: 1 | -1, data: CombatData = DEFAULT_COMBAT_DATA): void {
  const ring = wheelOf(f, data);
  if (ring.length < 2) return;
  const next = ring[(ring.indexOf(f.inHand ?? f.weapon) + dir + ring.length) % ring.length];
  if (next) equipItem(f, next);
}

/** Vai direto para um item que você tem: arremessável na mão, ou a arma da mochila troca com a da mão. */
export function equipItem(f: Fighter, id: string): boolean {
  if (id === 'bomba' || id === 'gas') {
    if ((id === 'bomba' ? f.bombas : f.gases) <= 0) return false;
    if (f.state === 'reloading') enterState(f, 'idle');
    f.inHand = id;
    return true;
  }
  if (f.weapon === id) {
    f.inHand = null;
    return true;
  }
  const i = f.bag.findIndex((w) => w.id === id);
  const w = f.bag[i];
  if (!w) return false;
  if (f.state === 'reloading') enterState(f, 'idle'); // a recarga era da outra arma
  f.bag[i] = { id: f.weapon, durability: f.durability };
  f.weapon = w.id;
  f.durability = w.durability;
  f.inHand = null;
  return true;
}

/** Derruba sem dano, empurrando para longe de `from`. */
/** Derruba e empurra para longe de `from` (golpes de área, atropelamento). Sem dano. */
export function knockAway(e: Fighter, from: Vec2, force: number, data: CombatData = DEFAULT_COMBAT_DATA): void {
  const d = dist(e.pos, from);
  const nx = d > 1e-6 ? (e.pos.x - from.x) / d : 1;
  const nz = d > 1e-6 ? (e.pos.z - from.z) / d : 0;
  e.vel = { x: nx * force, z: nz * force };
  e.running = false;
  enterState(e, 'knockdown', data.constants.knockdownTicks);
}

/** Altura do arremesso para o teste de parede: acima de carro (1,45), grade (2,2) e barraca (2,4). */
const THROW_ARC_Y = 2.5;

/** Onde o arremesso cai (a mira do cliente usa a mesma conta). Passa por cima de carro e grade, mas bate em parede alta e cai ali. */
export function throwLanding(pos: Vec2, y: number, yaw: number, boxes: readonly Box[] | undefined, range: number): Vec2 {
  const d = dirFromYaw(yaw);
  const far = { x: pos.x + d.x * range, y: y + THROW_ARC_Y, z: pos.z + d.z * range };
  const free = boxes ? segmentBoxHit(boxes, { x: pos.x, y: y + THROW_ARC_Y, z: pos.z }, far) : 1;
  const reach = Math.max(0, free * range - (free < 1 ? 0.6 : 0));
  return { x: pos.x + d.x * reach, z: pos.z + d.z * reach };
}

function throwItem(s: SimState, f: Fighter, kind: Throwable['kind'], yaw: number, data: CombatData, events: SimEvent[]): void {
  const c = data.constants.throwables;
  if (kind === 'bomba') f.bombas--;
  else f.gases--;
  if (f.inHand === kind && (kind === 'bomba' ? f.bombas : f.gases) === 0) f.inHand = null;
  f.throwReadyTick = s.tick + c.cooldown;
  f.protectedUntil = 0; // arremessar cancela a proteção de spawn, como atacar
  f.facing = yaw;
  const to = throwLanding(f.pos, f.y, yaw, s.collision?.boxes, c.range);
  (s.throwables ??= []).push({ kind, owner: f.id, team: f.team, from: { ...f.pos }, to, t0: s.tick, t1: s.tick + c.flightTicks });
  events.push({ type: 'throw', tick: s.tick, fighter: f.id, kind });
}

function updateThrowables(s: SimState, data: CombatData, events: SimEvent[]): void {
  const c = data.constants;
  if (s.clouds?.length) s.clouds = s.clouds.filter((g) => g.until > s.tick);
  if (!s.throwables?.length) return;
  const landed = s.throwables.filter((p) => s.tick >= p.t1);
  if (!landed.length) return;
  s.throwables = s.throwables.filter((p) => s.tick < p.t1);
  for (const p of landed) {
    if (p.kind === 'gas') {
      (s.clouds ??= []).push({ x: p.to.x, z: p.to.z, team: p.team, owner: p.owner, until: s.tick + c.throwables.gas.ticks });
      events.push({ type: 'gas', tick: s.tick, fighter: p.owner, pos: { ...p.to } });
      continue;
    }
    const hit: string[] = [];
    for (const e of s.fighters) {
      // Esquiva na hora certa (i-frames) e a armadura da Fúria seguram a explosão.
      if (e.team === p.team || !isAlive(e) || isInvulnerable(e, s.tick, c) || s.tick < e.furyArmorUntil) continue;
      if (dist(e.pos, p.to) > c.throwables.bomba.radius) continue;
      knockAway(e, p.to, c.throwables.bomba.knockback, data);
      e.lastCombatTick = s.tick;
      hit.push(e.id);
    }
    events.push({ type: 'explosion', tick: s.tick, fighter: p.owner, pos: { ...p.to }, hit });
  }
}

/** Gás: lento, sem correr, perde fôlego e tosse de tempos em tempos. Só pega o time rival. */
function inGas(s: SimState, f: Fighter, data: CombatData): boolean {
  const r = data.constants.throwables.gas.radius;
  return !!s.clouds?.some((g) => g.team !== f.team && Math.hypot(f.pos.x - g.x, f.pos.z - g.z) <= r);
}

function rawDamage(a: Fighter, t: Fighter, m: ActiveMove, tick: number, data: CombatData): { damage: number; backstab: boolean; counter: boolean } {
  const c = data.constants;
  const def = m.def;
  let dmg = def.damage * (1 + (def.chargeDamageBonus ?? 0) * m.charge);
  if (m.hitIds.length > 1) dmg *= def.cleave?.scale ?? 1; // o alvo atual já está na lista
  if (def.shot) dmg *= shotFalloff(def, dist(a.pos, t.pos));
  const backstab = !!def.backstabMultiplier && (!!def.alwaysBackstab || relativeAngleDeg(t.pos, t.facing, a.pos) >= c.backstabMinAngleDeg);
  if (backstab) dmg *= def.backstabMultiplier ?? 1;
  const counter = tick <= a.counterUntil;
  if (counter) dmg *= c.counter.damageMultiplier;
  if (tick <= a.buffUntil) dmg *= 1 + c.shout.damageBonus;
  if (tick < a.furyArmorUntil) dmg *= 1 + c.fury.damageBonus;
  if (t.carrying) dmg *= c.flag.carrierDamageTaken; // quem carrega o bandeirão aguenta mais
  return { damage: dmg * gankMultiplier(t, a.id, tick, data), backstab, counter };
}

/** Outros atacantes (fora este) que bateram em `t` dentro da janela de gank. */
export function recentAttackers(t: Fighter, attackerId: string, now: number, data: CombatData): number {
  let n = 0;
  for (const [id, tick] of Object.entries(t.damagedBy)) {
    if (id !== attackerId && now - tick <= data.constants.gankWindow) n++;
  }
  return n;
}

/** Anti-gank leve: quanto mais atacantes distintos recentes, menos dano cada golpe causa. */
export function gankMultiplier(t: Fighter, attackerId: string, now: number, data: CombatData): number {
  const n = recentAttackers(t, attackerId, now, data);
  const mults = data.constants.gankMultipliers;
  return mults[Math.min(n, mults.length - 1)] ?? 1;
}

function guardBreak(s: SimState, a: Fighter, t: Fighter, data: CombatData, events: SimEvent[]): void {
  enterState(t, 'guardbreak', data.constants.guardBreakTicks);
  events.push({ type: 'guardbreak', tick: s.tick, attacker: a.id, target: t.id });
}

function addBleed(t: Fighter, sourceId: string, data: CombatData): void {
  const b = data.constants.bleed;
  if (t.bleeds.length >= b.maxStacks) t.bleeds.shift();
  t.bleeds.push({ ticksLeft: b.duration, sourceId });
}

/** Durabilidade (ou balas, arma de fogo) de uma arma nova. */
/** Balas na mochila para esta arma. */
export function reserveOf(f: Fighter, w: WeaponDef): number {
  return f.reserva[w.id] ?? w.reserva ?? 0;
}

function canReload(f: Fighter, w: WeaponDef): boolean {
  return !!w.municao && (f.durability ?? 0) < w.municao && reserveOf(f, w) > 0;
}

function fillClip(f: Fighter, w: WeaponDef): void {
  const has = f.durability ?? 0;
  const n = Math.min((w.municao ?? 0) - has, reserveOf(f, w));
  f.durability = has + n;
  f.reserva[w.id] = reserveOf(f, w) - n;
}

export function freshDurability(w: WeaponDef | undefined): number | null {
  return w?.durabilidade ?? w?.municao ?? null;
}

/** Fator do dano do tiro pela distância: 1 até `fullRange`, cai até `minScale` no fim do alcance. */
export function shotFalloff(def: MoveDef, d: number): number {
  if (!def.shot || def.hitbox.shape !== 'capsule') return 1;
  const { fullRange, minScale } = def.shot;
  const t = Math.max(0, Math.min(1, (d - fullRange) / Math.max(1e-6, def.hitbox.to - fullRange)));
  return 1 - (1 - minScale) * t;
}

function wearWeapon(s: SimState, f: Fighter, data: CombatData, events: SimEvent[]): void {
  // Arma de fogo gasta bala no disparo, não no contato.
  if (f.durability === null || weaponOf(f, data).municao) return;
  f.durability--;
  if (f.durability > 0) return;
  breakWeapon(s, f, data, events);
}

/** A arma da mão acabou (quebrou ou ficou sem bala): vira `quebraEm` ou os punhos. */
function breakWeapon(s: SimState, f: Fighter, data: CombatData, events: SimEvent[]): void {
  const old = weaponOf(f, data);
  const into = old.quebraEm ?? 'punhos';
  // Se a mochila já tem a arma em que esta vira (os punhos, sempre), tira de lá para não duplicar.
  const kept = f.bag.find((w) => w.id === into);
  f.bag = f.bag.filter((w) => w.id !== into);
  f.weapon = into;
  f.durability = kept ? kept.durability : freshDurability(data.weapons[into]);
  events.push({ type: 'weaponBreak', tick: s.tick, fighter: f.id, weapon: old.id, into });
}

function knockOut(s: SimState, t: Fighter, killer: Fighter | null, data: CombatData, events: SimEvent[]): void {
  const c = data.constants;
  t.hp = 0;
  enterState(t, 'ko');
  t.koTick = s.tick;
  t.vel = { x: 0, z: 0 };
  t.deaths++;
  const victimStreak = t.streak;
  t.streak = 0;
  t.money = addMoney(t.money, ECONOMY.deathConsolation);
  t.raca *= c.raca.keepOnKo;
  t.bleeds = [];
  t.lockTarget = null;
  t.buffer = null;
  t.buffUntil = -1;
  t.counterUntil = -1;
  const assists: string[] = [];
  for (const [id, tick] of Object.entries(t.damagedBy)) {
    if (id === killer?.id || s.tick - tick > c.assistWindow) continue;
    const helper = s.fighters.find((o) => o.id === id);
    if (!helper || helper.team === t.team) continue;
    helper.assists++;
    helper.money = addMoney(helper.money, ECONOMY.assist);
    assists.push(id);
  }
  t.damagedBy = {};
  if (killer) {
    killer.kos++;
    killer.streak++;
    killer.money = addMoney(killer.money, ECONOMY.ko + streakBonus(killer.streak) + bounty(victimStreak));
  }
  events.push({ type: 'ko', tick: s.tick, target: t.id, killer: killer?.id ?? null, assists });
}

// ---------------------------------------------------------------- fim do tick

function endOfTick(s: SimState, f: Fighter, data: CombatData, events: SimEvent[]): void {
  const c = data.constants;
  // Fim da fúria (tempo ou nocaute) e do combo dela; roda antes do retorno de quem não está de pé.
  if (f.furyCombo > 0 && s.tick - f.furyComboTick > c.fury.comboWindow) f.furyCombo = 0;
  if (f.furyArmorUntil > 0 && (s.tick >= f.furyArmorUntil || f.state === 'ko' || f.state === 'dead')) {
    f.furyArmorUntil = 0;
    f.furyCombo = 0;
    events.push({ type: 'furyEnd', tick: s.tick, fighter: f.id });
  }
  if (!isAlive(f)) return;
  if (s.clouds?.length && inGas(s, f, data)) {
    const g = c.throwables.gas;
    f.slowUntil = Math.max(f.slowUntil, s.tick + 15);
    f.stamina = Math.max(0, f.stamina - g.staminaPerTick);
    f.lastStaminaSpendTick = s.tick;
    // Cada um tosse num tick diferente (pelo último caractere do id), para não ficar sincronizado.
    if (s.tick % g.coughEvery === f.id.charCodeAt(f.id.length - 1) % g.coughEvery && isActionable(f)) enterState(f, 'staggered', g.coughTicks);
  }

  if (f.bleeds.length > 0) {
    for (const b of f.bleeds) {
      b.ticksLeft--;
      if (b.ticksLeft % c.bleed.interval === 0) {
        f.hp -= c.bleed.damagePerInterval;
        f.lastCombatTick = s.tick;
        events.push({ type: 'bleed', tick: s.tick, target: f.id, source: b.sourceId, damage: c.bleed.damagePerInterval });
      }
    }
    const last = f.bleeds[f.bleeds.length - 1];
    f.bleeds = f.bleeds.filter((b) => b.ticksLeft > 0);
    if (f.hp <= 0) {
      knockOut(s, f, last ? fighterById(s, last.sourceId) : null, data, events);
      return;
    }
  }

  // Ar: gasta nadando no fundo (mais na braçada forte), volta fora dele. Sem ar, afoga aos poucos.
  const a = c.agua;
  if (f.water === 'fundo') {
    f.ar = Math.max(0, f.ar - a.arPerTick * (f.running ? a.strokeArMultiplier : 1));
    if (f.ar <= 0 && s.tick % a.drownEvery === 0) {
      f.hp -= a.drownDamage;
      f.lastCombatTick = s.tick; // senão o fôlego fora de combate cura o afogamento
      if (f.hp <= 0) {
        knockOut(s, f, null, data, events);
        return;
      }
    }
  } else f.ar = Math.min(a.ar, f.ar + a.arRefillPerTick);

  const core = inSedeCore(s, f, data);
  const sede = inSede(s, f, data);
  if (core && core.team !== f.team && core.team !== s.collision?.sedeAberta && s.tick >= f.protectedUntil) {
    f.hp -= c.sedeEnemyDamagePerTick;
    if (f.hp <= 0) {
      knockOut(s, f, null, data, events);
      return;
    }
  } else if (sede && sede.team === f.team && sede.team !== s.collision?.sedeAberta) {
    // Invadida, a sede não cura: o ponto fica dentro dela.
    f.hp = Math.min(c.maxHp, f.hp + c.sedeHealPerTick);
  }

  if (f.fury > 0 && f.fury < c.fury.max && s.tick - f.lastCombatTick > c.fury.decayDelay) f.fury = Math.max(0, f.fury - c.fury.decayPerTick);

  // Fôlego: fora de combate por um tempo, recupera devagar até o teto.
  if (s.tick - f.lastCombatTick >= c.breath.delay && f.hp < c.breath.cap) {
    f.hp = Math.min(c.breath.cap, f.hp + c.breath.perTick);
  }

  if (s.tick - f.lastStaminaSpendTick >= c.staminaRegenDelay && f.state !== 'guardbreak') {
    let rate = f.state === 'block' ? c.staminaRegenPerTickBlocking : c.staminaRegenPerTick;
    if (s.tick <= f.buffUntil) rate *= c.shout.staminaRegenMultiplier;
    f.stamina = Math.min(c.maxStamina, f.stamina + rate);
  }
}

/** Empurra lutadores sobrepostos (corpo a corpo, sem passar por dentro), resolve o mapa e atualiza o chão. */
function separate(s: SimState, data: CombatData, events: SimEvent[]): void {
  const minD = data.constants.hurtRadius * 2;
  const fs = s.fighters;
  const solid = (f: Fighter) => isAlive(f) && f.state !== 'dodge' && f.state !== 'traverse';
  for (let i = 0; i < fs.length; i++) {
    const a = fs[i];
    if (!a || !solid(a)) continue;
    for (let j = i + 1; j < fs.length; j++) {
      const b = fs[j];
      // Um em cima do carro e outro embaixo não se empurram.
      if (!b || !solid(b) || Math.abs(a.y - b.y) > 1) continue;
      const d = dist(a.pos, b.pos);
      if (d >= minD) continue;
      const nx = d > 1e-6 ? (b.pos.x - a.pos.x) / d : 1;
      const nz = d > 1e-6 ? (b.pos.z - a.pos.z) / d : 0;
      const push = (minD - d) / 2;
      a.pos.x -= nx * push;
      a.pos.z -= nz * push;
      b.pos.x += nx * push;
      b.pos.z += nz * push;
    }
  }
  for (const f of fs) {
    if (!isAlive(f) || f.state === 'traverse') continue;
    if (s.collision) {
      const pushed = resolveCircleCollision(f.pos, data.constants.hurtRadius, s.collision, f.y, f.team);
      if (pushed > 0.02) splat(s, f, data, events);
      f.ground = groundOf(s, f);
      if (f.y < f.ground) f.y = f.ground; // degrau
      // Em cima de algo (sucata, píer) não está na água.
      f.water = f.y < 0.5 && f.ground < 0.1 ? waterAt(s.collision.water, f.pos) : null;
    }
    if (!isAirborne(f)) {
      f.groundedTick = s.tick;
      f.fallFrom = f.y;
    }
  }
}

/** Arremessado contra o carro/parede com força: dano e atordoa. A velocidade zera, então é um por golpe. */
function splat(s: SimState, f: Fighter, data: CombatData, events: SimEvent[]): void {
  const c = data.constants;
  if (!STUNNED.has(f.state) || Math.hypot(f.vel.x, f.vel.z) < c.splat.minSpeed) return;
  const by = lastAttacker(s, f);
  f.vel = { x: 0, z: 0 };
  f.hitstop = 4;
  f.hp -= c.splat.damage;
  if (by) f.damagedBy[by.id] = s.tick;
  events.push({ type: 'splat', tick: s.tick, fighter: f.id, attacker: by?.id ?? null });
  if (f.hp <= 0) knockOut(s, f, by, data, events);
  else if (f.state !== 'knockdown') enterState(f, 'staggered', c.splat.stunTicks);
}
