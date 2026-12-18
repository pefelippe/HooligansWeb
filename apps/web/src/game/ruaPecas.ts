import type { Box } from '@torcidas/shared';
import * as THREE from 'three';
import { LAMP_MAT, std } from './scene';

// Estruturas de rua: barraca de comida, food truck, contêiner, canteiro, bilheteria e paredão de som.
// Quase tudo em cor chapada (funde numa draw call só); os letreiros dividem um atlas.

type Peca = Pick<Box, 'x' | 'z' | 'hw' | 'hd' | 'h' | 'color'>;
type Add = (w: number, h: number, d: number, color: THREE.ColorRepresentation, x: number, y: number, z: number) => THREE.Mesh;

/** Letreiros e a cor da comida no balcão. */
const PLACAS = [
  ['ESPETINHO', '#8c2f1b', '#7a3b1e'], ['PASTEL', '#d98e04', '#e0a63a'], ['TAPIOCA', '#2a6f6b', '#f4efe2'], ['AÇAÍ', '#5a1e78', '#4a1a5c'],
  ['CALDO DE CANA', '#3c7a2a', '#9ac23c'], ['CACHORRO-QUENTE', '#b3202a', '#c8553d'], ['MILHO', '#c99700', '#f2c230'], ['ÁGUA DE COCO', '#1c7c54', '#4c9a3a'],
  ['FOOD TRUCK', '#1d1f24', '#e0a63a'], ['BILHETERIA', '#14335c', '#ffffff'],
] as const;
const FOOD_TRUCK = 8;
const BILHETERIA = 9;

let placaMat: THREE.MeshStandardMaterial | null = null;
function letreiros(): THREE.MeshStandardMaterial {
  if (placaMat) return placaMat;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 80 * PLACAS.length;
  const g = c.getContext('2d');
  if (g)
    PLACAS.forEach(([texto, fundo], i) => {
      g.fillStyle = fundo;
      g.fillRect(0, i * 80, 512, 80);
      g.strokeStyle = '#ffffff';
      g.lineWidth = 5;
      g.strokeRect(8, i * 80 + 8, 496, 64);
      g.fillStyle = '#ffffff';
      g.font = '400 50px Anton, "Arial Narrow", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(texto, 256, i * 80 + 43, 470);
    });
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  // Aceso à noite (windowGlow, sky.ts).
  placaMat = new THREE.MeshStandardMaterial({ map, emissive: 0xffffff, emissiveMap: map, roughness: 0.8 });
  return placaMat;
}

/** Letreiro `i` do atlas virado para `frente` (±1 em z). */
function placa(g: THREE.Group, i: number, w: number, h: number, y: number, z: number, frente: number): void {
  const geo = new THREE.PlaneGeometry(w, h);
  const uv = geo.attributes.uv!;
  for (let k = 0; k < uv.count; k++) uv.setY(k, 1 - (i + 1 - uv.getY(k)) / PLACAS.length);
  if (frente < 0) geo.rotateY(Math.PI);
  const m = new THREE.Mesh(geo, letreiros());
  m.position.set(0, y, z);
  g.add(m);
}

function base(): { g: THREE.Group; add: Add } {
  const g = new THREE.Group();
  return {
    g,
    add: (w, h, d, color, x, y, z) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), std(color, 0.8, 0));
      m.position.set(x, y, z);
      m.castShadow = m.receiveShadow = true;
      g.add(m);
      return m;
    },
  };
}

/** Frente da peça: sempre para a avenida (z = 0). */
const frenteDe = (b: Peca) => (b.z > 0 ? -1 : 1);

/** Toldo listrado, caindo para a frente. */
function toldo(add: Add, w: number, d: number, y: number, z: number, frente: number, color: string): void {
  const n = 6;
  for (let i = 0; i < n; i++) add(w / n, 0.08, d, i % 2 ? '#f7f3e8' : color, -w / 2 + ((i + 0.5) * w) / n, y, z).rotation.x = frente * 0.16;
}

