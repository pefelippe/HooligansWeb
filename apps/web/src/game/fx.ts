import * as THREE from 'three';

// Efeitos de combate: números de dano, faíscas, onomatopeias de HQ ("POW!") e fogos de artifício.
// Tudo em espaço de mundo (sprites/points), sem passar pelo React.

export interface NumberStyle {
  color: string;
  /** Escala do texto (1 = normal). */
  size: number;
  opacity: number;
}

interface Floater {
  sprite: THREE.Sprite;
  anchor: THREE.Object3D;
  base: THREE.Vector3;
  age: number;
  drift: number;
  size: number;
}

interface Comic {
  sprite: THREE.Sprite;
  age: number;
  size: number;
}

interface Rocket {
  points: THREE.Points;
  from: THREE.Vector3;
  to: THREE.Vector3;
  age: number;
  delay: number;
  color: string;
  onBurst?: () => void;
}

const NUMBER_LIFE = 0.8;
const COMIC_LIFE = 0.6;
const ROCKET_TIME = 0.8;

export type ComicStyle = 'hit' | 'heavy' | 'ko' | 'block' | 'boom';
/** Cores da explosão de HQ: [miolo, raios, texto]. */
const COMIC_COLORS: Record<ComicStyle, [string, string, string]> = {
  hit: ['#ffe14d', '#ff9d1c', '#ffffff'],
  heavy: ['#ff9d1c', '#ff3b3b', '#ffe14d'],
  ko: ['#ff3b3b', '#7a0d1a', '#ffe14d'],
  block: ['#bfe3ff', '#4d8fd6', '#ffffff'],
  boom: ['#ffb020', '#ff3b1f', '#fff3b0'],
};

const comicCache = new Map<string, THREE.CanvasTexture>();
const _o = new THREE.Vector3();

