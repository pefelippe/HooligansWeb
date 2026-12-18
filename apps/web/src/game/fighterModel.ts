import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { AnimDriver } from './animDriver';
import type { AnimPick, ClipInfo, Motion } from './fighterAnim';
import type { CharacterVisual } from '@torcidas/shared';
import { smoothOutlineNormals, toonShader } from './toon';

// Lutador glTF (Quaternius, CC0): corpo + esqueleto + clipes, gerado por scripts/build-models.mjs.
// A geometria é compartilhada entre todos os lutadores; material, esqueleto e mixer são de cada um.

interface FighterAsset {
  scene: THREE.Object3D;
  clips: Map<string, THREE.AnimationClip>;
  info: Map<string, ClipInfo>;
}

let asset: FighterAsset | null = null;
let loading: Promise<FighterAsset | null> | null = null;

/** Modelo já carregado, ou null (ainda carregando ou falhou: o jogo usa o boneco procedural). */
export const fighterAsset = (): FighterAsset | null => asset;

let hairs: Map<string, THREE.BufferGeometry> | null = null;
/** Cabelos e barba modelados (hair.glb), no espaço do corpo; null = usa os procedurais. */
export const hairAsset = (): Map<string, THREE.BufferGeometry> | null => hairs;

export function loadFighterModel(): Promise<FighterAsset | null> {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loading ??= Promise.all([
    loader.loadAsync(`${import.meta.env.BASE_URL}models/fighter.glb`).then((g) => (asset = prepare(g.scene, g.animations))),
    loader
      .loadAsync(`${import.meta.env.BASE_URL}models/hair.glb`)
      .then((g) => (hairs = bakeHairs(g.scene)))
      .catch((e: unknown) => console.warn('[torcidas] hair.glb indisponível, cabelos procedurais', e)),
  ])
    .then(([a]) => a)
    .catch((e: unknown) => {
      console.warn('[torcidas] modelo glTF indisponível, usando boneco procedural', e);
      return null;
    });
  return loading;
}

/** Uma geometria por nó (nome do arquivo de origem), com a transformação do nó aplicada. */
function bakeHairs(scene: THREE.Object3D): Map<string, THREE.BufferGeometry> {
  const out = new Map<string, THREE.BufferGeometry>();
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    let n: THREE.Object3D | null = o;
    while (n && !n.name.startsWith('Hair_')) n = n.parent;
    // Atributos quantizados (int16 normalizado) não aguentam applyMatrix4: passa para float antes.
    const src = o.geometry as THREE.BufferGeometry;
    const g = new THREE.BufferGeometry().setIndex(src.index);
    for (const k of ['position', 'normal']) {
      const a = src.getAttribute(k);
      if (!a) continue;
      const f = new Float32Array(a.count * 3);
      for (let i = 0; i < a.count; i++) f.set([a.getX(i), a.getY(i), a.getZ(i)], i * 3);
      g.setAttribute(k, new THREE.BufferAttribute(f, 3));
    }
    g.applyMatrix4(o.matrixWorld);
    out.set(n?.name ?? o.name, g);
  });
  return out;
}

/** Mede em que segundo cada clipe estica mais a mão para a frente (o "impacto"). */
function prepare(scene: THREE.Object3D, anims: THREE.AnimationClip[]): FighterAsset {
  const probe = cloneSkinned(scene);
  const mixer = new THREE.AnimationMixer(probe);
  const chest = probe.getObjectByName('spine_03');
  const hands = [probe.getObjectByName('hand_l'), probe.getObjectByName('hand_r')];
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const info = new Map<string, ClipInfo>();
  for (const clip of anims) {
    const action = mixer.clipAction(clip).play();
    let best = -Infinity;
    let impact = clip.duration * 0.4;
    for (let t = 0; t <= clip.duration; t += 1 / 60) {
      action.time = t;
      mixer.update(0);
      probe.updateMatrixWorld(true);
      chest?.getWorldPosition(a);
      for (const h of hands) {
        const reach = (h?.getWorldPosition(b).z ?? 0) - a.z;
        if (reach > best) {
          best = reach;
          impact = t;
        }
      }
    }
    action.stop();
    mixer.uncacheClip(clip);
    info.set(clip.name, { duration: clip.duration, impact });
  }
  return { scene, clips: new Map(anims.map((c) => [c.name, c])), info };
}

/** Faixas de roupa em metros no espaço do modelo (pose T de ligação, pés em y=0, frente +Z). */
const OUTFIT = { shoe: 0.09, sock: 0.4, knee: 0.52, hem: 0.97, neck: 1.47, armX: 0.21, armY: 1.2 };
const OUTFIT_KNEE = OUTFIT.knee;
/** Pescoço (cilindro vertical): a gola contorna em volta dele até `top`. */
const COLLAR = { z: -0.045, r: 0.072, top: 1.57 };

