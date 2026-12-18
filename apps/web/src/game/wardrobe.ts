import { type CharacterVisual, paletteColor } from '@torcidas/shared';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Face } from './character';
import type { SkinnedFighter } from './fighterModel';

/** O que as peças precisam do boneco: serve ao glTF e ao torcedor. */
export type Mountable = Pick<SkinnedFighter, 'restPos' | 'mount'>;

// Guarda-roupa em malha: chapéus, óculos, coisas no pescoço, nas mãos e nas costas/cintura.
// Cada peça vira UMA malha com cor por vértice (uma draw call, um material), para 40 lutadores aguentarem.

type Col = THREE.ColorRepresentation;

export interface WardrobeCtx {
  /** Material toon com cor por vértice deste lutador (entra no descarte e na transparência). */
  material: THREE.Material;
  /** Cor principal e secundária da torcida. */
  primary: THREE.Color;
  trim: THREE.Color;
}

/** Medidas do corpo que as peças acompanham (ver bodyShape). */
export interface BodyFit {
  girth: number;
  belly: number;
  fat: number;
}

/** Chapéus que cobrem o cabelo modelado (ele atravessaria a copa). */
export const HAT_HIDES_HAIR = new Set<CharacterVisual['chapeu']>(['cartola', 'capacete', 'palha', 'sombrero', 'cangaceiro', 'cone']);

const GOLD = '#e8b923';
const STRAW = '#d8b75f';

/** Junta as partes já posicionadas, cada uma com sua cor, numa malha só. */
class Kit {
  private readonly parts: THREE.BufferGeometry[] = [];
  private readonly tmp = new THREE.Object3D();
  private readonly c = new THREE.Color();

  constructor(
    private readonly material: THREE.Material,
    /** Peça grande projeta sombra; pequena (óculos, colar, luva) não paga o passe de sombra. */
    private readonly shadow = true,
  ) {}

  /** Põe `g` com posição, rotação (XYZ) e escala, pintada de `col`. */
  put(g: THREE.BufferGeometry, col: Col, pos: [number, number, number], rot: [number, number, number] = [0, 0, 0], scale: [number, number, number] = [1, 1, 1]): void {
    this.tmp.position.set(...pos);
    this.tmp.rotation.set(...rot);
    this.tmp.scale.set(...scale);
    this.tmp.updateMatrix();
    // Tudo sem índice e só com posição, normal e cor: o merge exige atributos iguais.
    const flat = g.index ? g.toNonIndexed() : g.clone();
    for (const name of Object.keys(flat.attributes)) if (name !== 'position' && name !== 'normal') flat.deleteAttribute(name);
    flat.applyMatrix4(this.tmp.matrix);
    this.c.set(col);
    const n = flat.attributes.position!.count;
    const rgb = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) rgb.set([this.c.r, this.c.g, this.c.b], i * 3);
    flat.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
    this.parts.push(flat);
    g.dispose();
  }

  build(): THREE.Mesh[] {
    if (!this.parts.length) return [];
    const g = this.parts.length === 1 ? this.parts[0]! : mergeGeometries(this.parts);
    if (!g) return [];
    const mesh = new THREE.Mesh(g, this.material);
    mesh.castShadow = this.shadow;
    return [mesh];
  }
}

/** Casca do crânio (elipsoide cortado de cima até cover·π, frente inclinada para cima). */
function shell(kit: Kit, f: Face, m: Col, inflate: number, cover: number, tilt: number): void {
  kit.put(new THREE.SphereGeometry(1, 20, 12, 0, Math.PI * 2, 0, Math.PI * cover), m, [f.c.x, f.c.y, f.c.z], [-tilt, 0, 0], [f.r.x * inflate, f.r.y * inflate, f.r.z * inflate]);
}

function starShape(outer: number, inner: number, points = 5): THREE.Shape {
  const s = new THREE.Shape();
  for (let i = 0; i <= points * 2; i++) {
    const r = i % 2 ? inner : outer;
    const a = Math.PI / 2 + (i * Math.PI) / points;
    if (i === 0) s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  return s;
}

function heartShape(size: number): THREE.Shape {
  const s = new THREE.Shape();
  const k = size;
  s.moveTo(0, -k * 0.9);
  s.bezierCurveTo(-k * 0.2, -k * 0.6, -k, -k * 0.2, -k, k * 0.25);
  s.bezierCurveTo(-k, k * 0.8, -k * 0.25, k * 0.9, 0, k * 0.45);
  s.bezierCurveTo(k * 0.25, k * 0.9, k, k * 0.8, k, k * 0.25);
  s.bezierCurveTo(k, -k * 0.2, k * 0.2, -k * 0.6, 0, -k * 0.9);
  return s;
}

const flatShape = (s: THREE.Shape, depth: number) => new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 6 });

