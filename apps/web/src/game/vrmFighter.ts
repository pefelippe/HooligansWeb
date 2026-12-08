import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import {
  VRMAimConstraint,
  VRMLoaderPlugin,
  VRMNodeConstraintManager,
  VRMRollConstraint,
  VRMRotationConstraint,
  VRMSpringBoneCollider,
  VRMSpringBoneJoint,
  VRMSpringBoneManager,
  VRMUtils,
  type VRM,
  type VRMHumanBoneName,
  type VRMSpringBoneJointSettings,
} from '@pixiv/three-vrm';
import type { AnimPick, ClipInfo } from './fighterAnim';
import { loadFighterModel } from './fighterModel';

// Lutador anime (VRoid/VRM): o arquivo do artista em public/models/fighter.vrm. Sem ele o jogo usa o
// boneco glTF (fighterModel). Os clipes são os do fighter.glb, redirecionados para o esqueleto VRM
// na carga; os ossos do VRM ganham os nomes do mannequin, então o resto do jogo não muda.

/** Osso do mannequin (fighter.glb) → osso humanoide do VRM, pais antes dos filhos. */
const BONES: [string, VRMHumanBoneName][] = [
  ['pelvis', 'hips'],
  ['spine_01', 'spine'],
  ['spine_02', 'chest'],
  ['spine_03', 'upperChest'],
  ['neck_01', 'neck'],
  ['Head', 'head'],
  ...(['l', 'r'] as const).flatMap((s): [string, VRMHumanBoneName][] => {
    const side = s === 'l' ? 'left' : 'right';
    return [
      [`clavicle_${s}`, `${side}Shoulder`],
      [`upperarm_${s}`, `${side}UpperArm`],
      [`lowerarm_${s}`, `${side}LowerArm`],
      [`hand_${s}`, `${side}Hand`],
      [`thigh_${s}`, `${side}UpperLeg`],
      [`calf_${s}`, `${side}LowerLeg`],
      [`foot_${s}`, `${side}Foot`],
      [`ball_${s}`, `${side}Toes`],
    ] as [string, VRMHumanBoneName][];
  }),
];
/** Próximo osso da cadeia (dá a direção do osso na pose de repouso). */
const CHILD: Record<string, string> = {
  pelvis: 'spine_01', spine_01: 'spine_02', spine_02: 'spine_03', spine_03: 'neck_01', neck_01: 'Head',
  clavicle_l: 'upperarm_l', upperarm_l: 'lowerarm_l', lowerarm_l: 'hand_l', thigh_l: 'calf_l', calf_l: 'foot_l', foot_l: 'ball_l',
  clavicle_r: 'upperarm_r', upperarm_r: 'lowerarm_r', lowerarm_r: 'hand_r', thigh_r: 'calf_r', calf_r: 'foot_r', foot_r: 'ball_r',
};
/** Ossos opcionais no VRM: quem não tem usa o vizinho. */
const ALIAS: Record<string, string> = { spine_03: 'spine_02', clavicle_l: 'upperarm_l', clavicle_r: 'upperarm_r', ball_l: 'foot_l', ball_r: 'foot_r' };
const MOODS = ['angry', 'sad', 'surprised', 'happy', 'relaxed', 'blink'] as const;
export type Mood = Exclude<(typeof MOODS)[number], 'blink'> | 'neutral';
const SAMPLE_FPS = 30;

interface VrmAsset {
  scene: THREE.Object3D;
  /** Escala que põe a cabeça do VRM na altura da do mannequin. */
  scale: number;
  clips: Map<string, THREE.AnimationClip>;
  info: Map<string, ClipInfo>;
  /** Rotação local, no osso VRM, que reproduz os eixos do osso do mannequin (armas e enfeites montados). */
  frames: Map<string, { q: THREE.Quaternion; s: number }>;
  /** Malhas na ordem do traverse; os clones têm a mesma ordem. */
  expressions: Map<string, [mesh: number, index: number, weight: number][]>;
  springs: { bone: string; child: string | null; settings: VRMSpringBoneJointSettings; groups: number[] }[];
  colliders: { parent: string; matrix: THREE.Matrix4; collider: VRMSpringBoneCollider; group: number }[];
  /** Ossos de torção/mira do VRoid (mangas e ombros seguem o braço por eles). */
  constraints: { make: (dst: THREE.Object3D, src: THREE.Object3D) => VRMAimConstraint | VRMRollConstraint | VRMRotationConstraint; dst: string; src: string; weight: number }[];
}

