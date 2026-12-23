import type { Box } from '@torcidas/shared';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { tintaToon } from './veiculosTripo';

// Carros estacionados e ônibus, no traço de desenho do jogo (Tripo, scripts/build-veiculos.mjs, `toon-*`).

/** De que arquivo sai cada modelo do mapa. */
export const ARQUIVO: Partial<Record<NonNullable<Box['modelo']>, string>> = { gol: 'hatch', fiesta: 'hatch', tiggo: 'hatch', civic: 'hatch', picape: 'picape', kombi: 'kombi', onibus: 'onibus' };

/** Cor de carro de desenho: mais viva, e o preto vira grafite para a forma não sumir. */
export function corViva(cor: string): THREE.Color {
  const c = new THREE.Color(cor);
  const h = c.getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
  const [s, l] = h.s < 0.12 ? [0.1, Math.max(h.l, 0.27)] : [Math.min(1, h.s * 1.3), Math.min(0.62, Math.max(h.l, 0.42))];
  return c.setHSL(h.s < 0.12 ? 0.62 : h.h, s, l, THREE.SRGBColorSpace);
}

/**
 * Uma malha instanciada por modelo e por pedaço de 125 m (o que está fora da tela não desenha), com a cor de cada
 * carro na instância. Entram as caixas 'carro' e 'onibus' com `modelo`.
 */
export function addEstacionados(scene: THREE.Scene, boxes: readonly Box[]): void {
  const grupos = new Map<string, Box[]>();
  for (const b of boxes) {
    const arquivo = (b.kind === 'carro' || b.kind === 'onibus') && b.modelo && ARQUIVO[b.modelo];
    if (!arquivo) continue;
    const k = `${arquivo}|${Math.floor(b.x / 125)}|${Math.floor(b.z / 125)}`;
    (grupos.get(k) ?? grupos.set(k, []).get(k)!).push(b);
  }
  for (const arquivo of new Set([...grupos.keys()].map((k) => k.split('|')[0]!))) {
    new GLTFLoader()
      .loadAsync(`${import.meta.env.BASE_URL}models/veiculo-toon-${arquivo}.glb`)
      .then(({ scene: model }) => {
        // Lataria e rodas numa malha só: parado, nada gira.
        const partes: THREE.BufferGeometry[] = [];
        let map: THREE.Texture | null = null;
        model.updateMatrixWorld(true);
        model.traverse((o) => {
          if (!(o instanceof THREE.Mesh)) return;
          partes.push((o.geometry as THREE.BufferGeometry).clone().applyMatrix4(o.matrixWorld));
          map ??= (o.material as THREE.MeshStandardMaterial).map;
        });
        const geo = mergeGeometries(partes)!;
        const mat = tintaToon(map);
        for (const [k, lista] of grupos) {
          if (!k.startsWith(`${arquivo}|`)) continue;
          const inst = new THREE.InstancedMesh(geo, mat, lista.length);
          lista.forEach((b, i) => {
            // Comprido em x: deitado. Metade de cada lado, pela posição (estável entre partidas); ônibus, com a porta para o estádio.
            const vira = b.kind === 'onibus' ? b.x < 0 : Math.round(Math.abs(b.x * 7 + b.z * 3)) % 2;
            inst.setMatrixAt(i, new THREE.Matrix4().makeRotationY((b.hw > b.hd ? Math.PI / 2 : 0) + (vira ? Math.PI : 0)).setPosition(b.x, 0, b.z));
            inst.setColorAt(i, corViva(b.color));
          });
          inst.castShadow = inst.receiveShadow = true;
          scene.add(inst);
        }
      })
      .catch((e: unknown) => console.warn(`[torcidas] veiculo-toon-${arquivo}.glb indisponível`, e));
  }
}
