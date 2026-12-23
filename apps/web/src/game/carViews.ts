import { type Box, CAR, groundHeight, VEHICLE_SCALE, type MatchSnapshotInfo, type TeamSide, TORCIDAS, type VehicleKind } from '@torcidas/shared';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { type CarMotion, newCarMotion, stepCarMotion } from './carMotion';
import { type CombatFx } from './fx';
import { toonMaterial } from './toon';
import { corViva } from './carrosCartoon';
import { lateral, loadVeiculos, partesTripo, TRIPO_KINDS } from './veiculosTripo';
import { at, car, crestMaterial, mergeMeshes, shade, std, TAILLIGHT_MAT, tube } from './scene';

type CarInfo = NonNullable<MatchSnapshotInfo['cars']>[number];

/** Sucata: tudo queimado, fosco. */
const WRECK = new THREE.MeshStandardMaterial({ color: 0x2a2522, roughness: 0.95, metalness: 0.05 });
const LIGHT = new THREE.MeshBasicMaterial({ color: 0xfff1c4 });

/** Banco da moto (referencial dela): piloto e garupa. O lutador agachado encaixa os quadris nesta altura. */
const RIDER_Y = 1.06;
const RIDER_Z = [-0.12, -0.6];

/** Elipsoide (tanque em gota: mais gordo na frente). */
function drop(sx: number, sy: number, sz: number, fat: number): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 10, 8);
  const p = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const f = 1 + fat * p.getZ(i);
    p.setXYZ(i, p.getX(i) * sx * f, p.getY(i) * sy * f, p.getZ(i) * sz);
  }
  geo.computeVertexNormals();
  return geo;
}

type MotoPart = 'tire' | 'chrome' | 'gray' | 'dark' | 'black' | 'paint' | 'paintDark' | 'stripe' | 'tail' | 'light';
type MotoGeos = Partial<Record<MotoPart, THREE.BufferGeometry>>;
let motoGeos: { body: MotoGeos; fork: MotoGeos; wheel: MotoGeos } | undefined;

/** Peças da moto (z = frente), fundidas por material uma vez só; todas as motos usam as mesmas. */
function motoGeometries(): NonNullable<typeof motoGeos> {
  if (motoGeos) return motoGeos;
  const empty = (): Record<MotoPart, THREE.BufferGeometry[]> => ({ tire: [], chrome: [], gray: [], dark: [], black: [], paint: [], paintDark: [], stripe: [], tail: [], light: [] });
  // Três conjuntos: o corpo, o que vira com o guidão e uma roda (centrada na origem, usada duas vezes).
  const [p, f, w] = [empty(), empty(), empty()];
  const WY = 0.31;
  // Rodas: pneu, aro cromado fino, 12 raios e cubo.
  w.tire.push(at(new THREE.TorusGeometry(0.255, 0.06, 8, 20), 0, 0, 0, 0, Math.PI / 2));
  w.chrome.push(at(new THREE.TorusGeometry(0.22, 0.014, 4, 20), 0, 0, 0, 0, Math.PI / 2));
  w.chrome.push(at(new THREE.CylinderGeometry(0.05, 0.05, 0.14, 8), 0, 0, 0, 0, 0, Math.PI / 2));
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    w.chrome.push(tube([0, 0, 0], [0, Math.cos(a) * 0.22, Math.sin(a) * 0.22], 0.006, 3));
  }
  // Tanque em gota na cor, com o friso da secundária por cima.
  p.paint.push(at(drop(0.17, 0.12, 0.29, 0.25), 0, 0.93, 0.17, -0.18));
  p.stripe.push(at(drop(0.04, 0.13, 0.27, 0.25), 0, 0.93, 0.17, -0.18));
  // Banco comprido (piloto e garupa), subindo um pouco atrás.
  const seat = new THREE.BoxGeometry(0.26, 0.1, 0.72);
  const sp = seat.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < sp.count; i++) if (sp.getY(i) > 0 && sp.getZ(i) < 0) sp.setY(i, sp.getY(i) + 0.04);
  seat.computeVertexNormals();
  p.black.push(at(seat, 0, 0.91, -0.4));
  // Rabeta na cor e lanterna vermelha na ponta.
  p.paint.push(at(new THREE.BoxGeometry(0.2, 0.12, 0.5), 0, 0.84, -0.74, 0.12));
  p.tail.push(at(new THREE.BoxGeometry(0.12, 0.05, 0.03), 0, 0.9, -1.0));
  // Motor com aletas e tampa redonda; corrente até a roda de trás.
  p.dark.push(at(new THREE.BoxGeometry(0.26, 0.32, 0.5), 0, 0.47, -0.02));
  for (const y of [0.5, 0.55, 0.6, 0.65]) p.gray.push(at(new THREE.BoxGeometry(0.32, 0.015, 0.22), 0, y, 0.1));
  p.gray.push(at(new THREE.CylinderGeometry(0.08, 0.08, 0.3, 10), 0, 0.4, -0.12, 0, 0, Math.PI / 2));
  p.gray.push(tube([-0.13, WY, -0.71], [-0.13, 0.38, -0.1], 0.025, 4));
  // Quadro: tubos escuros do pescoço até a balança.
  p.dark.push(tube([0, 0.98, 0.41], [0, 0.7, -0.07], 0.03), tube([0, 0.7, -0.07], [0, 0.62, -0.35], 0.03), tube([0, 0.7, -0.07], [0, 0.34, 0.11], 0.03));
  for (const x of [-0.1, 0.1]) p.dark.push(tube([x, WY, -0.71], [x, 0.62, -0.35], 0.025));
  // Garfo cromado duplo, com as capas; para-lama dianteiro na cor.
  for (const x of [-0.07, 0.07]) {
    f.chrome.push(tube([x, 1.02, 0.41], [x, WY, 0.71], 0.022));
    f.gray.push(tube([x, 1.0, 0.45], [x, 0.76, 0.55], 0.032));
  }
  f.paint.push(new THREE.TorusGeometry(0.36, 0.03, 4, 8, 1.95).rotateZ(0.5).rotateY(-Math.PI / 2).scale(2.2, 1, 1).translate(0, WY, 0.71));
  // Escapamento cromado do motor até atrás, com ponteira.
  p.chrome.push(tube([0.17, 0.36, -0.02], [0.17, 0.4, -0.45], 0.035), tube([0.17, 0.4, -0.45], [0.17, 0.5, -0.97], 0.055, 8), tube([0.17, 0.5, -0.97], [0.17, 0.505, -1.02], 0.035, 8));
  // Guidão cromado, manoplas pretas e dois espelhos (até 1,1 m, a altura da moto).
  f.chrome.push(tube([0, 1.0, 0.42], [0, 1.06, 0.36], 0.025), tube([-0.14, 1.08, 0.34], [0.14, 1.08, 0.34], 0.018));
  for (const sx of [-1, 1]) {
    // Guidão recuado: as mãos alcançam sem deitar no tanque.
    f.chrome.push(tube([sx * 0.14, 1.08, 0.34], [sx * 0.3, 1.1, 0.2], 0.018));
    f.black.push(tube([sx * 0.28, 1.1, 0.22], [sx * 0.37, 1.11, 0.14], 0.03));
    // Pedaleiras do piloto e da garupa.
    for (const z of [0.1, -0.42]) p.black.push(tube([sx * 0.1, 0.5, z], [sx * 0.3, 0.5, z], 0.022));
    f.gray.push(tube([sx * 0.22, 1.06, 0.33], [sx * 0.27, 1.065, 0.37], 0.008, 4));
    f.black.push(at(new THREE.SphereGeometry(1, 8, 6).scale(0.05, 0.03, 0.015), sx * 0.28, 1.075, 0.375));
  }
  // Farol: aro cromado e a luz.
  f.chrome.push(at(new THREE.CylinderGeometry(0.09, 0.09, 0.08, 12), 0, 0.98, 0.53, Math.PI / 2));
  f.light.push(at(new THREE.CylinderGeometry(0.068, 0.068, 0.09, 12), 0, 0.98, 0.54, Math.PI / 2));
  // Tampa lateral embaixo do banco (o escudo vai por cima, em `moto`).
  p.paintDark.push(at(new THREE.BoxGeometry(0.24, 0.17, 0.26), 0, 0.73, -0.27));
  const fuse = (x: typeof p): MotoGeos => Object.fromEntries(Object.entries(x).filter(([, l]) => l.length).map(([k, l]) => [k, mergeGeometries(l)!]));
  motoGeos = { body: fuse(p), fork: fuse(f), wheel: fuse(w) };
  return motoGeos;
}

