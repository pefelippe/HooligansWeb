import { type Box, CAR, groundHeight, VEHICLE_SCALE, type MatchSnapshotInfo, type TeamSide, TORCIDAS, type VehicleKind } from '@torcidas/shared';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { at, car, crestMaterial, shade, std, TAILLIGHT_MAT, tube } from './scene';

type CarInfo = NonNullable<MatchSnapshotInfo['cars']>[number];

/** Sucata: tudo queimado, fosco. */
const WRECK = new THREE.MeshStandardMaterial({ color: 0x2a2522, roughness: 0.95, metalness: 0.05 });
const LIGHT = new THREE.MeshBasicMaterial({ color: 0xfff1c4 });

/** Banco da moto (referencial dela): piloto e garupa. O lutador agachado encaixa os quadris nesta altura. */
const RIDER_Y = 0.35;
const RIDER_Z = [-0.15, -0.68];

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
let motoGeos: Record<MotoPart, THREE.BufferGeometry> | undefined;

/** Peças da moto (z = frente), fundidas por material uma vez só; todas as motos usam as mesmas. */
function motoGeometries(): Record<MotoPart, THREE.BufferGeometry> {
  if (motoGeos) return motoGeos;
  const p: Record<MotoPart, THREE.BufferGeometry[]> = { tire: [], chrome: [], gray: [], dark: [], black: [], paint: [], paintDark: [], stripe: [], tail: [], light: [] };
  const WY = 0.31;
  // Rodas: pneu, aro cromado fino, 12 raios e cubo.
  for (const z of [-0.71, 0.71]) {
    p.tire.push(at(new THREE.TorusGeometry(0.255, 0.06, 6, 16), 0, WY, z, 0, Math.PI / 2));
    p.chrome.push(at(new THREE.TorusGeometry(0.22, 0.014, 4, 16), 0, WY, z, 0, Math.PI / 2));
    p.chrome.push(at(new THREE.CylinderGeometry(0.05, 0.05, 0.14, 8), 0, WY, z, 0, 0, Math.PI / 2));
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      p.chrome.push(tube([0, WY, z], [0, WY + Math.cos(a) * 0.22, z + Math.sin(a) * 0.22], 0.006, 3));
    }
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
    p.chrome.push(tube([x, 1.02, 0.41], [x, WY, 0.71], 0.022));
    p.gray.push(tube([x, 1.0, 0.45], [x, 0.76, 0.55], 0.032));
  }
  p.paint.push(new THREE.TorusGeometry(0.36, 0.03, 4, 8, 1.95).rotateZ(0.5).rotateY(-Math.PI / 2).scale(2.2, 1, 1).translate(0, WY, 0.71));
  // Escapamento cromado do motor até atrás, com ponteira.
  p.chrome.push(tube([0.17, 0.36, -0.02], [0.17, 0.4, -0.45], 0.035), tube([0.17, 0.4, -0.45], [0.17, 0.5, -0.97], 0.055, 8), tube([0.17, 0.5, -0.97], [0.17, 0.505, -1.02], 0.035, 8));
  // Guidão cromado, manoplas pretas e dois espelhos (até 1,1 m, a altura da moto).
  p.chrome.push(tube([0, 1.0, 0.42], [0, 1.06, 0.36], 0.025), tube([-0.3, 1.06, 0.33], [0.3, 1.06, 0.33], 0.018));
  for (const sx of [-1, 1]) {
    p.black.push(tube([sx * 0.27, 1.06, 0.33], [sx * 0.38, 1.06, 0.33], 0.03));
    p.gray.push(tube([sx * 0.22, 1.06, 0.33], [sx * 0.27, 1.065, 0.37], 0.008, 4));
    p.black.push(at(new THREE.SphereGeometry(1, 8, 6).scale(0.05, 0.03, 0.015), sx * 0.28, 1.075, 0.375));
  }
  // Farol: aro cromado e a luz.
  p.chrome.push(at(new THREE.CylinderGeometry(0.09, 0.09, 0.08, 12), 0, 0.98, 0.53, Math.PI / 2));
  p.light.push(at(new THREE.CylinderGeometry(0.068, 0.068, 0.09, 12), 0, 0.98, 0.54, Math.PI / 2));
  // Tampa lateral embaixo do banco (o escudo vai por cima, em `moto`).
  p.paintDark.push(at(new THREE.BoxGeometry(0.24, 0.17, 0.26), 0, 0.73, -0.27));
  motoGeos = Object.fromEntries(Object.entries(p).map(([k, list]) => [k, mergeGeometries(list)!])) as Record<MotoPart, THREE.BufferGeometry>;
  return motoGeos;
}