/** Explosão de quadrinho: estrela de pontas irregulares, retícula de pontos e a palavra torta por cima. */
function comicTexture(word: string, style: ComicStyle): THREE.CanvasTexture {
  const key = `${style}|${word}`;
  const cached = comicCache.get(key);
  if (cached) return cached;
  const [core, rim, ink] = COMIC_COLORS[style];
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 192;
  const g = c.getContext('2d');
  if (g) {
    const cx = 128;
    const cy = 96;
    const spikes = 13;
    g.beginPath();
    for (let i = 0; i < spikes * 2; i++) {
      const a = (i / (spikes * 2)) * Math.PI * 2;
      // Pontas de tamanhos diferentes, determinísticas pelo índice (a mesma palavra sai sempre igual).
      const r = i % 2 === 0 ? 70 + ((i * 37) % 19) : 44 + ((i * 11) % 9);
      g.lineTo(cx + Math.cos(a) * r * 1.4, cy + Math.sin(a) * r);
    }
    g.closePath();
    g.fillStyle = rim;
    g.fill();
    g.lineWidth = 6;
    g.strokeStyle = '#111';
    g.stroke();
    // Miolo com retícula (pontinhos de HQ).
    g.save();
    g.clip();
    const grad = g.createRadialGradient(cx, cy, 10, cx, cy, 110);
    grad.addColorStop(0, core);
    grad.addColorStop(0.7, core);
    grad.addColorStop(1, rim);
    g.fillStyle = grad;
    g.fillRect(0, 0, 256, 192);
    g.fillStyle = 'rgba(0,0,0,0.16)';
    for (let y = 4; y < 192; y += 9) for (let x = (y / 9) % 2 ? 4 : 8.5; x < 256; x += 9) g.fillRect(x, y, 3, 3);
    g.restore();
    // Palavra inclinada, contorno grosso preto e sombra deslocada.
    g.save();
    g.translate(cx, cy + 4);
    g.rotate(-0.12);
    const size = word.length > 5 ? 54 : 66;
    g.font = `800 ${size}px "Barlow Condensed", Impact, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.lineWidth = 12;
    g.strokeStyle = '#111';
    g.fillStyle = '#111';
    g.strokeText(word, 4, 5);
    g.fillText(word, 4, 5);
    g.strokeText(word, 0, 0);
    g.fillStyle = ink;
    g.fillText(word, 0, 0);
    g.restore();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  comicCache.set(key, tex);
  return tex;
}

const numberCache = new Map<string, THREE.CanvasTexture>();
/** Texto do número de dano (em cache: o mesmo "12" amarelo é desenhado uma vez só). */
function numberTexture(text: string, color: string): THREE.CanvasTexture {
  const key = `${color}|${text}`;
  const hit = numberCache.get(key);
  if (hit) return hit;
  if (numberCache.size > 400) {
    for (const t of numberCache.values()) t.dispose();
    numberCache.clear();
  }
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const g = c.getContext('2d');
  if (g) {
    g.font = '800 44px "Barlow Condensed", Inter, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = 7;
    g.strokeStyle = 'rgba(0,0,0,0.85)';
    g.strokeText(text, 64, 34);
    g.fillStyle = color;
    g.fillText(text, 64, 34);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  numberCache.set(key, tex);
  return tex;
}

// ------------------------------------------------------------ partículas em pool

/** Meia altura do canvas em pixels (o engine atualiza no resize): tamanho das partículas em metros. */
export const pointScale = { value: 540 };

const PART_VERT = /* glsl */ `
  uniform float uHalfH;
  attribute vec4 aColor;
  attribute float aSize;
  varying vec4 vColor;
  void main() {
    vColor = aColor;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    // Tamanho em metros (perspectiva), com teto para não cobrir a tela de perto.
    gl_PointSize = min(160.0, aSize * projectionMatrix[1][1] * uHalfH / -mv.z);
  }
`;
const PART_FRAG = /* glsl */ `
  varying vec4 vColor;
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float r = dot(p, p);
    if (r > 1.0 || vColor.a <= 0.0) discard;
    gl_FragColor = vec4(vColor.rgb, vColor.a * (1.0 - r * r));
  }
`;

export interface EmitOpts {
  color: THREE.ColorRepresentation;
  /** Velocidade (m/s) para fora e para cima (fração de `speed`). */
  speed: number;
  up?: number;
  /** Direção preferida (xz) e quanto ela pesa (0 = em volta). */
  dir?: { x: number; z: number };
  aim?: number;
  /** Espalha a origem (m). */
  jitter?: number;
  life: number;
  /** Tamanho (m) no começo e no fim. */
  size: number;
  grow?: number;
  gravity?: number;
  /** Fração da velocidade que sobra por segundo. */
  drag?: number;
  alpha?: number;
}

/**
 * Pool de partículas: um THREE.Points só (uma draw call) com N vagas em anel. Emitir não aloca: a vaga
 * mais velha é reaproveitada. Faíscas, poeira, fumaça, confete, fogos e detritos passam todos por aqui.
 */
export class Particles {
  readonly points: THREE.Points;
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private readonly size: Float32Array;
  private readonly vel: Float32Array;
  /** Por vaga: idade, vida, tamanho inicial, final, gravidade, arrasto, alfa. */
  private readonly st: Float32Array;
  private next = 0;
  private live = 0;
  private readonly c = new THREE.Color();

  constructor(
    scene: THREE.Scene,
    private readonly cap: number,
    additive: boolean,
  ) {
    this.pos = new Float32Array(cap * 3);
    this.col = new Float32Array(cap * 4);
    this.size = new Float32Array(cap);
    this.vel = new Float32Array(cap * 3);
    this.st = new Float32Array(cap * 7);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      vertexShader: PART_VERT,
      uniforms: { uHalfH: pointScale },
      fragmentShader: PART_FRAG,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    scene.add(this.points);
  }

  emit(n: number, at: THREE.Vector3 | { x: number; y: number; z: number }, o: EmitOpts): void {
    this.c.set(o.color);
    for (let k = 0; k < n; k++) {
      const i = this.next;
      this.next = (this.next + 1) % this.cap;
      const j = o.jitter ?? 0;
      this.pos[i * 3] = at.x + (Math.random() - 0.5) * j;
      this.pos[i * 3 + 1] = at.y + (Math.random() - 0.5) * j * 0.5;
      this.pos[i * 3 + 2] = at.z + (Math.random() - 0.5) * j;
      const a = Math.random() * Math.PI * 2;
      const sp = o.speed * (0.45 + Math.random() * 0.55);
      let vx = Math.cos(a);
      let vz = Math.sin(a);
      if (o.dir && o.aim) {
        vx = vx * (1 - o.aim) + o.dir.x * o.aim;
        vz = vz * (1 - o.aim) + o.dir.z * o.aim;
      }
      this.vel[i * 3] = vx * sp;
      this.vel[i * 3 + 1] = (o.up ?? 0.5) * sp * (0.5 + Math.random() * 0.7);
      this.vel[i * 3 + 2] = vz * sp;
      this.col.set([this.c.r, this.c.g, this.c.b, o.alpha ?? 1], i * 4);
      this.size[i] = o.size;
      this.st.set([0, o.life * (0.7 + Math.random() * 0.5), o.size, o.grow ?? o.size, o.gravity ?? 0, o.drag ?? 1, o.alpha ?? 1], i * 7);
    }
    this.live = this.cap;
  }

  update(dt: number): void {
    if (!this.live) return;
    let alive = 0;
    for (let i = 0; i < this.cap; i++) {
      const s = i * 7;
      const life = this.st[s + 1]!;
      if (life <= 0) continue;
      const age = (this.st[s] = this.st[s]! + dt);
      if (age >= life) {
        this.st[s + 1] = 0;
        this.col[i * 4 + 3] = 0;
        continue;
      }
      alive++;
      const t = age / life;
      const keep = this.st[s + 5]! === 1 ? 1 : this.st[s + 5]! ** dt;
      const v = i * 3;
      this.vel[v] = this.vel[v]! * keep;
      this.vel[v + 1] = this.vel[v + 1]! * keep - this.st[s + 4]! * dt;
      this.vel[v + 2] = this.vel[v + 2]! * keep;
      this.pos[v] = this.pos[v]! + this.vel[v]! * dt;
      // Não atravessa o chão: quica de leve e escorrega.
      const y = this.pos[v + 1]! + this.vel[v + 1]! * dt;
      if (y < 0.03 && this.vel[v + 1]! < 0) {
        this.pos[v + 1] = 0.03;
        this.vel[v + 1] = -this.vel[v + 1]! * 0.25;
        this.vel[v] = this.vel[v]! * 0.6;
        this.vel[v + 2] = this.vel[v + 2]! * 0.6;
      } else this.pos[v + 1] = y;
      this.pos[v + 2] = this.pos[v + 2]! + this.vel[v + 2]! * dt;
      this.size[i] = this.st[s + 2]! + (this.st[s + 3]! - this.st[s + 2]!) * t;
      this.col[i * 4 + 3] = this.st[s + 6]! * (t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3);
    }
    this.live = alive;
    const g = this.points.geometry;
    g.attributes.position!.needsUpdate = true;
    g.attributes.aColor!.needsUpdate = true;
    g.attributes.aSize!.needsUpdate = true;
  }

  dispose(): void {
    this.points.removeFromParent();
    this.points.geometry.dispose();
    (this.points.material as THREE.Material).dispose();
  }
}

export class CombatFx {
  private readonly floaters: Floater[] = [];
  /** Sprites de número livres (reaproveitados: golpe não aloca). */
  private readonly spare: THREE.Sprite[] = [];
  private readonly comics: Comic[] = [];
  private readonly rockets: Rocket[] = [];
  /** Luz que soma (faíscas, brasa, fogos, rastro) e fumaça/poeira/confete (alfa normal). */
  readonly glow: Particles;
  readonly soft: Particles;

  constructor(private readonly scene: THREE.Scene) {
    this.glow = new Particles(scene, 2500, true);
    this.soft = new Particles(scene, 2000, false);
  }

  /** Número de dano preso ao boneco (segue o boneco enquanto sobe). */
  number(anchor: THREE.Object3D, text: string, style: NumberStyle): void {
    const sprite = this.spare.pop() ?? new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false, toneMapped: false }));
    sprite.material.map = numberTexture(text, style.color);
    sprite.material.opacity = style.opacity;
    sprite.renderOrder = 20;
    sprite.scale.set(0.9 * style.size, 0.45 * style.size, 1);
    // Espalha um pouco para números seguidos não ficarem um em cima do outro.
    const drift = (Math.random() - 0.5) * 0.6;
    const base = anchor.getWorldPosition(new THREE.Vector3());
    sprite.position.copy(base).add(new THREE.Vector3(drift, 2.4, 0));
    this.scene.add(sprite);
    this.floaters.push({ sprite, anchor, base, age: 0, drift, size: style.size });
  }

  /** Faíscas saindo do peito do alvo (e um pouco de poeira no pé, nos golpes fortes). */
  spark(anchor: THREE.Object3D, color: string, count: number): void {
    anchor.getWorldPosition(_o);
    _o.y += 1.25;
    this.glow.emit(count, _o, { color, speed: 6, up: 0.6, life: 0.35, size: 0.12, grow: 0.04, gravity: 18, jitter: 0.2 });
    if (count >= 14) {
      _o.y -= 1.2;
      this.soft.emit(Math.ceil(count / 3), _o, { color: '#b8a58c', speed: 1.6, up: 0.25, life: 0.6, size: 0.35, grow: 1.1, gravity: 0, drag: 0.15, jitter: 0.5, alpha: 0.45 });
    }
  }

  /** Rastro de golpe pesado: um traço de brasa do atacante até o alvo, no alto do corpo. */
  trail(from: THREE.Vector3, to: THREE.Vector3, color: string): void {
    for (let i = 0; i <= 10; i++) {
      _o.lerpVectors(from, to, i / 10);
      _o.y += 1.3 + Math.sin((i / 10) * Math.PI) * 0.35;
      this.glow.emit(1, _o, { color, speed: 0.3, up: 0.2, life: 0.18 + i * 0.015, size: 0.22, grow: 0.05, jitter: 0.05 });
    }
  }

  /** Confete na cor do time, estourando para cima e caindo devagar. */
  confetti(at: THREE.Vector3, colors: readonly string[], n = 90): void {
    for (const c of colors) this.soft.emit(Math.ceil(n / colors.length), at, { color: c, speed: 9, up: 1.4, life: 2.6, size: 0.16, gravity: 5, drag: 0.35, jitter: 1.2 });
  }

  /** Onomatopeia de HQ ("POW!") no ponto, com estalo de escala. */
  comic(pos: THREE.Vector3, word: string, style: ComicStyle, size = 1): void {
    const mat = new THREE.SpriteMaterial({ map: comicTexture(word, style), transparent: true, depthTest: false, rotation: (Math.random() - 0.5) * 0.35, toneMapped: false });
    const sprite = new THREE.Sprite(mat);
    sprite.renderOrder = 21;
    sprite.position.copy(pos).add(new THREE.Vector3((Math.random() - 0.5) * 0.8, 0, (Math.random() - 0.5) * 0.4));
    sprite.scale.set(0.01, 0.01, 1);
    this.scene.add(sprite);
    this.comics.push({ sprite, age: 0, size });
  }

  /** Fogos: um rojão sobe de `from` até `to` (depois de `delay` s) e estoura em faíscas coloridas. */
  firework(from: THREE.Vector3, to: THREE.Vector3, color: string, delay = 0, onBurst?: () => void): void {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([from.x, from.y, from.z]), 3));
    const mat = new THREE.PointsMaterial({ color: '#fff3c4', size: 0.8, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const points = new THREE.Points(geo, mat);
    points.visible = false;
    this.scene.add(points);
    this.rockets.push({ points, from: from.clone(), to: to.clone(), age: 0, delay, color, ...(onBurst ? { onBurst } : {}) });
  }

  private explodeFirework(at: THREE.Vector3, color: string): void {
    // Esfera de brasas (sobe e desce em volta) e um miolo branco que some rápido.
    this.glow.emit(110, at, { color, speed: 13, up: 0.1, life: 1.8, size: 0.9, grow: 0.3, gravity: 4, drag: 0.25 });
    this.glow.emit(20, at, { color: '#fff6d8', speed: 4, up: 0, life: 0.4, size: 1.4, grow: 0.2 });
  }

  update(dt: number): void {
    for (let i = this.floaters.length - 1; i >= 0; i--) {
      const f = this.floaters[i]!;
      f.age += dt;
      const t = f.age / NUMBER_LIFE;
      if (t >= 1) {
        this.removeFloater(i);
        continue;
      }
      // Segue o boneco (se ainda estiver na cena) e sobe desacelerando.
      if (f.anchor.parent) f.anchor.getWorldPosition(f.base);
      const rise = 2.4 + (1 - (1 - t) ** 2) * 0.9;
      f.sprite.position.set(f.base.x + f.drift, f.base.y + rise, f.base.z);
      const mat = f.sprite.material;
      mat.opacity = Math.min(mat.opacity, t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4);
      // "Pop" no começo.
      const pop = t < 0.12 ? 1 + (0.12 - t) * 3 : 1;
      f.sprite.scale.set(0.9 * f.size * pop, 0.45 * f.size * pop, 1);
    }
    for (let i = this.comics.length - 1; i >= 0; i--) {
      const c = this.comics[i]!;
      c.age += dt;
      const t = c.age / COMIC_LIFE;
      if (t >= 1) {
        this.scene.remove(c.sprite);
        c.sprite.material.dispose(); // a textura fica no cache
        this.comics.splice(i, 1);
        continue;
      }
      // Estala grande (passa do tamanho), assenta e some no fim.
      const k = t < 0.12 ? (t / 0.12) * 1.35 : t < 0.22 ? 1.35 - ((t - 0.12) / 0.1) * 0.35 : 1;
      c.sprite.scale.set(1.6 * c.size * k, 1.2 * c.size * k, 1);
      c.sprite.material.opacity = t < 0.75 ? 1 : 1 - (t - 0.75) / 0.25;
    }
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i]!;
      r.age += dt;
      const t = (r.age - r.delay) / ROCKET_TIME;
      if (t < 0) continue;
      r.points.visible = true;
      if (t >= 1) {
        this.explodeFirework(r.to, r.color);
        r.onBurst?.();
        this.disposePoints(r.points);
        this.rockets.splice(i, 1);
        continue;
      }
      // Sobe desacelerando, com um leve zigue-zague.
      const e = 1 - (1 - t) ** 2;
      const attr = r.points.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      arr[0] = r.from.x + (r.to.x - r.from.x) * e + Math.sin(t * 9) * 0.15;
      arr[1] = r.from.y + (r.to.y - r.from.y) * e;
      arr[2] = r.from.z + (r.to.z - r.from.z) * e;
      attr.needsUpdate = true;
    }
    this.glow.update(dt);
    this.soft.update(dt);
  }

  private disposePoints(p: THREE.Points): void {
    this.scene.remove(p);
    p.geometry.dispose();
    (p.material as THREE.Material).dispose();
  }

  private removeFloater(i: number): void {
    const f = this.floaters[i]!;
    this.scene.remove(f.sprite);
    this.spare.push(f.sprite); // a textura fica no cache
    this.floaters.splice(i, 1);
  }

  dispose(): void {
    while (this.floaters.length) this.removeFloater(this.floaters.length - 1);
    for (const sp of this.spare) sp.material.dispose();
    this.spare.length = 0;
    this.glow.dispose();
    this.soft.dispose();
    for (const c of this.comics) {
      this.scene.remove(c.sprite);
      c.sprite.material.dispose();
    }
    this.comics.length = 0;
    for (const r of this.rockets) this.disposePoints(r.points);
    this.rockets.length = 0;
  }
}