const CREST_MOTO = new THREE.PlaneGeometry(0.12, 0.14);

/** Moto de rua na cor (e com o escudo, se for de uma torcida). Frente em +z. */
function moto(color: string, team?: TeamSide): { g: THREE.Group; parts: Parts } {
  const g = new THREE.Group();
  const geos = motoGeometries();
  const mats: Record<MotoPart, THREE.Material> = {
    tire: std(0x17191e, 0.9),
    chrome: std(0xc8ccd2, 0.25, 0.9),
    gray: std(0x5d6670, 0.5, 0.6),
    dark: std(0x26282e, 0.7, 0.3),
    black: std(0x1d1f24, 0.8),
    paint: std(color, 0.3, 0.45),
    paintDark: std(shade(color, 0.7), 0.4, 0.4),
    stripe: std(team !== undefined ? TORCIDAS[team].cores[1] : '#f2f2f2', 0.3, 0.3),
    tail: TAILLIGHT_MAT,
    light: LIGHT,
  };
  const put = (to: THREE.Object3D, part: MotoGeos) => {
    for (const [k, geo] of Object.entries(part) as [MotoPart, THREE.BufferGeometry][]) {
      const m = new THREE.Mesh(geo, mats[k]);
      m.castShadow = k !== 'tail' && k !== 'light';
      to.add(m);
    }
  };
  put(g, geos.body);
  const fork = forkGroup([0, 1.02, 0.41], [0, 0.31, 0.71]);
  put(fork.inner, geos.fork);
  const [back, front] = [new THREE.Group(), new THREE.Group()];
  put(back, geos.wheel);
  put(front, geos.wheel);
  back.position.set(0, 0.31, -0.71);
  front.position.set(0, 0.31, 0.71);
  g.add(back, fork.group);
  fork.inner.add(front);
  if (team !== undefined) {
    for (const sx of [-1, 1]) {
      const c = new THREE.Mesh(CREST_MOTO, crestMaterial(team));
      c.position.set(sx * 0.125, 0.73, -0.27);
      c.rotation.y = (sx * Math.PI) / 2;
      g.add(c);
    }
  }
  return { g, parts: { fork, spin: [back, front], wheelRadius: 0.315, wheelbase: 1.42 } };
}

/** Garfo: gira em volta da linha da coluna de direção, de `top` a `bottom`. As peças entram em `inner`, no referencial do veículo. */
function forkGroup(top: THREE.Vector3Tuple, bottom: THREE.Vector3Tuple): Fork {
  const [group, inner] = [new THREE.Group(), new THREE.Group()];
  group.position.set(...top);
  inner.position.set(-top[0], -top[1], -top[2]);
  group.add(inner);
  return { group, inner, axis: new THREE.Vector3(...top).sub(new THREE.Vector3(...bottom)).normalize() };
}

/** Roda de carro centrada na origem (eixo em x): pneu, calota e parafusos. */
let carWheel: THREE.Group | undefined;
function carWheelModel(): THREE.Group {
  if (!carWheel) {
    carWheel = new THREE.Group();
    const add = (geo: THREE.BufferGeometry, color: number) => {
      const m = new THREE.Mesh(geo, std(color, 0.9, 0));
      m.castShadow = false; // a sombra da carroceria já cobre a roda (4 draw calls a menos por carro)
      carWheel!.add(m);
    };
    add(wheel(0.33, 0.24, 0, 0, 0), 0x17191e);
    add(at(new THREE.CylinderGeometry(0.2, 0.2, 0.26, 10), 0, 0, 0, 0, 0, Math.PI / 2), 0xc3c8d0);
    // Cinco raios: é o que deixa ver a roda girando.
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      add(at(new THREE.BoxGeometry(0.28, 0.15, 0.05), 0, Math.cos(a) * 0.1, Math.sin(a) * 0.1, a), 0x4d555f);
    }
    collapse(carWheel);
  }
  return carWheel.clone();
}

/** Quatro rodas; as da frente ficam num pivô que vira. */
function addWheels(g: THREE.Group, x: number, y: number, z: number, scale: number): Pick<Parts, 'steer' | 'spin' | 'wheels' | 'wheelRadius' | 'wheelbase'> {
  const [steer, spin]: [THREE.Object3D[], THREE.Object3D[]] = [[], []];
  const wheels = new THREE.Group();
  for (const sz of [-1, 1])
    for (const sx of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(sx * x, y, sz * z);
      const w = carWheelModel();
      w.scale.setScalar(scale);
      pivot.add(w);
      wheels.add(pivot);
      spin.push(w);
      if (sz > 0) steer.push(pivot);
    }
  g.add(wheels);
  return { steer, spin, wheels, wheelRadius: 0.33 * scale, wheelbase: z * 2 };
}

// ------------------------------------------------ veículos novos (bicicleta, Kombi, tanque, helicóptero)

