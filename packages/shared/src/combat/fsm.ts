import type { CombatConstants, MoveDef, TeamSide, Vec2, Vec3 } from './types';

// Máquina de estados do lutador.
//
//   idle (parado/andando) ─┬─> charging ─> attack(startup → active → recovery)
//                          ├─> attack
//                          ├─> block (os primeiros ticks são a janela de parry)
//                          └─> dodge (i-frames)
//                          ├─> shout (grito da torcida) / healing (curativo)
//                          ├─> reviving (levantando aliado caído)
//                          └─> traverse (pular grade, deslizar no capô, subir no carro)
//   reações: hitstun, blockstun, staggered (levou parry), guardbreak,
//            knockdown ─> getup (i-frames)
//   fim:     [downed (caído, pode ser levantado)] ─> ko ─> dead ─> (respawn na sede) ─> idle

export type FighterStateName =
  | 'idle'
  | 'charging'
  | 'attack'
  | 'block'
  | 'dodge'
  | 'hitstun'
  | 'blockstun'
  | 'staggered'
  | 'guardbreak'
  | 'knockdown'
  | 'getup'
  | 'shout'
  | 'healing'
  | 'reviving'
  | 'traverse'
  | 'downed'
  | 'ko'
  | 'dead';

export type BufferedAction = 'light' | 'heavy' | 'dodge' | 'jump' | 'shove' | 'kick' | 'special' | 'shout' | 'heal';

export interface ActiveMove {
  def: MoveDef;
  /** Índice no combo leve (0..2), -1 para pesado/chute/empurrão. */
  chainIndex: number;
  /** 0..1, fração da carga do pesado. */
  charge: number;
  /** Alvos já atingidos por esta instância do golpe (zera a cada segmento em multiHit). */
  hitIds: string[];
  /** Quem esquivou perfeitamente deste golpe (recompensa uma vez só). */
  dodgedIds: string[];
  /** Segmento atual de um golpe multiHit. */
  segment: number;
  /** Magnetismo: inimigo para onde o golpe gira (sem lock-on) e o avanço extra até ele (m). */
  magnet: string | null;
  extraLunge: number;
}

export type TraverseKind = 'pular' | 'capo' | 'subir';

/** Travessia em curso: roteirizada de `from` a `to` (validada na entrada), passando por cima de `top`. */
export interface Traverse {
  kind: TraverseKind;
  from: Vec3;
  to: Vec3;
  top: number;
  /** Golpe apertado no meio do pulo/capô: sai voadora na saída. */
  strike: boolean;
}

export interface Bleed {
  ticksLeft: number;
  sourceId: string;
}

export interface Fighter {
  id: string;
  team: TeamSide;
  /** Nível da conta: só a loja olha. */
  level: number;
  pos: Vec2;
  /** Altura do pé (absoluta, m) e velocidade vertical. */
  y: number;
  vy: number;
  /** Altura do chão debaixo do pé (teto do carro, 0 no asfalto). */
  ground: number;
  /** Último tick com o pé no chão (coyote time). */
  groundedTick: number;
  /** Maior altura desde que saiu do chão (queda: rolamento, dano, pisão). */
  fallFrom: number;
  traverse: Traverse | null;
  running: boolean;
  /** Carregando o bandeirão rival (modo bandeirão). */
  carrying: boolean;
  /** Dentro de um carro (id): fora da briga até sair. */
  vehicle: string | null;
  /** Velocidade de knockback (m/s), decai com atrito. */
  vel: Vec2;
  /** Embalo (m/s, na direção do corpo) de um golpe que saiu da corrida. */
  momentum: number;
  facing: number;
  /** Direção de movimento pedida pelo input neste tick (normalizada ou zero). */
  moveDir: Vec2;
  hp: number;
  stamina: number;
  lastStaminaSpendTick: number;
  state: FighterStateName;
  /** Frames decorridos no estado atual (1 no primeiro frame de um golpe). */
  stateTick: number;
  /** Duração de estados temporizados (hitstun, guardbreak...). */
  stateDuration: number;
  move: ActiveMove | null;
  dodgeDir: Vec2;
  dodgeKind: 'step' | 'roll' | 'land';
  /** Barra de Raça (0..100): especial (R) e grito (G). */
  raca: number;
  /** Próximo acerto até este tick é contra-golpe (depois de parry/esquiva perfeita). */
  counterUntil: number;
  /** Grito da torcida: bônus de dano e estamina até este tick. */
  buffUntil: number;
  /** Último tick em que deu ou levou dano (fôlego fora de combate). */
  lastCombatTick: number;
  /** Quem derrubou (caído). Recebe o KO se ele sangrar até o fim ou for finalizado. */
  downedBy: string | null;
  /** Aliado que está sendo levantado (estado reviving). */
  reviveTarget: string | null;
  blockStartTick: number;
  lastBlockEndTick: number;
  /** Este bloqueio pode virar parry (falso se foi re-apertado durante o lockout). */
  parryEligible: boolean;
  hitstop: number;
  /** Proteção de spawn: invulnerável até este tick (cancelada ao atacar). */
  protectedUntil: number;
  weapon: string;
  durability: number | null;
  /** Armas guardadas (roda do mouse troca). Tem os punhos quando há arma na mão. */
  bag: { id: string; durability: number | null }[];
  bleeds: Bleed[];
  /** id do atacante -> último tick em que causou dano (anti-gank e assistências). */
  damagedBy: Record<string, number>;
  prevButtons: number;
  buffer: { action: BufferedAction; tick: number } | null;
  lockTarget: string | null;
  /** Provocação em andamento (id de EMOTES) e o tick em que acaba; mexeu, acabou. */
  emote?: string;
  emoteUntil?: number;
  koTick: number;
  money: number;
  kos: number;
  deaths: number;
  assists: number;
  streak: number;
  /** Curativos comprados na loja (uso com canalização de 2 s: marco 4). */
  curativos: number;
  /** Bandagens no bolso e o tick em que a próxima pode ser usada. */
  bandagens: number;
  bandagemReadyTick: number;
  /** Arremessáveis (teclas 6 e 7). */
  bombas: number;
  gases: number;
  throwReadyTick: number;
  /** Tick a partir do qual o C (passo/rolamento) funciona de novo. */
  dodgeReadyTick: number;
  /** Mirando com arma de fogo (botão AIM segurado). */
  aiming: boolean;
  /** Tick a partir do qual pode pular de novo (conta da decolagem). */
  jumpReadyTick: number;
  /** Arremessável na mão (roda do mouse escolhe; clique arremessa). null = arma. */
  inHand: 'bomba' | 'gas' | null;
  /** Próximo tick em que a arma com cooldown (pistola) pode atacar de novo. */
  shotReadyTick: number;
  /** Pontos do colete (0 = sem colete). */
  colete: number;
  /** Lento (e sem correr) até este tick: levou golpe. */
  slowUntil: number;
  /** Golpes seguidos recebidos (quebra-trava) e o tick do último. */
  comboHits: number;
  lastHitTakenTick: number;
  /** Fúria 0..max (cheia = pronta) e o modo fúria (armadura, mais dano) até este tick; 0 = desligado. */
  fury: number;
  furyArmorUntil: number;
  /** Acertos seguidos no modo fúria e o tick do último (zera sem acerto por `fury.comboWindow`). */
  furyCombo: number;
  furyComboTick: number;
  /** Na água (pelo pé no fim do último tick): raso dá pé, fundo nada. */
  water: 'raso' | 'fundo' | null;
  /** Ar para nadar no fundo (0..agua.ar). */
  ar: number;
}

