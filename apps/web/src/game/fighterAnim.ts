import type { FighterSnapshot, MoveDef } from '@torcidas/shared';
import { DEFAULT_CONSTANTS } from '@torcidas/shared';

const DODGE = DEFAULT_CONSTANTS.dodge;
/** Últimos ticks do knockdown em que o boneco já começa a levantar. */
const KD_RISE = 15;
/** Segundos iniciais do LayToIdle em que o corpo ainda está deitado parado. */
const LAY_START = 0.43;
/** Hitstun a partir do qual a reação é de golpe forte (3º do combo, pesado, contra-golpe). */
const HEAVY_HITSTUN = 22;

// Estado da simulação → clipe do Quaternius. Função pura (sem three) para testar.
// Clipes de golpe e de reação são posicionados pelo tick (`time`), não pelo relógio:
// o impacto do clipe cai no primeiro tick ativo do frame data.

export interface ClipInfo {
  duration: number;
  /** Segundo do clipe em que o braço está mais esticado para a frente. */
  impact: number;
  /** Clipe feito para este boneco: toca no ritmo dele, sem esticar nem pose em código por cima. */
  own?: boolean;
  /** Metros andados por ciclo de passo, quando não é o do mannequin. */
  stride?: number;
}

/** O que o cliente sabe do movimento e o snapshot não traz. */
export interface AnimContext {
  /** Velocidade vertical (m/s). */
  vy?: number;
  /** Quantos golpes já levou (alterna as reações no corpo). */
  hits?: number;
  /** O golpe empurrou para o lado (não para trás). */
  side?: boolean;
}

export interface AnimPick {
  clip: string;
  /** Tempo fixo no clipe (s). Ausente: toca em loop no relógio, com `speed`. */
  time?: number;
  speed: number;
  /** Perna por cima do clipe (chute e voadora não têm clipe próprio): coxa subindo, 0..1. */
  kick?: number;
  /** Joelho do chute dobrado (recolher), 0..1; 0 = perna esticada no golpe. */
  knee?: number;
  /** Pulo: joelho direito para cima, esquerdo dobrado e antebraços levemente flexionados (0..1). */
  tuck?: number;
  /** Tronco jogado para trás (o bloqueio segurou um golpe), 0..1. */
  recoil?: number;
  /** Locomoção misturada (parado/andar/trotar/correr) pela velocidade. Sem `upper`, vale para o corpo todo. */
  loco?: { speed: number; running: boolean };
  /** `clip` só no tronco; as pernas seguem `loco` (soco, mira e bloqueio andando). */
  upper?: boolean;
}

/** Ajustes procedurais por cima do clipe (radianos), calculados pelo boneco a cada quadro. */
export interface Motion {
  /** Pernas giradas para o lado do passo (mirando ou travado no alvo, o tronco continua no alvo). */
  legYaw?: number;
  /** Andando de costas: o ciclo de passos toca ao contrário. */
  reverse?: boolean;
  /** Tronco inclinado para dentro da curva (positivo: para a direita do boneco). */
  lean?: number;
  /** Tronco para a frente na arrancada, para trás na freada. */
  pitch?: number;
  /** Braços para baixo (positivo) ou para cima, levando a arma de fogo ao ângulo da mira. */
  aim?: number;
  /** Cabeça virada para o inimigo mais perto. */
  look?: number;
  /** Tranco do golpe recebido, na direção do empurrão (espaço do boneco: x lado, z frente). */
  flinch?: { x: number; z: number };
}

export const LOCO_CLIPS = ['Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop'] as const;
/** Velocidade (m/s) em que cada clipe de passo toca em 1x sem o pé patinar. */
const LOCO_SPEED: Record<string, number> = { Walk_Loop: 1.5, Jog_Fwd_Loop: 3.6, Sprint_Loop: 6.5 };
const LOCO_DUR: Record<string, number> = { Walk_Loop: 1.333, Jog_Fwd_Loop: 0.933, Sprint_Loop: 0.667 };