let asset: VrmAsset | null = null;
let loading: Promise<VrmAsset | null> | null = null;

/** VRM pronto, ou null (sem arquivo, carregando ou falhou: o jogo usa o boneco glTF). */
export const vrmAsset = (): VrmAsset | null => asset;

export function loadVrmModel(): Promise<VrmAsset | null> {
  loading ??= (async () => {
    try {
      const base = await loadFighterModel();
      if (!base) return null;
      const loader = new GLTFLoader().register((p) => new VRMLoaderPlugin(p));
      const gltf = await loader.loadAsync(`${import.meta.env.BASE_URL}models/fighter.vrm`);
      const vrm = gltf.userData.vrm as VRM | undefined;
      if (!vrm) return null;
      asset = prepare(vrm, base.scene, base.clips, base.info);
      return asset;
    } catch {
      return null; // sem fighter.vrm (o servidor devolve o index.html): fica o boneco glTF
    }
  })();
  return loading;
}

function worldQ(o: THREE.Object3D): THREE.Quaternion {
  return o.getWorldQuaternion(new THREE.Quaternion());
}
function worldP(o: THREE.Object3D): THREE.Vector3 {
  return o.getWorldPosition(new THREE.Vector3());
}

function prepare(vrm: VRM, srcScene: THREE.Object3D, srcClips: Map<string, THREE.AnimationClip>, info: Map<string, ClipInfo>): VrmAsset {
  VRMUtils.rotateVRM0(vrm); // VRM 0.x olha para -Z
  const scene = vrm.scene;
  // O rig normalizado e o lookAt são do VRM original; os clones usam os ossos crus.
  vrm.humanoid.normalizedHumanBonesRoot.removeFromParent();
  // Ossos crus ganham os nomes do mannequin (clipes, montagens e ajustes do jogo usam esses nomes).
  for (const [ue, h] of BONES) {
    const n = vrm.humanoid.getRawBoneNode(h);
    if (n) n.name = ue;
  }
  // Molas e colisores: guardados por nome e recriados em cada clone.
  const sbm = vrm.springBoneManager;
  const groups = sbm?.colliderGroups ?? [];
  const colliders: VrmAsset['colliders'] = [];
  for (const c of sbm?.colliders ?? []) {
    if (!c.parent) continue;
    colliders.push({ parent: c.parent.name, matrix: c.matrix.clone(), collider: c, group: groups.findIndex((g) => g.colliders.includes(c)) });
    c.removeFromParent();
  }
  const springs: VrmAsset['springs'] = [...(sbm?.joints ?? [])].map((j) => ({
    bone: j.bone.name,
    child: j.child?.name ?? null,
    settings: { ...j.settings, gravityDir: j.settings.gravityDir.clone() },
    groups: j.colliderGroups.map((g) => groups.indexOf(g)).filter((i) => i >= 0),
  }));
  const constraints: VrmAsset['constraints'] = [...(vrm.nodeConstraintManager?.constraints ?? [])].flatMap((c): VrmAsset['constraints'] => {
    const base = { dst: c.destination.name, src: c.source.name, weight: c.weight };
    if (c instanceof VRMAimConstraint) {
      const axis = c.aimAxis;
      return [{ ...base, make: (d, s) => Object.assign(new VRMAimConstraint(d, s), { aimAxis: axis }) }];
    }
    if (c instanceof VRMRollConstraint) {
      const axis = c.rollAxis;
      return [{ ...base, make: (d, s) => Object.assign(new VRMRollConstraint(d, s), { rollAxis: axis }) }];
    }
    if (c instanceof VRMRotationConstraint) return [{ ...base, make: (d, s) => new VRMRotationConstraint(d, s) }];
    return [];
  });
  const meshes: THREE.Mesh[] = [];
  scene.traverse((o) => {
    if (o instanceof THREE.Mesh) meshes.push(o);
  });
  const expressions: VrmAsset['expressions'] = new Map();
  for (const name of MOODS) {
    const e = vrm.expressionManager?.getExpression(name);
    if (!e) continue;
    const binds = e.binds.flatMap((b) => {
      if (!('primitives' in b && 'index' in b)) return [];
      const mb = b as unknown as { primitives: THREE.Mesh[]; index: number; weight: number };
      return mb.primitives.map((p) => [meshes.indexOf(p), mb.index, mb.weight] as [number, number, number]).filter(([i]) => i >= 0);
    });
    if (binds.length) expressions.set(name, binds);
  }

  // Redirecionamento: rotação de mundo do osso VRM = D·A·repouso, com D o quanto o osso do mannequin
  // girou desde o repouso dele e A alinhando a direção do osso VRM à do mannequin (pose T × pose A).
  const src = cloneSkinned(srcScene);
  const tgt = cloneSkinned(scene);
  src.updateMatrixWorld(true);
  tgt.updateMatrixWorld(true);
  const headY = (o: THREE.Object3D) => (o.getObjectByName('Head') ? worldP(o.getObjectByName('Head')!).y : 1);
  const scale = headY(src) / headY(tgt);
  tgt.scale.setScalar(scale);
  tgt.updateMatrixWorld(true);
  const pairs = BONES.flatMap(([ue]) => {
    const s = src.getObjectByName(ue);
    const t = tgt.getObjectByName(ue);
    return s && t ? [{ ue, s, t }] : [];
  });
  const has = new Set(pairs.map((p) => p.ue));
  const align = new Map<string, THREE.Quaternion>();
  const frames: VrmAsset['frames'] = new Map();
  const rest = pairs.map(({ ue, s, t }) => {
    let child = CHILD[ue];
    while (child && !has.has(child)) child = CHILD[child];
    const parentUe = BONES.find(([u]) => CHILD[u] === ue)?.[0];
    let a = new THREE.Quaternion();
    if (child) {
      const ds = worldP(src.getObjectByName(child)!).sub(worldP(s)).normalize();
      const dt = worldP(tgt.getObjectByName(child)!).sub(worldP(t)).normalize();
      a.setFromUnitVectors(dt, ds);
    } else if (parentUe && align.has(parentUe)) a = align.get(parentUe)!.clone(); // ponta (mão, cabeça, dedão)
    align.set(ue, a);
    const sw = worldQ(s);
    const tw = worldQ(t);
    const sScale = s.getWorldScale(new THREE.Vector3()).x;
    const tScale = t.getWorldScale(new THREE.Vector3()).x;
    // Eixos do osso do mannequin vistos do osso VRM animado: (A·Tw)⁻¹·Sw.
    frames.set(ue, { q: a.clone().multiply(tw).invert().multiply(sw), s: sScale / tScale });
    return { ue, s, t, sRestInv: sw.clone().invert(), aT: a.clone().multiply(tw) };
  });
  const hips = pairs.find((p) => p.ue === 'pelvis');
  const hipsSrcRest = hips ? worldP(hips.s) : new THREE.Vector3();
  const hipsTgtRest = hips ? worldP(hips.t) : new THREE.Vector3();
  const tgtLocalRest = new Map(pairs.map((p) => [p.t, p.t.quaternion.clone()]));
  const tgtHipsPos = hips?.t.position.clone();

  const mixer = new THREE.AnimationMixer(src);
  const clips = new Map<string, THREE.AnimationClip>();
  const q = new THREE.Quaternion();
  const pq = new THREE.Quaternion();
  for (const [name, clip] of srcClips) {
    const n = Math.max(2, Math.ceil(clip.duration * SAMPLE_FPS) + 1);
    const times = new Float32Array(n);
    const rot = rest.map(() => new Float32Array(n * 4));
    const pos = new Float32Array(n * 3);
    const action = mixer.clipAction(clip).play();
    for (let i = 0; i < n; i++) {
      const t = Math.min(clip.duration, (i / (n - 1)) * clip.duration);
      times[i] = t;
      action.time = t;
      mixer.update(0);
      src.updateMatrixWorld(true);
      rest.forEach((r, k) => {
        // W = Ws(t)·Ws_rest⁻¹·A·Tw_rest; local = pai(t)⁻¹·W
        q.copy(worldQ(r.s)).multiply(r.sRestInv).multiply(r.aT);
        r.t.parent!.getWorldQuaternion(pq);
        r.t.quaternion.copy(pq.invert().multiply(q));
        r.t.updateMatrixWorld(false);
        const out = rot[k]!;
        // Mesmo hemisfério do quadro anterior: a interpolação não dá a volta comprida.
        if (i > 0 && out[i * 4 - 4]! * r.t.quaternion.x + out[i * 4 - 3]! * r.t.quaternion.y + out[i * 4 - 2]! * r.t.quaternion.z + out[i * 4 - 1]! * r.t.quaternion.w < 0) r.t.quaternion.set(-r.t.quaternion.x, -r.t.quaternion.y, -r.t.quaternion.z, -r.t.quaternion.w);
        r.t.quaternion.toArray(out, i * 4);
      });
      if (hips) {
        const p = worldP(hips.s).sub(hipsSrcRest).add(hipsTgtRest);
        hips.t.parent!.worldToLocal(p).toArray(pos, i * 3);
      }
    }
    action.stop();
    mixer.uncacheClip(clip);
    const tracks: THREE.KeyframeTrack[] = rest.map((r, k) => new THREE.QuaternionKeyframeTrack(`${r.ue}.quaternion`, times, rot[k]!));
    if (hips) tracks.push(new THREE.VectorKeyframeTrack('pelvis.position', times, pos));
    clips.set(name, new THREE.AnimationClip(name, clip.duration, tracks));
    for (const [b, lq] of tgtLocalRest) b.quaternion.copy(lq);
    if (hips && tgtHipsPos) hips.t.position.copy(tgtHipsPos);
  }
  return { scene, scale, clips, info, frames, expressions, springs, colliders, constraints };
}