const CREST_MOTO = new THREE.PlaneGeometry(0.12, 0.14);

/** Moto de rua na cor (e com o escudo, se for de uma torcida). Frente em +z. */
function moto(color: string, team?: TeamSide): THREE.Group {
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
  for (const k of Object.keys(geos) as MotoPart[]) {
    const m = new THREE.Mesh(geos[k], mats[k]);
    m.castShadow = k !== 'tail' && k !== 'light';
    g.add(m);
  }
  if (team !== undefined) {
    for (const sx of [-1, 1]) {
      const c = new THREE.Mesh(CREST_MOTO, crestMaterial(team));
      c.position.set(sx * 0.125, 0.73, -0.27);
      c.rotation.y = (sx * Math.PI) / 2;
      g.add(c);
    }
  }
  return g;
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

const BIKE = () =>
  merged('bicicleta', (p) => {
    for (const z of [-0.52, 0.52]) {
      p.black.push(at(new THREE.TorusGeometry(0.31, 0.035, 6, 16), 0, 0.33, z, 0, Math.PI / 2));
      p.gray.push(wheel(0.05, 0.1, 0, 0.33, z));
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        p.gray.push(tube([0, 0.33, z], [0, 0.33 + Math.cos(a) * 0.29, z + Math.sin(a) * 0.29], 0.006, 3));
      }
    }
    // Quadro na cor: tubo de cima, de baixo, do selim e as balanças até a roda de trás.
    p.paint.push(
      tube([0, 0.86, -0.17], [0, 0.88, 0.36], 0.025),
      tube([0, 0.36, 0], [0, 0.88, 0.36], 0.03),
      tube([0, 0.36, 0], [0, 0.9, -0.2], 0.025),
      tube([0, 0.33, -0.52], [0, 0.36, 0], 0.018),
      tube([0, 0.33, -0.52], [0, 0.86, -0.17], 0.018),
    );
    // Garfo, guidão, pedivela; selim e manoplas.
    p.gray.push(tube([0, 0.98, 0.33], [0, 0.33, 0.52], 0.02), tube([-0.27, 1.0, 0.3], [0.27, 1.0, 0.3], 0.016), wheel(0.07, 0.06, 0, 0.36, 0));
    p.black.push(box(0.14, 0.05, 0.26, 0, 0.95, -0.22), tube([-0.3, 1.0, 0.3], [-0.22, 1.0, 0.3], 0.025), tube([0.22, 1.0, 0.3], [0.3, 1.0, 0.3], 0.025));
    // Plaquinha da torcida no guidão.
    p.stripe.push(box(0.2, 0.12, 0.02, 0, 0.88, 0.43));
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
    // Rodas, para-choques, bagageiro, faróis redondos e lanternas.
    for (const sx of [-1, 1])
      for (const z of [-1.65, 1.65]) {
        p.black.push(wheel(0.36, 0.26, sx * 0.92, 0.36, z));
        p.gray.push(wheel(0.18, 0.28, sx * 0.92, 0.36, z));
      }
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

interface Parts {
  turret?: THREE.Object3D;
  rotor?: THREE.Object3D;
  tailRotor?: THREE.Object3D;
}

/** Modelo de um veículo novo (frente em +z); as partes que se mexem voltam à parte. */
function extraModel(kind: Extra, color: string, team?: TeamSide): { g: THREE.Group; parts: Parts } {
  const g = new THREE.Group();
  const m = mats(color, team);
  const parts: Parts = {};
  if (kind === 'bicicleta') meshes(g, BIKE(), m);
  else if (kind === 'van') {
    meshes(g, KOMBI(), m);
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

const SHADOW_GEO = new THREE.CircleGeometry(3.2, 20).rotateX(-Math.PI / 2);
const SHADOW_MAT = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32, depthWrite: false });

/** Banco de quem vai montado (moto e bicicleta), no referencial do veículo. */
const RIDERS: Partial<Record<VehicleKind, number[]>> = { moto: RIDER_Z, bicicleta: [0.05] };

/** Veículos dirigíveis: um modelo cada, suavizado até a posição do último snapshot. */
export class CarViews {
  private readonly views = new Map<string, THREE.Group>();
  private readonly kinds = new Map<string, VehicleKind>();
  private readonly parts = new Map<string, Parts>();
  /** Sombra do helicóptero no chão (ou na laje) debaixo dele: lá no alto, a sombra do sol fica longe para ler a altura. */
  private readonly shadows = new Map<string, THREE.Mesh>();

  constructor(
    private readonly scene: THREE.Scene,
    private readonly boxes: readonly Box[] = [],
  ) {}

  update(cars: readonly CarInfo[] | undefined, dt: number): void {
    const seen = new Set<string>();
    for (const c of cars ?? []) {
      seen.add(c.id);
      const kind = c.kind ?? 'carro';
      let g = this.views.get(c.id);
      if (!g) {
        g = new THREE.Group();
        // O modelo tem os faróis em +z (sem girar); yaw 0 = +z.
        const team = c.team as TeamSide | undefined;
        if (kind === 'moto') g.add(moto(c.color, team));
        else if (kind === 'carro') g.add(car(CAR.hw / VEHICLE_SCALE, CAR.hd / VEHICLE_SCALE, c.color, false, 0, team));
        else {
          const m = extraModel(kind, c.color, team);
          g.add(m.g);
          this.parts.set(c.id, m.parts);
        }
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
      // Já vem interpolado entre snapshots no mesmo instante dos lutadores (net.ts, lerpCars).
      g.position.set(c.x, c.y ?? 0, c.z);
      g.rotation.y = c.yaw;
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
    for (const [id, g] of this.views) {
      if (seen.has(id)) continue;
      this.scene.remove(g);
      this.views.delete(id);
      this.kinds.delete(id);
      this.parts.delete(id);
      const sh = this.shadows.get(id);
      if (sh) this.scene.remove(sh);
      this.shadows.delete(id);
    }
  }

  /** Onde desenhar quem vai montado (moto, bicicleta): o banco no mundo e o yaw do veículo. */
  riderAnchor(id: string, seat: number): { pos: THREE.Vector3; yaw: number } | undefined {
    const g = this.views.get(id);
    const zs = RIDERS[this.kinds.get(id) ?? 'carro'];
    if (!g || !zs) return undefined;
    g.updateMatrixWorld();
    return { pos: g.localToWorld(new THREE.Vector3(0, RIDER_Y, zs[seat] ?? zs[0]!)), yaw: g.rotation.y };
  }

  /** Posição desenhada (a câmera de quem está dentro segue o carro, não o snapshot cru). */
  drawn(id: string): THREE.Vector3 | undefined {
    return this.views.get(id)?.position;
  }

  dispose(): void {
    for (const g of this.views.values()) this.scene.remove(g);
    for (const sh of this.shadows.values()) this.scene.remove(sh);
    this.views.clear();
    this.shadows.clear();
  }
}