/** Metros por ciclo de cada clipe de passo do mannequin. */
export const LOCO_STRIDE: Record<string, number> = Object.fromEntries(Object.keys(LOCO_SPEED).map((c) => [c, LOCO_SPEED[c]! * LOCO_DUR[c]!]));

const smooth = (a: number, b: number, x: number) => {
  const k = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return k * k * (3 - 2 * k);
};

/**
 * Pesos de parado/andar/trotar/correr (somam 1) e a cadência do passo (ciclos/s). As faixas se
 * sobrepõem para a troca ser contínua; correr só entra com o sprint ligado.
 */
export function locoMix(speed: number, running: boolean, stride?: (clip: string) => number | undefined): { w: Record<string, number>; rate: number } {
  const move = smooth(0.15, 0.6, speed);
  const jog = smooth(2, 3.2, speed);
  const sprint = running ? smooth(3.2, 5, speed) : 0;
  const w: Record<string, number> = {
    Idle_Loop: 1 - move,
    Walk_Loop: move * (1 - jog),
    Jog_Fwd_Loop: move * jog * (1 - sprint),
    Sprint_Loop: move * jog * sprint,
  };
  let rate = 0;
  let sum = 0;
  for (const c of ['Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop']) {
    const wi = w[c]!;
    const own = stride?.(c);
    rate += wi * (own ? Math.max(0.4, speed / own) : Math.max(0.5, speed / LOCO_SPEED[c]!) / LOCO_DUR[c]!);
    sum += wi;
  }
  return { w, rate: sum > 0 ? rate / sum : 0 };
}

type Snap = Pick<FighterSnapshot, 'state' | 'stateTick' | 'stateDuration' | 'airborne' | 'running' | 'dodgeKind' | 'traverse'> & Partial<Pick<FighterSnapshot, 'aiming'>>;

export const TICK_S = 1 / 60;

/** Golpe → clipe, pela arma (prefixo do id), tipo e posição no combo. */
export function attackClip(def: MoveDef): string {
  const weapon = def.id.split('.')[0] ?? 'punhos';
  if (def.id === 'voadora') return 'Jump_Loop';
  if (def.shot) return 'Pistol_Shoot';
  if (def.kind === 'kick') return 'Idle_Loop';
  if (def.kind === 'shove' || def.id === 'cabecada') return 'Shield_OneShot';
  const unarmed = weapon === 'punhos' || weapon === 'soqueira';
  const idx = def.id.endsWith('l2') ? 2 : def.id.endsWith('l3') ? 3 : def.kind === 'heavy' ? 4 : 1;
  if (def.kind === 'special') {
    if (def.multiHit) return 'Punch_Jab';
    if (weapon === 'taco') return 'Sword_Heavy_Combo';
    if (weapon === 'cassetete') return 'Sword_Regular_C';
    if (weapon === 'faca' || weapon === 'punhal') return 'Sword_Dash';
    return 'Sword_Attack';
  }
  if (unarmed || def.hitbox.shape === 'capsule') return ['Punch_Jab', 'Punch_Cross', 'Melee_Hook', 'Punch_Cross'][idx - 1] ?? 'Punch_Jab';
  return ['Sword_Regular_A', 'Sword_Regular_B', 'Sword_Regular_C', 'Sword_Attack'][idx - 1] ?? 'Sword_Regular_A';
}

/** O clipe nunca toca mais rápido que isto num golpe: acima disso o braço "teleporta" e o telegraph some. */
export const MAX_CLIP_SPEED = 1.6;
/** Pose do pesado carregando (fração do impacto): o braço puxado para trás. */
export const CHARGE_POSE = 0.35;
/** Ticks até a carga chegar na pose puxada (telegraph do pesado). */
const CHARGE_WINDUP = 10;

/**
 * startup → até o impacto, active → um respiro depois dele, recovery → parte do resto.
 * O golpe usa só a fatia do clipe que cabe em MAX_CLIP_SPEED: corta o começo (pose de guarda,
 * igual à do idle) e o fim (volta à guarda, que o fade para o idle faz). O pesado parte da pose de carga.
 */