const _p = new THREE.Quaternion();
const _r = new THREE.Quaternion();
const _x = new THREE.Vector3();
/** Malhas e materiais que levam a cor do time (camisa do VRoid). */
const TEAM_MAT = /tops|shirt|jersey|team/i;

export class VrmFighter {
  readonly object = new THREE.Group();
  readonly brows = null;
  private readonly model: THREE.Object3D;
  private readonly mixer: THREE.AnimationMixer;
  private readonly asset: VrmAsset;
  private current: THREE.AnimationAction | null = null;
  private readonly frames = new Map<string, THREE.Object3D>();
  private readonly raw = new Map<string, THREE.Object3D>();
  private readonly tuckBones: [THREE.Object3D, number][];
  private readonly overridden: [THREE.Object3D, THREE.Quaternion][] = [];
  private readonly springs = new VRMSpringBoneManager();
  private readonly constraints = new VRMNodeConstraintManager();
  private readonly meshes: THREE.Mesh[] = [];
  private readonly mats: THREE.Material[] = [];
  private readonly outlines: (THREE.Material & { outlineColorFactor: THREE.Color })[] = [];
  private mood: Mood = 'neutral';
  private readonly weights = new Map<string, number>();
  private blinkT = 2 + Math.random() * 3;
  /** Molas partem da pose T: no primeiro quadro animado elas recomeçam da pose do clipe. */
  private settled = false;

