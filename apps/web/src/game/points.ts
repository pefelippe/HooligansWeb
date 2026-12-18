import type { ControlPointDef, GameMap, MatchSnapshotInfo, TeamSide } from '@torcidas/shared';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Dominações no mundo. Por lugar: um chão em shader (contorno nítido da união dos retângulos, faixa
// listrada correndo na borda, grade de pontos por dentro e a cor de quem está tomando se espalhando a
// partir da bandeira), mastro com bandeira que sobe com a captura, anel de progresso no pé do mastro,
// balizas nos cantos e uma placa com nome e situação. Sem luz própria (com muitas dominações, cada luz
// pesa em todo material do mapa). Cores relativas a você: aliado azul, rival vermelho, neutro cinza.

export const POINT_COLORS = { ally: '#4dabf7', enemy: '#ff4d5e', neutral: '#c9ced6' } as const;
export const CONTEST_COLOR = '#ffd166';

type PointInfo = MatchSnapshotInfo['points'][number];
type Status = 'livre' | 'sua' | 'rival' | 'disputa';

/** Até 4 retângulos por lugar (a cidade usa no máximo 2). */
const MAX_RECTS = 4;
const POLE_H = 6.2;
const FLAG_W = 2.6;
const FLAG_H = 1.6;
/** Altura do feixe: passa dos prédios do centro (até ~20 m) com folga. */
const BEAM_H = 70;

// Trechos logdepthbuf: sem efeito com a profundidade normal; ficam para o shader seguir o renderer se ela voltar.
const FLOOR_VERT = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  varying vec2 vW;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vW = w.xz;
    gl_Position = projectionMatrix * viewMatrix * w;
    #include <logdepthbuf_vertex>
  }
`;
const UV_VERT = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    #include <logdepthbuf_vertex>
  }
`;

// Distância (m) até a borda da união dos retângulos: dentro de algum, o maior "quanto falta para sair".
const FLOOR_FRAG = /* glsl */ `
  uniform vec4 uRects[${MAX_RECTS}];
  uniform int uCount;
  uniform vec3 uColor;
  uniform vec3 uCapColor;
  uniform vec2 uCenter;
  uniform float uReach;
  uniform float uProgress;
  uniform float uTime;
  uniform float uPulse;
  varying vec2 vW;
  #include <logdepthbuf_pars_fragment>
  void main() {
    #include <logdepthbuf_fragment>
    float d = -1.0;
    for (int i = 0; i < ${MAX_RECTS}; i++) {
      if (i >= uCount) break;
      vec4 r = uRects[i];
      d = max(d, min(r.z - abs(vW.x - r.x), r.w - abs(vW.y - r.y)));
    }
    if (d < 0.0) discard;
    float aa = fwidth(d) * 1.5;
    float line = 1.0 - smoothstep(0.35 - aa, 0.35 + aa, d);
    float band = 1.0 - smoothstep(0.4, 2.4, d);
    float stripe = step(0.5, fract((vW.x + vW.y) * 0.28 - uTime * 0.35));
    float stripes = stripe * band * smoothstep(0.35, 0.6, d);
    vec2 g = fract(vW / 2.5) - 0.5;
    float dots = 1.0 - smoothstep(0.05, 0.09, length(g));
    // Captura: a cor de quem toma avança da bandeira para fora, com uma frente mais clara.
    float r = length(vW - uCenter);
    float front = uProgress * uReach;
    float cap = uProgress > 0.0 ? 1.0 - smoothstep(front - 0.6, front, r) : 0.0;
    float edge = uProgress > 0.0 && uProgress < 1.0 ? (1.0 - smoothstep(0.0, 0.8, abs(r - front))) : 0.0;
    vec3 col = mix(uColor, uCapColor, cap);
    float a = 0.16 + dots * 0.2 + band * 0.22 + stripes * 0.4 + cap * 0.22 + line;
    col = mix(col, vec3(1.0), edge * 0.6);
    a = max(a, edge * 0.55) * uPulse;
    gl_FragColor = vec4(col, a);
    #include <colorspace_fragment>
  }
`;