/** Nadando: no fundo e de pé (caído na água boia, não nada). */
export function isSwimming(f: Fighter): boolean {
  return f.water === 'fundo' && isStanding(f);
}

export function moveTotalFrames(m: MoveDef): number {
  return m.startup + m.active + m.recovery;
}

export type AttackPhase = 'startup' | 'active' | 'recovery';

export function attackPhase(m: MoveDef, frame: number): AttackPhase {
  if (frame <= m.startup) return 'startup';
  if (frame <= m.startup + m.active) return 'active';
  return 'recovery';
}

/** Vivo = ainda na partida (inclui caído, que pode ser levantado ou finalizado). */
export function isAlive(f: Fighter): boolean {
  return f.state !== 'ko' && f.state !== 'dead';
}

/** De pé e capaz de lutar (não caído). */
export function isStanding(f: Fighter): boolean {
  return isAlive(f) && f.state !== 'downed';
}

/** No ar (pulando ou caindo), relativo ao chão debaixo do pé. */
export function isAirborne(f: Fighter): boolean {
  return f.y > f.ground + 0.01 || f.vy > 0;
}

/** Pode iniciar uma ação nova sem cancelar nada. */
export function isActionable(f: Fighter): boolean {
  return f.state === 'idle' || f.state === 'block';
}

export function inCancelWindow(f: Fighter): boolean {
  if (f.state !== 'attack' || !f.move?.def.cancelWindow) return false;
  const [a, b] = f.move.def.cancelWindow;
  return f.stateTick >= a && f.stateTick <= b;
}

export function isInvulnerable(f: Fighter, tick: number, c: CombatConstants): boolean {
  if (!isAlive(f)) return true;
  if (tick < f.protectedUntil) return true;
  if (f.state === 'dodge') {
    const [a, b] = c.dodge[f.dodgeKind].iframes;
    return f.stateTick >= a && f.stateTick <= b;
  }
  return f.state === 'getup';
}

/** Hyper-armor parcial: recebe dano reduzido sem ser interrompido. */
export function hasArmor(f: Fighter): boolean {
  if (f.state === 'shout') return true;
  if (f.state === 'charging') return (f.move?.def.armorTicks ?? 0) > 0;
  if (f.state !== 'attack' || !f.move) return false;
  return f.stateTick <= f.move.def.armorTicks && attackPhase(f.move.def, f.stateTick) === 'startup';
}

export function enterState(f: Fighter, state: FighterStateName, duration = 0): void {
  f.state = state;
  f.stateTick = 0;
  f.stateDuration = duration;
  if (state !== 'attack' && state !== 'charging') f.move = null;
  if (state !== 'traverse') f.traverse = null;
}

/** Transições por tempo. Chamado uma vez por tick (fora do hitstop), depois de incrementar stateTick. */
export function timedTransition(f: Fighter, c: CombatConstants): void {
  switch (f.state) {
    case 'attack':
      if (f.move && f.stateTick > moveTotalFrames(f.move.def)) enterState(f, 'idle');
      break;
    case 'dodge':
      if (f.stateTick >= c.dodge[f.dodgeKind].duration) enterState(f, 'idle');
      break;
    case 'shout':
    case 'healing':
      if (f.stateTick >= f.stateDuration) enterState(f, 'idle');
      break;
    case 'knockdown':
      if (f.stateTick >= f.stateDuration) enterState(f, 'getup', c.getUpTicks);
      break;
    case 'hitstun':
    case 'blockstun':
    case 'staggered':
    case 'guardbreak':
    case 'getup':
      if (f.stateTick >= f.stateDuration) enterState(f, 'idle');
      break;
    case 'ko':
      if (f.stateTick >= c.koFallTicks) enterState(f, 'dead');
      break;
    default:
      break;
  }
}