  constructor(a: VrmAsset, team: THREE.Color) {
    this.asset = a;
    this.model = cloneSkinned(a.scene);
    this.model.scale.setScalar(a.scale);
    this.object.add(this.model);
    const byName = new Map<string, THREE.Object3D>();
    this.model.traverse((o) => {
      byName.set(o.name, o);
      if (!(o instanceof THREE.Mesh)) return;
      this.meshes.push(o);
      o.castShadow = true;
      o.frustumCulled = false; // shortcut: sem esfera folgada como no glTF; trocar se muitos lutadores pesarem
      const tint = (m: THREE.Material): THREE.Material => {
        if (/outline/i.test(m.name) && 'outlineColorFactor' in m) {
          // Contorno do MToon é deste lutador: aliado/inimigo, armadura e contra-golpe (ver setOutline).
          const c = m.clone() as THREE.Material & { outlineColorFactor: THREE.Color };
          this.mats.push(c);
          this.outlines.push(c);
          return c;
        }
        if (!TEAM_MAT.test(m.name)) return m;
        const c = m.clone();
        const mt = c as THREE.Material & { color?: THREE.Color; shadeColorFactor?: THREE.Color; shadeMultiplyTexture?: THREE.Texture | null };
        mt.color?.copy(team);
        // Sombra do MToon tem cor própria (cinza da camisa original): segue o time, mais escura.
        mt.shadeColorFactor?.copy(team).multiplyScalar(0.55);
        if (mt.shadeMultiplyTexture !== undefined) mt.shadeMultiplyTexture = null;
        this.mats.push(c);
        return c;
      };
      o.material = Array.isArray(o.material) ? o.material.map(tint) : tint(o.material);
    });
    for (const [ue] of BONES) {
      const b = byName.get(ue);
      const f = a.frames.get(ue);
      if (!b || !f) continue;
      this.raw.set(ue, b);
      const g = new THREE.Group();
      g.name = `${ue}_frame`;
      g.quaternion.copy(f.q);
      g.scale.setScalar(f.s);
      b.add(g);
      this.frames.set(ue, g);
    }
    const colliders = a.colliders.flatMap((c) => {
      const parent = byName.get(c.parent);
      if (!parent) return [];
      const n = new VRMSpringBoneCollider(c.collider.shape);
      c.matrix.decompose(n.position, n.quaternion, n.scale);
      parent.add(n);
      return [{ n, group: c.group }];
    });
    const groups = new Map<number, VRMSpringBoneCollider[]>();
    for (const c of colliders) groups.set(c.group, [...(groups.get(c.group) ?? []), c.n]);
    for (const s of a.springs) {
      const bone = byName.get(s.bone);
      if (!bone) continue;
      const child = s.child ? (byName.get(s.child) ?? null) : null;
      const cg = s.groups.map((i) => ({ colliders: groups.get(i) ?? [] }));
      this.springs.addJoint(new VRMSpringBoneJoint(bone, child, { ...s.settings, gravityDir: s.settings.gravityDir.clone() }, cg));
    }
    for (const c of a.constraints) {
      const dst = byName.get(c.dst);
      const src = byName.get(c.src);
      if (!dst || !src) continue;
      const n = c.make(dst, src);
      n.weight = c.weight;
      this.constraints.addConstraint(n);
    }
    this.object.updateMatrixWorld(true);
    this.constraints.setInitState();
    this.springs.setInitState();
    this.mixer = new THREE.AnimationMixer(this.model);
    const tuck: [string, number][] = [['thigh_r', -1.5], ['calf_r', 1.7], ['thigh_l', -0.5], ['calf_l', 0.9], ['lowerarm_l', -0.7], ['lowerarm_r', -0.7]];
    this.tuckBones = tuck.flatMap(([n, ang]) => {
      const b = this.raw.get(n);
      return b ? [[b, ang] as [THREE.Object3D, number]] : [];
    });
  }