/** Barraca de comida: balcão com a comida à mostra, fundo fechado, toldo listrado e letreiro. */
export function barracaComida(b: Peca): THREE.Group {
  const { g, add } = base();
  const f = frenteDe(b);
  const tipo = Math.abs(Math.round(b.x * 3 + b.z)) % FOOD_TRUCK;
  const [w, d] = [b.hw * 2, b.hd * 2];
  add(w, 0.95, 0.7, '#efe9dc', 0, 0.475, f * (b.hd - 0.35));
  add(w + 0.1, 0.08, 0.85, '#8a6b45', 0, 0.99, f * (b.hd - 0.35));
  add(w, b.h - 0.3, 0.1, '#d8cfbd', 0, (b.h - 0.3) / 2, -f * (b.hd - 0.05));
  for (const x of [-1, 1]) {
    add(0.08, b.h, 0.08, '#6f747c', x * (b.hw - 0.04), b.h / 2, f * (b.hd - 0.04));
    add(0.1, 0.95, d - 0.7, '#e2dac8', x * (b.hw - 0.05), 0.475, -f * 0.35);
  }
  toldo(add, w + 0.5, d + 0.8, b.h, f * 0.1, f, b.color);
  placa(g, tipo, w, 0.5, b.h - 0.45, f * (b.hd + 0.02), f);
  for (let i = 0; i < 5; i++) add(0.3, 0.16, 0.36, PLACAS[tipo]![2], -b.hw + 0.4 + (i * (w - 0.8)) / 4, 1.11, f * (b.hd - 0.35));
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(w * 0.7, 0.06, 0.06), LAMP_MAT);
  lamp.position.set(0, b.h - 0.3, 0);
  g.add(lamp);
  return g;
}

/** Food truck: baú com a janela aberta, toldo, cabine e rodas. Comprido em x. */
export function foodtruck(b: Peca): THREE.Group {
  const { g, add } = base();
  const f = frenteDe(b);
  const bau = b.hw * 2 - 1.6;
  const x0 = -0.8;
  add(bau, b.h - 0.5, b.hd * 2, b.color, x0, 0.5 + (b.h - 0.5) / 2, 0);
  add(bau, 0.25, b.hd * 2 + 0.02, '#f7f3e8', x0, 0.8, 0);
  add(1.6, 1.5, b.hd * 2 - 0.1, b.color, b.hw - 0.8, 1.2, 0);
  add(1.1, 0.6, b.hd * 2 - 0.05, '#22303c', b.hw - 0.75, 1.75, 0);
  add(bau - 1, 0.95, 0.06, '#2b2420', x0, 1.75, f * (b.hd + 0.01));
  add(bau - 0.8, 0.08, 0.4, '#d9dde2', x0, 1.22, f * (b.hd - 0.02));
  toldo((w, h, d, c, x, y, z) => add(w, h, d, c, x + x0, y, z), bau - 0.6, 0.9, 2.35, f * (b.hd + 0.35), f, '#e94f37');
  for (const x of [-b.hw + 1, b.hw - 1])
    for (const z of [-1, 1]) {
      const roda = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.25, 12).rotateX(Math.PI / 2), std(0x17181c, 0.9, 0));
      roda.position.set(x, 0.42, z * (b.hd - 0.12));
      g.add(roda);
    }
  placa(g, FOOD_TRUCK, 2.6, 0.45, b.h + 0.25, f * (b.hd - 0.1), f);
  add(2.7, 0.5, 0.06, '#1d1f24', 0, b.h + 0.25, f * (b.hd - 0.15));
  return g;
}