export interface BodyColors {
  skin: THREE.Color;
  shorts: THREE.Color;
  socks: THREE.Color;
  shoes: THREE.Color;
  trim: THREE.Color;
  jersey: THREE.Texture;
  /** Até onde vai a manga (|x|, m): regata para no ombro. */
  sleeve: number;
  stripes: boolean;
  /** Sem camisa: tronco e braços de pele (calção, meião e tênis continuam). */
  shirtless: boolean;
  /** Pintura de torcida no rosto, nas duas cores do time. */
  paint: CharacterVisual['pintura'];
  paintA: THREE.Color;
  paintB: THREE.Color;
  /** Barba e cabelo raspado pintados na pele (seguem o rosto, sem peça solta cortando a cara). */
  hair: THREE.Color;
  beardColor: THREE.Color;
  beard: CharacterVisual['barba'];
  /** Cabelo raspado pintado: nenhum, cabeça toda ou só a coroa em volta (calvo). */
  scalp: 'nenhum' | 'todo' | 'coroa';
  /** Corpo moldado na malha (1 = modelo original): grossura do tronco, das pernas e barriga (0 a 1). */
  girth: number;
  legs: number;
  belly: number;
  /** Obesidade (0 a 1, do "gordo" ao "obeso"): barriga caída, pneus, peito, pescoço e braços gordos. */
  fat: number;
  /** Volume na parte de baixo (0 a 1). */
  bulge: number;
  /** Músculo 0..1 (marombado): molda peito, ombro, braço e pescoço no shader. */
  muscle?: number;
  /** Corte das peças pintadas (camisa, parte de baixo, meia, calçado): ver outfitFor. */
  outfit: Outfit;
}

/** Faixas (m, pose de ligação) e detalhes das peças pintadas no corpo. */
export interface Outfit {
  /** Barra da camisa (cropped sobe). */
  topHem: number;
  open: boolean;
  jacket: boolean;
  ragged: boolean;
  /** Parte de baixo de botLo a botHi; botCut sobe a perna da cueca/sunga nos lados. */
  botLo: number;
  botHi: number;
  botCut: number;
  /** 0 lisa, 1 listras, 2 coração, 3 oncinha, 4 xadrez, 5 bolinha. */
  pattern: number;
  patternCol: THREE.Color;
  sockLo: number;
  sockHi: number;
  sockStripes: boolean;
  /** 0 tênis, 1 chinelo, 2 bota, 3 descalço. */
  shoe: number;
}

const BAIXO: Record<CharacterVisual['baixo'], [lo: number, hi: number, cut: number]> = {
  short: [OUTFIT_KNEE, 0.97, 0],
  bermuda: [0.42, 0.97, 0],
  calca: [0.09, 0.97, 0],
  cueca: [0.8, 0.95, 0.075],
  sambaCancao: [0.68, 0.96, 0],
  sunga: [0.84, 0.93, 0.07],
  fralda: [0.78, 1.0, 0.05],
};
const ESTAMPA: Record<CharacterVisual['estampaBaixo'], number> = { lisa: 0, listras: 1, coracao: 2, oncinha: 3, xadrez: 4, bolinha: 5 };

/** Corte das peças pelo visual. `bottom` é a cor da parte de baixo (a estampa contrasta com ela). */
export function outfitFor(v: CharacterVisual, bottom: THREE.Color): Outfit {
  const [botLo, botHi, botCut] = BAIXO[v.baixo];
  const lum = bottom.r * 0.3 + bottom.g * 0.59 + bottom.b * 0.11;
  const contrast = new THREE.Color(lum > 0.55 ? 0x1a1a1a : 0xf4f4f4);
  const redish = bottom.r > 0.6 && bottom.g < 0.35;
  const patternCol = v.estampaBaixo === 'coracao' ? new THREE.Color(redish ? 0xffffff : 0xe0283c) : v.estampaBaixo === 'oncinha' ? new THREE.Color(0x2a1a0e) : contrast;
  return {
    topHem: v.camisa === 'cropped' ? 1.13 : 0.97,
    open: v.camisa === 'aberta',
    jacket: v.camisa === 'jaqueta',
    ragged: v.camisa === 'abada',
    botLo,
    botHi,
    botCut,
    pattern: ESTAMPA[v.estampaBaixo],
    patternCol,
    sockLo: 0.09,
    sockHi: v.meia === 'semMeia' ? 0 : v.meia === 'curta' ? 0.15 : 0.4,
    sockStripes: v.meia === 'listrada',
    shoe: { tenis: 0, chinelo: 1, bota: 2, descalco: 3 }[v.calcado],
  };
}

/** Manga (|x|, m) por modelo de camisa: regata e abadá param no ombro. */
export function sleeveFor(camisa: CharacterVisual['camisa']): number {
  return camisa === 'regata' || camisa === 'abada' ? 0.21 : camisa === 'mangaLonga' || camisa === 'jaqueta' ? 0.6 : 0.36;
}

/**
 * Molda o corpo no vertex shader, no espaço da pose de ligação: engrossa tronco e pernas em volta
 * do próprio eixo e empurra a barriga para a frente. Cabeça e braços não esticam junto.
 */
