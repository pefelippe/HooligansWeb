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
}

export interface AnimPick {
  clip: string;
  /** Tempo fixo no clipe (s). Ausente: toca em loop no relógio, com `speed`. */
  time?: number;
  speed: number;
  /** Perna por cima do clipe: chute e voadora não têm clipe próprio. */
  kick?: number;
  /** Pulo: joelho direito para cima, esquerdo dobrado e antebraços levemente flexionados (0..1). */
  tuck?: number;
  /** Tronco jogado para trás (o bloqueio segurou um golpe), 0..1. */
  recoil?: number;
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

export function pickAnim(f: Snap, def: MoveDef | undefined, speed: number, clips: (name: string) => ClipInfo): AnimPick {
  const t = f.stateTick;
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
        // Socos alternados: jab/direto a cada segmento do multi-hit.
        const seg = Math.max(0, Math.floor((t - def.startup - 1) / def.multiHit.interval));
        const c = seg % 2 ? 'Punch_Cross' : 'Punch_Jab';
        const inSeg = t <= def.startup ? 0 : ((t - def.startup - 1) % def.multiHit.interval) / def.multiHit.interval;
        return { clip: c, time: clips(c).impact * (t <= def.startup ? prog(t, def.startup) : 0.4 + 0.6 * Math.sin(inSeg * Math.PI)), speed: 1 };
      }
      const pick: AnimPick = { clip, time: attackTime(def, t, clips(clip)), speed: 1 };
      if (def.kind === 'kick' || def.id === 'voadora') {
        // Perna sobe no startup, fica esticada no active e volta no recovery.
        pick.time = clips(clip).duration * 0.5;
        pick.kick = t <= def.startup ? prog(t, def.startup) : t <= def.startup + def.active ? 1 : 1 - prog(t - def.startup - def.active, def.recovery);
      }
      return pick;
    }
    case 'charging': {
      // Telegraph: o braço vai puxando para trás nos primeiros ticks e segura ali até soltar.
      const clip = def ? attackClip(def) : 'Sword_Attack';
      const k = prog(t, CHARGE_WINDUP);
      return { clip, time: clips(clip).impact * CHARGE_POSE * k * (2 - k), speed: 1 };
    }
    case 'block':
      return at('Sword_Block', 0.45);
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
    case 'hitstun':
      // Golpe forte (atordoa mais) joga a cabeça; o leve acerta o peito.
      return at(f.stateDuration >= HEAVY_HITSTUN ? 'Hit_Head' : 'Hit_Chest', prog(t, f.stateDuration));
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
    case 'downed':
      return at('Death01', f.state === 'ko' ? prog(t, 40) : 1);
    case 'getup':
      return layToIdle(KD_RISE + t);
    case 'shout':
      return { clip: 'Spell_Simple_Shoot', speed: 1 };
    case 'healing':
      return { clip: 'Consume', speed: 1 };
    case 'reviving':
      return { clip: 'Fixing_Kneeling', speed: 1 };
    default:
      break;
  }
  // No ar em relação ao chão debaixo do pé: em cima do carro é chão.
  // No ar: em pé com o joelho para cima (os clipes de pulo agacham ou abrem os braços).
  if (f.airborne) return { clip: 'Idle_Loop', speed: 1, tuck: 1 };
  // Mirando parado: braço estendido (quadro do disparo). Andando mirando, as pernas seguem a locomoção.
  if (f.aiming && speed < 0.3) return { clip: 'Pistol_Shoot', time: clips('Pistol_Shoot').impact, speed: 1 };
  // Locomoção: velocidade do clipe acompanha a do boneco para o pé não patinar.
  if (speed < 0.3) return { clip: 'Idle_Loop', speed: 1 };
  if (f.running) return { clip: 'Sprint_Loop', speed: Math.max(0.6, speed / 6.5) };
  if (speed > 2.6) return { clip: 'Jog_Fwd_Loop', speed: Math.max(0.6, speed / 3.6) };
  return { clip: 'Walk_Loop', speed: Math.max(0.5, speed / 1.5) };
}