/** Chapéu (no grupo da cabeça). */
export function buildHat(v: CharacterVisual, f: Face, ctx: WardrobeCtx): THREE.Mesh[] {
  if (v.chapeu === 'nenhum') return [];
  const { c, r } = f;
  const kit = new Kit(ctx.material);
  const chosen = paletteColor('corChapeu', v.corChapeu);
  /** Cor do chapéu: a escolhida, ou o padrão da peça quando é "da torcida". */
  const hat = (fallback?: string): Col => chosen ?? fallback ?? ctx.primary;
  const top = c.y + r.y;
  // Cabelo volumoso: o que fica por cima da cabeça sobe junto (senão some no black power).
  const lift = ({ black: 0.075, cacheado: 0.045, dreads: 0.03, moicano: 0.035, topete: 0.03, coque: 0.03 } as Partial<Record<CharacterVisual['cabelo'], number>>)[v.cabelo] ?? 0;
  switch (v.chapeu) {
    case 'bone':
    case 'bonePraTras': {
      const back = v.chapeu === 'bonePraTras';
      shell(kit, f, hat(), 1.1, 0.5, back ? -0.18 : 0.18);
      kit.put(new THREE.CylinderGeometry(0.085, 0.085, 0.01, 18, 1, false, -Math.PI / 2, Math.PI), ctx.trim, [0, c.y + r.y * 0.16, c.z + (back ? -1 : 1) * r.z * 0.98], [back ? -0.12 : 0.12, back ? Math.PI : 0, 0], [1, 1, 0.75]);
      kit.put(new THREE.SphereGeometry(0.012, 8, 6), ctx.trim, [0, c.y + r.y * 1.1, c.z]);
      break;
    }
    case 'touca':
      shell(kit, f, hat(), 1.1, 0.56, 0.12);
      kit.put(new THREE.TorusGeometry(1, 0.13, 8, 24), ctx.trim, [0, c.y + r.y * 0.12, c.z], [Math.PI / 2 - 0.12, 0, 0], [r.x * 1.03, r.z * 1.05, 0.12]);
      break;
    case 'bandana': {
      const cloth = hat('#c1121f');
      const k = 0.88 * 1.06;
      kit.put(new THREE.TorusGeometry(1, 0.16, 8, 28), cloth, [0, c.y + r.y * 0.4, c.z], [Math.PI / 2 - 0.3, 0, 0], [r.x * k, r.z * k, 0.1]);
      const knot: [number, number, number] = [0, c.y + r.y * 0.15, c.z - r.z * 0.98];
      kit.put(new THREE.SphereGeometry(0.014, 8, 6), cloth, knot);
      for (const side of [1, -1]) kit.put(new THREE.BoxGeometry(0.018, 0.05, 0.006), cloth, [side * 0.012, knot[1] - 0.03, knot[2] - 0.006], [0, 0, side * 0.3]);
      break;
    }
    case 'palha': {
      const straw = STRAW;
      const brimY = c.y + r.y * 0.4;
      kit.put(new THREE.CylinderGeometry(0.21, 0.22, 0.012, 28), straw, [0, brimY, c.z]);
      kit.put(new THREE.CylinderGeometry(0.085, 0.1, 0.1, 20), straw, [0, brimY + 0.055, c.z]);
      kit.put(new THREE.CylinderGeometry(0.101, 0.101, 0.024, 20), chosen ?? ctx.trim, [0, brimY + 0.018, c.z]);
      break;
    }
    case 'cangaceiro': {
      // Meia-lua de couro: aba da frente e de trás levantadas, estrela dourada e moedas.
      const leather = hat('#6b4428');
      shell(kit, f, leather, 1.12, 0.5, 0.05);
      const brimY = c.y + r.y * 0.45;
      for (const side of [1, -1]) {
        kit.put(new THREE.CylinderGeometry(0.17, 0.17, 0.012, 24, 1, false, -Math.PI / 2, Math.PI), leather, [0, brimY, c.z + side * r.z * 0.55], [-side * (Math.PI / 2 - 0.2), side > 0 ? 0 : Math.PI, 0]); // abas levantadas
      }
      const gold = GOLD;
      const front = c.z + r.z * 0.55 + 0.02;
      kit.put(flatShape(starShape(0.035, 0.015), 0.006), gold, [0, brimY + 0.075, front + 0.01], [-0.2, 0, 0]);
      for (let i = -2; i <= 2; i++) kit.put(new THREE.CylinderGeometry(0.011, 0.011, 0.004, 10), gold, [i * 0.055, brimY + 0.15 - Math.abs(i) * 0.03, front + 0.005], [Math.PI / 2 - 0.2, 0, 0]);
      break;
    }
    case 'cartola': {
      const felt = hat('#141414');
      const brimY = c.y + r.y * 0.72;
      kit.put(new THREE.CylinderGeometry(0.135, 0.135, 0.01, 24), felt, [0, brimY, c.z]);
      kit.put(new THREE.CylinderGeometry(0.092, 0.085, 0.2, 22), felt, [0, brimY + 0.1, c.z]);
      kit.put(new THREE.CylinderGeometry(0.087, 0.087, 0.03, 22), chosen ? ctx.trim : '#c8102e', [0, brimY + 0.02, c.z]);
      break;
    }
    case 'capacete': {
      const shellMat = hat('#f2c230');
      shell(kit, f, shellMat, 1.2, 0.52, 0.12);
      kit.put(new THREE.TorusGeometry(1, 0.08, 6, 28), shellMat, [0, c.y + r.y * 0.1, c.z + 0.01], [Math.PI / 2 - 0.12, 0, 0], [r.x * 1.25, r.z * 1.32, 0.12]);
      kit.put(new THREE.BoxGeometry(0.03, 0.025, 0.2), shellMat, [0, top + 0.02, c.z]);
      break;
    }
    case 'sombrero': {
      const straw = STRAW;
      const band = chosen ?? '#c8102e';
      const brimY = c.y + r.y * 0.55;
      kit.put(new THREE.CylinderGeometry(0.32, 0.32, 0.012, 32), straw, [0, brimY, c.z]);
      kit.put(new THREE.TorusGeometry(0.32, 0.022, 8, 32), straw, [0, brimY + 0.015, c.z], [Math.PI / 2, 0, 0]);
      kit.put(new THREE.CylinderGeometry(0.06, 0.1, 0.17, 20), straw, [0, brimY + 0.09, c.z]);
      kit.put(new THREE.SphereGeometry(0.06, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), straw, [0, brimY + 0.175, c.z]);
      kit.put(new THREE.TorusGeometry(0.098, 0.012, 6, 20), band, [0, brimY + 0.02, c.z], [Math.PI / 2, 0, 0]);
      break;
    }
    case 'coroa': {
      const gold = GOLD;
      const gem = '#d0103a';
      const y = c.y + r.y * 0.78 + lift;
      const grow = 1 + lift * 4;
      kit.put(new THREE.CylinderGeometry(1, 1, 0.05, 24, 1, true), gold, [0, y, c.z], [0, 0, 0], [r.x * 1.02 * grow, 1, r.z * 1.02 * grow]);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const x = Math.sin(a) * r.x * 1.02 * grow;
        const z = c.z + Math.cos(a) * r.z * 1.02 * grow;
        kit.put(new THREE.ConeGeometry(0.02, 0.055, 6), gold, [x, y + 0.05, z]);
        kit.put(new THREE.SphereGeometry(0.009, 6, 5), gold, [x, y + 0.08, z]);
      }
      kit.put(new THREE.SphereGeometry(0.014, 8, 6), gem, [0, y, c.z + r.z * 1.03 * grow]);
      break;
    }
    case 'cone': {
      const orange = hat('#ff6a10');
      const white = '#f4f4f4';
      const base = c.y + r.y * 0.7;
      kit.put(new THREE.BoxGeometry(0.24, 0.02, 0.24), orange, [0, base, c.z]);
      kit.put(new THREE.CylinderGeometry(0.012, 0.1, 0.3, 18), orange, [0, base + 0.15, c.z]);
      // Faixas refletivas: raio do cone na altura de cada uma.
      for (const t of [0.35, 0.6]) {
        const rad = 0.1 + (0.012 - 0.1) * t + 0.003;
        kit.put(new THREE.CylinderGeometry(rad - 0.008, rad, 0.035, 18, 1, true), white, [0, base + 0.3 * t, c.z]);
      }
      break;
    }
    case 'festa': {
      const paper = hat('#ff3d8b');
      const tilt: [number, number, number] = [0, 0, 0.25];
      const cone = new THREE.Object3D();
      cone.position.set(0.02, c.y + r.y * 0.85 + lift, c.z);
      cone.rotation.set(...tilt);
      cone.updateMatrix();
      const at = (y: number) => new THREE.Vector3(0, y, 0).applyMatrix4(cone.matrix);
      const mid = at(0.1);
      kit.put(new THREE.CylinderGeometry(0.004, 0.06, 0.2, 16), paper, [mid.x, mid.y, mid.z], tilt);
      for (const t of [0.05, 0.11]) {
        const p = at(t);
        kit.put(new THREE.TorusGeometry(0.06 * (1 - t / 0.2) + 0.003, 0.004, 4, 16), ctx.trim, [p.x, p.y, p.z], [Math.PI / 2, 0, -0.25]);
      }
      const tip = at(0.205);
      kit.put(new THREE.SphereGeometry(0.022, 10, 8), '#ffffff', [tip.x, tip.y, tip.z]);
      break;
    }
    case 'chifre': {
      const red = hat('#c8102e');
      for (const side of [1, -1]) kit.put(new THREE.ConeGeometry(0.03, 0.1, 10), red, [side * (0.058 + lift * 0.5), c.y + r.y * 0.98 + lift, c.z + 0.035], [0.2, 0, -side * 0.45]);
      break;
    }
  }
  return kit.build();
}