const SHAPE_GLSL = `{
  vec3 b = (uBind * vec4(position, 1.0)).xyz;
  float ax = abs(b.x), sx = sign(b.x);
  vec3 d = vec3(0.0);
  if (!(ax > 0.2 && b.y > 1.2)) {
    // Tronco: no obeso desce até o quadril.
    float t = smoothstep(0.9 - 0.1 * uFat, 1.02, b.y) * (1.0 - smoothstep(1.4, 1.52, b.y));
    d.xz += vec2(b.x, b.z + 0.02) * (uGirth - 1.0) * t;
    float front = smoothstep(-0.04, 0.08, b.z);
    float bel = smoothstep(0.86, 1.04, b.y) * (1.0 - smoothstep(1.14, 1.32, b.y)) * front * (1.0 - smoothstep(0.05, 0.2, ax));
    d.z += uBelly * 0.13 * bel * (1.0 - 0.6 * uFat); // no obeso quem manda é a barriga redonda abaixo
    // Obeso: barriga redonda (gaussiana, sem platô) caindo por cima do cós.
    // Gaussiana assimétrica: sobe devagar até o peito, fecha mais rápido embaixo e volta para as coxas.
    float by = (b.y - 1.06) / (b.y > 1.06 ? 0.2 : 0.13);
    float bx = b.x / 0.19;
    float pot = exp(-by * by - bx * bx) * smoothstep(-0.08, 0.12, b.z);
    d.z += uFat * 0.14 * pot;
    d.y -= uFat * 0.035 * pot;
    d.x += sx * uBelly * 0.035 * smoothstep(0.9, 1.0, b.y) * (1.0 - smoothstep(1.15, 1.3, b.y));
    // Pneuzinho dos lados e nas costas, na altura da cintura.
    float waist = smoothstep(0.9, 0.98, b.y) * (1.0 - smoothstep(1.06, 1.16, b.y));
    // Só para trás e de leve nos lados: o antebraço em repouso fica ao lado da cintura.
    d.x += sx * uFat * 0.03 * waist * smoothstep(0.06, 0.13, ax) * smoothstep(0.04, -0.06, b.z);
    d.z -= uFat * 0.05 * waist * smoothstep(0.0, -0.08, b.z);
    // Peito caído.
    float chest = smoothstep(1.2, 1.28, b.y) * (1.0 - smoothstep(1.36, 1.44, b.y)) * front * smoothstep(0.02, 0.07, ax) * (1.0 - smoothstep(0.13, 0.19, ax));
    d.z += uFat * 0.05 * chest;
    d.y -= uFat * 0.035 * chest;
    // Pescoço grosso (a cabeça não muda).
    float neck = smoothstep(1.44, 1.5, b.y) * (1.0 - smoothstep(1.55, 1.6, b.y));
    d.xz += vec2(b.x, b.z + 0.045) * uFat * 0.55 * neck;
    // Volume na frente da parte de baixo: só o tecido estufa.
    float gy = (b.y - 0.84) / 0.06, gx = b.x / 0.06;
    d.z += uBulge * 0.08 * exp(-gy * gy - gx * gx) * smoothstep(0.0, 0.07, b.z);
    // Pernas em volta do próprio eixo; no obeso as coxas abrem um pouco para não se cruzarem.
    float l = 1.0 - smoothstep(0.9, 1.0, b.y);
    d.xz += vec2(b.x - sx * 0.095, b.z) * (uLegs - 1.0) * l;
    d.x += sx * uFat * 0.05 * l * smoothstep(0.3, 0.75, b.y);
    // Marombado: V (ombro e dorsal largos, cintura fina), peitoral, trapézio, pescoço e panturrilha.
    float vup = smoothstep(1.12, 1.34, b.y) * (1.0 - smoothstep(1.42, 1.5, b.y));
    d.x += sx * uMuscle * 0.055 * vup * smoothstep(0.04, 0.14, ax);
    d.x -= sx * uMuscle * 0.02 * waist * smoothstep(0.06, 0.13, ax);
    float pec = smoothstep(1.2, 1.27, b.y) * (1.0 - smoothstep(1.35, 1.42, b.y)) * front * smoothstep(0.01, 0.05, ax) * (1.0 - smoothstep(0.13, 0.18, ax));
    d.z += uMuscle * 0.055 * pec;
    d.y += uMuscle * 0.01 * pec;
    float trap = smoothstep(1.4, 1.46, b.y) * (1.0 - smoothstep(1.53, 1.58, b.y)) * smoothstep(0.03, 0.07, ax) * (1.0 - smoothstep(0.12, 0.18, ax));
    d.y += uMuscle * 0.035 * trap;
    d.xz += vec2(b.x, b.z + 0.045) * uMuscle * 0.3 * neck;
    // Some antes da emenda com o braço (|x| = 0,2): o lado do braço não empurra as costas.
    float back = vup * smoothstep(0.0, -0.06, b.z) * (1.0 - smoothstep(0.14, 0.2, ax));
    d.z -= uMuscle * 0.03 * back;
    float calf = smoothstep(0.18, 0.3, b.y) * (1.0 - smoothstep(0.42, 0.52, b.y)) * smoothstep(0.0, -0.06, b.z);
    d.z -= uMuscle * 0.045 * calf;
    float thigh = smoothstep(0.5, 0.62, b.y) * (1.0 - smoothstep(0.82, 0.92, b.y));
    d.xz += vec2(b.x - sx * 0.095, b.z) * uMuscle * 0.18 * thigh;
  } else {
    // Ombro: continua o empurrão do tronco e some ao longo do braço (sem costura no corte da máscara).
    float t = smoothstep(0.9, 1.02, b.y) * (1.0 - smoothstep(1.4, 1.52, b.y));
    d.xz += vec2(sx * 0.2, b.z + 0.02) * (uGirth - 1.0) * t * (1.0 - smoothstep(0.2, 0.32, ax));
    // Braço gordo em volta do próprio eixo (em x a pose T é o comprimento do braço: empurrar ali estica).
    float upper = smoothstep(0.22, 0.32, ax) * (1.0 - smoothstep(0.45, 0.62, ax));
    d.yz += (b.yz - uArm) * uFat * 0.7 * upper;
    // Marombado: deltoide, bíceps em bola (pico no meio do braço) e antebraço, em volta do eixo do braço.
    // O V do tronco continua no ombro com o mesmo valor na emenda (|x| = 0,2) e some ao longo do braço: sem rasgo.
    float vupA = smoothstep(1.12, 1.34, b.y) * (1.0 - smoothstep(1.42, 1.5, b.y));
    d.x += sx * uMuscle * 0.055 * vupA * (1.0 - smoothstep(0.2, 0.32, ax));
    float delt = smoothstep(0.2, 0.25, ax) * (1.0 - smoothstep(0.29, 0.34, ax));
    float bx2 = (ax - 0.34) / 0.07;
    float bicep = exp(-bx2 * bx2) * smoothstep(0.2, 0.24, ax);
    float fore = smoothstep(0.44, 0.5, ax) * (1.0 - smoothstep(0.58, 0.66, ax));
    d.yz += (b.yz - uArm) * uMuscle * (0.42 * delt + 0.75 * bicep + 0.4 * fore);
    d.y += uMuscle * 0.03 * delt;
    d.x += sx * uMuscle * 0.012 * delt;
  }
  transformed += (uBindInv * vec4(d, 0.0)).xyz;
}`;