// Anel de progresso no pé do mastro: trilho escuro e o arco cheio na cor de quem está tomando.
const RING_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uProgress;
  varying vec2 vUv;
  #include <logdepthbuf_pars_fragment>
  void main() {
    #include <logdepthbuf_fragment>
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    float aa = fwidth(r);
    float ring = smoothstep(0.72 - aa, 0.72 + aa, r) * (1.0 - smoothstep(0.96 - aa, 0.96 + aa, r));
    if (ring <= 0.0) discard;
    float ang = fract(atan(p.x, -p.y) / 6.28318530718 + 1.0);
    float fill = step(ang, uProgress);
    vec3 col = mix(vec3(0.05, 0.06, 0.08), uColor, fill);
    gl_FragColor = vec4(col, ring * mix(0.45, 0.95, fill));
  }
`;

// Bandeira: tecido ondulando (mais preso perto do mastro), com o escudo branco no meio.
const FLAG_VERT = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  uniform float uTime;
  uniform float uWind;
  varying vec2 vUv;
  varying float vShade;
  void main() {
    vUv = uv;
    vec3 p = position;
    float k = uv.x;
    float w = sin(uv.x * 6.0 - uTime * uWind) * 0.22 * k + sin(uv.y * 3.0 + uTime * uWind * 0.7) * 0.05 * k;
    p.z += w;
    p.y -= k * k * 0.12;
    vShade = 0.78 + 0.22 * cos(uv.x * 6.0 - uTime * uWind);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    #include <logdepthbuf_vertex>
  }
`;
const FLAG_FRAG = /* glsl */ `
  uniform vec3 uColor;
  varying vec2 vUv;
  varying float vShade;
  #include <logdepthbuf_pars_fragment>
  void main() {
    #include <logdepthbuf_fragment>
    vec3 col = uColor * vShade;
    // Faixa branca na diagonal (bandeira de torcida) e barra escura no lado do mastro.
    float diag = abs(vUv.y - vUv.x * 0.62 - 0.19);
    col = mix(col, vec3(0.97) * vShade, 1.0 - smoothstep(0.07, 0.085, diag));
    col = mix(col, vec3(0.08), step(vUv.x, 0.05));
    gl_FragColor = vec4(col, 1.0);
  }
`;

/** Raio (m) do anel de luz no chão. */
const GLOW_R = 7;
const smokingPulse = (p: PointInfo) => p.contested || (p.capTeam !== null && p.progress > 0 && p.progress < 1);