  /** Osso nos eixos do mannequin (montagens do jogo foram medidas neles). */
  bone(name: string): THREE.Object3D | undefined {
    return this.frames.get(name) ?? (ALIAS[name] ? this.frames.get(ALIAS[name]) : undefined);
  }

  mount(boneName: string, obj: THREE.Object3D, pos: THREE.Vector3, quat: THREE.Quaternion): void {
    const bone = this.bone(boneName);
    if (!bone) return;
    const saved = this.object.matrix.clone();
    this.object.matrix.identity();
    this.object.matrixAutoUpdate = false;
    this.object.updateMatrixWorld(true);
    const local = bone.matrixWorld.clone().invert().multiply(new THREE.Matrix4().compose(pos, quat, new THREE.Vector3(1, 1, 1)));
    local.decompose(obj.position, obj.quaternion, obj.scale);
    bone.add(obj);
    this.object.matrix.copy(saved);
    this.object.matrixAutoUpdate = true;
  }

  restPos(name: string): THREE.Vector3 {
    const out = new THREE.Vector3();
    const s = this.object.scale.clone();
    this.object.scale.set(1, 1, 1);
    this.object.position.set(0, 0, 0);
    this.object.quaternion.identity();
    this.object.updateMatrixWorld(true);
    this.bone(name)?.getWorldPosition(out);
    this.object.scale.copy(s);
    return out;
  }