/** Põe a moldagem do corpo num material (corpo e contorno usam os mesmos uniforms). */
function shapeVertex(s: THREE.WebGLProgramParametersWithUniforms, u: Record<string, THREE.IUniform>): void {
  Object.assign(s.uniforms, u);
  s.vertexShader = s.vertexShader
    .replace('#include <common>', '#include <common>\nuniform mat4 uBind, uBindInv;\nuniform float uGirth, uLegs, uBelly, uFat, uBulge, uMuscle;\nuniform vec2 uArm;')
    .replace('#include <begin_vertex>', `#include <begin_vertex>\n${SHAPE_GLSL}`);
}

// Máscara pintada de cada barba (os volumes ficam em character.ts).
const BEARD: Record<CharacterVisual['barba'], number> = { nenhuma: 0, rala: 1, bigode: 2, bigodao: 2, cavanhaque: 3, cheia: 4, curta: 4, lenhador: 4, contorno: 5, costeleta: 6 };

// Pontos do rosto relativos ao osso Head, eixos do modelo (medidos no Superhero_Male).
const FACE_GLSL = `
vec3 h = vBind - uHead;
float hx = abs(h.x);
bool lips = h.y > 0.016 && h.y < 0.038 && hx < 0.024 && h.z > 0.09;
bool must = h.y > 0.036 && h.y < 0.052 && hx < 0.034 && h.z > 0.088;
bool chin = h.y > -0.03 && h.y < 0.03 && hx < 0.032 && h.z > 0.06 && !lips;
float top = 0.045 + 0.05 * smoothstep(0.045, 0.08, hx);
bool jaw = h.y > (h.z > 0.075 ? -0.04 : -0.008) && h.y < top && h.z > -0.015 && (h.y < 0.06 || h.z < 0.05) && !lips && !(h.y > 0.04 && hx < 0.03);
float beard = 0.0;
if (uBeard == 1) beard = (jaw || must || chin) ? 0.45 : 0.0;
else if (uBeard == 2) beard = must ? 1.0 : 0.0;
else if (uBeard == 3) beard = (must || chin) ? 1.0 : 0.0;
else if (uBeard == 4) beard = (jaw || must || chin) ? 1.0 : 0.0;
else if (uBeard == 5) beard = (jaw || chin) ? 1.0 : 0.0;
else if (uBeard == 6) beard = (hx > 0.062 && h.y > -0.005 && h.y < 0.085 && h.z > 0.0 && h.z < 0.055) ? 1.0 : 0.0;
bool ear = hx > 0.08 && h.y < 0.12 && h.z > -0.035;
bool scalp = uScalp > 0.5 && !ear && h.y > mix(0.152, 0.035, smoothstep(0.04, -0.07, h.z)) && (uScalp < 1.5 || (h.y < 0.17 && h.z < 0.03));
if (!scalp && !ear) {
  // Pintura de torcida: listras nas bochechas, meio a meio ou máscara nos olhos.
  bool front = h.z > 0.035 && h.y > -0.035 && h.y < 0.15;
  bool cheek = hx > 0.032 && hx < 0.075 && h.z > 0.03;
  if (uPaint == 1 && cheek && h.y > 0.05 && h.y < 0.064) col = uPaintA;
  else if (uPaint == 1 && cheek && h.y > 0.068 && h.y < 0.082) col = uPaintB;
  else if (uPaint == 2 && front) col = h.x > 0.0 ? uPaintA : uPaintB;
  else if (uPaint == 3 && h.z > 0.02 && h.y > 0.082 && h.y < 0.118) {
    // Máscara de herói: furo nos olhos, e a cor secundária quando a da torcida é quase preta (virava venda).
    vec2 e = vec2(hx - 0.034, h.y - 0.099);
    if (dot(e / vec2(0.019, 0.013), e / vec2(0.019, 0.013)) > 1.0) col = dot(uPaintA, vec3(0.3, 0.59, 0.11)) < 0.06 ? uPaintB : uPaintA;
  }
}
if (scalp) col = mix(col, uHair, 0.9);
else if (beard > 0.0) col = mix(col, uBeardCol, beard);
`;