let glowTex: THREE.CanvasTexture | null = null;
/** Anel macio: forte na borda, vazio no meio (o chão em shader continua legível por dentro). */
function glowRingTexture(): THREE.CanvasTexture {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  if (g) {
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(0.55, 'rgba(255,255,255,0.05)');
    grad.addColorStop(0.8, 'rgba(255,255,255,0.9)');
    grad.addColorStop(0.88, 'rgba(255,255,255,0.5)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
  }
  glowTex = new THREE.CanvasTexture(c);
  glowTex.colorSpace = THREE.SRGBColorSpace;
  return glowTex;
}

let beamTex: THREE.CanvasTexture | null = null;
/** Gradiente vertical: forte no chão, some no alto. */
function beamTexture(): THREE.CanvasTexture {
  if (beamTex) return beamTex;
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 128;
  const g = c.getContext('2d');
  if (g) {
    const grad = g.createLinearGradient(0, 128, 0, 0);
    grad.addColorStop(0, 'rgba(255,255,255,0.95)');
    grad.addColorStop(0.25, 'rgba(255,255,255,0.55)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 4, 128);
  }
  beamTex = new THREE.CanvasTexture(c);
  beamTex.colorSpace = THREE.SRGBColorSpace;
  return beamTex;
}

const STATUS_TEXT: Record<Status, string> = { livre: 'Livre · domine', sua: 'Sua torcida', rival: 'Rival · tome', disputa: 'Em disputa' };

/** Placa do lugar: nome grande, situação embaixo e a faixa na cor do dono. Redesenha só quando a situação muda. */
function drawPlate(c: HTMLCanvasElement, nome: string, status: Status, color: string): void {
  const g = c.getContext('2d');
  if (!g) return;
  const title = nome.toUpperCase();
  const sub = STATUS_TEXT[status].toUpperCase();
  g.font = '400 64px Anton, "Arial Narrow", sans-serif';
  const w = Math.max(420, Math.ceil(g.measureText(title).width + 96));
  if (c.width !== w) c.width = w;
  c.height = 150;
  g.clearRect(0, 0, c.width, c.height);
  const r = 22;
  const box = (x: number, y: number, bw: number, bh: number) => {
    g.beginPath();
    g.roundRect(x, y, bw, bh, r);
  };
  box(6, 6, w - 12, 138);
  g.fillStyle = 'rgba(8, 10, 15, 0.82)';
  g.fill();
  g.lineWidth = 4;
  g.strokeStyle = color;
  g.stroke();
  // Faixa de cor embaixo, com a situação.
  g.save();
  box(6, 6, w - 12, 138);
  g.clip();
  g.fillStyle = color;
  g.fillRect(6, 102, w - 12, 42);
  g.restore();
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#ffffff';
  g.font = '400 64px Anton, "Arial Narrow", sans-serif';
  g.fillText(title, w / 2, 58);
  g.font = '800 24px "Space Grotesk", system-ui, sans-serif';
  g.fillStyle = status === 'disputa' || status === 'livre' ? '#141821' : '#ffffff';
  g.fillText(sub, w / 2, 124);
}

interface PointView {
  def: ControlPointDef;
  group: THREE.Group;
  floor: THREE.ShaderMaterial;
  ring: THREE.ShaderMaterial;
  flag: THREE.Mesh;
  flagMat: THREE.ShaderMaterial;
  posts: THREE.MeshStandardMaterial;
  pennant: THREE.MeshStandardMaterial;
  stencil: THREE.MeshBasicMaterial;
  smoke: THREE.Sprite[];
  plate: THREE.Sprite;
  plateCanvas: HTMLCanvasElement;
  status: Status | null;
  beam: THREE.Mesh;
  beamMat: THREE.MeshBasicMaterial;
  flagY: number;
  glowMat: THREE.MeshBasicMaterial;
  /** Enfeites que somem de longe. */
  details: THREE.Object3D[];
}

/** Distância (m) a partir da qual só ficam chão, anel de luz, mastro com bandeira e placa. */
const DETAIL_FAR = 70;

// Peças iguais em todas as dominações.
const poleGeo = new THREE.CylinderGeometry(0.07, 0.09, POLE_H, 8);
const tipGeo = new THREE.SphereGeometry(0.16, 10, 8);
const baseGeo = new THREE.CylinderGeometry(0.45, 0.55, 0.3, 12);
const POST_H = 2.8;
const SMOKE_N = 10;
const postGeo = new THREE.CylinderGeometry(0.06, 0.08, POST_H, 6);
const capGeo = new THREE.SphereGeometry(0.11, 8, 6);
/** Bandeirinha de festa: triângulo apontando para baixo, pendurado pela base. */
const pennantGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-0.2, 0, 0, 0.2, 0, 0, 0, -0.42, 0], 3));
pennantGeo.computeVertexNormals();
const pennantWhite = new THREE.MeshStandardMaterial({ color: '#f4f6fa', side: THREE.DoubleSide, roughness: 0.8 });
const ropeMat = new THREE.LineBasicMaterial({ color: '#1c1f26' });

let smokeTex: THREE.CanvasTexture | null = null;
/** Fumaça: bolota macia (gradiente radial). */
function smokeTexture(): THREE.CanvasTexture {
  if (smokeTex) return smokeTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  if (g) {
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,0.9)');
    grad.addColorStop(0.5, 'rgba(255,255,255,0.45)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
  }
  smokeTex = new THREE.CanvasTexture(c);
  smokeTex.colorSpace = THREE.SRGBColorSpace;
  return smokeTex;
}

