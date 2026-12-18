import * as THREE from 'three';
import { windShader } from './vegetation';

// Visual de HQ dos lutadores: sombra chapada matizada, aro de luz na silhueta e traço de nanquim
// com espessura constante na tela (ver docs/plano-personagens-hq.md, Fase 1).

/** Cor da sombra (multiplica a luz direta): fria e saturada, a pele não vira barro como no cinza. */
const SHADE = 'vec3(0.56, 0.47, 0.72)';

/** Dois tons com borda nítida e antisserrilhada (fwidth), no lugar da rampa cinza de textura. */
const GRADIENT_GLSL = `
vec3 getGradientIrradiance(vec3 normal, vec3 lightDirection) {
  float x = dot(normal, lightDirection) * 0.5 + 0.5;
  float fw = fwidth(x) * 0.5;
  return mix(${SHADE}, vec3(1.0), smoothstep(0.52 - fw, 0.52 + fw, x));
}`;

const NO_RIM = new THREE.Color(0);

/** Sombra de HQ e aro de luz (`material.userData.rim`, cor somada na borda; sem ela, nada) num MeshToonMaterial. */
export function toonShader(s: THREE.WebGLProgramParametersWithUniforms, m: THREE.Material): void {
  s.uniforms.uRim = { value: (m.userData.rim as THREE.Color | undefined) ?? NO_RIM };
  s.fragmentShader = s.fragmentShader
    .replace('#include <gradientmap_pars_fragment>', GRADIENT_GLSL)
    .replace('#include <common>', '#include <common>\nuniform vec3 uRim;')
    .replace(
      '#include <opaque_fragment>',
      'outgoingLight += uRim * smoothstep(0.62, 0.7, 1.0 - saturate(dot(normalize(vViewPosition), normal)));\n#include <opaque_fragment>',
    );
}

export function toonMaterial(color: THREE.ColorRepresentation): THREE.MeshToonMaterial {
  const m = new THREE.MeshToonMaterial({ color });
  m.onBeforeCompile = (s) => toonShader(s, m);
  return m;
}

/** Traço como fração da altura da tela: ~3,2 px a 1080p, perto ou longe da câmera. */
const OUTLINE_SCREEN = 0.003;

/**
 * Contorno de casca invertida: a malha de trás, inflada pela normal o bastante para dar a mesma
 * espessura na tela em qualquer distância. `smooth` usa o atributo `outlineNormal` (normais médias
 * por posição, ver `smoothOutlineNormals`) para a casca não rachar nas quinas.
 * `userData.geoScale`: escala da geometria até metros quando a malha é quantizada (glTF).
 */
export function outlineMaterial(color: number, smooth = false): THREE.MeshBasicMaterial {
  // Fora do tone mapping: a cor do time sai pura (o ACES lavava o azul e o vermelho do contorno).
  const m = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide, toneMapped: false });
  m.onBeforeCompile = (s) => {
    s.uniforms.uGeoScale = { value: (m.userData.geoScale as number | undefined) ?? 1 };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uGeoScale;${smooth ? '\nattribute vec3 outlineNormal;' : ''}`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
{
  vec3 sc = vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz)) * uGeoScale;
  float depth = max(0.2, -(modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0)).z);
  float w = clamp(depth * ${(OUTLINE_SCREEN * 2).toFixed(4)} / projectionMatrix[1][1], 0.007, 0.06);
  transformed += normalize(${smooth ? 'outlineNormal' : 'normal'}) * w / sc;
}`,
      );
  };
  m.customProgramCacheKey = () => (smooth ? 'outline-smooth' : 'outline');
  return m;
}

/**
 * Contorno de aliado na cor da torcida: a mais saturada das duas, fugindo do vermelho (que é do inimigo) e
 * clareada para ler no escuro. Torcida sem cor (preto e branco) fica com branco.
 */
export function allyOutline(cores: readonly [string, string]): number {
  const hsl = { h: 0, s: 0, l: 0 };
  let best: THREE.Color | null = null;
  let score = 0.2;
  for (const c of cores) {
    const col = new THREE.Color(c);
    col.getHSL(hsl);
    const reddish = hsl.h < 0.1 || hsl.h > 0.92;
    const sc = hsl.s * (reddish ? 0.3 : 1) * (hsl.l > 0.08 && hsl.l < 0.95 ? 1 : 0);
    if (sc > score) {
      score = sc;
      best = col;
    }
  }
  if (!best) return 0xffffff;
  best.getHSL(hsl);
  return best.setHSL(hsl.h, Math.max(hsl.s, 0.7), Math.max(hsl.l, 0.55)).getHex();
}

/** Normal média dos vértices na mesma posição (costuras de UV e quinas), para a casca do contorno. */
export function smoothOutlineNormals(g: THREE.BufferGeometry): void {
  if (g.attributes.outlineNormal) return;
  const pos = g.attributes.position!;
  const nor = g.attributes.normal;
  if (!nor) return;
  const sum = new Map<string, THREE.Vector3>();
  const key = (i: number) => `${pos.getX(i).toFixed(4)},${pos.getY(i).toFixed(4)},${pos.getZ(i).toFixed(4)}`;
  const n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const k = key(i);
    let s = sum.get(k);
    if (!s) sum.set(k, (s = new THREE.Vector3()));
    s.add(n.fromBufferAttribute(nor, i));
  }
  const out = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const s = sum.get(key(i))!;
    n.copy(s).normalize();
    out.set([n.x, n.y, n.z], i * 3);
  }
  g.setAttribute('outlineNormal', new THREE.BufferAttribute(out, 3));
}

/**
 * Cenário no traço dos lutadores (Fase 5): troca os MeshStandardMaterial por toon com a mesma cor,
 * textura e transparência. Material compartilhado continua compartilhado (cache por material).
 */
export function toonifyScene(root: THREE.Object3D): void {
  const done = new Map<THREE.Material, THREE.MeshToonMaterial>();
  root.traverse((o) => {
    // `userData.pbr`: lataria e vidro ficam PBR (refletem o céu do scene.environment).
    if (!(o instanceof THREE.Mesh) || !(o.material instanceof THREE.MeshStandardMaterial) || o.material.userData.pbr) return;
    const src = o.material;
    let m = done.get(src);
    if (!m) {
      m = toonMaterial(src.color);
      m.setValues({
        map: src.map,
        emissive: src.emissive,
        emissiveMap: src.emissiveMap,
        emissiveIntensity: src.emissiveIntensity,
        transparent: src.transparent,
        opacity: src.opacity,
        side: src.side,
        depthWrite: src.depthWrite,
        alphaTest: src.alphaTest,
        vertexColors: src.vertexColors,
        // Sombra gravada pela face iluminada: pela de trás (padrão do three), a parede de costas para o sol fazia sombra nela mesma e piscava.
        shadowSide: src.side === THREE.FrontSide ? THREE.FrontSide : null,
      });
      if (src.userData.wind) {
        // Folhagem: toon + vento no vertex shader (vegetation.ts).
        const tm = m;
        tm.onBeforeCompile = (sh) => {
          toonShader(sh, tm);
          windShader(sh);
        };
        tm.customProgramCacheKey = () => 'toon-wind';
      }
      done.set(src, m);
      src.dispose();
    }
    o.material = m;
  });
}