export function attackTime(def: MoveDef, tick: number, c: ClipInfo): number {
  const after = Math.max(0, c.duration - c.impact);
  const hold = Math.min(0.08, after * 0.2);
  const from = def.chargeTicks ? c.impact * CHARGE_POSE : Math.max(0, c.impact - def.startup * TICK_S * MAX_CLIP_SPEED);
  if (tick <= def.startup) return from + ((c.impact - from) * Math.max(0, tick)) / Math.max(1, def.startup);
  if (tick <= def.startup + def.active) return c.impact + (hold * (tick - def.startup)) / Math.max(1, def.active);
  const k = Math.min(1, (tick - def.startup - def.active) / Math.max(1, def.recovery));
  return c.impact + hold + Math.min(after - hold, def.recovery * TICK_S * MAX_CLIP_SPEED) * k;
}

/** Recuo do bloqueio: empurra rápido e volta devagar (0..1). */
export function recoil(tick: number, duration: number): number {
  const k = Math.min(1, tick / Math.max(1, duration));
  return k < 0.25 ? k / 0.25 : 1 - (k - 0.25) / 0.75;
}

const prog = (t: number, d: number) => Math.min(1, t / Math.max(1, d));

const ease = (k: number) => k * k * (3 - 2 * k);

/**
 * Chute em quatro tempos: recolhe (coxa sobe com o joelho dobrado), estica no ativo, recolhe de novo
 * e desce. `kick` = coxa (0..1), `knee` = joelho dobrado (0..1).
 */
export function kickPose(def: MoveDef, t: number): { kick: number; knee: number } {
  if (t <= def.startup) {
    const k = prog(t, def.startup);
    if (k < 0.6) {
      const c = ease(k / 0.6);
      return { kick: 0.85 * c, knee: c };
    }
    const e = ease((k - 0.6) / 0.4);
    return { kick: 0.85 + 0.15 * e, knee: 1 - e };
  }
  if (t <= def.startup + def.active) return { kick: 1, knee: 0 };
  const k = prog(t - def.startup - def.active, def.recovery);
  if (k < 0.35) {
    const e = ease(k / 0.35);
    return { kick: 1 - 0.15 * e, knee: e };
  }
  const e = ease((k - 0.35) / 0.65);
  return { kick: 0.85 * (1 - e), knee: 1 - e };
}

/** Reações no corpo, alternadas a cada golpe. */
const BODY_HITS = ['Hit_Chest', 'Hit_Stomach'];
/** Reação própria: um pouco mais rápida que o clipe, que é lento para o tempo do atordoamento. */
const HIT_SPEED = 1.35;
/** Velocidade vertical da saída do pulo (m/s): o clipe do ar vai dela até a mesma velocidade caindo. */
const JUMP_V = DEFAULT_CONSTANTS.jumpVelocity;

