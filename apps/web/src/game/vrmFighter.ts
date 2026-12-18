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
import { AnimDriver } from './animDriver';
import type { AnimPick, ClipInfo, Motion } from './fighterAnim';
import { LOCO_STRIDE } from './fighterAnim';
import { fighterSphere, loadFighterModel } from './fighterModel';
import { outlineMaterial, smoothOutlineNormals, toonShader } from './toon';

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
/** Osso humanoide do VRM → osso do Mixamo (esqueleto do Tripo; o GLTFLoader tira os dois-pontos do nome). */
const MIXAMO: Partial<Record<VRMHumanBoneName, string>> = {
  hips: 'Hips', spine: 'Spine', chest: 'Spine1', upperChest: 'Spine2', neck: 'Neck', head: 'Head',
  ...Object.fromEntries(
    (['left', 'right'] as const).flatMap((s) => {
      const S = s === 'left' ? 'Left' : 'Right';
      return [['Shoulder', 'Shoulder'], ['UpperArm', 'Arm'], ['LowerArm', 'ForeArm'], ['Hand', 'Hand'], ['UpperLeg', 'UpLeg'], ['LowerLeg', 'Leg'], ['Foot', 'Foot'], ['Toes', 'ToeBase']].map(([v, m]) => [`${s}${v}`, `${S}${m}`]);
    }),
  ),
};
/** Torcedor do Tripo: o boneco do jogo. `?boneco=antigo` no endereço volta ao anterior, para comparar. */
const TRIPO = new URLSearchParams(globalThis.location?.search ?? '').get('boneco') !== 'antigo';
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
  /** Buraco do punho direito (só em modelo com dedos), no osso da mão. */
  grip?: { pos: THREE.Vector3; quat: THREE.Quaternion };
  /** Malhas na ordem do traverse; os clones têm a mesma ordem. */
  expressions: Map<string, [mesh: number, index: number, weight: number][]>;
  springs: { bone: string; child: string | null; settings: VRMSpringBoneJointSettings; groups: number[] }[];
  colliders: { parent: string; matrix: THREE.Matrix4; collider: VRMSpringBoneCollider; group: number }[];
  /** Ossos de torção/mira do VRoid (mangas e ombros seguem o braço por eles). */
  constraints: { make: (dst: THREE.Object3D, src: THREE.Object3D) => VRMAimConstraint | VRMRollConstraint | VRMRotationConstraint; dst: string; src: string; weight: number }[];
}

let asset: VrmAsset | null = null;
/** Outros personagens do Tripo, no mesmo esqueleto do torcedor (que é o 'barbudo'). */
const EXTRAS = ['gei', 'trancas'] as const;
const extras = new Map<string, VrmAsset>();
let loading: Promise<VrmAsset | null> | null = null;

/** O boneco em uso é o torcedor do Tripo: roupa, barba e boné vêm numa malha só (ver VisualEditor). */
export const torcedorAtivo = (): boolean => TRIPO && asset !== null;

/** VRM pronto, ou null (sem arquivo, carregando ou falhou: o jogo usa o boneco glTF). */
export const vrmAsset = (personagem?: string): VrmAsset | null => extras.get(personagem ?? '') ?? asset;