type Part = 'paint' | 'cream' | 'army' | 'dark' | 'black' | 'gray' | 'glass' | 'stripe' | 'light' | 'tail';
type Geos = Partial<Record<Part, THREE.BufferGeometry>>;
type Extra = 'bicicleta' | 'van' | 'tanque' | 'helicoptero';
const geoCache = new Map<string, Geos>();

/** Peças fundidas por material, uma vez por tipo (todas as unidades usam as mesmas). */
function merged(key: string, fill: (p: Record<Part, THREE.BufferGeometry[]>) => void): Geos {
  const hit = geoCache.get(key);
  if (hit) return hit;
  const p: Record<Part, THREE.BufferGeometry[]> = { paint: [], cream: [], army: [], dark: [], black: [], gray: [], glass: [], stripe: [], light: [], tail: [] };
  fill(p);
  const out: Geos = {};
  // Caixa e cilindro têm índice, o elipsoide também; fundir pede todos iguais.
  for (const [k, list] of Object.entries(p) as [Part, THREE.BufferGeometry[]][]) if (list.length) out[k] = mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)))!;
  geoCache.set(key, out);
  return out;
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, rz = 0) => at(new THREE.BoxGeometry(w, h, d), x, y, z, rx, 0, rz);
/** Roda (cilindro deitado no eixo x). */
const wheel = (r: number, w: number, x: number, y: number, z: number) => at(new THREE.CylinderGeometry(r, r, w, 12), x, y, z, 0, 0, Math.PI / 2);
/** Disco de frente (farol), virado para +z. */
const lamp = (r: number, x: number, y: number, z: number) => at(new THREE.CylinderGeometry(r, r, 0.04, 12), x, y, z, Math.PI / 2);

const BIKE_WHEEL = () =>
  merged('bicicleta-roda', (p) => {
    p.black.push(at(new THREE.TorusGeometry(0.31, 0.035, 6, 20), 0, 0, 0, 0, Math.PI / 2));
    p.gray.push(wheel(0.05, 0.1, 0, 0, 0));
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      p.gray.push(tube([0, 0, 0], [0, Math.cos(a) * 0.29, Math.sin(a) * 0.29], 0.006, 3));
    }
  });

/** Pedivela com os dois pedais, centrada no eixo. */
const BIKE_CRANK = () =>
  merged('bicicleta-pedal', (p) => {
    p.gray.push(wheel(0.08, 0.03, 0.03, 0, 0), tube([0.08, 0, 0], [0.08, 0.11, 0], 0.012, 4), tube([-0.08, 0, 0], [-0.08, -0.11, 0], 0.012, 4));
    p.black.push(box(0.1, 0.02, 0.1, 0.14, 0.11, 0), box(0.1, 0.02, 0.1, -0.14, -0.11, 0));
  });

const BIKE_FORK = () =>
  merged('bicicleta-garfo', (p) => {
    p.gray.push(tube([0, 0.98, 0.33], [0, 0.33, 0.52], 0.02), tube([-0.2, 1.0, 0.3], [0.2, 1.0, 0.3], 0.016));
    for (const sx of [-1, 1]) {
      p.gray.push(tube([sx * 0.2, 1.0, 0.3], [sx * 0.28, 1.0, 0.18], 0.016));
      p.black.push(tube([sx * 0.26, 1.0, 0.21], [sx * 0.31, 1.0, 0.11], 0.025));
    }
    // Plaquinha da torcida no guidão.
    p.stripe.push(box(0.2, 0.12, 0.02, 0, 0.88, 0.43));
  });

const BIKE = () =>
  merged('bicicleta', (p) => {
    // Quadro na cor: tubo de cima, de baixo, do selim e as balanças até a roda de trás.
    p.paint.push(
      tube([0, 0.68, -0.14], [0, 0.88, 0.36], 0.025),
      tube([0, 0.4, 0], [0, 0.88, 0.36], 0.03),
      tube([0, 0.4, 0], [0, 0.75, -0.18], 0.025),
      tube([0, 0.33, -0.52], [0, 0.4, 0], 0.018),
      tube([0, 0.33, -0.52], [0, 0.68, -0.14], 0.018),
    );
    p.black.push(box(0.15, 0.05, 0.26, 0, 0.77, -0.2));
  });

const KOMBI = () =>
  merged('van', (p) => {
    // Saia e blusa: embaixo na cor, em cima creme; o V da frente.
    p.paint.push(box(2.1, 0.92, 5.0, 0, 0.8, 0));
    p.cream.push(box(2.04, 0.78, 4.92, 0, 1.65, 0), box(1.96, 0.1, 4.8, 0, 2.08, 0));
    p.cream.push(box(0.85, 0.14, 0.04, -0.38, 1.0, 2.51, 0, -0.45), box(0.85, 0.14, 0.04, 0.38, 1.0, 2.51, 0, 0.45));
    // Janelas: faixa dos lados, o para-brisa partido e o vidro de trás.
    p.glass.push(box(2.08, 0.46, 3.7, 0, 1.68, -0.35), box(1.6, 0.4, 0.04, 0, 1.7, -2.47));
    for (const sx of [-1, 1]) p.glass.push(box(0.86, 0.5, 0.04, sx * 0.47, 1.68, 2.47));
    // Para-choques, bagageiro, faróis redondos e lanternas.
    p.dark.push(box(2.16, 0.16, 0.16, 0, 0.5, 2.55), box(2.16, 0.16, 0.16, 0, 0.5, -2.55), box(1.4, 0.06, 2.6, 0, 2.17, -0.4));
    for (const sx of [-1, 1]) {
      p.light.push(lamp(0.11, sx * 0.72, 1.0, 2.52));
      p.tail.push(box(0.12, 0.26, 0.03, sx * 0.9, 1.0, -2.51));
    }
    // Faixa da torcida na cintura.
    p.stripe.push(box(2.12, 0.12, 5.02, 0, 1.18, 0));
  });

const TANK_HULL = () =>
  merged('tanque', (p) => {
    p.army.push(box(2.4, 0.62, 5.6, 0, 0.98, -0.1), box(2.4, 0.5, 0.9, 0, 0.98, 2.95, -0.5));
    // Esteiras, as rodas por fora e o para-lama.
    for (const sx of [-1, 1]) {
      p.black.push(box(0.6, 0.82, 6.2, sx * 1.4, 0.41, 0));
      for (let i = 0; i < 6; i++) p.gray.push(wheel(0.3, 0.06, sx * 1.72, 0.38, -2.4 + i * 0.96));
      p.army.push(box(0.7, 0.08, 6.3, sx * 1.4, 0.86, 0));
    }
    p.stripe.push(box(2.42, 0.1, 5.62, 0, 1.2, -0.1));
    p.tail.push(box(0.14, 0.1, 0.03, -0.9, 1.0, -2.92), box(0.14, 0.1, 0.03, 0.9, 1.0, -2.92));
  });