/** Hastes até a orelha, saindo das laterais da armação. */
function temples(kit: Kit, f: Face, m: Col, halfW: number, z: number): void {
  for (const side of [1, -1]) {
    kit.put(new THREE.BoxGeometry(f.r.x * 0.93 - halfW + 0.004, 0.005, 0.005), m, [side * (halfW + f.r.x * 0.93) / 2, f.eye.y + 0.006, z - 0.004]);
    kit.put(new THREE.BoxGeometry(0.004, 0.005, 0.09), m, [side * f.r.x * 0.93, f.eye.y + 0.004, z - 0.05]);
  }
}

/** Óculos (no grupo da cabeça). */
export function buildGlasses(v: CharacterVisual, f: Face, ctx: WardrobeCtx): THREE.Mesh[] {
  if (v.oculos === 'nenhum') return [];
  const kit = new Kit(ctx.material, false);
  const { eye } = f;
  const z = eye.z + 0.008;
  const black = '#0b0b0b';
  const lenses = (g: () => THREE.BufferGeometry, m: Col | [Col, Col], dz = 0) => {
    for (const side of [1, -1]) kit.put(g(), Array.isArray(m) ? m[side > 0 ? 0 : 1] : m, [side * 0.033, eye.y, z + dz]);
  };
  switch (v.oculos) {
    case 'escuro':
      lenses(() => new THREE.BoxGeometry(0.038, 0.022, 0.008), black);
      kit.put(new THREE.BoxGeometry(0.03, 0.005, 0.006), black, [0, eye.y + 0.006, z]);
      temples(kit, f, black, 0.05, z);
      break;
    case 'juliet': {
      // Lente única espelhada abraçando o rosto.
      const mirror = '#ff8a3d';
      kit.put(new THREE.BoxGeometry(0.076, 0.024, 0.006), mirror, [0, eye.y + 0.002, z + 0.017]); // à frente do nariz
      for (const side of [1, -1]) kit.put(new THREE.BoxGeometry(0.03, 0.024, 0.006), mirror, [side * 0.052, eye.y + 0.002, z + 0.004], [0, side * 0.55, 0]);
      kit.put(new THREE.BoxGeometry(0.11, 0.006, 0.01), black, [0, eye.y + 0.017, z + 0.002]);
      temples(kit, f, black, 0.055, z);
      break;
    }
    case 'aviador': {
      const gold = GOLD;
      lenses(() => new THREE.SphereGeometry(0.022, 12, 8), '#3d3a28', 0.002);
      for (const side of [1, -1]) kit.put(new THREE.TorusGeometry(0.022, 0.0025, 4, 18), gold, [side * 0.033, eye.y, z + 0.004], [0, 0, 0], [1, 0.82, 1]);
      for (const dy of [0.006, 0.014]) kit.put(new THREE.BoxGeometry(0.024, 0.0025, 0.003), gold, [0, eye.y + dy, z + 0.004]);
      temples(kit, f, gold, 0.055, z);
      break;
    }
    case 'grau':
      for (const side of [1, -1]) kit.put(new THREE.TorusGeometry(0.021, 0.0035, 5, 20), black, [side * 0.033, eye.y, z]);
      kit.put(new THREE.BoxGeometry(0.024, 0.004, 0.004), black, [0, eye.y + 0.004, z]);
      temples(kit, f, black, 0.054, z);
      break;
    case 'tresD': {
      const white = '#f4f4f4';
      kit.put(new THREE.BoxGeometry(0.11, 0.034, 0.006), white, [0, eye.y, z]);
      lenses(() => new THREE.BoxGeometry(0.036, 0.021, 0.004), ['#e0283c', '#25b7e8'], 0.004);
      temples(kit, f, white, 0.055, z);
      break;
    }
    case 'coracao': {
      const pink = '#ff3d8b';
      lenses(() => flatShape(heartShape(0.024), 0.006), pink, -0.002);
      kit.put(new THREE.BoxGeometry(0.02, 0.005, 0.005), pink, [0, eye.y + 0.008, z]);
      temples(kit, f, pink, 0.055, z);
      break;
    }
    case 'estrela': {
      const yellow = '#ffd400';
      lenses(() => flatShape(starShape(0.032, 0.015), 0.006), yellow, -0.002);
      temples(kit, f, yellow, 0.06, z);
      break;
    }
    case 'bigode': {
      // Óculos de disfarce: armação redonda, narigão e bigodão.
      for (const side of [1, -1]) kit.put(new THREE.TorusGeometry(0.021, 0.0045, 5, 20), black, [side * 0.033, eye.y, z]);
      for (const side of [1, -1]) kit.put(new THREE.BoxGeometry(0.04, 0.01, 0.01), black, [side * 0.034, eye.y + 0.03, z - 0.004], [0, 0, side * -0.12]);
      kit.put(new THREE.SphereGeometry(0.027, 12, 10), '#e8a08a', [0, eye.y - 0.033, z + 0.022], [0, 0, 0], [1, 0.9, 1.1]);
      kit.put(new THREE.SphereGeometry(1, 12, 8), black, [0, f.mustache.y + 0.004, f.mustache.z + 0.012], [0.2, 0, 0], [0.05, 0.014, 0.014]);
      temples(kit, f, black, 0.054, z);
      break;
    }
  }
  return kit.build();
}

