import * as THREE from 'three';
import { smoothOutlineNormals } from './toon';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Modelos das armas na mão, em metros: cabo na origem, lâmina/cano para +Z, cabo da pistola para -Y (a origem é o meio do cabo, que é onde a mão fecha).
// Cada arma vira uma malha só (cor no vértice) e fica guardada: 80 lutadores dividem a mesma geometria.

type Geo = THREE.BufferGeometry;

const paint = (geo: Geo, hex: number): Geo => {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute('uv');
  const c = new THREE.Color(hex);
  const n = g.attributes.position!.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(col, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
};
const at = (g: Geo, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): Geo => g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0, rx = 0) => at(new THREE.BoxGeometry(w, h, d), x, y, z, rx);
/** Torneado ao longo do +Z: pares [raio, z]. */
const lathe = (pts: [number, number][], seg = 14): Geo => new THREE.LatheGeometry(pts.map(([r, z]) => new THREE.Vector2(r, z)), seg).rotateX(Math.PI / 2);
/** Cilindro ao longo do Z, de z0 a z1. */
const rod = (r0: number, r1: number, z0: number, z1: number, seg = 12, x = 0, y = 0): Geo => new THREE.CylinderGeometry(r1, r0, z1 - z0, seg).rotateX(Math.PI / 2).translate(x, y, (z0 + z1) / 2);
/** Perfil [z, y] com espessura no X e quinas quebradas. */
const slab = (pts: [number, number][], w: number, bevel = 0.002): Geo => {
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y))), { depth: w - 2 * bevel, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1 });
  return g.translate(0, 0, -(w - 2 * bevel) / 2).rotateY(-Math.PI / 2);
};
/** Arco do guarda-mato, no plano YZ. */
const guard = (y: number, z: number, r: number) => at(new THREE.TorusGeometry(r, 0.0035, 5, 12, Math.PI), 0, y, z, 0, Math.PI / 2, Math.PI);

const STEEL = 0xd3dae3;
const STEEL_DARK = 0x8f9aa8;
const BLACK = 0x23262e;
const GUN = 0x3b404b;
const GOLD = 0xe8b52c;
const WOOD = 0xc98a45;
const WOOD_DARK = 0x7a4724;
const RED = 0xc8322b;
const GREEN = 0x2f8f46;

