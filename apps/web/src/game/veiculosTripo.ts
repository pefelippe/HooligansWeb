import type { Box, VehicleKind } from '@torcidas/shared';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { toonMaterial, toonShader } from './toon';

// Veículos modelados no Tripo (scripts/build-veiculos.mjs): um nó por parte que se mexe e a lataria num
// verde-chave, que o shader troca pela cor de cada veículo. Sem o arquivo, valem os modelos de código (carViews.ts).

export const TRIPO_KINDS = ['carro', 'moto', 'tanque', 'helicoptero'] as const satisfies readonly VehicleKind[];

interface Asset {
  /** Geometria de cada parte, em volta do próprio pivô, e onde o pivô fica. */
  partes: Map<string, { geo: THREE.BufferGeometry; pos: THREE.Vector3 }>;
  map: THREE.Texture;
  mats: Map<string, THREE.Material>;
}
const assets = new Map<VehicleKind, Asset>();
let loading: Promise<void> | null = null;

/** Carrega os modelos uma vez só (resolve mesmo se algum faltar). */
export function loadVeiculos(): Promise<void> {
  const loader = new GLTFLoader();
  return (loading ??= Promise.all(
    TRIPO_KINDS.map((kind) =>
      loader
        .loadAsync(`${import.meta.env.BASE_URL}models/veiculo-${kind}.glb`)
        .then(({ scene }) => {
          const partes: Asset['partes'] = new Map();
          let map: THREE.Texture | null = null;
          scene.traverse((o) => {
            if (!(o instanceof THREE.Mesh)) return;
            partes.set(o.name, { geo: o.geometry as THREE.BufferGeometry, pos: o.position.clone() });
            map ??= (o.material as THREE.MeshStandardMaterial).map;
          });
          if (map) assets.set(kind, { partes, map, mats: new Map() });
        })
        .catch((e: unknown) => console.warn(`[torcidas] veiculo-${kind}.glb indisponível`, e)),
    ),
  ).then(() => undefined));
}

/** Toon com a textura do modelo e o verde-chave trocado pela cor, mantendo o claro e escuro pintado. Sem `color`, vale a cor de cada instância. */
function tintaToon(map: THREE.Texture | null, color?: THREE.Color): THREE.Material {
    const t = toonMaterial(0xffffff);
    t.map = map;
    t.onBeforeCompile = (s) => {
      toonShader(s, t);
      if (color) s.uniforms.uPaint = { value: color };
      // A cor da instância é a tinta, não um filtro por cima de tudo.
      else s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', '');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', color ? '#include <common>\nuniform vec3 uPaint;' : '#include <common>\n#define uPaint vColor.rgb').replace(
        '#include <map_fragment>',
        `#include <map_fragment>
{
  vec3 c = diffuseColor.rgb;
  float o = max(c.r, c.b);
  float verde = smoothstep(0.1, 0.35, (c.g - o) / max(c.g, 0.001)) * smoothstep(0.015, 0.06, c.g); // quase preto é pneu, não tinta
  // O brilho pintado (verde mais claro) vira um pouco de branco; a sombra pintada escurece a cor.
  diffuseColor.rgb = mix(c, uPaint * clamp(c.g / 0.5, 0.35, 1.25) + vec3(0.25 * o), verde);
}`,
      );
    };
    t.customProgramCacheKey = () => (color ? 'veiculo-tripo' : 'veiculo-tripo-inst');
    return t;
}

function pintura(a: Asset, color: THREE.Color): THREE.Material {
  const key = color.getHexString();
  let m = a.mats.get(key);
  if (!m) a.mats.set(key, (m = tintaToon(a.map, color)));
  return m;
}

/**
 * Carros estacionados (caixas 'carro' com `modelo`): uma malha instanciada por modelo e por pedaço de 200 m
 * (o que está fora da tela não desenha), com a cor de cada carro na instância.
 */
export function addEstacionados(scene: THREE.Scene, boxes: readonly Box[]): void {
  const grupos = new Map<string, Box[]>();
  for (const b of boxes) {
    if (b.kind !== 'carro' || !b.modelo) continue;
    const k = `${b.modelo}|${Math.round(b.x / 200)}|${Math.round(b.z / 200)}`;
    (grupos.get(k) ?? grupos.set(k, []).get(k)!).push(b);
  }
  for (const modelo of new Set([...grupos.values()].map((l) => l[0]!.modelo!))) {
    new GLTFLoader()
      .loadAsync(`${import.meta.env.BASE_URL}models/veiculo-parado-${modelo}.glb`)
      .then(({ scene: model }) => {
        const fonte = model.getObjectByProperty('isMesh', true) as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
        const mat = tintaToon(fonte.material.map);
        for (const [k, lista] of grupos) {
          if (!k.startsWith(`${modelo}|`)) continue;
          const inst = new THREE.InstancedMesh(fonte.geometry, mat, lista.length);
          lista.forEach((b, i) => {
            // Comprido em x: deitado na rua leste-oeste. Metade de cada lado, pela posição (estável entre partidas).
            const vira = Math.round(Math.abs(b.x * 7 + b.z * 3)) % 2 ? Math.PI : 0;
            inst.setMatrixAt(i, new THREE.Matrix4().makeRotationY((b.hw > b.hd ? Math.PI / 2 : 0) + vira).setPosition(b.x, 0, b.z));
            inst.setColorAt(i, new THREE.Color(b.color));
          });
          inst.castShadow = inst.receiveShadow = true;
          scene.add(inst);
        }
      })
      .catch((e: unknown) => console.warn(`[torcidas] veiculo-parado-${modelo}.glb indisponível`, e));
  }
}

/** Cada parte num grupo já no lugar (o giro é do grupo); null se o modelo não carregou. */
export function partesTripo(kind: VehicleKind, color: THREE.Color): Record<string, THREE.Group> | null {
  const a = assets.get(kind);
  if (!a) return null;
  const mat = pintura(a, color);
  const out: Record<string, THREE.Group> = {};
  for (const [nome, { geo, pos }] of a.partes) {
    const g = new THREE.Group();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = !nome.startsWith('roda') || kind === 'moto'; // a sombra da lataria já cobre a roda do carro
    mesh.receiveShadow = true;
    g.add(mesh);
    g.position.copy(pos);
    out[nome] = g;
  }
  return out;
}

/** x da lataria na altura `y` e no comprimento `z` (para colar o escudo na lateral). */
export function lateral(parte: THREE.Group, y: number, z: number): number {
  parte.updateMatrixWorld(true);
  const hit = new THREE.Raycaster(new THREE.Vector3(5, y, z), new THREE.Vector3(-1, 0, 0)).intersectObject(parte, true)[0];
  return hit ? hit.point.x : 1;
}