export function loadVrmModel(): Promise<VrmAsset | null> {
  loading ??= (async () => {
    try {
      const base = await loadFighterModel();
      if (!base) return null;
      if (TRIPO) {
        const loader = new GLTFLoader();
        const [body, anims] = await Promise.all(['torcedor', 'torcedor-anims'].map((n) => loader.loadAsync(`${import.meta.env.BASE_URL}models/${n}.glb`)));
        // Personagem que não carregar vira o barbudo.
        // shortcut: baixa todos na entrada (~330 KB cada); com muitos personagens, baixar só os que estão na partida.
        const corpos = await Promise.all(EXTRAS.map((n) => loader.loadAsync(`${import.meta.env.BASE_URL}models/${n}.glb`).catch(() => null)));
        for (const [i, n] of EXTRAS.entries()) if (corpos[i]) extras.set(n, prepareTripo(corpos[i].scene, base.scene, base.clips, base.info, anims!));
        asset = prepareTripo(body!.scene, base.scene, base.clips, base.info, anims!);
        return asset;
      }
      const loader = new GLTFLoader().register((p) => new VRMLoaderPlugin(p));
      const gltf = await loader.loadAsync(`${import.meta.env.BASE_URL}models/fighter.vrm`);
      const vrm = gltf.userData.vrm as VRM | undefined;
      if (!vrm) return null;
      asset = prepare(vrm, base.scene, base.clips, base.info);
      return asset;
    } catch (e) {
      if (TRIPO) console.warn('[torcidas] torcedor.glb indisponível', e);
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

/** Cores do visual que a textura do torcedor aceita trocar. */
export interface TorcedorCores {
  pele: THREE.Color;
  calcao: THREE.Color;
  tenis: THREE.Color;
  /** Segunda cor da camisa, em listras (modelo de camisa lisa); sem ela, a camisa fica como está na textura. */
  listra?: THREE.Color;
}

/**
 * Roupa e pele do torcedor, pintadas por cima da textura com a sombra do desenho: o azul vira a cor da
 * torcida, os tons quentes viram a pele escolhida e, pela altura no corpo, o escuro é calção e o claro é tênis.
 */
function shirtMaterial(map: THREE.Texture | null, team: THREE.Color, alto: number, cores: TorcedorCores): THREE.MeshToonMaterial {
  const m = new THREE.MeshToonMaterial({ map });
  m.onBeforeCompile = (s) => {
    toonShader(s, m);
    s.uniforms.uTeam = { value: team };
    s.uniforms.uPele = { value: cores.pele };
    s.uniforms.uCalcao = { value: cores.calcao };
    s.uniforms.uTenis = { value: cores.tenis };
    s.uniforms.uAlto = { value: alto };
    s.uniforms.uListra = { value: cores.listra ?? team };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uAlto;\nvarying float vAlto;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAlto = position.y / uAlto;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uTeam, uPele, uCalcao, uTenis, uListra;\nvarying float vAlto;\nfloat azulado(float a) { return smoothstep(0.015, 0.07, a); }')
      .replace('#include <map_fragment>', `#include <map_fragment>
{
  vec3 tex = diffuseColor.rgb;
  float claro = max(tex.r, max(tex.g, tex.b));
  float azul = tex.b - max(tex.r, tex.g);
  float pele = smoothstep(0.04, 0.12, tex.r - tex.b) * smoothstep(0.03, 0.06, vAlto);
  diffuseColor.rgb = mix(diffuseColor.rgb, uPele * clamp(tex.r / 0.6, 0.0, 1.25), pele);
  float calcao = (1.0 - smoothstep(0.05, 0.12, claro)) * smoothstep(0.2, 0.23, vAlto) * (1.0 - smoothstep(0.43, 0.45, vAlto));
  diffuseColor.rgb = mix(diffuseColor.rgb, uCalcao * (0.75 + claro * 6.0), calcao * (1.0 - azulado(azul)));
  float tenis = smoothstep(0.2, 0.45, min(tex.r, min(tex.g, tex.b))) * (1.0 - smoothstep(0.11, 0.13, vAlto));
  diffuseColor.rgb = mix(diffuseColor.rgb, uTenis * claro, tenis);
  // Listras deitadas, medidas na pose T: acompanham o corpo quando ele dobra.
  float faixa = fract(vAlto * 17.0);
  float borda = fwidth(vAlto * 17.0);
  vec3 camisa = mix(uTeam, uListra, smoothstep(0.5 - borda, 0.5 + borda, faixa) - smoothstep(1.0 - borda, 1.0, faixa));
  diffuseColor.rgb = mix(diffuseColor.rgb, camisa * clamp(diffuseColor.b / 0.25, 0.0, 1.2), azulado(azul));
}`);
  };
  m.customProgramCacheKey = () => 'toon-torcedor';
  return m;
}

/** Torcedor do Tripo: nomes do mannequin nos ossos e a casca do contorno como segunda malha. */
function prepareTripo(scene: THREE.Object3D, srcScene: THREE.Object3D, srcClips: Map<string, THREE.AnimationClip>, info: Map<string, ClipInfo>, anims: { scene: THREE.Object3D; animations: THREE.AnimationClip[] }): VrmAsset {
  for (const s of [scene, anims.scene])
    for (const [ue, h] of BONES) {
      const n = s.getObjectByName(`mixamorig${MIXAMO[h]}`);
      if (n) n.name = ue;
    }
  // O Tripo exporta cada modelo virado para um lado: de frente para +Z, o braço esquerdo fica em +X.
  scene.updateMatrixWorld(true);
  const bracos = [scene.getObjectByName('upperarm_l'), scene.getObjectByName('upperarm_r')];
  if (bracos[0] && bracos[1]) {
    const d = worldP(bracos[0]).sub(worldP(bracos[1]));
    scene.rotation.y += Math.atan2(d.z, d.x);
  }
  // Há modelo com o polegar para cima na pose T, e os clipes contam com a palma para baixo: gira metade no antebraço, metade na mão.
  for (const side of ['Left', 'Right'] as const) {
    const [i, p] = [scene.getObjectByName(`mixamorig${side}HandIndex1`), scene.getObjectByName(`mixamorig${side}HandPinky1`)];
    if (!i || !p) continue;
    scene.updateMatrixWorld(true);
    const d = worldP(i).sub(worldP(p));
    const giro = Math.atan2(d.y, d.z);
    if (Math.abs(giro) < 0.3) continue;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), giro / 2);
    for (const n of ['lowerarm', 'hand']) {
      const o = scene.getObjectByName(`${n}_${side === 'Left' ? 'l' : 'r'}`)!;
      const parent = worldQ(o.parent!);
      o.quaternion.premultiply(parent.clone().invert().multiply(q).multiply(parent));
      o.updateMatrixWorld(true);
    }
  }
  // Mãos fechadas: os clipes não mexem nos dedos, e a pose T do modelo tem a palma aberta para baixo.
  scene.updateMatrixWorld(true);
  const down = new THREE.Vector3(0, -1, 0);
  for (const side of ['Left', 'Right'])
    for (const finger of ['Index', 'Middle', 'Ring', 'Pinky']) {
      const joints = [1, 2, 3].flatMap((i) => scene.getObjectByName(`mixamorig${side}Hand${finger}${i}`) ?? []);
      if (joints.length < 3) continue;
      const axis = worldP(joints[1]!).sub(worldP(joints[0]!)).normalize().cross(down).normalize();
      for (const j of joints) {
        const parent = worldQ(j.parent!);
        j.quaternion.premultiply(parent.clone().invert().multiply(new THREE.Quaternion().setFromAxisAngle(axis, FIST)).multiply(parent));
        j.updateMatrixWorld(true);
      }
    }
  closeThumbs(scene);
  const grip = fistGrip(scene);
  const bodies: THREE.SkinnedMesh[] = [];
  scene.traverse((o) => {
    if (o instanceof THREE.SkinnedMesh) bodies.push(o);
  });
  for (const b of bodies) {
    smoothOutlineNormals(b.geometry);
    const shell = new THREE.SkinnedMesh(b.geometry, new THREE.MeshBasicMaterial({ name: CASCA }));
    shell.bind(b.skeleton, b.bindMatrix);
    b.parent!.add(shell);
    (b.material as THREE.Material).name = TORCEDOR;
  }
  const out = retarget(scene, srcScene, srcClips, info);
  // Clipes gerados para este corpo entram no lugar dos do mannequin; os que faltam continuam os de lá.
  const ueName = new Map(BONES.map(([ue, h]) => [`mixamorig${MIXAMO[h]}`, ue]));
  for (const c of anims.animations) for (const t of c.tracks) t.name = t.name.replace(/^[^.]+/, (n) => ueName.get(n) ?? n);
  const own = retarget(scene, anims.scene, new Map(anims.animations.map((c) => [c.name, c])), info, out.scale);
  out.info = new Map(info);
  // Perna mais curta que a do mannequin: passo mais curto também, senão o pé patina.
  for (const [n, m] of Object.entries(LOCO_STRIDE)) out.info.set(n, { ...(info.get(n) ?? { duration: 1, impact: 0.4 }), stride: m * out.legRatio });
  for (const c of anims.animations) {
    const x = c.userData as { impact?: number; travel?: number };
    out.clips.set(c.name, own.clips.get(c.name)!);
    out.info.set(c.name, { duration: c.duration, impact: x.impact ?? c.duration * 0.4, own: true, ...(x.travel ? { stride: x.travel * own.legRatio } : {}) });
  }
  return { ...out, grip, expressions: new Map(), springs: [], colliders: [], constraints: [] };
}

/** Polegar por cima dos dedos fechados (os clipes também não mexem nele): leva a ponta até o meio do indicador. */
function closeThumbs(scene: THREE.Object3D): void {
  for (const side of ['Left', 'Right']) {
    const o = (n: string) => scene.getObjectByName(`mixamorig${side}Hand${n}`);
    const thumb = [1, 2, 3].flatMap((i) => o(`Thumb${i}`) ?? []);
    const [i1, i2, m2] = [o('Index1'), o('Index2'), o('Middle2')];
    if (thumb.length < 3 || !i1 || !i2 || !m2) continue;
    const fora = worldP(i2).sub(worldP(i1));
    const goal = worldP(i2).lerp(worldP(m2), 0.5).addScaledVector(fora, 0.35);
    for (let k = 0; k < 4; k++)
      for (const j of [thumb[1]!, thumb[0]!]) {
        const p = worldP(j);
        const turn = new THREE.Quaternion().setFromUnitVectors(worldP(thumb[2]!).sub(p).normalize(), goal.clone().sub(p).normalize());
        const parent = worldQ(j.parent!);
        j.quaternion.premultiply(parent.clone().invert().multiply(turn).multiply(parent));
        j.updateMatrixWorld(true);
      }
  }
}

/** Buraco do punho direito, no osso da mão: +Z do mindinho ao indicador, +Y para os nós dos dedos, −X a palma (os eixos de SKINNED_GRIP). */
function fistGrip(scene: THREE.Object3D): VrmAsset['grip'] {
  const hand = scene.getObjectByName('hand_r');
  const o = (n: string) => scene.getObjectByName(`mixamorigRightHand${n}`);
  const joints = ['Index', 'Middle', 'Ring', 'Pinky'].flatMap((f) => [1, 2, 3].flatMap((i) => o(f + i) ?? []));
  if (!hand || joints.length < 12) return undefined;
  const pos = joints.reduce((s, j) => s.add(worldP(j)), new THREE.Vector3()).divideScalar(joints.length);
  const z = worldP(o('Index1')!).sub(worldP(o('Pinky1')!)).normalize();
  const x = worldP(o('Middle1')!).sub(worldP(hand)).cross(z).normalize();
  const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, z.clone().cross(x), z));
  return { pos: hand.worldToLocal(pos), quat: worldQ(hand).invert().multiply(q) };
}
/** Quanto cada junta do dedo dobra na mão fechada (rad). */
const FIST = 1.2;
const CASCA = 'casca';
const TORCEDOR = 'torcedor';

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

  return { ...retarget(scene, srcScene, srcClips, info), expressions, springs, colliders, constraints };
}