export function pickAnim(f: Snap, def: MoveDef | undefined, speed: number, clips: (name: string) => ClipInfo, ctx: AnimContext = {}): AnimPick {
  const t = f.stateTick;
  // Andando: o clipe fica no tronco e as pernas continuam o passo. Parado, o corpo todo faz o clipe.
  const walking: Partial<AnimPick> = speed >= 0.3 ? { upper: true, loco: { speed, running: !!f.running } } : {};
  const at = (clip: string, k: number): AnimPick => ({ clip, time: clips(clip).duration * Math.min(1, Math.max(0, k)), speed: 1 });
  // Do fim do knockdown ao fim do getup: só a parte do clipe em que o corpo sobe (antes ele está parado no chão).
  const layToIdle = (tick: number): AnimPick => {
    const d = clips('LayToIdle').duration;
    return { clip: 'LayToIdle', time: LAY_START + (d - LAY_START) * Math.min(1, tick / (KD_RISE + DEFAULT_CONSTANTS.getUpTicks)), speed: 1 };
  };
  switch (f.state) {
    case 'attack': {
      if (!def) break;
      // Pisão: encolhido no ar até tocar o chão, depois a aterrissagem pesada.
      if (def.plunge) return t <= def.startup ? { clip: 'Jump_Loop', speed: 1 } : at('NinjaJump_Land', prog(t - def.startup, def.active + def.recovery));
      // Carrinho: entra deslizando, desliza no ativo e levanta na recuperação.
      if (def.lowProfile) {
        if (t <= def.startup) return at('Slide_Start', prog(t, def.startup));
        if (t <= def.startup + def.active) return { clip: 'Slide_Loop', speed: 1 };
        return at('Slide_Exit', prog(t - def.startup - def.active, def.recovery));
      }
      const clip = attackClip(def);
      if (def.multiHit && def.kind === 'special') {
        // Combo (R): um clipe por golpe da sequência. Mãos vazias: jab/direto e o último é chute.
        const seg = Math.max(0, Math.floor((t - def.startup - 1) / def.multiHit.interval));
        const last = Math.floor((def.active - 1) / def.multiHit.interval);
        const unarmed = /^(punhos|soqueira)./.test(def.id);
        if (unarmed && seg === last && t > def.startup) {
          const segStart = def.startup + 1 + seg * def.multiHit.interval;
          const local = { ...def, startup: Math.max(1, Math.round(def.multiHit.interval * 0.6)), active: 2, recovery: def.recovery };
          if (clips('Kick').own) return { clip: 'Kick', time: attackTime(local, t - segStart + local.startup, clips('Kick')), speed: 1 };
          return { clip: 'Idle_Loop', time: clips('Idle_Loop').duration * 0.5, speed: 1, ...kickPose(local, t - segStart + local.startup) };
        }
        const ARMED = ['Sword_Regular_A', 'Sword_Regular_B', 'Sword_Regular_C', 'Sword_Attack'];
        const c = unarmed ? (seg % 2 ? 'Punch_Cross' : 'Punch_Jab') : def.id.startsWith('taco') ? 'Sword_Heavy_Combo' : ARMED[seg % ARMED.length]!;
        const inSeg = t <= def.startup ? 0 : ((t - def.startup - 1) % def.multiHit.interval) / def.multiHit.interval;
        return { clip: c, time: clips(c).impact * (t <= def.startup ? prog(t, def.startup) : 0.4 + 0.6 * Math.sin(inSeg * Math.PI)), speed: 1 };
      }
      if (def.kind === 'kick' && clips('Kick').own) return { clip: 'Kick', time: attackTime(def, t, clips('Kick')), speed: 1 };
      const pick: AnimPick = { clip, time: attackTime(def, t, clips(clip)), speed: 1, ...walking };
      if (def.kind === 'kick' || def.id === 'voadora') {
        // Perna sobe no startup, fica esticada no active e volta no recovery.
        pick.time = clips(clip).duration * 0.5;
        delete pick.upper;
        delete pick.loco;
        Object.assign(pick, kickPose(def, t));
      }
      return pick;
    }
    case 'charging': {
      // Telegraph: o braço vai puxando para trás nos primeiros ticks e segura ali até soltar.
      const clip = def ? attackClip(def) : 'Sword_Attack';
      const k = prog(t, CHARGE_WINDUP);
      return { clip, time: clips(clip).impact * CHARGE_POSE * k * (2 - k), speed: 1, ...walking };
    }
    case 'block':
      return { ...at('Sword_Block', 0.45), ...walking };
    case 'blockstun':
      return { ...at('Sword_Block', 0.45), recoil: recoil(t, f.stateDuration) };
    case 'dodge':
      // A esquiva entra sem duração no estado: o tempo vem das constantes (senão o clipe pula pro fim).
      // Passo: desliza em pé (o Crouch_Idle_Loop parecia agachar).
      return f.dodgeKind === 'step' ? { clip: 'Idle_Loop', speed: 1 } : at('Roll', prog(t, DODGE[f.dodgeKind].duration));
    case 'traverse': {
      const k = prog(t, f.stateDuration);
      if (f.traverse === 'subir') return at('ClimbUp_1m', k);
      if (f.traverse === 'capo') return k < 0.3 ? at('Slide_Start', k / 0.3) : k < 0.7 ? { clip: 'Slide_Loop', speed: 1 } : at('Slide_Exit', (k - 0.7) / 0.3);
      return k < 0.5 ? at('NinjaJump_Start', k * 2) : at('NinjaJump_Land', (k - 0.5) * 2);
    }
    case 'hitstun': {
      const heavy = f.stateDuration >= HEAVY_HITSTUN;
      const own = heavy ? 'Hit_Head' : ctx.side ? 'Hit_Side' : BODY_HITS[(ctx.hits ?? 0) % BODY_HITS.length]!;
      if (clips(own).own) return { clip: own, time: Math.min(clips(own).duration, t * TICK_S * HIT_SPEED), speed: 1 };
      // Golpe forte (atordoa mais) joga a cabeça; o leve acerta o peito.
      return at(heavy ? 'Hit_Head' : 'Hit_Chest', prog(t, f.stateDuration));
    }
    case 'staggered':
    case 'guardbreak':
      return at('Idle_Shield_Break', prog(t, f.stateDuration));
    case 'knockdown': {
      // Cai rápido (o clipe aterrissa em ~0,4 s), fica no chão e começa a levantar ainda no knockdown:
      // o getup sozinho (getUpTicks) é curto demais para o LayToIdle, que ficava 4x acelerado.
      const rise = f.stateDuration - KD_RISE;
      if (t < rise) return at('Hit_Knockback', prog(t, Math.min(28, rise)));
      return layToIdle(t - rise);
    }
    case 'ko':
    case 'dead':
      return at('Death01', f.state === 'ko' ? prog(t, 40) : 1);
    case 'getup':
      return layToIdle(KD_RISE + t);
    case 'shout':
      return { clip: 'Spell_Simple_Shoot', speed: 1, ...walking };
    case 'healing':
    case 'reloading': // as duas mãos juntas na frente do peito, como trocando o pente
      // Enfaixa o braço no tempo exato da canalização (andando, só o tronco).
      if (clips('Heal').own) return { ...at('Heal', prog(t, f.stateDuration)), ...walking };
      return { clip: 'Consume', speed: 1, ...walking };
    default:
      break;
  }
  // No ar em relação ao chão debaixo do pé: em cima do carro é chão.
  // No ar: em pé com o joelho para cima (os clipes de pulo agacham ou abrem os braços).
  if (f.airborne && clips('Jump').own) return { ...at('Jump', (JUMP_V - (ctx.vy ?? 0)) / (2 * JUMP_V)), tuck: 0.45 };
  if (f.airborne) return { clip: 'Idle_Loop', speed: 1, tuck: 1 };
  // Mirando parado: braço estendido (quadro do disparo). Andando mirando, as pernas seguem a locomoção.
  // Mirando: braço estendido (quadro do disparo); andando, as pernas seguem a locomoção.
  if (f.aiming) return { clip: 'Pistol_Shoot', time: clips('Pistol_Shoot').impact, speed: 1, ...walking };
  // Locomoção: andar/trotar/correr misturados, com a cadência acompanhando a velocidade (o pé não patina).
  const loco = { speed, running: !!f.running };
  if (speed < 0.3) return { clip: 'Idle_Loop', speed: 1, loco };
  if (f.running) return { clip: 'Sprint_Loop', speed: Math.max(0.6, speed / 6.5), loco };
  if (speed > 2.6) return { clip: 'Jog_Fwd_Loop', speed: Math.max(0.6, speed / 3.6), loco };
  return { clip: 'Walk_Loop', speed: Math.max(0.5, speed / 1.5), loco };
}