/** Nome em estêncil para pintar no chão: letras com as pontes do molde e a tinta falhada. */
function stencilTexture(text: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 256;
  const g = c.getContext('2d');
  if (g) {
    const label = text.toUpperCase();
    let size = 200;
    g.font = `400 ${size}px Anton, "Arial Narrow", sans-serif`;
    while (g.measureText(label).width > 960 && size > 60) {
      size -= 10;
      g.font = `400 ${size}px Anton, "Arial Narrow", sans-serif`;
    }
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#ffffff';
    g.fillText(label, 512, 136);
    g.globalCompositeOperation = 'destination-out';
    // Pontes do molde (faixa horizontal no meio) e falhas da tinta.
    g.fillRect(0, 128, 1024, 9);
    let seed = label.length * 97;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 260; i++) {
      g.globalAlpha = 0.3 + rnd() * 0.6;
      g.beginPath();
      g.arc(rnd() * 1024, rnd() * 256, 2 + rnd() * 7, 0, Math.PI * 2);
      g.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
const metal = new THREE.MeshStandardMaterial({ color: '#9aa3ad', metalness: 0.7, roughness: 0.35 });
const concrete = new THREE.MeshStandardMaterial({ color: '#5b616b', roughness: 0.9 });

export class ControlPoints {
  private readonly views = new Map<string, PointView>();

  constructor(
    private readonly scene: THREE.Scene,
    map: GameMap,
    private readonly myTeam: TeamSide,
  ) {
    for (const d of map.controlPoints) this.views.set(d.id, this.build(d));
  }

  private build(d: ControlPointDef): PointView {
    const group = new THREE.Group();
    const rects = d.area.slice(0, MAX_RECTS);
    // Chão: um plano só cobrindo a união (sem emenda nem cor dobrada onde os retângulos se cruzam).
    const minX = Math.min(...rects.map((r) => r.x - r.hw));
    const maxX = Math.max(...rects.map((r) => r.x + r.hw));
    const minZ = Math.min(...rects.map((r) => r.z - r.hd));
    const maxZ = Math.max(...rects.map((r) => r.z + r.hd));
    const reach = Math.max(...rects.flatMap((r) => [-1, 1].flatMap((sx) => [-1, 1].map((sz) => Math.hypot(r.x + sx * r.hw - d.label.x, r.z + sz * r.hd - d.label.z)))));
    const floor = new THREE.ShaderMaterial({
      vertexShader: FLOOR_VERT,
      fragmentShader: FLOOR_FRAG,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      uniforms: {
        uRects: { value: Array.from({ length: MAX_RECTS }, (_, i) => (rects[i] ? new THREE.Vector4(rects[i]!.x, rects[i]!.z, rects[i]!.hw, rects[i]!.hd) : new THREE.Vector4())) },
        uCount: { value: rects.length },
        uColor: { value: new THREE.Color(POINT_COLORS.neutral) },
        uCapColor: { value: new THREE.Color(POINT_COLORS.ally) },
        uCenter: { value: new THREE.Vector2(d.label.x, d.label.z) },
        uReach: { value: reach },
        uProgress: { value: 0 },
        uTime: { value: 0 },
        uPulse: { value: 1 },
      },
    });
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(maxX - minX, maxZ - minZ), floor);
    plane.rotation.x = -Math.PI / 2;
    plane.position.set((minX + maxX) / 2, 0.1, (minZ + maxZ) / 2);
    plane.renderOrder = 1;
    group.add(plane);

    // Contorno de festa: postes na borda (cantos e a cada ~10 m), corda e bandeirinhas alternando a cor
    // do dono com branco. Bordas que caem dentro de outro retângulo da mesma área ficam sem.
    const posts = new THREE.MeshStandardMaterial({ color: POINT_COLORS.neutral, emissive: POINT_COLORS.neutral, emissiveIntensity: 0.3, roughness: 0.5 });
    const pennant = new THREE.MeshStandardMaterial({ color: POINT_COLORS.neutral, side: THREE.DoubleSide, roughness: 0.8 });
    const inner = (px: number, pz: number, self: (typeof rects)[number]) => rects.some((o) => o !== self && Math.abs(px - o.x) < o.hw - 0.4 && Math.abs(pz - o.z) < o.hd - 0.4);
    const rope: number[] = [];
    /** Postes e bolinhas fundidos numa malha só por lugar (eram ~30 draw calls cada). */
    const postGeos: THREE.BufferGeometry[] = [];
    const flags: { x: number; y: number; z: number; yaw: number; white: boolean }[] = [];
    for (const r of rects) {
      const corners: [number, number][] = [[r.x - r.hw, r.z - r.hd], [r.x + r.hw, r.z - r.hd], [r.x + r.hw, r.z + r.hd], [r.x - r.hw, r.z + r.hd]];
      for (let e = 0; e < 4; e++) {
        const [ax, az] = corners[e]!;
        const [bx, bz] = corners[(e + 1) % 4]!;
        const len = Math.hypot(bx - ax, bz - az);
        const yaw = Math.atan2(bx - ax, bz - az);
        // Trechos da borda que são borda de verdade (fora dos outros retângulos), amostrados a cada 0,5 m.
        const runs: [number, number][] = [];
        let open: number | null = null;
        const N = Math.max(1, Math.round(len / 0.5));
        for (let i = 0; i <= N; i++) {
          const k = i / N;
          const ok = !inner(ax + (bx - ax) * k, az + (bz - az) * k, r);
          if (ok && open === null) open = k;
          if ((!ok || i === N) && open !== null) {
            const to = ok ? k : (i - 1) / N;
            if ((to - open) * len > 1) runs.push([open, to]);
            open = null;
          }
        }
        for (const [k0, k1] of runs) {
          const span = (k1 - k0) * len;
          const n = Math.max(1, Math.round(span / 10));
          for (let j = 0; j <= n; j++) {
            const k = k0 + ((k1 - k0) * j) / n;
            const px = ax + (bx - ax) * k;
            const pz = az + (bz - az) * k;
            postGeos.push(postGeo.clone().translate(px, POST_H / 2, pz), capGeo.clone().translate(px, POST_H + 0.08, pz));
            if (j === n) continue;
            // Corda com barriga entre dois postes e as bandeirinhas penduradas nela.
            const seg = span / n;
            const sag = Math.min(0.55, seg * 0.06);
            const steps = Math.max(2, Math.round(seg / 0.55));
            for (let m = 0; m < steps; m++) {
              const s0 = m / steps;
              const s1 = (m + 1) / steps;
              const at = (q: number) => {
                const kk = k + ((k1 - k0) / n) * q;
                return [ax + (bx - ax) * kk, POST_H - 0.1 - sag * 4 * q * (1 - q), az + (bz - az) * kk] as const;
              };
              rope.push(...at(s0), ...at(s1));
              const [fx, fy, fz] = at((s0 + s1) / 2);
              flags.push({ x: fx, y: fy, z: fz, yaw, white: m % 2 === 1 });
            }
          }
        }
      }
    }
    if (postGeos.length) {
      const fence = new THREE.Mesh(mergeGeometries(postGeos), posts);
      fence.castShadow = true;
      group.add(fence);
      for (const g of postGeos) g.dispose();
    }
    if (rope.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(rope, 3));
      group.add(new THREE.LineSegments(g, ropeMat));
    }
    const m4 = new THREE.Matrix4();
    const q4 = new THREE.Quaternion();
    for (const white of [false, true]) {
      const list = flags.filter((f) => f.white === white);
      if (!list.length) continue;
      const inst = new THREE.InstancedMesh(pennantGeo, white ? pennantWhite : pennant, list.length);
      list.forEach((f, i) => {
        // Leve balanço fixo por bandeirinha, para não ficarem duras em fila.
        q4.setFromEuler(new THREE.Euler(Math.sin(i * 1.7) * 0.25, f.yaw + Math.PI / 2, 0, 'YXZ'));
        inst.setMatrixAt(i, m4.compose(new THREE.Vector3(f.x, f.y, f.z), q4, new THREE.Vector3(1, 1, 1)));
      });
      group.add(inst);
    }

    // Nome pintado no chão em estêncil, ao lado do mastro (tinta na cor do dono, gasta).
    const stencil = new THREE.MeshBasicMaterial({ map: stencilTexture(d.curto), color: POINT_COLORS.neutral, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 });
    const sw = Math.min(12, Math.max(6, d.curto.length * 1.3));
    const paint = new THREE.Mesh(new THREE.PlaneGeometry(sw, sw / 4), stencil);
    paint.rotation.x = -Math.PI / 2;
    const home = rects.find((r) => Math.abs(d.label.x - r.x) <= r.hw && Math.abs(d.label.z - r.z) <= r.hd) ?? rects[0]!;
    const below = d.label.z - home.z > -home.hd + 6;
    paint.position.set(d.label.x, 0.11, d.label.z + (below ? -4.2 : 4.2));
    paint.renderOrder = 2;
    group.add(paint);

    // Sinalizadores: fumaça subindo do pé do mastro enquanto alguém está tomando.
    const smoke = Array.from({ length: SMOKE_N }, () => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeTexture(), transparent: true, depthWrite: false, opacity: 0 }));
      sp.visible = false;
      group.add(sp);
      return sp;
    });

    // Mastro com base de concreto, bandeira e o anel de progresso no chão em volta.
    const { x, z } = d.label;
    const base = new THREE.Mesh(baseGeo, concrete);
    base.position.set(x, 0.15, z);
    const pole = new THREE.Mesh(mergeGeometries([poleGeo.clone().translate(0, POLE_H / 2, 0), tipGeo.clone().translate(0, POLE_H + 0.1, 0)]), metal);
    pole.position.set(x, 0, z);
    pole.castShadow = true;
    group.add(base, pole);
    // Anel de luz no chão (soma luz, sem pós): acha a dominação de longe, na cor do dono.
    const glowMat = new THREE.MeshBasicMaterial({ map: glowRingTexture(), color: POINT_COLORS.neutral, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false });
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(GLOW_R * 2, GLOW_R * 2), glowMat);
    glow.rotation.x = -Math.PI / 2;
    glow.position.set(x, 0.14, z);
    glow.renderOrder = 2;
    group.add(glow);
    const flagMat = new THREE.ShaderMaterial({
      vertexShader: FLAG_VERT,
      fragmentShader: FLAG_FRAG,
      side: THREE.DoubleSide,
      uniforms: { uColor: { value: new THREE.Color(POINT_COLORS.neutral) }, uTime: { value: 0 }, uWind: { value: 3 } },
    });
    const flagGeo = new THREE.PlaneGeometry(FLAG_W, FLAG_H, 16, 6);
    flagGeo.translate(FLAG_W / 2 + 0.08, -FLAG_H / 2, 0);
    const flag = new THREE.Mesh(flagGeo, flagMat);
    flag.position.set(x, POLE_H, z);
    flag.castShadow = true;
    group.add(flag);
    const ring = new THREE.ShaderMaterial({
      vertexShader: UV_VERT,
      fragmentShader: RING_FRAG,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      uniforms: { uColor: { value: new THREE.Color(POINT_COLORS.ally) }, uProgress: { value: 0 } },
    });
    const ringMesh = new THREE.Mesh(new THREE.PlaneGeometry(5, 5), ring);
    ringMesh.rotation.x = -Math.PI / 2;
    ringMesh.position.set(x, 0.12, z);
    ringMesh.renderOrder = 2;
    group.add(ringMesh);

    const plateCanvas = document.createElement('canvas');
    const tex = new THREE.CanvasTexture(plateCanvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const plate = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false, toneMapped: false }));
    plate.position.set(x, POLE_H + 1.6, z);
    group.add(plate);

    const beamMat = new THREE.MeshBasicMaterial({ map: beamTexture(), transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.8, BEAM_H, 20, 1, true), beamMat);
    beam.position.set(x, BEAM_H / 2, z);
    beam.visible = false;
    beam.renderOrder = 3;
    group.add(beam);
    this.scene.add(group);
    const details = group.children.filter((o) => o !== plane && o !== glow && o !== flag && o !== plate && o !== beam && o !== pole && o !== ringMesh && !(o instanceof THREE.Sprite));
    return { def: d, group, floor, ring, flag, flagMat, posts, pennant, stencil, smoke, plate, plateCanvas, status: null, beam, beamMat, flagY: 1, glowMat, details };
  }

  colorOf(team: TeamSide | null): string {
    return team === null ? POINT_COLORS.neutral : team === this.myTeam ? POINT_COLORS.ally : POINT_COLORS.enemy;
  }

  /** `eye`: posição da câmera; longe, os enfeites do lugar (postes, corda, bandeirinhas, estêncil) somem. */
  update(points: readonly PointInfo[], now: number, eye?: THREE.Vector3): void {
    const t = now / 1000;
    // Morro: o servidor só manda o ponto ativo; os outros lugares somem.
    for (const [id, v] of this.views) v.group.visible = points.some((p) => p.id === id);
    for (const p of points) {
      const v = this.views.get(p.id);
      if (!v) continue;
      const far = !!eye && Math.hypot(eye.x - v.def.label.x, eye.z - v.def.label.z) > DETAIL_FAR;
      for (const o of v.details) o.visible = !far;
      const owner = this.colorOf(p.owner);
      // Enchendo ou esvaziando: a barra é de quem está tomando (capTeam).
      const showing = p.capTeam !== null && p.progress > 0 && !(p.owner === p.capTeam && p.progress >= 1);
      const cap = showing ? this.colorOf(p.capTeam) : owner;
      const u = v.floor.uniforms;
      (u.uColor!.value as THREE.Color).set(owner);
      (u.uCapColor!.value as THREE.Color).set(p.contested ? CONTEST_COLOR : cap);
      u.uProgress!.value = showing ? p.progress : 0;
      u.uTime!.value = t;
      u.uPulse!.value = p.contested ? 0.75 + 0.35 * (0.5 + 0.5 * Math.sin(now / 90)) : 1;
      v.posts.color.set(owner);
      v.posts.emissive.set(owner);
      v.pennant.color.set(owner);
      v.stencil.color.set(owner);
      v.glowMat.color.set(p.contested ? CONTEST_COLOR : cap);
      v.glowMat.opacity = 0.55 + 0.3 * (0.5 + 0.5 * Math.sin(now / (smokingPulse(p) ? 160 : 700)));
      v.stencil.opacity = p.owner === null ? 0.7 : 0.85;
      // Fumaça: sobe, abre e some em ciclo; cada bolota num tempo diferente.
      const smoking = showing || p.contested;
      v.smoke.forEach((sp, i) => {
        sp.visible = smoking;
        if (!smoking) return;
        const life = (t * 0.32 + i / SMOKE_N) % 1;
        const a = i * 2.4;
        sp.position.set(v.def.label.x + Math.cos(a) * (0.5 + life * 1.4), 0.4 + life * 6.5, v.def.label.z + Math.sin(a) * (0.5 + life * 1.4));
        sp.scale.setScalar(0.8 + life * 3.2);
        sp.material.color.set(p.contested ? CONTEST_COLOR : cap);
        sp.material.opacity = Math.min(1, life * 6) * (1 - life) * 0.55;
      });
      (v.ring.uniforms.uColor!.value as THREE.Color).set(p.contested ? CONTEST_COLOR : cap);
      v.ring.uniforms.uProgress!.value = showing ? p.progress : p.owner !== null ? 1 : 0;

      // Bandeira: no alto com o dono; tomando, sobe com o progresso na cor de quem toma; livre, meio mastro.
      const flagColor = showing ? cap : owner;
      const target = showing ? 1.6 + p.progress * (POLE_H - 1.6) : p.owner !== null ? POLE_H : POLE_H * 0.45;
      v.flagY += (target - v.flagY) * 0.12;
      v.flag.position.y = v.flagY;
      (v.flagMat.uniforms.uColor!.value as THREE.Color).set(flagColor);
      v.flagMat.uniforms.uTime!.value = t;
      v.flagMat.uniforms.uWind!.value = p.contested ? 9 : showing ? 5 : 3;

      const status: Status = p.contested ? 'disputa' : p.owner === null ? 'livre' : p.owner === this.myTeam ? 'sua' : 'rival';
      if (status !== v.status) {
        v.status = status;
        drawPlate(v.plateCanvas, v.def.nome, status, status === 'disputa' ? CONTEST_COLOR : owner);
        const map = v.plate.material.map;
        if (map) map.needsUpdate = true;
        v.plate.scale.set((2.4 * v.plateCanvas.width) / v.plateCanvas.height, 2.4, 1);
      }
      v.plate.position.y = POLE_H + 1.6 + Math.sin(now / 600) * 0.1;

      // Feixe: onde está rolando dominação (enchendo, esvaziando ou em disputa), visível de longe.
      // Com um ponto só (morro), fica aceso sempre: é para lá que todo mundo corre.
      v.beam.visible = showing || p.contested || points.length === 1;
      if (v.beam.visible) {
        v.beamMat.color.set(p.contested ? CONTEST_COLOR : cap);
        v.beamMat.opacity = !showing && !p.contested ? 0.1 : 0.45 + 0.25 * (0.5 + 0.5 * Math.sin(now / (p.contested ? 110 : 260)));
        v.beam.rotation.y = now / 1500;
      }
    }
  }

  dispose(): void {
    for (const v of this.views.values()) {
      this.scene.remove(v.group);
      v.group.traverse((o) => {
        if (o instanceof THREE.Mesh && ![poleGeo, tipGeo, baseGeo, postGeo, capGeo, pennantGeo].includes(o.geometry)) o.geometry.dispose();
      });
      v.floor.dispose();
      v.ring.dispose();
      v.flagMat.dispose();
      v.posts.dispose();
      v.pennant.dispose();
      v.stencil.map?.dispose();
      v.stencil.dispose();
      for (const sp of v.smoke) sp.material.dispose();
      v.beamMat.dispose();
      v.plate.material.map?.dispose();
      v.plate.material.dispose();
    }
    this.views.clear();
  }
}