/**
 * Material toon do corpo: pinta camisa (com a textura de número/nick nas costas), calção, meião e
 * tênis por faixas da pose de ligação. Uma draw call por lutador, sem textura no modelo.
 */
export function bodyMaterial(c: BodyColors): THREE.MeshToonMaterial {
  const m = new THREE.MeshToonMaterial({ color: 0xffffff });
  // O UV pula (frente/costas, fract): com mipmap, o salto escolhe o nível mais borrado e risca a camisa.
  c.jersey.generateMipmaps = false;
  c.jersey.minFilter = THREE.LinearFilter;
  const uniforms = {
    uBind: { value: new THREE.Matrix4() },
    uBindInv: { value: new THREE.Matrix4() },
    uGirth: { value: c.girth },
    uLegs: { value: c.legs },
    uBelly: { value: c.belly },
    uFat: { value: c.fat },
    uBulge: { value: c.bulge },
    uMuscle: { value: c.muscle ?? 0 },
    uArm: { value: new THREE.Vector2(1.38, -0.03) },
    uSkin: { value: c.skin },
    uShorts: { value: c.shorts },
    uSocks: { value: c.socks },
    uShoes: { value: c.shoes },
    uTrim: { value: c.trim },
    uJersey: { value: c.jersey },
    uSleeve: { value: c.sleeve },
    uStripes: { value: c.stripes ? 1 : 0 },
    uShirtless: { value: c.shirtless ? 1 : 0 },
    uPaint: { value: { nenhuma: 0, listras: 1, metade: 2, mascara: 3 }[c.paint] },
    uPaintA: { value: c.paintA },
    uPaintB: { value: c.paintB },
    uHead: { value: new THREE.Vector3(0, 99, 0) },
    uHair: { value: c.hair },
    uBeardCol: { value: c.beardColor },
    uBeard: { value: BEARD[c.beard] },
    uScalp: { value: { nenhum: 0, todo: 1, coroa: 2 }[c.scalp] },
    uTopHem: { value: c.outfit.topHem },
    uOpen: { value: c.outfit.open ? 1 : 0 },
    uJacket: { value: c.outfit.jacket ? 1 : 0 },
    uRagged: { value: c.outfit.ragged ? 1 : 0 },
    uBot: { value: new THREE.Vector3(c.outfit.botLo, c.outfit.botHi, c.outfit.botCut) },
    uPattern: { value: c.outfit.pattern },
    uPatternCol: { value: c.outfit.patternCol },
    uSock: { value: new THREE.Vector3(c.outfit.sockLo, c.outfit.sockHi, c.outfit.sockStripes ? 1 : 0) },
    uShoe: { value: c.outfit.shoe },
  };
  m.userData.uniforms = uniforms;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBind;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBind = (uBind * vec4(position, 1.0)).xyz;');
    shapeVertex(s, uniforms);
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vBind;
uniform vec3 uSkin, uShorts, uSocks, uShoes, uTrim;
uniform sampler2D uJersey;
uniform float uSleeve, uStripes, uScalp, uShirtless;
uniform int uPaint;
uniform vec3 uPaintA, uPaintB;
uniform vec3 uHead, uHair, uBeardCol;
uniform int uBeard;
uniform float uTopHem, uOpen, uJacket, uRagged;
uniform vec3 uBot, uSock, uPatternCol;
uniform int uPattern, uShoe;`,
      )
      .replace(
        '#include <map_fragment>',
        `{
  float y = vBind.y, ax = abs(vBind.x);
  vec3 col = uSkin;
  bool arm = ax > ${OUTFIT.armX.toFixed(3)} && y > ${OUTFIT.armY.toFixed(3)};
  // Gola: acima da linha do ombro a camisa sobe até o pescoço (fora do cilindro do pescoço).
  float nr = length(vec2(vBind.x, vBind.z - ${COLLAR.z.toFixed(3)}));
  bool collar = !arm && y < ${COLLAR.top.toFixed(3)} && nr > ${COLLAR.r.toFixed(3)};
  // Abadá rasgado: barra em zigue-zague.
  float hem = uTopHem + (uRagged > 0.5 ? 0.04 * abs(fract(vBind.x * 9.0 + (vBind.z > 0.0 ? 0.0 : 0.5)) - 0.5) * 2.0 : 0.0);
  bool shirt = arm ? ax < uSleeve : (y >= hem && (y < ${OUTFIT.neck.toFixed(3)} || collar));
  if (uShirtless > 0.5) shirt = false;
  bool trimEdge = false;
  // Camisa aberta: fenda no meio da frente, mais larga embaixo (barriga de fora).
  bool openEdge = false;
  if (shirt && !arm && uOpen > 0.5 && vBind.z > 0.0) {
    float w = 0.025 + 0.07 * clamp((1.45 - y) / 0.45, 0.0, 1.0);
    if (ax < w) shirt = false;
    else openEdge = ax < w + 0.014;
  }
  if (shirt && uSleeve < 0.25 && !arm) {
    // Regata: cava funda nos ombros, alças, decote na frente e nas costas.
    bool strap = ax > 0.06 && ax < 0.155;
    if (ax > 0.165 && y > 1.32) shirt = false;
    else if (y > 1.445 && !strap) shirt = false;
    trimEdge = shirt && ((ax > 0.15 && y > 1.3) || (y > 1.425 && !strap));
  } else if (shirt) {
    trimEdge = arm ? ax > uSleeve - 0.025 : (y > ${OUTFIT.neck.toFixed(3)} && nr < ${(COLLAR.r + 0.014).toFixed(3)});
  }
  // Jaqueta: zíper no meio da frente e barra.
  if (shirt && !arm && uJacket > 0.5) trimEdge = trimEdge || (vBind.z > 0.0 && ax < 0.008) || y < hem + 0.03;
  if (openEdge) trimEdge = true;
  if (shirt) {
    float v = clamp((y - ${OUTFIT.hem.toFixed(3)}) / ${(OUTFIT.neck - OUTFIT.hem).toFixed(3)}, 0.0, 1.0);
    // Costas: quem olha de trás tem a direita em -X, então u cresce com -x.
    vec2 uv = vBind.z < 0.0 ? vec2(0.5 - vBind.x * 0.9, v) : vec2(abs(vBind.x) * 0.9, v); // frente: meio escudo da borda espelhado
    col = texture2D(uJersey, uv).rgb;
    if (uStripes > 0.5 && !arm && fract(y * 7.0) < 0.35) col = uTrim;
    if (trimEdge) col = uTrim; // gola, punho da manga e borda da regata
  } else {
    // Calçado: tênis, chinelo (sola e tira no peito do pé), bota ou descalço.
    bool foot = uShoe == 0 ? y < ${OUTFIT.shoe.toFixed(3)} : uShoe == 2 ? y < 0.24 : uShoe == 1 ? (y < 0.018 || (y > 0.034 && y < 0.052 && vBind.z > 0.0 && vBind.z < 0.1)) : false;
    // Parte de baixo; cueca e sunga sobem nos lados (perna cavada).
    float lo = uBot.x + uBot.z * smoothstep(0.03, 0.15, ax);
    bool bottom = y >= lo && y < uBot.y;
    // Cueca e sunga (corte > 0,06; a fralda não): elástico na cintura e debrum escuro na perna.
    bool elastic = uBot.z > 0.06 && y > uBot.y - 0.016;
    bool piping = uBot.z > 0.06 && y < lo + 0.006;
    bool sock = y >= uSock.x && y < uSock.y;
    if (foot) col = uShoes;
    else if (bottom) {
      col = uShorts;
      vec2 p = vec2(vBind.z > 0.0 ? vBind.x : -vBind.x, y);
      if (elastic) p = vec2(1e3); // estampa não passa no elástico
      if (uPattern == 1 && fract(y * 16.0) < 0.45) col = uPatternCol;
      else if (uPattern == 2) {
        vec2 q = (fract(p / 0.042) - 0.5) * 2.8;
        q.y += 0.35;
        float h = q.x * q.x + q.y * q.y - 1.0;
        if (h * h * h - q.x * q.x * q.y * q.y * q.y < 0.0) col = uPatternCol;
      } else if (uPattern == 3) {
        vec2 c = floor(p / 0.055);
        vec2 r = fract(sin(vec2(dot(c, vec2(127.1, 311.7)), dot(c, vec2(269.5, 183.3)))) * 43758.5453);
        float d = length(fract(p / 0.055) - 0.3 - 0.4 * r);
        if (d < 0.2) col = d > 0.11 ? uPatternCol : col * 0.78;
      } else if (uPattern == 4) {
        vec2 c = floor(p / 0.035);
        if (mod(c.x + c.y, 2.0) > 0.5) col = mix(col, uPatternCol, 0.55);
      } else if (uPattern == 5) {
        vec2 q = fract(p / 0.05) - 0.5;
        if (dot(q, q) < 0.05) col = uPatternCol;
      }
      if (elastic) col = uTrim;
      else if (piping) col *= 0.45;
    } else if (sock) col = uSock.z > 0.5 && fract(y * 25.0) < 0.5 ? uTrim : uSocks;
    else if (y >= ${OUTFIT.neck.toFixed(3)}) {${FACE_GLSL}}
  }
  diffuseColor.rgb *= col;
}`,
      );
    toonShader(s, m);
  };
  return m;
}

const anchors = new WeakMap<THREE.BufferGeometry, THREE.Vector3>();
/**
 * Osso Head no espaço da pose de ligação (o do shader), pela caixa dos vértices da cabeça:
 * topo a 0.225 m e nuca a 0.09 m dele (medido). Uma vez por geometria.
 */
function headAnchor(m: THREE.SkinnedMesh, bind: THREE.Matrix4): THREE.Vector3 {
  let a = anchors.get(m.geometry);
  if (a) return a;
  const hi = m.skeleton.bones.findIndex((b) => b.name === 'Head');
  const pos = m.geometry.attributes.position!;
  const si = m.geometry.attributes.skinIndex!;
  const sw = m.geometry.attributes.skinWeight!;
  const box = new THREE.Box3();
  const p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    let w = 0;
    for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === hi) w += sw.getComponent(i, k);
    if (w > 0.5) box.expandByPoint(p.fromBufferAttribute(pos, i).applyMatrix4(bind));
  }
  a = box.isEmpty() ? new THREE.Vector3(0, 99, 0) : new THREE.Vector3(0, box.max.y - 0.225, box.min.z + 0.09);
  anchors.set(m.geometry, a);
  return a;
}

const arms = new WeakMap<THREE.BufferGeometry, THREE.Vector2>();
/** Eixo do braço na pose T (y, z), pela média dos vértices do braço: o obeso engorda em volta dele. */
function armAxis(m: THREE.SkinnedMesh, bind: THREE.Matrix4): THREE.Vector2 {
  let a = arms.get(m.geometry);
  if (a) return a;
  const pos = m.geometry.attributes.position!;
  const p = new THREE.Vector3();
  let n = 0;
  let y = 0;
  let z = 0;
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i).applyMatrix4(bind);
    if (Math.abs(p.x) > 0.3 && Math.abs(p.x) < 0.42 && p.y > 1.2) {
      y += p.y;
      z += p.z;
      n++;
    }
  }
  a = n ? new THREE.Vector2(y / n, z / n) : new THREE.Vector2(1.38, -0.03);
  arms.set(m.geometry, a);
  return a;
}

/** Folga (m) em volta do boneco para o culling: deitado ou rolando ele se estende ~1 m para o lado. */
const CULL_PAD = 1.3;
/** Esfera do boneco em pé, no espaço local da malha, aumentada por CULL_PAD. */
export function fighterSphere(root: THREE.Object3D, m: THREE.SkinnedMesh): THREE.Sphere {
  root.updateMatrixWorld(true);
  m.computeBoundingSphere();
  const s = m.boundingSphere!.clone();
  s.radius += CULL_PAD / m.matrixWorld.getMaxScaleOnAxis();
  return s;
}

/** Centro das metades esquerda (+X) e direita da malha da sobrancelha, no espaço do modelo. */
function browCenters(root: THREE.Object3D, m: THREE.SkinnedMesh): { l: THREE.Vector3; r: THREE.Vector3 } | null {
  const b0 = m.skeleton.bones[0];
  const ib0 = m.skeleton.boneInverses[0];
  if (!b0 || !ib0) return null;
  root.updateMatrixWorld(true);
  const bind = b0.matrixWorld.clone().multiply(ib0).multiply(m.bindMatrix);
  const pos = m.geometry.attributes.position!;
  const l = new THREE.Box3();
  const r = new THREE.Box3();
  const p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i).applyMatrix4(bind);
    (p.x > 0 ? l : r).expandByPoint(p);
  }
  if (l.isEmpty() || r.isEmpty()) return null;
  return { l: l.getCenter(new THREE.Vector3()), r: r.getCenter(new THREE.Vector3()) };
}

const _p = new THREE.Quaternion();
const _r = new THREE.Quaternion();
const _x = new THREE.Vector3();

/** Cópia de cada clipe (compartilhada como os originais) para o mixer fazer fade de um clipe para ele mesmo. */
export class SkinnedFighter {
  readonly object: THREE.Object3D;
  private readonly mixer: THREE.AnimationMixer;
  private readonly asset: FighterAsset;
  private readonly driver: AnimDriver;
  /** Ossos da pose de pulo: [osso, ângulo em torno do X do modelo com tuck = 1]. */
  private readonly tuckBones: [THREE.Object3D, number][];
  private readonly hipTilt: THREE.Object3D | undefined;
  private readonly upperArms: [THREE.Object3D, number][];
  /** Abre os braços para fora (rad) por cima do clipe: o obeso não enfia o braço na barriga. */
  armSpread = 0;
  private readonly overridden: [THREE.Object3D, THREE.Quaternion][] = [];
  /** Centro de cada sobrancelha do modelo (pose de ligação, espaço do modelo); a original fica escondida. */
  readonly brows: { l: THREE.Vector3; r: THREE.Vector3 } | null = null;

  constructor(a: FighterAsset, body: THREE.MeshToonMaterial, hair: THREE.Material, eyes: THREE.Material, outline: THREE.Material, width: number) {
    this.asset = a;
    this.object = cloneSkinned(a.scene);
    const meshes: THREE.SkinnedMesh[] = [];
    this.object.traverse((o) => {
      if (o instanceof THREE.SkinnedMesh) meshes.push(o);
    });
    for (const m of meshes) {
      m.userData.shared = true; // geometria é do asset: não descartar por lutador
      // Esfera fixa e folgada em volta do boneco (deitado, rolando, bandeira): com culling, quem está fora
      // da tela ou atrás da câmera não desenha corpo nem sombra. A esfera da pose T cortava o boneco deitado.
      m.boundingSphere = fighterSphere(this.object, m);
      if (m.name === 'SuperHero_Male') {
        m.material = body;
        m.castShadow = true;
        // Espaço do modelo na pose de ligação: a desquantização da malha está nas inverse bind matrices,
        // então posição real = osso·inversa·bindMatrix·position (com o boneco na origem).
        this.object.updateMatrixWorld(true);
        const b0 = m.skeleton.bones[0];
        const ib0 = m.skeleton.boneInverses[0];
        const u = body.userData.uniforms as { uBind: { value: THREE.Matrix4 }; uBindInv: { value: THREE.Matrix4 }; uHead: { value: THREE.Vector3 }; uArm: { value: THREE.Vector2 } };
        if (b0 && ib0) u.uBind.value.copy(b0.matrixWorld).multiply(ib0).multiply(m.bindMatrix);
        u.uBindInv.value.copy(u.uBind.value).invert();
        u.uHead.value.copy(headAnchor(m, u.uBind.value));
        u.uArm.value.copy(armAxis(m, u.uBind.value));
        smoothOutlineNormals(m.geometry);
        // Pele em modo "attached": a escala real vem dos ossos; a do nó da malha (que o shader do contorno lê) não conta.
        outline.userData.geoScale = u.uBind.value.getMaxScaleOnAxis() / m.matrixWorld.getMaxScaleOnAxis();
        // Contorno acompanha o corpo moldado (mesmos uniforms; o material do contorno é deste lutador).
        const before = outline.onBeforeCompile.bind(outline);
        outline.onBeforeCompile = (sh, r) => {
          before(sh, r);
          shapeVertex(sh, body.userData.uniforms as Record<string, THREE.IUniform>);
        };
        outline.customProgramCacheKey = () => 'outline-shaped';
        const hull = new THREE.SkinnedMesh(m.geometry, outline);
        hull.bind(m.skeleton, m.bindMatrix);
        hull.userData.shared = true;
        hull.boundingSphere = m.boundingSphere;
        m.parent?.add(hull);
      } else if (m.name === 'Eyebrows') {
        // Sobrancelha do modelo é fina e parada: o lutador ganha uma de nanquim que muda com a expressão.
        this.brows = browCenters(this.object, m);
        m.visible = false;
      } else {
        m.material = m.name === 'Eyes' ? eyes : hair;
      }
    }
    this.object.scale.set(width, 1, width);
    this.mixer = new THREE.AnimationMixer(this.object);
    const bones = new Map<string, THREE.Object3D>();
    this.object.traverse((o) => bones.set(o.name, o));
    this.driver = new AnimDriver(this.mixer, this.asset.clips, this.object, (n) => bones.get(n));
    // Ordem pai → filho: a canela gira depois da coxa já girada.
    const tuck: [string, number][] = [['thigh_r', -1.5], ['calf_r', 1.7], ['thigh_l', -0.5], ['calf_l', 0.9], ['lowerarm_l', -0.7], ['lowerarm_r', -0.7]];
    this.tuckBones = tuck.flatMap(([n, a]) => {
      const b = this.object.getObjectByName(n);
      return b ? [[b, a] as [THREE.Object3D, number]] : [];
    });
    this.hipTilt = this.object.getObjectByName('spine_01');
    this.upperArms = ([['upperarm_l', 1], ['upperarm_r', -1]] as const).flatMap(([n, side]) => {
      const b = this.object.getObjectByName(n);
      return b ? [[b, side] as [THREE.Object3D, number]] : [];
    });
  }

  bone(name: string): THREE.Object3D | undefined {
    return this.object.getObjectByName(name);
  }

  /**
   * Prende `obj` ao osso de forma que, na pose de ligação, ele fique em `pos` (espaço do modelo)
   * com a orientação `quat` (espaço do modelo). Chamar antes de tocar qualquer clipe.
   */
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

  /** Posição de um osso na pose de ligação, no espaço do modelo. */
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

  apply(pick: AnimPick, dt: number, motion?: Motion): void {
    // O mixer só reescreve o osso quando o valor do clipe muda: com o tempo parado, o ajuste do
    // quadro anterior ficaria acumulando. Desfaz antes de atualizar.
    for (let i = this.overridden.length - 1; i >= 0; i--) this.overridden[i]![0].quaternion.copy(this.overridden[i]![1]);
    this.overridden.length = 0;
    this.driver.apply(pick, dt, motion);
    if (this.armSpread) {
      this.object.updateMatrixWorld(true);
      this.object.getWorldQuaternion(_r);
      _x.set(0, 0, 1).applyQuaternion(_r);
      for (const [bone, side] of this.upperArms) this.rotateWorld(bone, _r.setFromAxisAngle(_x, side * this.armSpread));
    }
    if (pick.tuck) {
      this.object.updateMatrixWorld(true);
      this.object.getWorldQuaternion(_r);
      _x.set(1, 0, 0).applyQuaternion(_r);
      for (const [bone, a] of this.tuckBones) this.rotateWorld(bone, _r.setFromAxisAngle(_x, a * pick.tuck));
    }
    if (pick.recoil && this.hipTilt) {
      // Bloqueio segurando o golpe: o tronco vai para trás (eixo X do modelo; negativo = para trás, frente é +Z).
      this.object.updateMatrixWorld(true);
      this.object.getWorldQuaternion(_r);
      _x.set(1, 0, 0).applyQuaternion(_r);
      this.rotateWorld(this.hipTilt, _r.setFromAxisAngle(_x, -0.25 * pick.recoil));
    }
  }

  /** Aplica uma rotação de mundo `q` ao osso: L' = P⁻¹·q·P·L. */
  private rotateWorld(bone: THREE.Object3D, q: THREE.Quaternion): void {
    if (!bone.parent) return;
    this.overridden.push([bone, bone.quaternion.clone()]);
    bone.parent.getWorldQuaternion(_p);
    const pInv = _p.clone().invert();
    bone.quaternion.premultiply(pInv.multiply(q).multiply(_p));
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.object);
  }
}
