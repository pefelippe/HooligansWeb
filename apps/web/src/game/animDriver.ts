import * as THREE from 'three';
import { type AnimPick, LOCO_CLIPS, locoMix, type Motion } from './fighterAnim';

/**
 * Mistura de animação dos dois bonecos (glTF e VRM). Cada clipe toca em duas metades (tronco e
 * pernas), com o peso de cada metade somando 1: assim o soco fica no tronco enquanto as pernas
 * andam, e andar/trotar/correr misturam pela velocidade com o passo sincronizado.
 * O mixer do three tira a média ponderada por osso; peso total < 1 puxaria a pose T.
 */

/** Do spine_01 para cima: tronco, braços e cabeça. O resto (pelve, pernas) são as pernas. */
const UPPER = /^(spine_0[1-3]|neck|Head|clavicle|upperarm|lowerarm|hand|thumb|index|middle|ring|pinky)/;
export const isUpperTrack = (trackName: string): boolean => UPPER.test(trackName.split('.')[0] ?? '');

type Part = 'up' | 'low';
const PARTS: Part[] = ['up', 'low'];

interface Slot {
  action: THREE.AnimationAction;
  w: number;
  target: number;
}

/** Metades e alinhamento do passo, uma vez por conjunto de clipes (todos os bonecos do mesmo modelo dividem). */
const shared = new WeakMap<Map<string, THREE.AnimationClip>, { halves: Map<string, Record<Part, THREE.AnimationClip>>; offsets: Map<string, number> }>();
const EPS = 1e-3;

const _q = new THREE.Quaternion();
const _r = new THREE.Quaternion();
const _p = new THREE.Quaternion();
const _a = new THREE.Vector3();

export class AnimDriver {
  private readonly halves: Map<string, Record<Part, THREE.AnimationClip>>;
  private readonly slots = new Map<string, Slot>();
  /** Clipe que cada metade toca agora (chave com `#` = cópia para recomeçar o mesmo clipe com fade). */
  private readonly cur: Record<Part, string | null> = { up: null, low: null };
  private readonly lastTime: Record<Part, number> = { up: 0, low: 0 };
  /** Fase do passo (0..1) comum a andar/trotar/correr; offsets alinham o pé esquerdo de cada clipe. */
  private phase = 0;
  private readonly offsets: Map<string, number>;
  private readonly overridden: [THREE.Object3D, THREE.Quaternion][] = [];
  private first = true;

  constructor(
    private readonly mixer: THREE.AnimationMixer,
    private readonly clips: Map<string, THREE.AnimationClip>,
    private readonly object: THREE.Object3D,
    private readonly bone: (name: string) => THREE.Object3D | undefined,
    private readonly stride?: (clip: string) => number | undefined,
  ) {
    let cache = shared.get(clips);
    if (!cache) {
      const walk = clips.get('Walk_Loop');
      const offsets = new Map<string, number>();
      for (const name of LOCO_CLIPS) {
        const c = clips.get(name);
        offsets.set(name, walk && c ? stepOffset(walk, c) : 0);
      }
      cache = { halves: new Map(), offsets };
      shared.set(clips, cache);
    }
    this.halves = cache.halves;
    this.offsets = cache.offsets;
  }