const TANK_TURRET = () =>
  merged('tanque-torre', (p) => {
    p.army.push(at(new THREE.CylinderGeometry(0.95, 1.1, 0.62, 10), 0, 1.6, -0.2), box(1.5, 0.4, 1.0, 0, 1.6, -1.1));
    p.army.push(at(new THREE.CylinderGeometry(0.3, 0.3, 0.12, 10), 0.35, 1.97, -0.4));
    p.dark.push(tube([0, 1.65, 0.6], [0, 1.72, 4.0], 0.11, 8), tube([0, 1.72, 3.75], [0, 1.73, 4.1], 0.16, 8));
    p.stripe.push(at(new THREE.TorusGeometry(1.0, 0.05, 4, 20), 0, 1.72, -0.2, Math.PI / 2));
  });

const HELI = () =>
  merged('helicoptero', (p) => {
    // Cabine em gota na cor, cauda e a deriva; a bolha de vidro na frente.
    p.paint.push(at(drop(1.05, 0.95, 1.7, 0.12), 0, 1.45, 0.6), tube([0, 1.6, -0.8], [0, 1.95, -3.5], 0.2, 8), box(0.08, 0.9, 0.6, 0, 2.25, -3.45));
    p.glass.push(at(drop(0.92, 0.72, 1.0, 0.1), 0, 1.6, 1.45));
    // Esquis e as pernas.
    for (const sx of [-1, 1]) {
      p.gray.push(tube([sx * 0.85, 0.07, -1.2], [sx * 0.85, 0.07, 1.6], 0.05), tube([sx * 0.85, 0.07, 1.6], [sx * 0.85, 0.22, 1.9], 0.05));
      for (const z of [-0.6, 1.0]) p.gray.push(tube([sx * 0.85, 0.07, z], [sx * 0.55, 0.75, z], 0.04));
    }
    // Motor e mastro em cima; faixa da torcida na cauda; farol e a luz de posição.
    p.dark.push(at(new THREE.CylinderGeometry(0.1, 0.14, 0.45, 8), 0, 2.55, 0.5), box(0.9, 0.3, 1.2, 0, 2.35, 0.3));
    p.stripe.push(tube([0, 1.68, -1.2], [0, 1.96, -3.3], 0.205, 8));
    p.light.push(lamp(0.08, 0, 0.75, 2.3));
    p.tail.push(box(0.06, 0.06, 0.06, 0, 2.72, -3.45));
  });

/** Pás (giram por conta própria): o rotor grande e o de cauda. */
const ROTOR = () => merged('rotor', (p) => p.dark.push(box(0.28, 0.04, 9.4, 0, 0, 0), box(9.4, 0.04, 0.28, 0, 0, 0), at(new THREE.CylinderGeometry(0.16, 0.16, 0.2, 10), 0, 0, 0)));
const TAIL_ROTOR = () => merged('rotor-cauda', (p) => p.dark.push(box(0.04, 1.3, 0.14, 0, 0, 0), box(0.04, 0.14, 1.3, 0, 0, 0)));

function mats(color: string, team?: TeamSide): Record<Part, THREE.Material> {
  return {
    paint: std(color, 0.35, 0.35),
    cream: std(0xf1ead8, 0.45, 0.1),
    army: std(new THREE.Color('#4f5a2e').lerp(new THREE.Color(color), 0.15), 0.85, 0.15),
    dark: std(0x26282e, 0.7, 0.3),
    black: std(0x17191e, 0.9),
    gray: std(0x8a929c, 0.4, 0.7),
    glass: std(0x22314a, 0.08, 0.7),
    stripe: std(team !== undefined ? TORCIDAS[team].cores[1] : '#f2f2f2', 0.4, 0.2),
    light: LIGHT,
    tail: TAILLIGHT_MAT,
  };
}

function meshes(g: THREE.Group, geos: Geos, m: Record<Part, THREE.Material>): void {
  for (const [k, geo] of Object.entries(geos) as [Part, THREE.BufferGeometry][]) {
    const mesh = new THREE.Mesh(geo, m[k]);
    mesh.castShadow = k !== 'light' && k !== 'tail';
    g.add(mesh);
  }
}

const CREST = new THREE.PlaneGeometry(0.5, 0.58);

/** Escudo da torcida nos dois lados, a `x` do centro. */
function crests(g: THREE.Object3D, team: TeamSide | undefined, x: number, y: number, z: number): void {
  if (team === undefined) return;
  for (const sx of [-1, 1]) {
    const c = new THREE.Mesh(CREST, crestMaterial(team));
    c.position.set(sx * x, y, z);
    c.rotation.y = (sx * Math.PI) / 2;
    g.add(c);
  }
}

interface Fork {
  group: THREE.Group;
  inner: THREE.Group;
  axis: THREE.Vector3;
}

interface Parts {
  /** Moto e bicicleta: guidão, garfo e roda da frente. */
  fork?: Fork;
  /** Carro e Kombi: pivôs das rodas da frente. */
  steer?: THREE.Object3D[];
  /** Rodas (e pedivela) que giram em x. */
  spin?: THREE.Object3D[];
  /** Rodas de carro: ficam no chão enquanto a carroceria balança. */
  wheels?: THREE.Object3D;
  crank?: THREE.Object3D;
  wheelRadius?: number;
  wheelbase?: number;
  turret?: THREE.Object3D;
  rotor?: THREE.Object3D;
  tailRotor?: THREE.Object3D;
  /** Moto: onde o piloto senta (altura dos quadris) e apoia mãos (referencial do garfo) e pés, por lugar. */
  sela?: Sela;
}

interface Sela {
  hip: [number, number];
  hand: THREE.Vector3Tuple;
  feet: [THREE.Vector3Tuple, THREE.Vector3Tuple];
}
const SELA: Sela = { hip: [RIDER_Y, RIDER_Y], hand: [0.34, 1.16, 0.11], feet: [[0.22, 0.59, 0.04], [0.22, 0.59, -0.48]] };
/** A moto do Tripo é mais baixa, com o guidão mais à frente. */
const SELA_TRIPO: Sela = { hip: [0.93, 1.0], hand: [0.35, 1.1, 0.28], feet: [[0.24, 0.39, -0.04], [0.22, 0.45, -0.5]] };

const BELT_MAT = toonMaterial(0x202226); // toon: o PBR refletia o céu e a esteira ficava cinza-clara
/** Esteiras do tanque do Tripo (o modelo veio só com as rodas e as garras): uma cinta por lado, por trás das rodas. */
let tankBelt: THREE.BufferGeometry | undefined;
const TANK_BELT = () =>
  (tankBelt ??= mergeGeometries(
    [-1.2, 1.2].flatMap((x) => [box(0.44, 0.9, 4.3, x, 0.5, 0), wheel(0.45, 0.44, x, 0.5, -2.15), wheel(0.45, 0.44, x, 0.5, 2.15)]),
  )!);

