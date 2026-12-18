import * as THREE from 'three';

// Kit de fachada de Fortaleza (plano-visual, passo 10), feito no código: letreiros pintados em canvas com
// nome inventado, ar-condicionado na parede, varal na laje. As peças usam cores chapadas (`std`) e um
// atlas só para os letreiros, então o mergeStatic funde tudo nos baldes que já existem: quase nenhuma
// draw call a mais, só triângulos (poucos: caixas e planos).

/** Nomes inventados (nenhuma marca real). */
const NOMES = [
  'MERCANTIL DO ZÉ',
  'BAR DA TIA NENA',
  'TAPIOCARIA SOL',
  'AÇAÍ DO PORTO',
  'BARBEARIA TOP',
  'ÓTICA LUZ',
  'CALDO DE CANA',
  'BAZAR 1,99',
  'PEIXARIA MAR',
  'LAN HOUSE 2000',
  'CHURRASQUINHO',
  'SORVETERIA GELO',
  'CELULAR & CIA',
  'PASTEL DO BETO',
  'PAPELARIA ABC',
  'FRANGO ASSADO',
];
const FUNDOS = ['#e63946', '#ffb703', '#2a9d8f', '#219ebc', '#8338ec', '#fb8500', '#06d6a0', '#ef476f'];
const COLS = 4;
const ROWS = 4;
const CW = 256;
const CH = 64;

let atlas: THREE.MeshStandardMaterial | null = null;
/** Letreiros num atlas só (4 × 4): um material para todos, acende à noite pelo emissive. */
function signMaterial(): THREE.MeshStandardMaterial {
  if (atlas) return atlas;
  const c = document.createElement('canvas');
  c.width = CW * COLS;
  c.height = CH * ROWS;
  const g = c.getContext('2d');
  if (g) {
    NOMES.forEach((nome, i) => {
      const x = (i % COLS) * CW;
      const y = Math.floor(i / COLS) * CH;
      const bg = FUNDOS[i % FUNDOS.length]!;
      g.fillStyle = bg;
      g.fillRect(x + 2, y + 2, CW - 4, CH - 4);
      g.strokeStyle = 'rgba(255,255,255,0.85)';
      g.lineWidth = 3;
      g.strokeRect(x + 6, y + 6, CW - 12, CH - 12);
      g.fillStyle = i % 3 === 1 ? '#141414' : '#ffffff';
      g.font = '900 34px "Barlow Condensed", "Arial Narrow", Impact, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(nome, x + CW / 2, y + CH / 2 + 2, CW - 24);
    });
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  atlas = new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.6, roughness: 0.7 });
  return atlas;
}

/** Plano de letreiro com a célula `i` do atlas, de frente para +z. */
function signPlane(w: number, h: number, i: number): THREE.PlaneGeometry {
  const geo = new THREE.PlaneGeometry(w, h);
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  const u0 = (i % COLS) / COLS;
  const v0 = 1 - (Math.floor(i / COLS) + 1) / ROWS;
  for (let k = 0; k < uv.count; k++) uv.setXY(k, u0 + uv.getX(k) / COLS, v0 + uv.getY(k) / ROWS);
  return geo;
}

type Mat = (color: THREE.ColorRepresentation) => THREE.Material;

/** As quatro faces da caixa: centro (x, z), para onde olham (yaw) e a largura. */
function faces(w: number, d: number): { x: number; z: number; yaw: number; len: number }[] {
  return [
    { x: 0, z: d / 2, yaw: 0, len: w },
    { x: 0, z: -d / 2, yaw: Math.PI, len: w },
    { x: w / 2, z: 0, yaw: Math.PI / 2, len: d },
    { x: -w / 2, z: 0, yaw: -Math.PI / 2, len: d },
  ];
}

