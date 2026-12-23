import { GRAMADO, type GameMap, type TeamSide, TORCIDAS, TUNEL } from '@torcidas/shared';
import * as THREE from 'three';
import { toonMaterial } from './toon';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Arquibancada do Castelão: degraus de concreto e uma cadeira por lugar, nas cores das duas torcidas.

type Estadio = GameMap['stadium'];
/** Um trecho da volta: [ângulo inicial, comprimento], com 0 no norte (+z) crescendo para +x. */
export type Trecho = [number, number];

/** Beira do campo, em fração do oval. */
export const beira = (S: Estadio) => S.gramado ?? GRAMADO;
/** Altura da mureta da beira do campo (m). */
export const PE = 1.2;
/** Quantas fileiras de 65 cm cabem no lado mais apertado. */
export const fileiras = (S: Estadio) => Math.min(22, Math.floor(((0.98 - beira(S)) * S.rz) / 0.65));
const degrau = (S: Estadio) => Math.min(0.9, (S.h - 1 - PE) / fileiras(S));
/** Altura da última fileira: dali até a cobertura é parede. */
export const topo = (S: Estadio) => PE + fileiras(S) * degrau(S);
/** Fileiras que o túnel corta. */
export const cortadas = (S: Estadio) => Math.ceil((TUNEL.h + 0.3 - PE) / degrau(S));
/** Raio (fração do oval) da frente da fileira `k`. */
const raio = (S: Estadio, k: number) => beira(S) + ((0.98 - beira(S)) * k) / fileiras(S);
/** Altura e raio de onde a arquibancada passa por cima dos túneis. */
export const corteTunel = (S: Estadio) => ({ y: PE + cortadas(S) * degrau(S), r: raio(S, cortadas(S)) });

/** Degraus das fileiras k0 a k1, na escala do estádio. */
export function degraus(S: Estadio, k0: number, k1: number, [a, len]: Trecho): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  for (let k = k0; k < k1; k++) pts.push(new THREE.Vector2(raio(S, k), PE + k * degrau(S)), new THREE.Vector2(raio(S, k), PE + (k + 1) * degrau(S)));
  pts.push(new THREE.Vector2(raio(S, k1), PE + k1 * degrau(S)));
  const liso = new THREE.LatheGeometry(pts, Math.ceil((len / (Math.PI * 2)) * 96), a, len).scale(S.rx, 1, S.rz);
  const geo = liso.toNonIndexed(); // quina viva em cada degrau
  liso.dispose();
  geo.computeVertexNormals();
  return geo;
}

/** Setores da volta: entre dois, um corredor de 1,4 m. */
const SETORES = 24;
const PEDACOS = 8;
interface Lugar {
  m: THREE.Matrix4;
  cor: THREE.Color;
}

/** Onde vai cada cadeira, separado por pedaço da volta (o que está atrás da câmera não é desenhado). */
export function lugares(S: Estadio, teams: readonly [TeamSide, TeamSide]): Lugar[][] {
  const out: Lugar[][] = Array.from({ length: PEDACOS }, () => []);
  const volta = Math.PI * 2;
  const cores = teams.map((t) => TORCIDAS[t].cores.map((c) => new THREE.Color(c)));
  const o = new THREE.Object3D();
  for (let k = 0; k < fileiras(S); k++) {
    const r = raio(S, k + 0.55);
    for (let a = 0; a < volta; ) {
      const metro = 1 / (r * Math.hypot(Math.cos(a) * S.rx, Math.sin(a) * S.rz)); // radianos por metro aqui
      const [x, z] = [Math.sin(a) * r * S.rx, Math.cos(a) * r * S.rz];
      const setor = Math.floor((a / volta) * SETORES);
      const noSetor = Math.abs(a - Math.round((a / volta) * SETORES) * (volta / SETORES)) / metro;
      const noTunel = k < cortadas(S) + 1 && Math.min(Math.abs(x), Math.abs(z)) < TUNEL.hw + 1.4;
      if (noSetor > 0.7 && !noTunel) {
        o.position.set(x, PE + (k + 1) * degrau(S), z);
        o.rotation.y = Math.atan2(-Math.sin(a) / S.rx, -Math.cos(a) / S.rz); // de frente para o campo
        o.updateMatrix();
        // Metade de cada torcida, do lado da base dela; os setores alternam as duas cores.
        out[Math.floor((a / volta) * PEDACOS)]!.push({ m: o.matrix.clone(), cor: cores[x < 0 ? 0 : 1]![setor % 2]! });
      }
      a += metro;
    }
  }
  return out;
}

/** Assento e encosto, só as faces que dá para ver do campo e de cima. */
function cadeira(): THREE.BufferGeometry {
  const face = (w: number, h: number) => new THREE.PlaneGeometry(w, h);
  return mergeGeometries([
    face(0.8, 0.5).rotateX(-Math.PI / 2).translate(0, 0.42, 0.02),
    face(0.8, 0.14).translate(0, 0.35, 0.27),
    face(0.8, 0.55).rotateX(-0.15).translate(0, 0.72, -0.24),
    face(0.8, 0.55).rotateY(Math.PI).rotateX(-0.15).translate(0, 0.72, -0.3),
    face(0.8, 0.08).rotateX(-Math.PI / 2).translate(0, 0.99, -0.31),
  ])!;
}

/** Põe as cadeiras na cena. `cadeirasVisiveis` esconde todas quando ninguém pode vê-las. */
export function addCadeiras(scene: THREE.Scene, S: Estadio, teams: readonly [TeamSide, TeamSide]): void {
  const g = new THREE.Group();
  g.name = 'cadeiras';
  g.position.set(S.x, 0, S.z);
  scene.add(g);
  const mat = toonMaterial(0xffffff);
  const geo = cadeira();
  for (const l of lugares(S, teams)) {
    const inst = new THREE.InstancedMesh(geo, mat, l.length);
    l.forEach(({ m, cor }, i) => {
      inst.setMatrixAt(i, m);
      inst.setColorAt(i, cor);
    });
    inst.receiveShadow = true;
    g.add(inst);
  }
}

/** De fora do estádio a fachada tapa tudo: só desenha as cadeiras com a câmera lá dentro, na boca do túnel ou acima do teto. */
export function cadeirasVisiveis(scene: THREE.Scene, S: Estadio, cam: THREE.Vector3): void {
  const g = scene.getObjectByName('cadeiras');
  if (g) g.visible = cam.y > S.h || Math.hypot((cam.x - S.x) / S.rx, (cam.z - S.z) / S.rz) < 1.25;
}