/** Monta as malhas do kit num grupo preso ao osso (o mount sobrescreve a escala do objeto). */
function mountKit(sk: Mountable, bone: string, kit: Kit, at: THREE.Vector3): void {
  const meshes = kit.build();
  if (!meshes.length) return;
  const g = new THREE.Group();
  g.add(...meshes);
  sk.mount(bone, g, at, new THREE.Quaternion());
}

/** Pescoço: corrente, cordão de ouro, colar havaiano, gravata, apito. */
export function buildNeck(v: CharacterVisual, sk: Mountable, ctx: WardrobeCtx, fit: BodyFit): void {
  if (v.pescoco === 'nenhum') return;
  const neck = sk.restPos('neck_01');
  const neckR = 0.09 * (1 + 0.55 * fit.fat);
  // Frente do peito, ~20 cm abaixo do pescoço (o peito sai com o tronco e com a gordura).
  const chestZ = 0.17 * fit.girth + 0.12 * fit.fat;
  const kit = new Kit(ctx.material, false);
  const ring = (radius: number, tube: number, m: Col, seg = 24) =>
    kit.put(new THREE.TorusGeometry(radius, tube, 6, seg), m, [0, -0.03, 0.02], [Math.PI / 2 + 0.35, 0, 0]);
  switch (v.pescoco) {
    case 'corrente':
      ring(neckR, 0.009, '#d4a017');
      mountKit(sk, 'neck_01', kit, neck);
      return;
    case 'cordaoOuro': {
      const gold = GOLD;
      ring(neckR + 0.01, 0.016, gold, 28);
      mountKit(sk, 'neck_01', kit, neck);
      // Medalhão no peito, preso ao tronco.
      const chest = new Kit(ctx.material, false);
      chest.put(new THREE.CylinderGeometry(0.042, 0.042, 0.01, 20), gold, [0, -0.2, chestZ + 0.012], [Math.PI / 2, 0, 0]);
      chest.put(flatShape(starShape(0.026, 0.011), 0.004), '#fff2a8', [0, -0.2, chestZ + 0.018]);
      mountKit(sk, 'spine_03', chest, neck);
      return;
    }
    case 'colarHavaiano': {
      const colors = ['#ff3d8b', '#ffd400', '#f4f4f4', '#ff8a1e'];
      const n = 16;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const front = Math.max(0, Math.cos(a));
        // Cai sobre o peito na frente.
        const R = neckR + 0.06 + 0.05 * fit.fat;
        kit.put(new THREE.SphereGeometry(0.03, 8, 6), colors[i % colors.length]!, [Math.sin(a) * R * (1 + 0.15 * fit.fat), -0.05 - 0.1 * front, 0.01 + Math.cos(a) * R + front * (0.05 + 0.1 * fit.fat)], [0, 0, 0], [1, 0.75, 1]);
      }
      mountKit(sk, 'spine_03', kit, neck);
      return;
    }
    case 'gravata': {
      const red = '#c8102e';
      const dark = '#7a0a1c';
      kit.put(new THREE.BoxGeometry(0.035, 0.03, 0.02), red, [0, -0.045, chestZ * 0.65 + 0.02]);
      // Lâmina larga embaixo; inclina para a frente por cima da barriga.
      const blade = new THREE.Shape();
      blade.moveTo(-0.014, 0);
      blade.lineTo(0.014, 0);
      blade.lineTo(0.03, -0.3);
      blade.lineTo(0, -0.34);
      blade.lineTo(-0.03, -0.3);
      blade.closePath();
      const lean = 0.25 * fit.belly + 0.25 * fit.fat;
      kit.put(flatShape(blade, 0.008), red, [0, -0.06, chestZ + 0.004], [-lean, 0, 0]);
      for (const y of [-0.12, -0.2]) kit.put(new THREE.BoxGeometry(0.05, 0.012, 0.002), dark, [0, -0.06 + y * Math.cos(lean), chestZ + 0.014 - y * Math.sin(lean)], [-lean, 0, -0.5]);
      mountKit(sk, 'spine_03', kit, neck);
      return;
    }
    case 'apito': {
      ring(neckR + 0.005, 0.004, '#1a1a1a');
      mountKit(sk, 'neck_01', kit, neck);
      const chest = new Kit(ctx.material, false);
      const steel = '#c9ced6';
      chest.put(new THREE.CylinderGeometry(0.014, 0.014, 0.035, 12), steel, [0, -0.19, chestZ + 0.016], [0, 0, Math.PI / 2]);
      chest.put(new THREE.BoxGeometry(0.03, 0.012, 0.014), steel, [0.03, -0.185, chestZ + 0.016]);
      mountKit(sk, 'spine_03', chest, neck);
      return;
    }
  }
}