function put(g: THREE.Group, geo: THREE.BufferGeometry, mat: THREE.Material, f: { x: number; z: number; yaw: number }, along: number, y: number, out: number, cast = false): void {
  const m = new THREE.Mesh(geo, mat);
  const c = Math.cos(f.yaw);
  const s = Math.sin(f.yaw);
  // "along" corre pela face (direita de quem olha para ela), "out" sai da parede.
  m.position.set(f.x + c * along + s * out, y, f.z - s * along + c * out);
  m.rotation.y = f.yaw;
  m.castShadow = cast;
  m.receiveShadow = true;
  g.add(m);
}

const AC = new THREE.BoxGeometry(0.85, 0.5, 0.42);
const AC_GRILL = new THREE.BoxGeometry(0.5, 0.36, 0.02);

/** Prédio: letreiros em cima da marquise (um por loja de 6 m) e ar-condicionado pendurado nos andares. */
export function predioKit(g: THREE.Group, w: number, d: number, shopH: number, floors: number, upper: number, rnd: () => number, mat: Mat): void {
  const sign = signMaterial();
  for (const f of faces(w, d)) {
    const shops = Math.floor(f.len / 6);
    for (let k = 0; k < shops; k++) {
      if (rnd() < 0.35) continue;
      const along = -f.len / 2 + 3 + k * 6;
      put(g, signPlane(4.6, 1.0, Math.floor(rnd() * NOMES.length)), sign, f, along, shopH + 0.75, 0.62);
    }
    // Ar-condicionado: alguns por andar, na altura do peitoril, saindo 0,25 m da parede.
    const fh = upper / floors;
    for (let fl = 0; fl < floors; fl++)
      for (let a = -f.len / 2 + 2; a < f.len / 2 - 1; a += 4) {
        if (rnd() > 0.22) continue;
        put(g, AC, mat('#d9dde2'), f, a + 1, shopH + fl * fh + 0.7, 0.21, true);
        put(g, AC_GRILL, mat('#5d646d'), f, a + 1, shopH + fl * fh + 0.7, 0.43);
      }
  }
}

const POLE = new THREE.BoxGeometry(0.06, 1.6, 0.06);
const LINE = new THREE.BoxGeometry(0.02, 0.02, 1);
const CLOTH = new THREE.BoxGeometry(0.5, 0.55, 0.03);
const ROUPA = ['#e63946', '#ffffff', '#219ebc', '#ffb703', '#f28482', '#2a9d8f', '#8338ec'];

/** Casa: ar-condicionado numa parede e, na laje, varal com roupa colorida. */
export function casaKit(g: THREE.Group, w: number, d: number, h: number, laje: boolean, rnd: () => number, mat: Mat): void {
  const fs = faces(w, d);
  if (rnd() < 0.55) {
    const f = fs[Math.floor(rnd() * 4)]!;
    const a = (rnd() - 0.5) * (f.len - 2);
    const y = Math.min(h - 0.6, 2.3);
    put(g, AC, mat('#d9dde2'), f, a, y, 0.21, true);
    put(g, AC_GRILL, mat('#5d646d'), f, a, y, 0.43);
  }
  if (!laje || w < 4 || d < 4) return;
  // Varal: dois postes, a corda e 3–5 peças penduradas.
  const len = Math.min(w, d) - 1.6;
  const top = h + 0.5;
  const alongX = w >= d;
  const pole = mat('#9aa1ab');
  for (const s of [-1, 1]) {
    const m = new THREE.Mesh(POLE, pole);
    m.position.set(alongX ? (s * len) / 2 : 0, top + 0.8, alongX ? 0 : (s * len) / 2);
    g.add(m);
  }
  const line = new THREE.Mesh(LINE, mat('#2b2b2b'));
  line.scale.z = len;
  line.position.set(0, top + 1.5, 0);
  if (alongX) line.rotation.y = Math.PI / 2;
  g.add(line);
  const n = 3 + Math.floor(rnd() * 3);
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n - 0.5;
    const m = new THREE.Mesh(CLOTH, mat(ROUPA[Math.floor(rnd() * ROUPA.length)]!));
    m.position.set(alongX ? t * len : 0, top + 1.2, alongX ? 0 : t * len);
    if (!alongX) m.rotation.y = Math.PI / 2;
    m.castShadow = true;
    g.add(m);
  }
}