/** Contêiner de aço: chapa com nervuras e portas na ponta. Comprido em x. */
export function container(b: Peca): THREE.Group {
  const { g, add } = base();
  const escura = new THREE.Color(b.color).multiplyScalar(0.72).getHex();
  add(b.hw * 2 - 0.1, b.h - 0.1, b.hd * 2 - 0.1, b.color, 0, b.h / 2, 0);
  for (let x = -b.hw + 0.35; x < b.hw - 0.2; x += 0.42) add(0.16, b.h - 0.3, b.hd * 2, escura, x, b.h / 2, 0);
  for (const y of [0.08, b.h - 0.08]) add(b.hw * 2, 0.16, b.hd * 2, escura, 0, y, 0);
  for (const z of [-0.5, 0.5]) add(b.hw * 2 + 0.06, b.h - 0.5, 0.06, '#c9ced6', 0, b.h / 2, z * b.hd);
  return g;
}

/** Canteiro de concreto com arbustos. */
export function canteiro(b: Peca): THREE.Group {
  const { g, add } = base();
  add(b.hw * 2, 0.6, b.hd * 2, b.color, 0, 0.3, 0);
  add(b.hw * 2 - 0.2, 0.06, b.hd * 2 - 0.2, 0x4a3a28, 0, 0.61, 0);
  const longo = Math.max(b.hw, b.hd);
  const n = Math.round(longo * 2);
  for (let i = 0; i < n; i++) {
    const t = -longo + ((i + 0.5) * longo * 2) / n;
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.5, 1), std(i % 2 ? 0x4f9a3f : 0x3d8236, 1, 0));
    m.position.set(b.hw > b.hd ? t : 0, 0.8, b.hw > b.hd ? 0 : t);
    m.scale.y = 0.75;
    m.castShadow = true;
    g.add(m);
  }
  return g;
}

/** Bilheteria: guichês com vidro e balcão, marquise e letreiro grande. */
export function bilheteria(b: Peca): THREE.Group {
  const { g, add } = base();
  const f = frenteDe(b);
  const w = b.hw * 2;
  add(w, b.h, b.hd * 2, b.color, 0, b.h / 2, 0);
  add(w + 0.04, 0.5, b.hd * 2 + 0.04, '#14335c', 0, 0.25, 0);
  const n = 6;
  for (let i = 0; i < n; i++) {
    const x = -b.hw + ((i + 0.5) * w) / n;
    add(1.9, 1.1, 0.06, '#1f3a4d', x, 1.75, f * (b.hd + 0.02));
    add(2.1, 0.1, 0.5, '#8a6b45', x, 1.15, f * (b.hd + 0.15));
  }
  add(w + 0.8, 0.18, 2.6, '#f6c445', 0, b.h + 0.1, f * (b.hd + 0.7));
  add(8.2, 1.25, 0.1, '#14335c', 0, b.h + 0.85, f * (b.hd + 1.9));
  placa(g, BILHETERIA, 8, 1.15, b.h + 0.85, f * (b.hd + 1.97), f);
  return g;
}

/** Paredão de som: caixas empilhadas com cones. */
export function paredao(b: Peca): THREE.Group {
  const { g, add } = base();
  const f = frenteDe(b);
  add(b.hw * 2, b.h, b.hd * 2, b.color, 0, b.h / 2, 0);
  const cols = Math.round((b.hw * 2) / 1.35);
  for (let i = 0; i < cols; i++) {
    const x = -b.hw + ((i + 0.5) * b.hw * 2) / cols;
    for (const [y, r] of [[0.7, 0.52], [1.75, 0.38], [2.45, 0.2]] as const) {
      const aro = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.08, 18).rotateX(Math.PI / 2), std(i % 2 ? 0xf6c445 : 0xe94f37, 0.6, 0));
      aro.position.set(x, y, f * (b.hd + 0.02));
      const cone = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.8, r * 0.8, 0.1, 18).rotateX(Math.PI / 2), std(0x3a3d44, 0.9, 0));
      cone.position.set(x, y, f * (b.hd + 0.03));
      g.add(aro, cone);
    }
  }
  return g;
}