/** Mãos: bandagem, luva sem dedo, luva, luva de boxe. O osso da mão corre em ±X na pose T. */
export function buildHands(v: CharacterVisual, sk: Mountable, ctx: WardrobeCtx): void {
  if (v.mao === 'nenhum') return;
  const m = paletteColor('corMao', v.corMao) ?? '#f2f2f2';
  for (const side of [1, -1] as const) {
    const kit = new Kit(ctx.material, false);
    const x = (d: number) => side * d;
    const along: [number, number, number] = [0, 0, Math.PI / 2];
    const band = (at: number, radius: number, len: number) => kit.put(new THREE.CylinderGeometry(radius, radius, len, 14), m, [x(at), 0, 0], along, [1, 1, 1]);
    switch (v.mao) {
      case 'bandagem':
        for (const [at, r] of [[-0.02, 0.04], [0.035, 0.045], [0.085, 0.047]] as const) kit.put(new THREE.CylinderGeometry(r, r, 0.03, 14), m, [x(at), 0, 0], along, [1, 0.62, 1]);
        break;
      case 'luvaSemDedo':
        kit.put(new THREE.SphereGeometry(1, 16, 10), m, [x(0.045), 0.004, 0], [0, 0, 0], [0.06, 0.034, 0.055]);
        band(-0.015, 0.043, 0.04);
        break;
      case 'luva':
        kit.put(new THREE.SphereGeometry(1, 16, 10), m, [x(0.065), 0.002, 0.004], [0, 0, 0], [0.085, 0.048, 0.062]);
        band(-0.01, 0.045, 0.05);
        break;
      case 'boxe':
        kit.put(new THREE.SphereGeometry(1, 18, 12), m, [x(0.08), 0, 0.01], [0, 0, 0], [0.11, 0.085, 0.095]);
        band(-0.025, 0.052, 0.09);
        kit.put(new THREE.BoxGeometry(0.06, 0.004, 0.012), '#f4f4f4', [x(-0.02), 0.052, 0]);
        break;
    }
    mountKit(sk, side > 0 ? 'hand_l' : 'hand_r', kit, sk.restPos(side > 0 ? 'hand_l' : 'hand_r'));
  }
}