/** Escudo colado nos dois lados de `em`, com `tam` de escala. */
function escudos(em: THREE.Group, team: TeamSide | undefined, y: number, z: number, tam: number): void {
  const e = new THREE.Group();
  crests(e, team, (lateral(em, y, z) + 0.015) / tam, y / tam, z / tam);
  e.scale.setScalar(tam);
  em.add(e);
}

/** Carro da torcida: as peças vêm em metros, e a vista ainda multiplica por VEHICLE_SCALE. */
function carro(p: Record<string, THREE.Group>, team?: TeamSide): { g: THREE.Group; parts: Parts } {
  const k = 1 / VEHICLE_SCALE;
  const corpo = new THREE.Group().add(p.corpo!) as THREE.Group;
  const wheels = new THREE.Group();
  const [steer, spin]: [THREE.Object3D[], THREE.Object3D[]] = [[], []];
  const [raio, zf, zt] = [p.roda_fe!.position.y, p.roda_fe!.position.z, p.roda_te!.position.z];
  for (const nome of ['roda_fe', 'roda_fd', 'roda_te', 'roda_td']) {
    const w = p[nome]!;
    const pivot = new THREE.Group();
    pivot.position.copy(w.position).multiplyScalar(k);
    w.position.set(0, 0, 0);
    w.scale.setScalar(k);
    pivot.add(w);
    wheels.add(pivot);
    spin.push(w);
    if (nome.startsWith('roda_f')) steer.push(pivot);
  }
  escudos(corpo, team, 0.95, 0, 0.7);
  corpo.scale.setScalar(k); // depois do escudo, que mede a lateral em metros
  return { g: new THREE.Group().add(corpo, wheels) as THREE.Group, parts: { steer, spin, wheels, wheelRadius: raio * k, wheelbase: (zf - zt) * k } };
}

/** Modelo do Tripo com as partes que se mexem; null enquanto (ou se) não carregou. */
function tripoModel(kind: VehicleKind, color: string, team?: TeamSide): { g: THREE.Group; parts: Parts } | null {
  // Tanque: verde-oliva puxado para a cor da torcida, como no modelo de código.
  const p = partesTripo(kind, kind === 'carro' ? corViva(color) : kind === 'tanque' ? new THREE.Color('#4f5a2e').lerp(new THREE.Color(color), 0.15) : new THREE.Color(color));
  if (!p?.corpo) return null;
  if (kind === 'carro') return carro(p, team);
  const g = new THREE.Group();
  g.add(p.corpo);
  const escudo = (em: THREE.Group, y: number, z: number, tam: number) => escudos(em, team, y, z, tam);
  if (kind === 'moto') {
    const [f, t, garfo] = [p.roda_f!, p.roda_t!, p.garfo!];
    const fork = forkGroup([garfo.position.x, garfo.position.y, garfo.position.z], [f.position.x, f.position.y, f.position.z]);
    fork.inner.add(garfo, f);
    g.add(t, fork.group);
    escudo(p.corpo, 0.56, -0.25, 0.26);
    return { g, parts: { fork, spin: [t, f], wheelRadius: 0.285, wheelbase: 1.42, sela: SELA_TRIPO } };
  }
  if (kind === 'tanque') {
    const belt = new THREE.Mesh(TANK_BELT(), BELT_MAT);
    belt.castShadow = true;
    g.add(p.torre!, belt);
    escudo(p.torre!, 1.95, 0.1, 0.9);
    return { g, parts: { turret: p.torre } };
  }
  g.add(p.rotor!, p.cauda!);
  escudo(p.corpo, 1.0, 1.05, 0.8);
  return { g, parts: { rotor: p.rotor, tailRotor: p.cauda } };
}

/** Modelo de um veículo novo (frente em +z); as partes que se mexem voltam à parte. */
function extraModel(kind: Extra, color: string, team?: TeamSide): { g: THREE.Group; parts: Parts } {
  const g = new THREE.Group();
  const m = mats(color, team);
  const parts: Parts = {};
  if (kind === 'bicicleta') {
    meshes(g, BIKE(), m);
    const fork = forkGroup([0, 0.98, 0.33], [0, 0.33, 0.52]);
    meshes(fork.inner, BIKE_FORK(), m);
    const [back, front, crank] = [new THREE.Group(), new THREE.Group(), new THREE.Group()];
    meshes(back, BIKE_WHEEL(), m);
    meshes(front, BIKE_WHEEL(), m);
    meshes(crank, BIKE_CRANK(), m);
    back.position.set(0, 0.33, -0.52);
    front.position.set(0, 0.33, 0.52);
    crank.position.set(0, 0.4, 0);
    fork.inner.add(front);
    g.add(back, crank, fork.group);
    Object.assign(parts, { fork, spin: [back, front], crank, wheelRadius: 0.345, wheelbase: 1.04 });
  } else if (kind === 'van') {
    meshes(g, KOMBI(), m);
    Object.assign(parts, addWheels(g, 0.92, 0.36, 1.65, 1.09));
    crests(g, team, 1.06, 0.8, 0.4);
  } else if (kind === 'tanque') {
    meshes(g, TANK_HULL(), m);
    const t = new THREE.Group();
    meshes(t, TANK_TURRET(), m);
    crests(t, team, 1.06, 1.62, -0.6);
    g.add(t);
    parts.turret = t;
  } else {
    meshes(g, HELI(), m);
    crests(g, team, 1.0, 1.45, 0.4);
    const r = new THREE.Group();
    meshes(r, ROTOR(), m);
    r.position.set(0, 2.8, 0.5);
    const tr = new THREE.Group();
    meshes(tr, TAIL_ROTOR(), m);
    tr.position.set(0.12, 2.0, -3.5);
    g.add(r, tr);
    parts.rotor = r;
    parts.tailRotor = tr;
  }
  return { g, parts };
}

/** Funde as peças paradas do modelo (e das partes que giram, cada uma no seu grupo): ~5 draw calls por veículo. */
function collapse(g: THREE.Object3D): void {
  const parts = g.children.filter((o): o is THREE.Mesh => o instanceof THREE.Mesh);
  for (const o of g.children) if (!(o instanceof THREE.Mesh)) collapse(o);
  if (parts.length < 2) return;
  for (const o of parts) o.updateMatrix();
  const merged = mergeMeshes(parts, (o) => o.matrix, 0, true);
  g.remove(...parts);
  if (merged.length) g.add(...merged);
}

const _a = new THREE.Vector3();