const BUILD: Record<string, () => Geo[]> = {
  soqueira: () => [
    ...[-0.036, -0.012, 0.012, 0.036].flatMap((x) => [
      paint(at(new THREE.TorusGeometry(0.0125, 0.005, 8, 14), x, 0, 0.045), GOLD),
      paint(at(new THREE.ConeGeometry(0.006, 0.014, 4), x, 0.004, 0.062, Math.PI / 2), STEEL),
    ]),
    paint(box(0.086, 0.012, 0.012, 0, -0.018, 0.045), GOLD),
    paint(box(0.06, 0.02, 0.01, 0, -0.028, 0.04), 0xb88a1c),
  ],
  garrafa: () => [
    paint(lathe([[0, -0.085], [0.013, -0.085], [0.014, -0.03], [0.015, 0.02], [0.02, 0.045], [0.036, 0.075], [0.039, 0.095], [0.039, 0.2], [0.034, 0.212], [0, 0.205]]), GREEN),
    paint(rod(0.0405, 0.0405, 0.115, 0.175, 16), 0xf6ead0),
    paint(rod(0.041, 0.041, 0.137, 0.153, 16), RED),
    paint(rod(0.0165, 0.0165, -0.092, -0.074, 12), GOLD),
  ],
  caco: () => [
    paint(lathe([[0, -0.085], [0.013, -0.085], [0.014, -0.03], [0.015, 0.02], [0.02, 0.045], [0.036, 0.075], [0.039, 0.09], [0.03, 0.09], [0, 0.07]]), GREEN),
    paint(rod(0.0165, 0.0165, -0.092, -0.074, 12), GOLD),
    // Dentes de vidro em volta da boca quebrada, cada um de um tamanho.
    ...Array.from({ length: 9 }, (_, i) => {
      const a = (i / 9) * Math.PI * 2;
      const h = [0.07, 0.035, 0.055, 0.03, 0.08, 0.04, 0.06, 0.03, 0.05][i]!;
      const tooth = new THREE.ConeGeometry(0.016, h, 3).rotateX(Math.PI / 2).translate(0, 0, h / 2).scale(0.35, 1, 1);
      return paint(tooth.rotateZ(a).translate(Math.cos(a) * 0.034, Math.sin(a) * 0.034, 0.086), i % 2 ? 0x7fd08f : 0x4fb266);
    }),
  ],
  faca: () => [
    paint(slab([[0.045, -0.02], [0.05, 0.014], [0.17, 0.014], [0.215, 0.004], [0.235, -0.012], [0.2, -0.018], [0.15, -0.021]], 0.006, 0.0015), STEEL),
    // Fio mais claro.
    paint(slab([[0.05, -0.0235], [0.05, -0.018], [0.2, -0.016], [0.234, -0.0115], [0.2, -0.0205]], 0.003, 0.0008), 0xffffff),
    paint(box(0.014, 0.036, 0.012, 0, -0.002, 0.042), STEEL_DARK),
    paint(slab([[-0.075, -0.02], [-0.08, 0.01], [-0.03, 0.014], [0.036, 0.013], [0.036, -0.016], [0, -0.013], [-0.04, -0.016]], 0.022, 0.004), WOOD_DARK),
    ...[-0.05, -0.015, 0.02].map((z) => paint(at(new THREE.CylinderGeometry(0.004, 0.004, 0.0245, 8), 0, 0, z, 0, 0, Math.PI / 2), GOLD)),
  ],
  punhal: () => [
    // Lâmina de dois gumes, em losango.
    paint(new THREE.CylinderGeometry(0.015, 0.021, 0.17, 4).rotateX(Math.PI / 2).scale(0.28, 1, 1).translate(0, 0, 0.14), STEEL),
    paint(new THREE.ConeGeometry(0.015, 0.07, 4).rotateX(Math.PI / 2).scale(0.28, 1, 1).translate(0, 0, 0.26), STEEL),
    paint(box(0.018, 0.086, 0.013, 0, 0, 0.05), GOLD),
    ...[-0.043, 0.043].map((y) => paint(at(new THREE.SphereGeometry(0.009, 8, 6), 0, y, 0.05), GOLD)),
    paint(rod(0.012, 0.014, -0.06, 0.045, 10), BLACK),
    ...[-0.045, -0.025, -0.005, 0.015, 0.035].map((z) => paint(at(new THREE.TorusGeometry(0.0135, 0.0028, 5, 12), 0, 0, z), 0x5b1f22)),
    paint(at(new THREE.SphereGeometry(0.017, 10, 8), 0, 0, -0.07), GOLD),
  ],
  cassetete: () => [
    paint(lathe([[0, -0.11], [0.018, -0.107], [0.022, -0.098], [0.021, 0.1], [0.024, 0.14], [0.025, 0.5], [0.021, 0.515], [0, 0.52]]), BLACK),
    ...[-0.07, -0.04, -0.01, 0.02, 0.05].map((z) => paint(at(new THREE.TorusGeometry(0.0215, 0.004, 5, 14), 0, 0, z), 0x4a505c)),
    // Empunhadura lateral (tonfa).
    paint(at(new THREE.CylinderGeometry(0.016, 0.018, 0.11, 10), 0, -0.07, 0.11), BLACK),
    paint(at(new THREE.SphereGeometry(0.023, 10, 8), 0, -0.128, 0.11), BLACK),
    paint(rod(0.0262, 0.0262, 0.43, 0.46, 14), STEEL),
  ],
  taco: () => [
    paint(lathe([[0.016, 0.14], [0.019, 0.25], [0.03, 0.42], [0.039, 0.56], [0.042, 0.68], [0.039, 0.745], [0.025, 0.768], [0, 0.772]], 16), WOOD),
    paint(lathe([[0, -0.115], [0.028, -0.112], [0.029, -0.1], [0.018, -0.085], [0.016, -0.07]], 14), WOOD_DARK),
    paint(rod(0.0175, 0.0175, -0.08, 0.15, 12), RED),
    ...[-0.06, -0.025, 0.01, 0.045, 0.08, 0.115].map((z) => paint(at(new THREE.TorusGeometry(0.0175, 0.003, 5, 14), 0, 0, z, 0.25), 0x8e1f1c)),
    paint(rod(0.0415, 0.0432, 0.6, 0.618, 16), BLACK),
    paint(rod(0.0425, 0.0435, 0.64, 0.65, 16), BLACK),
  ],
  barra: () => [
    // Vergalhão: nervuras no ferro, fita no cabo e a ponta torta.
    paint(rod(0.0155, 0.0155, -0.16, 0.72, 10), 0x8b8f98),
    ...Array.from({ length: 13 }, (_, i) => paint(at(new THREE.TorusGeometry(0.0155, 0.0042, 5, 10), 0, 0, 0.16 + i * 0.043, 0.35), 0x6c7079)),
    paint(at(new THREE.CylinderGeometry(0.0155, 0.0155, 0.13, 10), 0, 0.036, 0.765, Math.PI / 2 - 0.6), 0x8b8f98),
    paint(rod(0.0165, 0.0165, 0.52, 0.6, 10), 0xa4512d),
    paint(rod(0.0195, 0.0195, -0.13, 0.12, 12), 0x2d3340),
    ...[-0.1, -0.05, 0, 0.05, 0.1].map((z) => paint(at(new THREE.TorusGeometry(0.0195, 0.0028, 5, 12), 0, 0, z, 0.2), 0x4b5364)),
  ],
  pistola: () => [
    // Ferrolho com chanfro, armação, cabo inclinado com talas.
    paint(slab([[-0.052, 0.016], [-0.052, 0.04], [-0.046, 0.046], [0.142, 0.046], [0.148, 0.04], [0.148, 0.016]], 0.028, 0.003), 0x6d7684),
    paint(slab([[-0.046, 0.004], [-0.05, 0.018], [0.14, 0.018], [0.14, 0.006], [0.07, 0.002], [0.03, 0.002]], 0.024, 0.002), GUN),
    paint(slab([[-0.05, 0.012], [-0.068, -0.085], [-0.062, -0.094], [-0.02, -0.094], [-0.015, -0.088], [0.004, 0.01]], 0.026, 0.004), GUN),
    paint(slab([[-0.044, -0.004], [-0.058, -0.078], [-0.024, -0.078], [-0.008, -0.004]], 0.031, 0.002), BLACK),
    ...[-0.042, -0.034, -0.026, -0.018].map((z) => paint(box(0.0295, 0.022, 0.0035, 0, 0.031, z), BLACK)),
    paint(box(0.0295, 0.01, 0.034, 0.0006, 0.036, 0.045), BLACK),
    paint(guard(0.004, 0.027, 0.023), GUN),
    paint(box(0.006, 0.022, 0.006, 0, -0.006, 0.022, 0.25), STEEL),
    paint(rod(0.008, 0.008, 0.146, 0.1535, 10, 0, 0.032), BLACK),
    paint(box(0.005, 0.007, 0.008, 0, 0.051, 0.138), 0xffffff),
    paint(box(0.018, 0.007, 0.008, 0, 0.051, -0.044), BLACK),
  ].map((g) => g.translate(0, 0.035, 0.03)),
  revolver: () => [
    paint(rod(0.0115, 0.0115, 0.04, 0.2, 12, 0, 0.034), STEEL),
    paint(box(0.009, 0.009, 0.155, 0, 0.047, 0.12), STEEL_DARK),
    paint(rod(0.0075, 0.0075, 0.06, 0.165, 10, 0, 0.016), STEEL_DARK),
    paint(rod(0.0075, 0.0075, 0.198, 0.2015, 10, 0, 0.034), BLACK),
    // Tambor com as canelas.
    paint(rod(0.026, 0.026, -0.012, 0.042, 16, 0, 0.024), STEEL),
    ...Array.from({ length: 6 }, (_, i) => paint(rod(0.0062, 0.0062, 0.002, 0.0435, 8, Math.cos((i * Math.PI) / 3) * 0.0235, 0.024 + Math.sin((i * Math.PI) / 3) * 0.0235), BLACK)),
    paint(slab([[-0.05, 0.0], [-0.045, 0.045], [-0.02, 0.057], [0.05, 0.057], [0.05, 0.05], [-0.014, 0.05], [-0.014, -0.002], [0.05, -0.002], [0.05, -0.01], [-0.03, -0.012]], 0.016, 0.002), STEEL_DARK),
    paint(slab([[-0.05, 0.055], [-0.062, 0.066], [-0.066, 0.06], [-0.05, 0.036], [-0.038, 0.036]], 0.009, 0.0015), STEEL_DARK),
    paint(slab([[-0.052, 0.024], [-0.066, 0.0], [-0.084, -0.07], [-0.076, -0.088], [-0.042, -0.086], [-0.034, -0.05], [-0.022, -0.012], [-0.026, 0.012]], 0.027, 0.005), WOOD_DARK),
    paint(at(new THREE.CylinderGeometry(0.0055, 0.0055, 0.0285, 8), 0, -0.02, -0.048, 0, 0, Math.PI / 2), GOLD),
    paint(guard(-0.008, 0.013, 0.022), STEEL_DARK),
    paint(box(0.006, 0.02, 0.006, 0, -0.016, 0.008, 0.25), STEEL_DARK),
    paint(box(0.005, 0.011, 0.014, 0, 0.056, 0.188), RED),
  ].map((g) => g.translate(0, 0.03, 0.05)),
  bomba: () => [
    // Bomba de rojão: tubo de papelão com fita, tampa e pavio aceso.
    paint(at(new THREE.CylinderGeometry(0.042, 0.042, 0.15, 14), 0, 0, 0.02), RED),
    ...[-0.05, 0.05].map((y) => paint(at(new THREE.CylinderGeometry(0.0435, 0.0435, 0.018, 14), 0, y, 0.02), GOLD)),
    paint(at(new THREE.CylinderGeometry(0.036, 0.036, 0.008, 14), 0, 0.078, 0.02), WOOD),
    paint(at(new THREE.CylinderGeometry(0.004, 0.004, 0.05, 6), 0.006, 0.103, 0.02, 0, 0, -0.35), 0xf0e2c0),
    paint(at(new THREE.OctahedronGeometry(0.014), 0.016, 0.132, 0.02), 0xffa02e),
  ],
  gas: () => [
    paint(at(new THREE.CylinderGeometry(0.04, 0.04, 0.13, 14), 0, 0, 0.02), 0x6b8a4e),
    paint(at(new THREE.CylinderGeometry(0.041, 0.041, 0.028, 14), 0, 0.012, 0.02), GOLD),
    paint(at(new THREE.CylinderGeometry(0.02, 0.034, 0.018, 14), 0, 0.073, 0.02), 0x566f3f),
    paint(at(new THREE.CylinderGeometry(0.014, 0.014, 0.024, 10), 0, 0.092, 0.02), STEEL_DARK),
    paint(box(0.014, 0.006, 0.052, 0, 0.105, 0.036), STEEL),
    paint(box(0.014, 0.075, 0.005, 0, 0.07, 0.064, 0.06), STEEL),
    paint(at(new THREE.TorusGeometry(0.014, 0.0025, 5, 12), 0.026, 0.094, 0.02), STEEL),
  ],
  curativo: () => [
    paint(at(new THREE.CylinderGeometry(0.045, 0.045, 0.09, 16), 0, 0, 0.04), 0xf5f1e6),
    paint(at(new THREE.CylinderGeometry(0.014, 0.014, 0.092, 10), 0, 0, 0.04), 0xb9ae97),
    ...[-0.0465, 0.0465].map((y) => paint(at(new THREE.TorusGeometry(0.03, 0.0022, 4, 16), 0, y, 0.04, Math.PI / 2), 0xcfc6b0)),
  ],
};

const CACHE = new Map<string, Geo>();

/** Geometria pronta da arma (cor no vértice e `outlineNormal` para o contorno), ou null para mão vazia. */
export function weaponGeometry(id: string): Geo | null {
  const hit = CACHE.get(id);
  if (hit) return hit;
  const parts = BUILD[id]?.();
  if (!parts) return null;
  const g = mergeGeometries(parts);
  if (!g) throw new Error(`arma ${id}: peças incompatíveis`);
  smoothOutlineNormals(g);
  CACHE.set(id, g);
  return g;
}