/** Costas e cintura: mochila, pochete, boia de patinho, asas (cachecol, munhequeira e bandeira ficam no character). */
export function buildBack(v: CharacterVisual, sk: Mountable, ctx: WardrobeCtx, fit: BodyFit): void {
  const kit = new Kit(ctx.material);
  const spine = sk.restPos('spine_03');
  const pelvis = sk.restPos('pelvis');
  const waistR = 0.15 * fit.girth + 0.1 * fit.fat;
  switch (v.extra) {
    case 'mochila': {
      const back = -(0.12 * fit.girth + 0.07);
      kit.put(new THREE.BoxGeometry(0.25, 0.32, 0.12), '#2b2f36', [0, -0.12, back]);
      kit.put(new THREE.BoxGeometry(0.19, 0.12, 0.04), ctx.primary, [0, -0.19, back - 0.07]);
      kit.put(new THREE.BoxGeometry(0.19, 0.012, 0.042), ctx.trim, [0, -0.13, back - 0.07]);
      for (const s of [1, -1]) kit.put(new THREE.BoxGeometry(0.035, 0.012, 0.16), '#1a1a1a', [s * 0.08, 0.05, back * 0.4], [0.5, 0, 0]);
      mountKit(sk, 'spine_03', kit, spine);
      return;
    }
    case 'pochete': {
      const front = waistR + 0.06 * fit.belly + 0.03;
      kit.put(new THREE.CapsuleGeometry(0.035, 0.12, 4, 10), '#ff3d8b', [0, 0.06, front], [0, 0, Math.PI / 2]);
      kit.put(new THREE.BoxGeometry(0.13, 0.005, 0.01), '#ffd400', [0, 0.075, front + 0.03]);
      mountKit(sk, 'pelvis', kit, pelvis);
      return;
    }
    case 'boia': {
      const yellow = '#ffd21f';
      const ringR = waistR + 0.07 + 0.05 * fit.belly;
      kit.put(new THREE.TorusGeometry(ringR, 0.06, 10, 28), yellow, [0, 0.1, 0.02 + 0.04 * fit.belly], [Math.PI / 2, 0, 0]);
      const head: [number, number, number] = [0, 0.2, ringR + 0.05 + 0.04 * fit.belly];
      kit.put(new THREE.SphereGeometry(0.055, 12, 10), yellow, head);
      kit.put(new THREE.ConeGeometry(0.022, 0.06, 8), '#ff8a1e', [0, head[1] - 0.01, head[2] + 0.07], [Math.PI / 2, 0, 0], [1.4, 1, 0.6]);
      for (const s of [1, -1]) kit.put(new THREE.SphereGeometry(0.009, 6, 5), '#111111', [s * 0.025, head[1] + 0.02, head[2] + 0.045]);
      mountKit(sk, 'pelvis', kit, pelvis);
      return;
    }
    case 'asas': {
      const white = '#f7f7f7';
      const back = -(0.12 * fit.girth + 0.04);
      for (const s of [1, -1]) {
        for (const [dx, dy, len, w] of [[0.13, 0.08, 0.24, 0.12], [0.2, 0.02, 0.2, 0.1], [0.25, -0.05, 0.15, 0.08]] as const) {
          kit.put(new THREE.SphereGeometry(1, 12, 8), white, [s * dx, dy, back - 0.03], [0.15, s * 0.35, s * -0.9], [w * 0.25, len, w]);
        }
      }
      mountKit(sk, 'spine_03', kit, spine);
      return;
    }
  }
}