/** Marcas de pneu: faixas escuras no chão que somem em MARK_LIFE s. Uma draw call, sem alocar por marca. */
const MARK_LIFE = 8;
const MARK_N = 700;
class TyreMarks {
  private readonly mesh: THREE.InstancedMesh;
  private readonly birth: THREE.InstancedBufferAttribute;
  private readonly now = { value: 0 };
  private next = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private readonly p = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.birth = new THREE.InstancedBufferAttribute(new Float32Array(MARK_N).fill(-1e6), 1);
    geo.setAttribute('aBirth', this.birth);
    const mat = new THREE.MeshBasicMaterial({ color: 0x111111, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uNow = this.now;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aBirth;\nuniform float uNow;\nvarying float vFade;').replace('#include <begin_vertex>', `#include <begin_vertex>\nvFade = 1.0 - clamp((uNow - aBirth) / ${MARK_LIFE.toFixed(1)}, 0.0, 1.0);`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vFade;').replace('#include <opaque_fragment>', 'diffuseColor.a *= 0.55 * vFade;\n#include <opaque_fragment>');
    };
    this.mesh = new THREE.InstancedMesh(geo, mat, MARK_N);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    for (let i = 0; i < MARK_N; i++) this.mesh.setMatrixAt(i, this.m.makeScale(0, 0, 0));
    scene.add(this.mesh);
  }

  add(a: THREE.Vector3, b: THREE.Vector3): void {
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len < 0.05 || len > 3) return;
    const i = this.next;
    this.next = (this.next + 1) % MARK_N;
    this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, Math.atan2(b.x - a.x, b.z - a.z));
    this.p.set((a.x + b.x) / 2, 0.13, (a.z + b.z) / 2);
    this.mesh.setMatrixAt(i, this.m.compose(this.p, this.q, this.s.set(0.26, 1, len + 0.04)));
    this.mesh.instanceMatrix.needsUpdate = true;
    this.birth.setX(i, performance.now() / 1000);
    this.birth.needsUpdate = true;
  }

  update(): void {
    this.now.value = performance.now() / 1000;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

const SHADOW_GEO = new THREE.CircleGeometry(3.2, 20).rotateX(-Math.PI / 2);
const SHADOW_MAT = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32, depthWrite: false });

/** Banco de quem vai montado (moto e bicicleta), no referencial do veículo. */
const RIDERS: Partial<Record<VehicleKind, number[]>> = { moto: RIDER_Z, bicicleta: [-0.2] };

/** Onde cada um senta e apoia mãos e pés, tudo no mundo. Ordem das mãos e dos pés: esquerda (+x), direita. */
export interface RiderPose {
  hip: THREE.Vector3;
  yaw: number;
  tilt: THREE.Euler;
  hands: [THREE.Vector3, THREE.Vector3];
  feet: [THREE.Vector3, THREE.Vector3];
  /** Tronco inclinado para a frente (rad). */
  lean: number;
}

/** Veículos dirigíveis: um modelo cada, suavizado até a posição do último snapshot. */
export class CarViews {
  private readonly views = new Map<string, THREE.Group>();
  private readonly kinds = new Map<string, VehicleKind>();
  private readonly parts = new Map<string, Parts>();
  /** Corpo de cada veículo (o que inclina) e o movimento dele. */
  private readonly bodies = new Map<string, { body: THREE.Group; motion: CarMotion }>();
  /** Sombra do helicóptero no chão (ou na laje) debaixo dele: lá no alto, a sombra do sol fica longe para ler a altura. */
  private readonly shadows = new Map<string, THREE.Mesh>();