  info(name: string): ClipInfo {
    return this.asset.info.get(name) ?? { duration: 1, impact: 0.4 };
  }

  setOutline(hex: number): void {
    for (const m of this.outlines) m.outlineColorFactor.setHex(hex);
  }

  setMood(m: Mood): void {
    this.mood = m;
  }

  apply(pick: AnimPick, dt: number): void {
    for (const [bone, q] of this.overridden) bone.quaternion.copy(q);
    this.overridden.length = 0;
    const clip = this.asset.clips.get(pick.clip);
    if (clip) {
      const action = this.mixer.clipAction(clip);
      if (action !== this.current) {
        const fade = pick.time === undefined ? 0.18 : 0.07;
        action.reset().setEffectiveWeight(1).play();
        if (this.current) {
          action.fadeIn(fade);
          this.current.fadeOut(fade);
        }
        this.current = action;
      }
      if (pick.time === undefined) action.timeScale = pick.speed;
      else {
        action.timeScale = 0;
        action.time = Math.min(pick.time, clip.duration - 1e-3);
      }
    }
    this.mixer.update(dt);
    if (pick.tuck || pick.kick) {
      this.object.updateMatrixWorld(true);
      this.object.getWorldQuaternion(_r);
      _x.set(1, 0, 0).applyQuaternion(_r);
    }
    if (pick.tuck) for (const [bone, a] of this.tuckBones) this.rotateWorld(bone, _r.setFromAxisAngle(_x, a * pick.tuck));
    const thigh = this.raw.get('thigh_r');
    if (pick.kick && thigh) {
      this.rotateWorld(thigh, _r.setFromAxisAngle(_x, -1.45 * pick.kick));
      const hip = this.raw.get('spine_01');
      if (hip) this.rotateWorld(hip, _r.setFromAxisAngle(_x, 0.3 * pick.kick));
    }
    this.object.updateMatrixWorld(true);
    this.constraints.update();
    if (!this.settled) {
      this.settled = true;
      this.springs.reset();
    }
    this.springs.update(Math.min(dt, 1 / 20));
    this.updateFace(dt);
  }

  private updateFace(dt: number): void {
    this.blinkT -= dt;
    if (this.blinkT < -0.12) this.blinkT = 2 + Math.random() * 3;
    const k = 1 - Math.exp(-dt * 14);
    for (const name of MOODS) {
      const target = name === 'blink' ? (this.blinkT < 0 && this.mood !== 'surprised' ? 1 : 0) : name === this.mood ? 1 : 0;
      const w = (this.weights.get(name) ?? 0) + (target - (this.weights.get(name) ?? 0)) * (name === 'blink' ? 1 : k);
      this.weights.set(name, w);
    }
    for (const m of this.meshes) if (m.morphTargetInfluences) m.morphTargetInfluences.fill(0);
    for (const [name, binds] of this.asset.expressions) {
      const w = this.weights.get(name) ?? 0;
      if (w < 1e-3) continue;
      for (const [mi, idx, weight] of binds) {
        const inf = this.meshes[mi]?.morphTargetInfluences;
        if (inf && idx < inf.length) inf[idx] = Math.min(1, inf[idx]! + w * weight);
      }
    }
  }

  private rotateWorld(bone: THREE.Object3D, q: THREE.Quaternion): void {
    if (!bone.parent) return;
    this.overridden.push([bone, bone.quaternion.clone()]);
    bone.parent.getWorldQuaternion(_p);
    const pInv = _p.clone().invert();
    bone.quaternion.premultiply(pInv.multiply(q).multiply(_p));
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.model);
    for (const m of this.mats) m.dispose();
  }
}