/** Clipes do mannequin no esqueleto de `scene` (ossos já com os nomes do mannequin). */
function retarget(scene: THREE.Object3D, srcScene: THREE.Object3D, srcClips: Map<string, THREE.AnimationClip>, info: Map<string, ClipInfo>, fixedScale?: number): Pick<VrmAsset, 'scene' | 'scale' | 'clips' | 'info' | 'frames'> & { legRatio: number } {
  // Redirecionamento: rotação de mundo do osso VRM = D·A·repouso, com D o quanto o osso do mannequin
  // girou desde o repouso dele e A alinhando a direção do osso VRM à do mannequin (pose T × pose A).
  const src = cloneSkinned(srcScene);
  const tgt = cloneSkinned(scene);
  src.updateMatrixWorld(true);
  tgt.updateMatrixWorld(true);
  const headY = (o: THREE.Object3D) => (o.getObjectByName('Head') ? worldP(o.getObjectByName('Head')!).y : 1);
  const scale = fixedScale ?? headY(src) / headY(tgt);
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
  // Perna mais curta que a do mannequin: o quadril desce na mesma proporção, senão o pé afunda no chão.
  const legOf = (o: THREE.Object3D) => {
    const [a, b] = [o.getObjectByName('thigh_l'), o.getObjectByName('foot_l')];
    return a && b ? worldP(a).y - worldP(b).y : 1;
  };
  const legRatio = legOf(tgt) / legOf(src);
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
        const p = worldP(hips.s).sub(hipsSrcRest).multiplyScalar(legRatio).add(hipsTgtRest);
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
  return { scene, scale, clips, info, frames, legRatio };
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
  private readonly driver: AnimDriver;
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

  constructor(a: VrmAsset, team: THREE.Color, trim: THREE.Color, cores: TorcedorCores = { pele: new THREE.Color('#d9a066'), calcao: new THREE.Color('#111111'), tenis: new THREE.Color('#f2f2f2') }) {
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
      const tint = (m: THREE.Material): THREE.Material => {
        if (m.name === CASCA) {
          const c = outlineMaterial(0xffffff, true);
          // Profundidade 8 cm para trás do corpo: sem isto a casca fura a barba e o tênis, que têm relevo fino.
          const base = c.onBeforeCompile;
          c.onBeforeCompile = (s, r) => {
            base.call(c, s, r);
            s.vertexShader = s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvec4 atras = projectionMatrix * (mvPosition - vec4(0.0, 0.0, 0.08, 0.0));\ngl_Position.z = atras.z / atras.w * gl_Position.w;');
          };
          c.customProgramCacheKey = () => 'outline-casca';
          o.castShadow = false;
          this.mats.push(c);
          this.outlines.push(Object.assign(c, { outlineColorFactor: c.color }));
          return c;
        }
        if (m.name === TORCEDOR) {
          // Cor da torcida quase preta sumiria nas listras pretas da camisa: usa a segunda.
          o.geometry.computeBoundingBox();
          const c = shirtMaterial((m as THREE.MeshStandardMaterial).map, !cores.listra && Math.max(team.r, team.g, team.b) < 0.05 ? trim : team, o.geometry.boundingBox!.max.y, cores);
          this.mats.push(c);
          return c;
        }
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
    // Esfera folgada e fixa: quem está fora da tela não desenha (ver fighterSphere).
    for (const m of this.meshes) if (m instanceof THREE.SkinnedMesh) m.boundingSphere = fighterSphere(this.object, m);
    this.constraints.setInitState();
    this.springs.setInitState();
    this.mixer = new THREE.AnimationMixer(this.model);
    this.driver = new AnimDriver(this.mixer, a.clips, this.object, (n) => this.raw.get(n), (n) => a.info.get(n)?.stride);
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

  /** Prende `o` no buraco do punho direito; falso = modelo sem dedos (usa o ponto medido do mannequin). */
  mountFist(o: THREE.Object3D): boolean {
    const g = this.asset.grip;
    const hand = this.raw.get('hand_r');
    if (!g || !hand) return false;
    o.position.copy(g.pos);
    o.quaternion.copy(g.quat);
    hand.add(o);
    return true;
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

  apply(pick: AnimPick, dt: number, motion?: Motion): void {
    for (let i = this.overridden.length - 1; i >= 0; i--) this.overridden[i]![0].quaternion.copy(this.overridden[i]![1]);
    this.overridden.length = 0;
    this.driver.apply(pick, dt, motion);
    if (pick.tuck) {
      this.object.updateMatrixWorld(true);
      this.object.getWorldQuaternion(_r);
      _x.set(1, 0, 0).applyQuaternion(_r);
    }
    if (pick.tuck) for (const [bone, a] of this.tuckBones) this.rotateWorld(bone, _r.setFromAxisAngle(_x, a * pick.tuck));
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

  /** Põe o punho ou o tornozelo em `alvo` (mundo) dobrando o cotovelo ou joelho para o lado de `polo`. Vale até o próximo apply. */
  reach(limb: 'arm_l' | 'arm_r' | 'leg_l' | 'leg_r', alvo: THREE.Vector3, polo: THREE.Vector3): void {
    const s = limb.slice(-1);
    const [a, b, c] = (limb.startsWith('arm') ? ['upperarm_', 'lowerarm_', 'hand_'] : ['thigh_', 'calf_', 'foot_']).map((n) => this.raw.get(n + s));
    if (!a || !b || !c) return;
    const p = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());
    const [A, B, C] = [p(a), p(b), p(c)];
    const [l1, l2] = [A.distanceTo(B), B.distanceTo(C)];
    const dir = alvo.clone().sub(A);
    const d = Math.min(dir.length(), (l1 + l2) * 0.995);
    dir.normalize();
    const cos = Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d)));
    const side = polo.clone().addScaledVector(dir, -polo.dot(dir)).normalize();
    const joint = A.clone().addScaledVector(dir, l1 * cos).addScaledVector(side, l1 * Math.sqrt(1 - cos * cos));
    this.rotateWorld(a, new THREE.Quaternion().setFromUnitVectors(B.sub(A).normalize(), joint.clone().sub(A).normalize()));
    a.updateMatrixWorld(true);
    this.rotateWorld(b, new THREE.Quaternion().setFromUnitVectors(p(c).sub(p(b)).normalize(), A.addScaledVector(dir, d).sub(joint).normalize()));
    b.updateMatrixWorld(true);
  }

  /** Inclina o tronco para a frente (rad). */
  lean(a: number): void {
    const spine = this.raw.get('spine_01');
    if (!spine) return;
    this.rotateWorld(spine, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0).applyQuaternion(this.object.getWorldQuaternion(new THREE.Quaternion())), a));
    spine.updateMatrixWorld(true);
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