  /** Estado do frame anterior por veículo (para arrancada, derrapagem e batida) e o coice do canhão. */
  private readonly last = new Map<string, { x: number; z: number; speed: number; emit: number; kick: number; wl?: THREE.Vector3; wr?: THREE.Vector3 }>();
  private readonly marks: TyreMarks | null;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly boxes: readonly Box[] = [],
    /** Efeitos de partícula (poeira, fumaça, faíscas); sem eles, os veículos só andam. */
    private readonly fx: CombatFx | null = null,
  ) {
    this.marks = fx ? new TyreMarks(scene) : null;
    // Modelos do Tripo chegaram depois de algum veículo já desenhado: refaz os que têm modelo novo.
    void loadVeiculos().then(() => {
      for (const [id, kind] of this.kinds) if ((TRIPO_KINDS as readonly VehicleKind[]).includes(kind)) this.drop(id);
    });
  }

  /** Tiro do canhão: a torre dá o coice e sai fumaça da boca. */
  recoil(id: string): void {
    const l = this.last.get(id);
    if (l) l.kick = 1;
    const g = this.views.get(id);
    const t = this.parts.get(id)?.turret;
    if (!g || !t || !this.fx) return;
    t.getWorldPosition(_a);
    const yaw = g.rotation.y + t.rotation.y;
    _a.x += Math.sin(yaw) * 3.4 * VEHICLE_SCALE;
    _a.z += Math.cos(yaw) * 3.4 * VEHICLE_SCALE;
    _a.y += 0.25;
    this.fx.soft.emit(14, _a, { color: '#d8d2c8', speed: 3, up: 0.3, dir: { x: Math.sin(yaw), z: Math.cos(yaw) }, aim: 0.7, life: 1.2, size: 0.6, grow: 2.6, drag: 0.2, alpha: 0.6 });
    this.fx.glow.emit(10, _a, { color: '#ffb347', speed: 5, up: 0.2, dir: { x: Math.sin(yaw), z: Math.cos(yaw) }, aim: 0.8, life: 0.15, size: 0.7, grow: 0.2 });
  }

  /** Destruído: peças voando (pedaços escuros com gravidade) e brasa. */
  debris(at: { x: number; z: number; y?: number }): void {
    if (!this.fx) return;
    _a.set(at.x, (at.y ?? 0) + 1, at.z);
    this.fx.soft.emit(26, _a, { color: '#1d1b1a', speed: 11, up: 1.1, life: 1.6, size: 0.32, grow: 0.28, gravity: 16, jitter: 1.2 });
    this.fx.glow.emit(40, _a, { color: '#ff8a2a', speed: 9, up: 1, life: 0.9, size: 0.22, grow: 0.05, gravity: 10, jitter: 1 });
    this.fx.soft.emit(16, _a, { color: '#3a3532', speed: 2, up: 1.2, life: 2.2, size: 1.2, grow: 4, drag: 0.3, alpha: 0.7, jitter: 1.5 });
  }

  /** Fumaça, poeira, marca de pneu e faísca de cada veículo neste frame (só com `fx`). */
  private vehicleFx(c: CarInfo, kind: VehicleKind, dt: number): void {
    const fx = this.fx;
    let l = this.last.get(c.id);
    if (!l) this.last.set(c.id, (l = { x: c.x, z: c.z, speed: c.speed, emit: 0, kick: 0 }));
    const parts = this.parts.get(c.id);
    if (parts?.turret) {
      l.kick = Math.max(0, l.kick - dt * 4);
      // Coice no sentido do cano (a torre gira; em repouso ela fica na origem do casco).
      const k = -0.35 * l.kick * l.kick;
      parts.turret.position.set(Math.sin(parts.turret.rotation.y) * k, 0, Math.cos(parts.turret.rotation.y) * k);
    }
    if (!fx || !this.marks || dt <= 0 || c.dead || c.wreck) {
      Object.assign(l, { x: c.x, z: c.z, speed: c.speed, wl: undefined, wr: undefined });
      return;
    }
    const vx = (c.x - l.x) / dt;
    const vz = (c.z - l.z) / dt;
    const v = Math.hypot(vx, vz);
    const fwdX = Math.sin(c.yaw);
    const fwdZ = Math.cos(c.yaw);
    l.emit -= dt;
    const tick = l.emit <= 0;
    if (tick) l.emit = 1 / 30;
    if (kind === 'helicoptero') {
      // Rotor perto do chão: poeira e folhas saindo em roda.
      const y = c.y ?? 0;
      const spinning = !!c.seats[0] || y > 0.3;
      if (spinning && y < 14 && tick) {
        const gy = groundHeight(this.boxes, c, y);
        const k = 1 - Math.max(0, y - gy) / 14;
        _a.set(c.x, gy + 0.2, c.z);
        fx.soft.emit(Math.ceil(5 * k), _a, { color: '#c9b79a', speed: 9 * k + 2, up: 0.12, life: 1, size: 0.6, grow: 2.2, drag: 0.3, jitter: 2.5, alpha: 0.4 * k });
        if (Math.random() < 0.5 * k) fx.soft.emit(2, _a, { color: Math.random() < 0.5 ? '#4f8a3a' : '#8aa83f', speed: 8, up: 0.8, life: 1.6, size: 0.12, gravity: 3, drag: 0.4, jitter: 3 });
      }
      Object.assign(l, { x: c.x, z: c.z, speed: c.speed });
      return;
    }
    const accel = (Math.abs(c.speed) - Math.abs(l.speed)) / dt;
    // Derrapagem: velocidade de lado (em relação ao nariz) passando de ~3 m/s.
    const side = Math.abs(vx * fwdZ - vz * fwdX);
    const drifting = v > 5 && side > 3 && kind !== 'bicicleta';
    const launching = accel > 7 && Math.abs(c.speed) < 9;
    // Rodas de trás no mundo.
    const back = -CAR.hd * 0.62 * (kind === 'moto' ? 0.7 : 1);
    const half = kind === 'moto' ? 0 : CAR.hw * 0.78;
    const wl = (l.wl ??= new THREE.Vector3());
    const wr = (l.wr ??= new THREE.Vector3());
    const pl = wl.clone();
    const pr = wr.clone();
    const had = l.wl.lengthSq() > 0;
    wl.set(c.x + fwdX * back - fwdZ * half, 0, c.z + fwdZ * back + fwdX * half);
    wr.set(c.x + fwdX * back + fwdZ * half, 0, c.z + fwdZ * back - fwdX * half);
    if (drifting && had) {
      this.marks.add(pl, wl);
      if (half) this.marks.add(pr, wr);
    }
    if ((drifting || launching) && tick) {
      for (const w of half ? [wl, wr] : [wl]) {
        _a.set(w.x, 0.25, w.z);
        fx.soft.emit(drifting ? 2 : 3, _a, { color: drifting ? '#e7e3dc' : '#b9a58a', speed: 1.4, up: 0.5, life: drifting ? 1.3 : 0.9, size: 0.45, grow: 2.2, drag: 0.25, jitter: 0.3, alpha: drifting ? 0.5 : 0.45 });
      }
    }
    // Batida/raspão: freou de uma vez (parede, poste, outro carro): faísca na frente.
    if (l.speed !== 0 && Math.abs(l.speed) > 6 && Math.abs(c.speed) < Math.abs(l.speed) - 5) {
      const dir = Math.sign(l.speed);
      _a.set(c.x + fwdX * CAR.hd * dir, 0.6, c.z + fwdZ * CAR.hd * dir);
      fx.glow.emit(26, _a, { color: '#ffcf5a', speed: 8, up: 0.7, dir: { x: -fwdX * dir, z: -fwdZ * dir }, aim: 0.5, life: 0.45, size: 0.14, grow: 0.04, gravity: 14, jitter: 0.6 });
    }
    Object.assign(l, { x: c.x, z: c.z, speed: c.speed });
  }

  update(cars: readonly CarInfo[] | undefined, dt: number): void {
    this.marks?.update();
    const seen = new Set<string>();
    for (const c of cars ?? []) {
      seen.add(c.id);
      const kind = c.kind ?? 'carro';
      let g = this.views.get(c.id);
      if (!g) {
        g = new THREE.Group();
        // O modelo tem os faróis em +z (sem girar); yaw 0 = +z.
        const team = c.team as TeamSide | undefined;
        const [hw, hd] = [CAR.hw / VEHICLE_SCALE, CAR.hd / VEHICLE_SCALE];
        const tripo = tripoModel(kind, c.color, team);
        let m: { g: THREE.Group; parts: Parts };
        if (tripo) m = tripo;
        else if (kind === 'moto') m = moto(c.color, team);
        else if (kind === 'carro') {
          const body = car(hw, hd, c.color, false, 0, team, false);
          m = { g: body, parts: addWheels(body, hw - 0.14, 0.32, hd - 0.87, 1) };
        } else m = extraModel(kind, c.color, team);
        this.parts.set(c.id, m.parts);
        g.add(m.g);
        collapse(g);
        // As rodas não balançam com a carroceria.
        if (m.parts.wheels) g.add(m.parts.wheels);
        this.bodies.set(c.id, { body: m.g, motion: newCarMotion() });
        // Modelos feitos na medida antiga: o grupo inteiro cresce junto com a ficha (assento do piloto incluso).
        g.scale.setScalar(VEHICLE_SCALE);
        if (c.wreck) {
          g.traverse((o) => {
            if (o instanceof THREE.Mesh) o.material = WRECK;
          });
          // Arriada para um lado, como quem perdeu as rodas.
          const tipped = kind === 'moto' || kind === 'bicicleta';
          g.children[0]!.rotation.z = tipped ? 1.35 : kind === 'helicoptero' ? 0.35 : 0.08;
          g.children[0]!.position.y = tipped ? 0.25 : -0.12;
        }
        if (kind === 'helicoptero' && !c.wreck) {
          const sh = new THREE.Mesh(SHADOW_GEO, SHADOW_MAT);
          this.shadows.set(c.id, sh);
          this.scene.add(sh);
        }
        this.kinds.set(c.id, kind);
        this.views.set(c.id, g);
        this.scene.add(g);
      }
      g.visible = !c.dead;
      this.vehicleFx(c, kind, dt);
      // Já vem interpolado entre snapshots no mesmo instante dos lutadores (net.ts, lerpCars).
      g.position.set(c.x, c.y ?? 0, c.z);
      g.rotation.y = c.yaw;
      if (!c.wreck && !c.dead && kind !== 'helicoptero') this.animate(c, kind, dt);
      else if (kind === 'helicoptero' && !c.wreck) this.inclina(c, dt);
      const parts = this.parts.get(c.id);
      if (parts?.turret) parts.turret.rotation.y = (c.turret ?? c.yaw) - c.yaw;
      if (parts?.rotor && !c.wreck) {
        // Parado no chão sem piloto: as pás quase param; com piloto ou no ar, girando.
        const spin = c.seats[0] || (c.y ?? 0) > 0.3 ? 28 : 1.5;
        parts.rotor.rotation.y += dt * spin;
        parts.tailRotor!.rotation.x += dt * spin * 1.6;
      }
      const sh = this.shadows.get(c.id);
      if (sh) {
        const y = c.y ?? 0;
        sh.visible = !c.dead && y > 0.3;
        if (sh.visible) {
          sh.position.set(c.x, groundHeight(this.boxes, c, y) + 0.04, c.z);
          sh.scale.setScalar(Math.max(0.5, 1 - y / 120));
        }
      }
    }
    for (const id of this.views.keys()) if (!seen.has(id)) this.drop(id);
  }

  private drop(id: string): void {
    for (const o of [this.views.get(id), this.shadows.get(id)]) o?.removeFromParent();
    for (const m of [this.views, this.kinds, this.parts, this.bodies, this.last, this.shadows]) m.delete(id);
  }

  /** Helicóptero: baixa o nariz andando para a frente e deita de lado no deslize e na curva, aos poucos. */
  private inclina(c: CarInfo, dt: number): void {
    const body = this.bodies.get(c.id)?.body;
    if (!body) return;
    const lim = (v: number) => Math.max(-1, Math.min(1, v));
    const pitch = lim(c.speed / 22) * 0.22;
    const roll = lim((c.side ?? 0) / 22) * 0.3 - lim((c.spin ?? 0) / 1.8) * 0.12;
    const k = 1 - Math.exp(-dt * 4);
    body.rotation.order = 'ZXY';
    body.rotation.x += (pitch - body.rotation.x) * k;
    body.rotation.z += (roll - body.rotation.z) * k;
  }

  /** Rodas girando e virando, carroceria na suspensão, moto deitando na curva e empinando na arrancada. */
  private animate(c: CarInfo, kind: VehicleKind, dt: number): void {
    const view = this.bodies.get(c.id);
    const p = this.parts.get(c.id);
    if (!view || !p) return;
    const { body, motion: m } = view;
    const duas = !!p.fork;
    stepCarMotion(m, c.yaw, c.speed, dt, duas, (p.wheelRadius ?? 0.4) * VEHICLE_SCALE, (p.wheelbase ?? 3) * VEHICLE_SCALE);
    for (const w of p.spin ?? []) w.rotation.x = m.spin;
    for (const s of p.steer ?? []) s.rotation.y = m.steer;
    if (p.fork) p.fork.group.quaternion.setFromAxisAngle(p.fork.axis, m.steer);
    if (p.crank) p.crank.rotation.x = m.pedal;
    // Bicicleta não empina; tanque quase não balança.
    const k = kind === 'bicicleta' ? 0.15 : kind === 'tanque' ? 0.5 : 1;
    const pitch = m.pitch * k;
    // Motor ligado, parado: um tremido de leve.
    const tremor = c.seats[0] && kind !== 'bicicleta' && Math.abs(c.speed) < 1 ? Math.sin(performance.now() * 0.07) * 0.004 : 0;
    body.rotation.set(pitch, 0, m.roll * (kind === 'tanque' ? 0.4 : 1) + tremor, 'ZXY');
    // Moto: empina na roda de trás e, freando, afunda na da frente, que ficam no chão.
    body.position.y = duas ? Math.sin(Math.abs(pitch)) * ((p.wheelbase ?? 0) / 2) : tremor;
  }

  /** Onde desenhar quem vai montado (moto, bicicleta): o banco no mundo e o yaw do veículo. */
  riderAnchor(id: string, seat: number): RiderPose | undefined {
    const g = this.views.get(id);
    const zs = RIDERS[this.kinds.get(id) ?? 'carro'];
    const view = this.bodies.get(id);
    if (!g || !zs || !view) return undefined;
    g.updateMatrixWorld();
    const { fork, crank, sela = SELA } = this.parts.get(id) ?? {};
    const pair = (o: THREE.Object3D, x: number, y: number, z: number): [THREE.Vector3, THREE.Vector3] => [o.localToWorld(new THREE.Vector3(x, y, z)), o.localToWorld(new THREE.Vector3(-x, y, z))];
    const z = zs[seat] ?? zs[0]!;
    // Piloto: mãos no guidão (viram com ele). Garupa: mãos na cintura do piloto.
    const hands = seat || !fork ? pair(view.body, 0.2, sela.hip[0] + 0.08, z + 0.42) : crank ? pair(fork.inner, 0.29, 1.05, 0.08) : pair(fork.inner, ...sela.hand);
    // O tornozelo fica acima da pedaleira (moto) ou do pedal, que sobe e desce com a pedivela.
    const a = view.motion.pedal;
    const foot = (s: number) => view.body.localToWorld(new THREE.Vector3(s * 0.14, 0.4 + 0.08 + s * Math.cos(a) * 0.11, s * Math.sin(a) * 0.11 - 0.07));
    const feet: RiderPose['feet'] = crank ? [foot(1), foot(-1)] : pair(view.body, ...sela.feet[seat ? 1 : 0]);
    return { hip: view.body.localToWorld(new THREE.Vector3(0, crank ? 0.88 : sela.hip[seat ? 1 : 0], z)), yaw: g.rotation.y, tilt: view.body.rotation, hands, feet, lean: seat ? 0.2 : 0.5 };
  }

  /** Posição desenhada (a câmera de quem está dentro segue o carro, não o snapshot cru). */
  drawn(id: string): THREE.Vector3 | undefined {
    return this.views.get(id)?.position;
  }

  dispose(): void {
    this.marks?.dispose();
    for (const g of this.views.values()) this.scene.remove(g);
    for (const sh of this.shadows.values()) this.scene.remove(sh);
    this.views.clear();
    this.shadows.clear();
  }
}