  private half(name: string, part: Part): THREE.AnimationClip | null {
    const base = name.replace(/#$/, '');
    let h = this.halves.get(name);
    if (!h) {
      const clip = this.clips.get(base);
      if (!clip) return null;
      const split = (up: boolean) => new THREE.AnimationClip(`${name}:${up ? 'up' : 'low'}`, clip.duration, clip.tracks.filter((t) => isUpperTrack(t.name) === up));
      h = { up: split(true), low: split(false) };
      this.halves.set(name, h);
    }
    return h[part];
  }

  private slot(name: string, part: Part): Slot | null {
    const key = `${name}:${part}`;
    let s = this.slots.get(key);
    if (!s) {
      const clip = this.half(name, part);
      if (!clip) return null;
      const action = this.mixer.clipAction(clip);
      s = { action, w: 0, target: 0 };
      this.slots.set(key, s);
    }
    if (!s.action.isScheduled()) s.action.play();
    return s;
  }

  /** O clipe recomeçou (segundo golpe igual): troca para a cópia e faz o fade entre as duas. */
  private keyFor(part: Part, clip: string, time: number | undefined): string {
    const cur = this.cur[part];
    const same = cur !== null && cur.replace(/#$/, '') === clip;
    if (!same) return clip;
    if (time !== undefined && time < this.lastTime[part] - 0.05) return cur.endsWith('#') ? clip : `${clip}#`;
    return cur;
  }

  apply(pick: AnimPick, dt: number, motion?: Motion): void {
    // De trás para frente: o mesmo osso pode ter vários ajustes; o primeiro guardado é o do clipe.
    for (let i = this.overridden.length - 1; i >= 0; i--) this.overridden[i]![0].quaternion.copy(this.overridden[i]![1]);
    this.overridden.length = 0;
    for (const s of this.slots.values()) s.target = 0;

    const loco = pick.loco ? locoMix(pick.loco.speed, pick.loco.running, this.stride) : null;
    if (loco) this.phase = (((this.phase + loco.rate * dt * (motion?.reverse ? -1 : 1)) % 1) + 1) % 1;
    const fade = pick.time === undefined ? 0.18 : 0.07;

    for (const part of PARTS) {
      // Pernas na locomoção quando há `loco`; o tronco também, salvo golpe/mira por cima (`upper`).
      const onLoco = loco && (part === 'low' || !pick.upper);
      if (onLoco) {
        this.cur[part] = null;
        for (const name of LOCO_CLIPS) {
          const w = loco.w[name] ?? 0;
          if (w <= 0) continue;
          const s = this.slot(name, part);
          if (!s) continue;
          s.target = w;
          const dur = s.action.getClip().duration;
          s.action.timeScale = 0;
          s.action.time = name === 'Idle_Loop' ? (s.action.time + dt) % dur : ((this.phase + (this.offsets.get(name) ?? 0)) % 1) * dur;
        }
        continue;
      }
      const key = this.keyFor(part, pick.clip, pick.time);
      const s = this.slot(key, part);
      if (!s) continue;
      if (this.cur[part] !== key) s.action.time = 0;
      this.cur[part] = key;
      s.target = 1;
      if (pick.time === undefined) {
        s.action.timeScale = pick.speed;
      } else {
        s.action.timeScale = 0;
        s.action.time = Math.min(pick.time, s.action.getClip().duration - 1e-3);
        this.lastTime[part] = pick.time;
      }
    }

    // Pesos andam até o alvo no tempo do fade; cada metade é normalizada para somar 1.
    // Boneco recém-criado entra direto no clipe (com fade ele sairia da pose T).
    const step = this.first ? 1 : dt / fade;
    this.first = false;
    const sum: Record<Part, number> = { up: 0, low: 0 };
    for (const [key, s] of this.slots) {
      s.w = s.target > s.w ? Math.min(s.target, s.w + step) : Math.max(s.target, s.w - step);
      sum[key.endsWith(':up') ? 'up' : 'low'] += s.w;
    }
    for (const [key, s] of this.slots) {
      const total = sum[key.endsWith(':up') ? 'up' : 'low'];
      const w = total > 0 ? s.w / total : 0;
      // Parado de vez sai da lista ativa do mixer (80 lutadores: só os clipes em uso custam).
      if (s.w === 0 && s.target === 0) {
        if (s.action.isScheduled()) s.action.stop();
        continue;
      }
      s.action.setEffectiveWeight(w);
    }
    this.mixer.update(dt);
    if (pick.kick) this.kick(pick.kick, pick.knee ?? 0);
    if (motion) this.procedural(motion);
  }

  /**
   * Chute (não há clipe): coxa direita sobe (`lift`), o joelho dobra no recolher e estica no golpe
   * (`knee`), o tronco vai para trás para equilibrar e a perna de apoio flexiona um pouco.
   * Eixo X do modelo: negativo leva a coxa para a frente; positivo dobra a canela.
   */
  private kick(lift: number, knee: number): void {
    this.object.updateMatrixWorld(true);
    this.object.getWorldQuaternion(_r);
    const x = _a.set(1, 0, 0).applyQuaternion(_r).clone();
    const rot = (name: string, ang: number) => {
      const b = this.bone(name);
      if (b && Math.abs(ang) > EPS) this.rotateWorld(b, _q.setFromAxisAngle(x, ang));
    };
    rot('spine_01', -0.28 * lift);
    rot('thigh_r', -1.6 * lift);
    rot('calf_r', 1.9 * knee);
    rot('foot_r', 0.5 * lift);
    rot('thigh_l', -0.18 * lift);
    rot('calf_l', 0.3 * lift);
  }

  /** Ajustes por cima do clipe: pernas para o lado do passo, inclinação, cabeça e tranco do golpe. */
  private procedural(m: Motion): void {
    if (Math.abs(m.legYaw ?? 0) <= EPS && Math.abs(m.lean ?? 0) <= EPS && Math.abs(m.pitch ?? 0) <= EPS && Math.abs(m.look ?? 0) <= EPS && Math.abs(m.aim ?? 0) <= EPS && !m.flinch) return;
    const pelvis = this.bone('pelvis');
    const spine = this.bone('spine_01');
    this.object.updateMatrixWorld(true);
    this.object.getWorldQuaternion(_r);
    if (Math.abs(m.legYaw ?? 0) > EPS && pelvis && spine) {
      const legYaw = m.legYaw!;
      _a.set(0, 1, 0);
      this.rotateWorld(pelvis, _q.setFromAxisAngle(_a, legYaw));
      this.rotateWorld(spine, _q.setFromAxisAngle(_a, -legYaw));
    }
    if (spine) {
      // Eixos do modelo: frente +Z (positivo joga o topo para a direita do boneco), lado +X (positivo inclina para a frente).
      if (Math.abs(m.lean ?? 0) > EPS) this.rotateWorld(spine, _q.setFromAxisAngle(_a.set(0, 0, 1).applyQuaternion(_r), m.lean!));
      if (Math.abs(m.pitch ?? 0) > EPS) this.rotateWorld(spine, _q.setFromAxisAngle(_a.set(1, 0, 0).applyQuaternion(_r), m.pitch!));
      if (m.flinch) {
        this.rotateWorld(spine, _q.setFromAxisAngle(_a.set(1, 0, 0).applyQuaternion(_r), m.flinch.z));
        this.rotateWorld(spine, _q.setFromAxisAngle(_a.set(0, 0, 1).applyQuaternion(_r), -m.flinch.x));
      }
    }
    // Os dois ombros giram em volta da mesma linha: as mãos continuam juntas na arma.
    if (Math.abs(m.aim ?? 0) > EPS)
      for (const n of ['upperarm_l', 'upperarm_r']) {
        const arm = this.bone(n);
        if (arm) this.rotateWorld(arm, _q.setFromAxisAngle(_a.set(1, 0, 0).applyQuaternion(_r), m.aim!));
      }
    if (Math.abs(m.look ?? 0) > EPS) {
      const look = m.look!;
      const neck = this.bone('neck_01');
      const head = this.bone('Head');
      _a.set(0, 1, 0);
      if (neck) this.rotateWorld(neck, _q.setFromAxisAngle(_a, look * 0.4));
      if (head) this.rotateWorld(head, _q.setFromAxisAngle(_a, look * 0.6));
    }
  }

  /** Rotação de mundo `q` no osso: L' = P⁻¹·q·P·L (desfeita no próximo quadro, antes do mixer). */
  private rotateWorld(bone: THREE.Object3D, q: THREE.Quaternion): void {
    if (!bone.parent) return;
    this.overridden.push([bone, bone.quaternion.clone()]);
    bone.parent.getWorldQuaternion(_p);
    const inv = _p.clone().invert();
    // Sem atualizar a subárvore: o próximo ajuste lê o mundo do pai (getWorldQuaternion atualiza os ancestrais).
    bone.quaternion.premultiply(inv.multiply(q).multiply(_p));
  }
}

/**
 * Fração do ciclo a somar no clipe `c` para o pé esquerdo bater com o do `walk`: correlação
 * circular da coxa esquerda nos dois clipes (sem depender do eixo do osso).
 */
export function stepOffset(walk: THREE.AnimationClip, c: THREE.AnimationClip): number {
  const thigh = (clip: THREE.AnimationClip) => clip.tracks.find((t) => t.name === 'thigh_l.quaternion');
  const a = thigh(walk);
  const b = thigh(c);
  if (!a || !b || a === b) return 0;
  const N = 32;
  const sample = (t: THREE.KeyframeTrack, d: number) => {
    const it = new THREE.QuaternionLinearInterpolant(t.times, t.values, 4, new Float32Array(4));
    return Array.from({ length: N }, (_, i) => new THREE.Quaternion().fromArray(Array.from(it.evaluate((i / N) * d))));
  };
  const sa = sample(a, walk.duration);
  const sb = sample(b, c.duration);
  let best = 0;
  let bestScore = -Infinity;
  for (let s = 0; s < N; s++) {
    let score = 0;
    for (let i = 0; i < N; i++) score += Math.abs(sa[i]!.dot(sb[(i + s) % N]!));
    if (score > bestScore) {
      bestScore = score;
      best = s;
    }
  }
  return best / N;
}
