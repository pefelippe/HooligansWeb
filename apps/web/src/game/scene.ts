import { type Decor, GALPAO, type GameMap, type GroundKind, nextRandom, type TeamSide, TORCIDAS } from '@torcidas/shared';
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { toonifyScene } from './toon';

const LAMP_MAT = new THREE.MeshBasicMaterial({ color: 0xffe9b0 });

// Monta o entorno do Castelão a partir do mesmo GameMap (seed) que o servidor usa para colisão.

export function buildScene(map: GameMap): { scene: THREE.Scene; sun: THREE.DirectionalLight } {
  const STADIUM = map.stadium;
  const scene = new THREE.Scene();
  // Noite de jogo: céu escuro com o brilho do estádio no horizonte.
  scene.background = skyTexture();
  // Névoa longe: o Castelão é a referência no horizonte.
  scene.fog = new THREE.Fog(0x161d2c, 60, 230);
  // Tudo o que é parado vai para `world` e é fundido por material no fim (poucas draw calls).
  const world = new THREE.Group();

  scene.add(new THREE.HemisphereLight(0x8fa6d6, 0x2a241c, 0.8));
  // Luz principal fria (refletores do estádio), forte o bastante para a briga continuar legível.
  const sun = new THREE.DirectionalLight(0xe4ebff, 1.45);
  sun.position.set(-25, 40, -20);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -50;
  sc.right = 50;
  sc.top = 35;
  sc.bottom = -35;
  sc.far = 120;
  scene.add(sun);

  const m4 = new THREE.Matrix4();
  if (map.ground) {
    cityGround(world, map);
    world.add(borderWalls(map));
  } else {
    // Asfalto.
    const asphalt = new THREE.Mesh(
      // Vai até o Castelão, que fica atrás da grade norte.
      new THREE.PlaneGeometry(map.halfW * 2 + 40, (STADIUM.z + STADIUM.rz + 10) * 2),
      new THREE.MeshStandardMaterial({ color: 0xffffff, map: asphaltTexture(map.halfW * 2 + 40, (STADIUM.z + STADIUM.rz + 10) * 2), roughness: 0.95 }),
    );
    asphalt.rotation.x = -Math.PI / 2;
    asphalt.receiveShadow = true;
    world.add(asphalt);

    // Faixas das vagas (linhas brancas) e faixa amarela do corredor.
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xd9d9d9 });
    const lineGeo = new THREE.PlaneGeometry(0.1, 4.8);
    const lines = new THREE.InstancedMesh(lineGeo, lineMat, map.spots.length + 64);
    const rot = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
    let n = 0;
    for (const s of map.spots) {
      m4.compose(new THREE.Vector3(s.x - 1.35, 0.011, s.z), rot, new THREE.Vector3(1, 1, 1));
      lines.setMatrixAt(n++, m4);
    }
    lines.count = n;
    world.add(lines);
    const lane = new THREE.Mesh(new THREE.PlaneGeometry(map.halfW * 2 - 56, 0.15), new THREE.MeshBasicMaterial({ color: 0xe0b23a }));
    lane.rotation.x = -Math.PI / 2;
    lane.position.y = 0.012;
    for (const z of [-3.5, 3.5]) {
      const l = lane.clone();
      l.position.z = z;
      world.add(l);
    }

    // Esplanada do Castelão (concreto mais claro) e canteiros de grama da avenida.
    const espW = 30;
    const esplanada = new THREE.Mesh(new THREE.PlaneGeometry(espW, STADIUM.z - 8.5), std(0x55585e, 0.95, 0));
    esplanada.rotation.x = -Math.PI / 2;
    esplanada.position.set(STADIUM.x, 0.006, (STADIUM.z + 8.5) / 2);
    esplanada.receiveShadow = true;
    world.add(esplanada);
    for (const z of [-5, 5]) {
      const grass = new THREE.Mesh(new THREE.PlaneGeometry(map.halfW * 2 - 56, 1.8), std(0x2d4a2b, 1, 0));
      grass.rotation.x = -Math.PI / 2;
      grass.position.set(0, 0.008, z);
      grass.receiveShadow = true;
      world.add(grass);
    }
  }
  world.add(castelao(STADIUM));

  // Sedes: piso do galpão tingido com as cores da torcida e faixa na borda.
  map.sedes.forEach((sd, team) => {
    const t = TORCIDAS[team];
    if (!t) return;
    const a = sd.area;
    const fill = new THREE.Mesh(
      new THREE.PlaneGeometry(a.hw * 2, a.hd * 2),
      new THREE.MeshBasicMaterial({ color: t.cores[0], transparent: true, opacity: 0.22 }),
    );
    fill.rotation.x = -Math.PI / 2;
    fill.position.set(a.x, 0.015, a.z);
    world.add(fill);
    const border = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.PlaneGeometry(a.hw * 2 - 0.4, a.hd * 2 - 0.4)),
      new THREE.LineBasicMaterial({ color: t.cores[1], transparent: true, opacity: 0.85 }),
    );
    border.rotation.x = -Math.PI / 2;
    border.position.set(a.x, 0.02, a.z);
    world.add(border);
    const light = new THREE.PointLight(new THREE.Color(t.cores[1]), 18, 18);
    light.position.set(a.x, 4.5, a.z);
    world.add(light);
    world.add(sedeDecor(a, team as TeamSide, sd.side));
  });

  // Obstáculos.
  const rng = { seed: map.seed ^ 0x5bd1e995 };
  for (const b of map.boxes) {
    if (b.hidden) continue;
    const g = new THREE.Group();
    g.position.set(b.x, 0, b.z);
    switch (b.kind) {
      case 'carro':
        g.add(car(b.hw, b.hd, b.color, nextRandom(rng) < 0.5, Math.floor(nextRandom(rng) * CAR_TYPES.length)));
        break;
      case 'onibus':
        g.add(bus(b.hw, b.hd, b.h, b.color));
        break;
      case 'quiosque':
        g.add(quiosque(b));
        break;
      case 'barreira':
        g.add(barreira(b));
        break;
      case 'barraca':
        // Balcão da loja (sede) ou barraca de churrasquinho na rua.
        g.add(b.team === undefined ? quiosque(b) : shopCounter(b));
        break;
      case 'movel':
        g.add(movel(b));
        break;
      case 'galpao':
        g.add(galpaoWall(b));
        break;
      case 'predio':
        g.add(predio(b, () => nextRandom(rng)));
        break;
      case 'casa':
        g.add(casa(b, () => nextRandom(rng)));
        break;
      default: {
        const wall = new THREE.Mesh(
          new THREE.BoxGeometry(b.hw * 2, b.h, b.hd * 2),
          b.kind === 'grade' ? fence(b.color) : std(b.color, 0.9, 0),
        );
        wall.position.y = b.h / 2;
        wall.castShadow = true;
        wall.receiveShadow = true;
        g.add(wall);
      }
    }
    world.add(g);
  }
  for (const d of map.decor ?? []) world.add(decorPiece(d));
  for (const c of map.circles) {
    // Poucas luzes pontuais (custo por pixel): só os postes do miolo da avenida acendem de verdade.
    if (c.kind === 'poste') world.add(lightPole(c.x, c.z, c.z === 0 && Math.abs(c.x) <= 40));
    else if (c.kind === 'coqueiro') world.add(coqueiro(c.x, c.z, nextRandom(rng)));
    else {
      const bin = new THREE.Mesh(new THREE.CylinderGeometry(c.r, c.r * 0.9, 1, 12), std(0x2f6b3b, 0.8, 0));
      bin.position.set(c.x, 0.5, c.z);
      bin.castShadow = true;
      world.add(bin);
    }
  }

  // Luz falsa dos postes: cone de luz e mancha no chão, todos os postes em 2 draw calls.
  const poles = map.circles.filter((c) => c.kind === 'poste');
  const glowTex = radialTexture('rgba(255,214,140,0.55)');
  const pool = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(9, 9),
    new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
    poles.length,
  );
  const beamGeo = new THREE.ConeGeometry(3.2, 7.4, 20, 1, true);
  beamGeo.translate(0, 3.7, 0);
  const beam = new THREE.InstancedMesh(
    beamGeo,
    new THREE.MeshBasicMaterial({ color: 0xffd99a, transparent: true, opacity: 0.06, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
    poles.length,
  );
  const flat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
  const one = new THREE.Vector3(1, 1, 1);
  poles.forEach((p, i) => {
    pool.setMatrixAt(i, m4.compose(new THREE.Vector3(p.x, 0.025, p.z), flat, one));
    beam.setMatrixAt(i, m4.compose(new THREE.Vector3(p.x, 0, p.z), new THREE.Quaternion(), one));
  });
  pool.renderOrder = beam.renderOrder = 1;
  scene.add(pool, beam);

  // Brilho dos refletores do estádio (cabeças desenhadas em `stadium`).
  const flareMat = new THREE.SpriteMaterial({ map: radialTexture('rgba(255,248,224,0.9)'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  for (let i = 0; i < 4; i++) {
    const a = Math.PI * (0.25 + i * 0.5);
    const flare = new THREE.Sprite(flareMat);
    flare.position.set(STADIUM.x + Math.cos(a) * STADIUM.rx * 0.8, STADIUM.h + 9, STADIUM.z + Math.sin(a) * STADIUM.rz * 0.8);
    flare.scale.set(30, 30, 1);
    scene.add(flare);
  }

  mergeStatic(world, scene);
  toonifyScene(scene);
  return { scene, sun };
}

const GROUND_COLORS: Record<GroundKind, number> = {
  asfalto: 0xffffff,
  calcada: 0x8a8580,
  areia: 0xcdb27c,
  grama: 0x3d6b35,
  agua: 0x1d4e6b,
  praca: 0x9c8f7d,
  terra: 0x6e5236,
  concreto: 0x5b5e63,
};
let asphaltMat: THREE.MeshStandardMaterial | null = null;

/** Chão da cidade: pisos em retângulos (UV em metros, então todos dividem a mesma textura) e o mar ao norte. */
function cityGround(world: THREE.Group, map: GameMap): void {
  asphaltMat ??= new THREE.MeshStandardMaterial({ color: 0xffffff, map: asphaltTexture(8, 8), roughness: 0.95 });
  const plane = (x: number, z: number, hw: number, hd: number, y: number, mat: THREE.Material) => {
    const geo = new THREE.PlaneGeometry(hw * 2, hd * 2);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position!;
    const uv = geo.attributes.uv!;
    for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) + x) / 8, (pos.getZ(i) + z) / 8);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.receiveShadow = true;
    world.add(m);
  };
  // Mar e areia por baixo de tudo (até o horizonte).
  plane(0, map.halfD + 150, map.halfW + 200, 150, -0.02, std(0x0b2236, 0.25, 0.3));
  plane(0, -map.halfD - 60, map.halfW + 200, 60, -0.01, std(0x3a3d42, 0.95, 0));
  // Cada piso um pouco acima do anterior: a ordem da lista resolve a sobreposição.
  map.ground!.forEach((r, i) => plane(r.x, r.z, r.hw, r.hd, 0.002 + i * 0.0004, r.kind === 'asfalto' ? asphaltMat! : std(GROUND_COLORS[r.kind], r.kind === 'agua' ? 0.2 : 0.95, r.kind === 'agua' ? 0.3 : 0)));
  curbs(world, map.ground!.filter((r) => r.kind === 'asfalto'));
}

/** Tira de [a, b] os trechos cortados (intervalos), devolve o que sobra. */
export function subtractSpans(a: number, b: number, cuts: [number, number][]): [number, number][] {
  let out: [number, number][] = [[a, b]];
  for (const [c0, c1] of cuts)
    out = out.flatMap(([s0, s1]): [number, number][] => (c1 <= s0 || c0 >= s1 ? [[s0, s1]] : ([[s0, c0], [c1, s1]] as [number, number][]).filter(([x0, x1]) => x1 - x0 > 0.05)));
  return out;
}

/**
 * Meio-fio pintado de branco em volta do asfalto, interrompido nos cruzamentos. Só visual (baixo: o pé
 * passa por cima). As guias ao longo de x entram na esquina; as ao longo de z param nelas.
 */
function curbs(world: THREE.Group, roads: { x: number; z: number; hw: number; hd: number }[]): void {
  const CW = 0.3;
  const CH = 0.14;
  const mat = std(0xdcd8cf, 0.9, 0);
  const put = (x: number, z: number, w: number, d: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, CH, d), mat);
    m.position.set(x, CH / 2, z);
    m.receiveShadow = true;
    world.add(m);
  };
  for (const r of roads)
    for (const s of [-1, 1]) {
      const z = r.z + s * (r.hd + CW / 2);
      const cutX = roads.filter((o) => o !== r && Math.abs(z - o.z) <= o.hd).map((o): [number, number] => [o.x - o.hw, o.x + o.hw]);
      for (const [a, b] of subtractSpans(r.x - r.hw - CW, r.x + r.hw + CW, cutX)) put((a + b) / 2, z, b - a, CW);
      const x = r.x + s * (r.hw + CW / 2);
      const cutZ = roads.filter((o) => o !== r && Math.abs(x - o.x) <= o.hw + CW).map((o): [number, number] => [o.z - o.hd - CW, o.z + o.hd + CW]);
      for (const [a, b] of subtractSpans(r.z - r.hd, r.z + r.hd, cutZ)) put(x, (a + b) / 2, CW, b - a);
    }
}

const TRUNK = 0x5b4632;
/** Peças só de cenário da cidade (sem colisão). */
function decorPiece(d: Decor): THREE.Group {
  const g = new THREE.Group();
  g.position.set(d.x, 0, d.z);
  if (d.rot) g.rotation.y = d.rot;
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, y: number, shadow = true) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.y = y;
    m.castShadow = shadow;
    m.receiveShadow = true;
    g.add(m);
    return m;
  };
  switch (d.kind) {
    case 'arvore':
      add(new THREE.CylinderGeometry(0.18, 0.25, d.h * 0.45, 8), std(TRUNK, 0.9, 0), d.h * 0.225);
      add(mergeVertices(new THREE.IcosahedronGeometry(d.w * 0.55, 1)), std(0x2e5a2c, 0.9, 0), d.h * 0.65);
      break;
    case 'cobertura':
    case 'toldo':
      add(new THREE.BoxGeometry(d.w, 0.35, d.d), std(d.color ?? '#aaaaaa', 0.6, 0.2), d.h);
      break;
    case 'guarda-sol':
      add(new THREE.CylinderGeometry(0.04, 0.04, d.h, 6), std(0xdddddd, 0.6, 0.2), d.h / 2, false);
      add(new THREE.ConeGeometry(d.w / 2, 0.6, 10, 1, true), std(d.color ?? '#e94f37', 0.8, 0), d.h);
      break;
    case 'pier':
      add(new THREE.BoxGeometry(d.w, 0.2, d.d), std(d.color ?? '#8d6e63', 0.9, 0), d.h - 0.1);
      for (let z = -d.d / 2 + 1; z < d.d / 2; z += 3) for (const x of [-d.w / 2 + 0.3, d.w / 2 - 0.3]) add(new THREE.CylinderGeometry(0.15, 0.15, 1.6, 6), std(TRUNK, 0.9, 0), d.h - 0.9).position.set(x, d.h - 0.9, z);
      break;
    case 'faixa-pedestre':
      for (let x = -d.w / 2 + 0.5; x < d.w / 2; x += 1) {
        const s = add(new THREE.PlaneGeometry(0.5, d.d).rotateX(-Math.PI / 2), std(0xd9d9d9, 0.9, 0), 0.03, false);
        s.position.x = x;
      }
      break;
    default:
      add(new THREE.BoxGeometry(d.w, d.h, d.d), std(d.color ?? '#888888', 0.8, 0), d.h / 2);
  }
  return g;
}

/** Lado (m) dos pedaços do cenário fundido: cada pedaço tem a própria esfera, e o culling descarta os de fora. */
const CHUNK = 50;

/**
 * Funde as malhas paradas de `world` por material (e por flags de sombra), em pedaços de CHUNK m, e põe o
 * resultado em `scene`. Luzes, linhas e instâncias vão como estão. Poucas draw calls, e o que está fora
 * da tela (ou da sombra) não desenha.
 */
function mergeStatic(world: THREE.Group, scene: THREE.Scene): void {
  world.updateMatrixWorld(true);
  const buckets = new Map<string, { mat: THREE.Material; cast: boolean; recv: boolean; geos: THREE.BufferGeometry[] }>();
  const keep: THREE.Object3D[] = [];
  world.traverse((o) => {
    if (o === world) return;
    if (o instanceof THREE.Mesh && !(o instanceof THREE.InstancedMesh) && !Array.isArray(o.material)) {
      const mat = o.material as THREE.Material;
      const g = (o.geometry as THREE.BufferGeometry).clone().applyMatrix4(o.matrixWorld);
      g.computeBoundingBox();
      const c = g.boundingBox!.getCenter(new THREE.Vector3());
      const key = `${mat.uuid}|${o.castShadow}|${o.receiveShadow}|${Math.floor(c.x / CHUNK)}|${Math.floor(c.z / CHUNK)}`;
      let b = buckets.get(key);
      if (!b) buckets.set(key, (b = { mat, cast: o.castShadow, recv: o.receiveShadow, geos: [] }));
      b.geos.push(g);
    } else if (o instanceof THREE.Light || o instanceof THREE.LineSegments || o instanceof THREE.InstancedMesh) {
      keep.push(o);
    }
  });
  for (const o of keep) {
    const m = o.matrixWorld.clone();
    o.removeFromParent();
    m.decompose(o.position, o.quaternion, o.scale);
    scene.add(o);
  }
  for (const b of buckets.values()) {
    // Todas as geometrias do three vêm indexadas e com position/normal/uv; uma que não vier fica de fora.
    const ok = b.geos.filter((g) => g.index && g.attributes.uv && g.attributes.normal);
    const merged = ok.length ? mergeGeometries(ok) : null;
    for (const g of b.geos) g.dispose();
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, b.mat);
    mesh.castShadow = b.cast;
    mesh.receiveShadow = b.recv;
    mesh.matrixAutoUpdate = false;
    scene.add(mesh);
  }
}

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (g) draw(g);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function skyTexture(): THREE.CanvasTexture {
  return canvasTexture(4, 256, (g) => {
    const grad = g.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, '#04060b');
    grad.addColorStop(0.55, '#111a2c');
    grad.addColorStop(0.8, '#2a2a36');
    grad.addColorStop(1, '#3a3026');
    g.fillStyle = grad;
    g.fillRect(0, 0, 4, 256);
  });
}

function radialTexture(center: string): THREE.CanvasTexture {
  return canvasTexture(128, 128, (g) => {
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, center);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
  });
}

/** Asfalto gasto: ruído, manchas de óleo e remendos. Repete a cada 8 m. */
function asphaltTexture(w: number, d: number): THREE.CanvasTexture {
  const rng = { seed: 0x2f6b3b };
  const tex = canvasTexture(256, 256, (g) => {
    g.fillStyle = '#2c2f35';
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 9000; i++) {
      const v = 30 + Math.floor(nextRandom(rng) * 40);
      g.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
      g.fillRect(nextRandom(rng) * 256, nextRandom(rng) * 256, 1.5, 1.5);
    }
    for (let i = 0; i < 5; i++) {
      const x = nextRandom(rng) * 256;
      const y = nextRandom(rng) * 256;
      const r = 10 + nextRandom(rng) * 26;
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, 'rgba(10,10,12,0.45)');
      grad.addColorStop(1, 'rgba(10,10,12,0)');
      g.fillStyle = grad;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    g.fillStyle = 'rgba(70,72,78,0.35)';
    g.fillRect(nextRandom(rng) * 200, nextRandom(rng) * 200, 40, 26);
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(w / 8, d / 8);
  tex.anisotropy = 4;
  return tex;
}

// Materiais iguais são o mesmo objeto: é o que deixa o mergeStatic fundir carros da mesma cor.
const MATS = new Map<string, THREE.MeshStandardMaterial>();
function std(color: THREE.ColorRepresentation, roughness = 0.6, metalness = 0.1) {
  const key = `${String(color)}|${roughness}|${metalness}`;
  let m = MATS.get(key);
  if (!m) MATS.set(key, (m = new THREE.MeshStandardMaterial({ color, roughness, metalness })));
  return m;
}

function fence(color: string) {
  const key = `grade|${color}`;
  let m = MATS.get(key);
  if (!m) MATS.set(key, (m = new THREE.MeshStandardMaterial({ color, roughness: 0.9, transparent: true, opacity: 0.55 })));
  return m;
}

function bus(hw: number, hd: number, h: number, color: string): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(hw * 2, h - 0.4, hd * 2), std(color, 0.4, 0.3));
  body.position.y = h / 2 + 0.2;
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);
  const windows = new THREE.Mesh(new THREE.BoxGeometry(hw * 2 + 0.02, 0.8, hd * 1.8), std(0x10161f, 0.1, 0.7));
  windows.position.y = h - 0.9;
  g.add(windows);
  return g;
}


/** Castelão: oval com base de concreto, fachada de brises metálicos, pilares e a cobertura branca em anel. */
function castelao(S: GameMap['stadium']): THREE.Group {
  const g = new THREE.Group();
  g.position.set(S.x, 0, S.z);
  const oval = (m: THREE.Mesh) => {
    m.scale.x *= S.rx;
    m.scale.z *= S.rz;
    return m;
  };
  const baseH = 7;
  const base = oval(new THREE.Mesh(new THREE.CylinderGeometry(1, 1.02, baseH, 72), std(0x858b93, 0.9, 0)));
  base.position.y = baseH / 2;
  base.receiveShadow = true;
  g.add(base);
  // Brises: listras verticais de metal claro sobre vidro escuro, abrindo para fora em cima.
  const briseTex = canvasTexture(64, 64, (c) => {
    c.fillStyle = '#26303d';
    c.fillRect(0, 0, 64, 64);
    c.fillStyle = '#b9c2cc';
    c.fillRect(0, 0, 26, 64);
    c.fillStyle = 'rgba(255,255,255,0.25)';
    c.fillRect(0, 0, 4, 64);
  });
  briseTex.wrapS = briseTex.wrapT = THREE.RepeatWrapping;
  briseTex.repeat.set(140, 1);
  const facadeH = S.h - baseH;
  const facade = oval(new THREE.Mesh(new THREE.CylinderGeometry(1.07, 0.99, facadeH, 96, 1, true), new THREE.MeshStandardMaterial({ map: briseTex, roughness: 0.45, metalness: 0.5 })));
  facade.position.y = baseH + facadeH / 2;
  g.add(facade);
  // Faixa de luz entre a base e a fachada (o anel iluminado do Castelão à noite).
  const band = oval(new THREE.Mesh(new THREE.CylinderGeometry(1.025, 1.025, 0.6, 96, 1, true), new THREE.MeshBasicMaterial({ color: 0xbfe3ff })));
  band.position.y = baseH + 0.3;
  g.add(band);
  // Pilares brancos em volta.
  const pillarMat = std(0xe9ecef, 0.6);
  const pillarGeo = new THREE.BoxGeometry(1, S.h + 1.5, 1);
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    const p = new THREE.Mesh(pillarGeo, pillarMat);
    p.position.set(Math.cos(a) * S.rx * 1.075, (S.h + 1.5) / 2, Math.sin(a) * S.rz * 1.075);
    p.castShadow = true;
    g.add(p);
  }
  // Cobertura: anel branco (vão aberto no meio) com a borda grossa.
  const roofMat = new THREE.MeshStandardMaterial({ color: 0xf2f4f6, roughness: 0.5, side: THREE.DoubleSide });
  const roof = new THREE.Mesh(new THREE.RingGeometry(0.62, 1.12, 96), roofMat);
  roof.scale.set(S.rx, S.rz, 1);
  roof.rotation.x = -Math.PI / 2;
  roof.position.y = S.h + 1.5;
  g.add(roof);
  const rim = oval(new THREE.Mesh(new THREE.CylinderGeometry(1.12, 1.12, 1.6, 96, 1, true), roofMat));
  rim.position.y = S.h + 0.7;
  g.add(rim);
  // Brilho do gramado subindo pelo vão da cobertura.
  const glow = oval(new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.6, 7, 64, 1, true), new THREE.MeshBasicMaterial({ color: 0xfff3d6, transparent: true, opacity: 0.12, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })));
  glow.position.y = S.h + 5;
  g.add(glow);
  // Letreiro na fachada sul (virada para a avenida).
  const sign = textPlane(34, 4.2, [1024, 128], (c, W, H) => {
    c.clearRect(0, 0, W, H);
    c.fillStyle = '#ffffff';
    c.font = '900 104px Inter, Arial, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('ARENA CASTELÃO', W / 2, H / 2 + 6);
  }, true);
  sign.rotation.y = Math.PI;
  sign.position.set(0, baseH + facadeH * 0.55, -S.rz * 1.085);
  g.add(sign);
  // Torres de refletor sobre a cobertura.
  const head = new THREE.MeshBasicMaterial({ color: 0xfff8e0 });
  for (let i = 0; i < 4; i++) {
    const a = Math.PI * (0.25 + i * 0.5);
    const x = Math.cos(a) * S.rx * 0.8;
    const z = Math.sin(a) * S.rz * 0.8;
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.6, 9, 8), std(0x8a9099));
    mast.position.set(x, S.h + 4.5, z);
    g.add(mast);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(6, 3, 0.6), head);
    lamp.position.set(x, S.h + 9, z);
    lamp.lookAt(0, S.h + 9, 0);
    g.add(lamp);
  }
  return g;
}

/** Quiosque de ambulante: caixa clara, balcão e toldo na cor da barraca. */
function quiosque(b: { hw: number; hd: number; h: number; color: string; z: number }): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(b.hw * 1.8, 2.1, b.hd * 1.8), std(0xefe9dc, 0.8, 0));
  body.position.y = 1.05;
  body.castShadow = true;
  body.receiveShadow = true;
  const accent = std(b.color, 0.7, 0);
  const counter = new THREE.Mesh(new THREE.BoxGeometry(b.hw * 2, 0.22, b.hd * 2), accent);
  counter.position.y = 1.05;
  const awning = new THREE.Mesh(new THREE.BoxGeometry(b.hw * 2 + 0.6, 0.12, b.hd * 2 + 1), accent);
  awning.position.y = b.h - 0.1;
  // Toldo caindo para o lado da avenida.
  awning.rotation.x = b.z > 0 ? 0.12 : -0.12;
  awning.castShadow = true;
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(b.hw * 1.4, 0.06, 0.06), LAMP_MAT);
  lamp.position.set(0, b.h - 0.35, b.z > 0 ? -b.hd : b.hd);
  g.add(body, counter, awning, lamp);
  return g;
}

/** Grade de contenção da fila: dois tubos e a tela entre eles. */
function barreira(b: { hw: number; hd: number; h: number; color: string }): THREE.Group {
  const g = new THREE.Group();
  const metal = std(b.color, 0.4, 0.7);
  for (const y of [0.15, b.h]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(b.hw * 2, 0.06, 0.06), metal);
    rail.position.y = y;
    g.add(rail);
  }
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(b.hw * 2, b.h - 0.15, 0.02), fence(b.color));
  mesh.position.y = (b.h + 0.15) / 2;
  g.add(mesh);
  for (const x of [-b.hw, b.hw]) {
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.7), metal);
    foot.position.set(x, 0.03, 0);
    g.add(foot);
  }
  return g;
}

const TRUNK_MAT = new THREE.MeshStandardMaterial({ color: 0x7a5c3e, roughness: 0.95 });
const FROND_MAT = new THREE.MeshStandardMaterial({ color: 0x2f7a35, roughness: 0.8, side: THREE.DoubleSide });
const TRUNK_GEO = new THREE.CylinderGeometry(0.15, 0.24, 7, 7).translate(0, 3.5, 0);
const FROND_GEO = new THREE.PlaneGeometry(0.7, 3.2).translate(0, 1.6, 0);

/** Coqueiro: tronco levemente torto e folhas caindo em volta. */
function coqueiro(x: number, z: number, r: number): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const trunk = new THREE.Mesh(TRUNK_GEO, TRUNK_MAT);
  trunk.rotation.z = (r - 0.5) * 0.18;
  trunk.castShadow = true;
  g.add(trunk);
  const top = new THREE.Vector3(0, 7, 0).applyEuler(trunk.rotation);
  for (let i = 0; i < 7; i++) {
    const f = new THREE.Mesh(FROND_GEO, FROND_MAT);
    f.position.copy(top);
    f.rotation.set(0, (i / 7) * Math.PI * 2 + r * 3, 0, 'YXZ');
    f.rotateX(1.15 + ((i * 37) % 5) * 0.08);
    f.castShadow = true;
    g.add(f);
  }
  return g;
}


function lightPole(x: number, z: number, withLight: boolean): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 8, 8), std(0x7d838b, 0.5, 0.6));
  pole.position.y = 4;
  pole.castShadow = true;
  g.add(pole);
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.2, 0.4), LAMP_MAT);
  lamp.position.y = 8;
  g.add(lamp);
  if (withLight) {
    const l = new THREE.PointLight(0xffd99a, 40, 18, 1.6);
    l.position.y = 7.6;
    g.add(l);
  }
  return g;
}

// ---------------------------------------------------------------- carros

interface CarType {
  /** Altura da traseira, da linha de cintura e do bico. */
  rearH: number;
  belt: number;
  noseH: number;
  /** Estufa (vidros): base traseira, topo traseiro, topo dianteiro, base dianteira (z, frente em +z). */
  glass: [number, number, number, number];
  roofH: number;
  lift: number;
}

const CAR_TYPES: CarType[] = [
  // Sedã: porta-malas e capô.
  { rearH: 0.84, belt: 0.95, noseH: 0.72, glass: [-1.1, -0.6, 0.35, 1.0], roofH: 1.4, lift: 0 },
  // Hatch: traseira quase reta.
  { rearH: 0.9, belt: 0.95, noseH: 0.74, glass: [-1.95, -1.8, 0.3, 0.95], roofH: 1.42, lift: 0 },
  // SUV: mais alto, cabine comprida.
  { rearH: 1.02, belt: 1.08, noseH: 0.88, glass: [-1.95, -1.88, 0.45, 1.05], roofH: 1.62, lift: 0.1 },
];

const carGeoCache = new Map<string, { body: THREE.BufferGeometry; glass: THREE.BufferGeometry }>();

/** Extrusão de um perfil lateral (x do perfil = comprimento, frente em +x) com o comprimento em Z do mundo. */
function extrudeProfile(shape: THREE.Shape, width: number, bevel: number): THREE.BufferGeometry {
  const depth = Math.max(0.01, width - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel * 0.75, bevelSegments: 2, curveSegments: 8 });
  geo.translate(0, 0, -depth / 2);
  geo.rotateY(-Math.PI / 2);
  // O mergeStatic só funde geometria indexada.
  return mergeVertices(geo);
}

function carGeometries(type: number, hw: number, hd: number): { body: THREE.BufferGeometry; glass: THREE.BufferGeometry } {
  const key = `${type}|${hw}|${hd}`;
  const cached = carGeoCache.get(key);
  if (cached) return cached;
  const t = CAR_TYPES[type] ?? CAR_TYPES[0]!;
  const h = hd;
  const r = 0.42;
  const wz = h - 0.85;
  const y0 = 0.28 + t.lift;
  // Carroceria: traseira, cintura, capô arredondado, bico; embaixo, os dois para-lamas.
  const s = new THREE.Shape();
  s.moveTo(-h, y0);
  s.lineTo(-h, t.rearH);
  s.quadraticCurveTo(-h, t.belt, -h + 0.3, t.belt);
  s.lineTo(h - 0.55, t.belt - 0.04);
  s.quadraticCurveTo(h, t.belt - 0.06, h, t.noseH);
  s.lineTo(h, y0);
  s.lineTo(wz + r, y0);
  s.absarc(wz, y0, r, 0, Math.PI, false);
  s.lineTo(-wz + r, y0);
  s.absarc(-wz, y0, r, 0, Math.PI, false);
  s.lineTo(-h, y0);
  const body = extrudeProfile(s, hw * 2, 0.08);
  // Estufa: trapézio de vidro um pouco mais estreito, com o teto na cor do carro por cima.
  const [rb, rt, ft, fb] = t.glass;
  const g = new THREE.Shape();
  g.moveTo(rb, t.belt - 0.02);
  g.lineTo(rt, t.roofH - 0.04);
  g.lineTo(ft, t.roofH - 0.04);
  g.lineTo(fb, t.belt - 0.04);
  g.lineTo(rb, t.belt - 0.02);
  const glass = extrudeProfile(g, hw * 1.72, 0.04);
  const out = { body, glass };
  carGeoCache.set(key, out);
  return out;
}

const HEADLIGHT_MAT = new THREE.MeshBasicMaterial({ color: 0xfff1c4 });
const TAILLIGHT_MAT = new THREE.MeshBasicMaterial({ color: 0xc8102e });

export function car(hw: number, hd: number, color: string, frontNorth: boolean, type: number): THREE.Group {
  const g = new THREE.Group();
  const t = CAR_TYPES[type] ?? CAR_TYPES[0]!;
  const paint = std(color, 0.3, 0.45);
  const geos = carGeometries(type, hw, hd);
  const body = new THREE.Mesh(geos.body, paint);
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);
  const glass = new THREE.Mesh(geos.glass, std(0x141c28, 0.08, 0.7));
  glass.castShadow = true;
  g.add(glass);
  const [, rt, ft] = t.glass;
  const roof = new THREE.Mesh(new THREE.BoxGeometry(hw * 1.78, 0.07, ft - rt + 0.12), paint);
  roof.position.set(0, t.roofH, (rt + ft) / 2);
  roof.castShadow = true;
  g.add(roof);
  // Para-choques, faróis e lanternas.
  const trim = std(0x16181c, 0.7, 0.2);
  for (const sz of [-1, 1]) {
    const bumper = new THREE.Mesh(new THREE.BoxGeometry(hw * 2 + 0.04, 0.2, 0.16), trim);
    bumper.position.set(0, 0.4 + t.lift, sz * (hd + 0.04));
    g.add(bumper);
    for (const sx of [-1, 1]) {
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.12, 0.04), sz > 0 ? HEADLIGHT_MAT : TAILLIGHT_MAT);
      lamp.position.set(sx * (hw - 0.32), (sz > 0 ? t.noseH : t.rearH) - 0.1, sz * (hd + 0.075));
      g.add(lamp);
    }
  }
  const wheelGeo = new THREE.CylinderGeometry(0.33, 0.33, 0.24, 16);
  const hubGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.26, 10);
  const wheelMat = std(0x111111, 0.9);
  const hubMat = std(0xb8bec7, 0.35, 0.8);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const w = new THREE.Mesh(wheelGeo, wheelMat);
      w.rotation.z = Math.PI / 2;
      w.position.set(sx * (hw - 0.14), 0.33 + t.lift * 0.5, sz * (hd - 0.85));
      w.castShadow = true;
      g.add(w);
      const hub = new THREE.Mesh(hubGeo, hubMat);
      hub.rotation.z = Math.PI / 2;
      hub.position.copy(w.position);
      g.add(hub);
    }
  }
  if (frontNorth) g.rotation.y = Math.PI;
  return g;
}

// ---------------------------------------------------------------- sede (galpão)

const FONT = (px: number) => `900 ${px}px "Barlow Condensed", "Arial Narrow", Impact, sans-serif`;

/** Chapa ondulada nas cores da torcida, com uma faixa da segunda cor. Repete a cada 3 m na horizontal. */
function corrugatedMat(team: TeamSide): THREE.MeshStandardMaterial {
  const key = `galpao|${team}`;
  let m = MATS.get(key);
  if (m) return m;
  const [c0, c1] = TORCIDAS[team]?.cores ?? ['#777777', '#cccccc'];
  const base = c0 === '#111111' ? '#1d1f23' : c0;
  const tex = canvasTexture(128, 256, (g) => {
    g.fillStyle = base;
    g.fillRect(0, 0, 128, 256);
    // Ondas: faixas verticais claras e escuras.
    for (let x = 0; x < 128; x += 16) {
      const grad = g.createLinearGradient(x, 0, x + 16, 0);
      grad.addColorStop(0, 'rgba(0,0,0,0.35)');
      grad.addColorStop(0.5, 'rgba(255,255,255,0.14)');
      grad.addColorStop(1, 'rgba(0,0,0,0.35)');
      g.fillStyle = grad;
      g.fillRect(x, 0, 16, 256);
    }
    // Faixa da torcida e rodapé sujo.
    g.fillStyle = c1;
    g.fillRect(0, 46, 128, 22);
    g.fillRect(0, 84, 128, 6);
    const dirt = g.createLinearGradient(0, 200, 0, 256);
    dirt.addColorStop(0, 'rgba(20,14,8,0)');
    dirt.addColorStop(1, 'rgba(20,14,8,0.6)');
    g.fillStyle = dirt;
    g.fillRect(0, 200, 128, 56);
  });
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  MATS.set(key, (m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, metalness: 0.35 })));
  return m;
}

/** Caixa com UV em metros na horizontal (a textura não estica em paredes compridas). */
function wallBox(w: number, h: number, d: number, metersPerRepeat: number): THREE.BoxGeometry {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  // Faces na ordem +x, -x, +y, -y, +z, -z, 4 vértices cada.
  const spans = [d, d, w, w, w, w];
  for (let face = 0; face < 6; face++) {
    for (let i = 0; i < 4; i++) {
      const k = face * 4 + i;
      uv.setX(k, uv.getX(k) * ((spans[face] ?? 1) / metersPerRepeat));
    }
  }
  return geo;
}

function galpaoWall(b: { hw: number; hd: number; h: number; team?: TeamSide }): THREE.Mesh {
  const wall = new THREE.Mesh(wallBox(b.hw * 2, b.h, b.hd * 2, 3), corrugatedMat(b.team ?? 0));
  wall.position.y = b.h / 2;
  wall.castShadow = true;
  wall.receiveShadow = true;
  return wall;
}

function textPlane(w: number, h: number, px: [number, number], draw: (g: CanvasRenderingContext2D, W: number, H: number) => void, transparent = false): THREE.Mesh {
  const tex = canvasTexture(px[0], px[1], (g) => draw(g, px[0], px[1]));
  tex.anisotropy = 4;
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, transparent, depthWrite: !transparent }));
}

/** Listras verticais nas cores da torcida. */
function stripes(g: CanvasRenderingContext2D, W: number, H: number, a: string, b: string, n: number): void {
  for (let i = 0; i < n; i++) {
    g.fillStyle = i % 2 ? b : a;
    g.fillRect((i * W) / n, 0, W / n + 1, H);
  }
}

/** Letreiro, faixas, bandeiras, bateria, treliças e o nome pintado no chão. */
function sedeDecor(area: { x: number; z: number }, team: TeamSide, side: -1 | 1): THREE.Group {
  const g = new THREE.Group();
  const t = TORCIDAS[team];
  if (!t) return g;
  const [c0, c1] = t.cores;
  const { hw, hd, height: H, frontDoor, wall } = GALPAO;
  const cx = area.x;
  const cz = area.z;
  const front = cx - side * hw;
  const back = cx + side * hw;
  // Rotação de um plano com a frente para o centro do mapa (fora da fachada / dentro do fundo).
  const facing = -side * (Math.PI / 2);
  const dark = c0 === '#111111' ? '#141518' : c0;
  const centered = (c: CanvasRenderingContext2D, px: number, color: string) => {
    c.fillStyle = color;
    c.font = FONT(px);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
  };

  // Viga sobre o portão + letreiro aceso dos dois lados.
  const header = new THREE.Mesh(wallBox(wall * 2, 1.8, frontDoor + 0.2, 3), corrugatedMat(team));
  header.position.set(front, H - 0.9, cz);
  header.castShadow = true;
  g.add(header);
  const sign = textPlane(frontDoor + 3, 1.7, [1024, 176], (c, W, Hh) => {
    c.fillStyle = dark;
    c.fillRect(0, 0, W, Hh);
    c.fillStyle = c1;
    c.fillRect(0, 0, W, 14);
    c.fillRect(0, Hh - 14, W, 14);
    centered(c, 120, '#ffffff');
    c.fillText(t.nome.toUpperCase(), W / 2, Hh / 2 + 6);
  });
  sign.position.set(front - side * (wall + 0.05), H - 0.9, cz);
  sign.rotation.y = facing;
  g.add(sign);
  const inner = textPlane(frontDoor, 0.9, [512, 96], (c, W, Hh) => {
    c.fillStyle = dark;
    c.fillRect(0, 0, W, Hh);
    centered(c, 60, c1);
    c.fillText(`SEDE · ${t.sede.toUpperCase()}`, W / 2, Hh / 2 + 4, W - 24);
  });
  inner.position.set(front + side * (wall + 0.05), H - 0.9, cz);
  inner.rotation.y = -facing;
  g.add(inner);

  // Treliças do telhado (abertas: a câmera continua vendo de cima).
  const steel = std(0x2b2f36, 0.6, 0.6);
  for (let i = -2; i <= 2; i++) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.28, hd * 2), steel);
    beam.position.set(cx + i * (hw / 2.5), H - 0.14, cz);
    g.add(beam);
  }
  for (const z of [-hd / 2, hd / 2]) {
    const purlin = new THREE.Mesh(new THREE.BoxGeometry(hw * 2, 0.2, 0.14), steel);
    purlin.position.set(cx, H - 0.1, cz + z);
    g.add(purlin);
  }

  // Teto de chapa (sem sombra: o interior continua claro) e lâmpadas tubulares penduradas.
  const roof = new THREE.Mesh(new THREE.BoxGeometry(hw * 2 + 0.6, 0.12, hd * 2 + 0.6), std(0x3b4048, 0.7, 0.4));
  roof.position.set(cx, H + 0.06, cz);
  g.add(roof);
  for (let i = -1; i <= 1; i++) {
    for (const z of [-hd / 2, hd / 2]) {
      const tube = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.08, 0.14), TUBE_MAT);
      tube.position.set(cx + i * (hw / 2.5) * 2, H - 0.45, cz + z);
      g.add(tube);
      const wire = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.3, 0.02), steel);
      wire.position.set(tube.position.x, H - 0.28, tube.position.z);
      g.add(wire);
    }
  }
  const warm = new THREE.PointLight(0xffe4b8, 55, 28, 1.4);
  warm.position.set(cx, H - 0.8, cz);
  g.add(warm);

  // Bandeirão no fundo (nome da torcida) e duas bandeiras listradas nas pontas.
  const faixa = textPlane(11, 2.2, [1024, 205], (c, W, Hh) => {
    c.fillStyle = dark;
    c.fillRect(0, 0, W, Hh);
    c.fillStyle = c1;
    c.fillRect(0, 10, W, 10);
    c.fillRect(0, Hh - 20, W, 10);
    centered(c, 150, c1 === '#f5f5f5' ? '#ffffff' : '#ffffff');
    c.fillText(t.nome.toUpperCase(), W / 2, Hh / 2 + 8, W - 60);
  });
  faixa.position.set(back - side * (wall + 0.06), 3.6, cz);
  faixa.rotation.y = facing;
  g.add(faixa);
  for (const z of [-7.6, 7.6]) {
    const banner = textPlane(1.8, 3.4, [128, 256], (c, W, Hh) => stripes(c, W, Hh, dark, c1, 5));
    banner.position.set(back - side * (wall + 0.06), 3.5, cz + z);
    banner.rotation.y = facing;
    g.add(banner);
  }

  // Mastros com bandeira dos dois lados do portão, do lado de fora.
  const poleMat = std(0xc7ccd2, 0.4, 0.7);
  for (const sz of [-1, 1]) {
    const px = front - side * 1.4;
    const pz = cz + sz * (frontDoor / 2 + 1.4);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 5.2, 8), poleMat);
    pole.position.set(px, 2.6, pz);
    pole.castShadow = true;
    g.add(pole);
    const flag = textPlane(1.8, 1.1, [128, 80], (c, W, Hh) => stripes(c, W, Hh, dark, c1, 6));
    (flag.material as THREE.MeshBasicMaterial).side = THREE.DoubleSide;
    flag.position.set(px, 4.6, pz + sz * 0.92);
    flag.rotation.y = facing;
    g.add(flag);
  }

  // Bateria: surdos no canto oposto à loja.
  const shell = std(c1, 0.5, 0.3);
  const skin = std(0xeeeae0, 0.8, 0);
  for (let i = 0; i < 3; i++) {
    const r = 0.38 - i * 0.04;
    const x = back - side * (1.6 + i * 1.0);
    const z = cz - hd + 2.4 + (i % 2) * 0.5;
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.62, 16), shell);
    drum.position.set(x, 0.31, z);
    drum.castShadow = true;
    g.add(drum);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.96, r * 0.96, 0.02, 16), skin);
    top.position.set(x, 0.63, z);
    g.add(top);
  }

  // Placa da loja em cima do balcão (o balcão é a "barraca" do mapa).
  const shop = textPlane(2.2, 0.6, [256, 72], (c, W, Hh) => {
    c.fillStyle = '#16130a';
    c.fillRect(0, 0, W, Hh);
    centered(c, 52, '#f5c542');
    c.fillText('LOJA · J', W / 2, Hh / 2 + 3);
  });
  shop.position.set(back - side * 1.6, 2.5, cz + hd - 2.2);
  shop.rotation.y = facing;
  g.add(shop);

  // Escudo pintado no piso: listras num círculo com as iniciais.
  const initials = ({ cearalove: 'CL', 'lions-do-pici': 'LP' } as Record<string, string>)[t.id] ?? t.nome.slice(0, 2).toUpperCase();
  const crest = textPlane(
    6,
    6,
    [512, 512],
    (c, W) => {
      c.save();
      c.beginPath();
      c.arc(W / 2, W / 2, W / 2 - 12, 0, Math.PI * 2);
      c.clip();
      stripes(c, W, W, dark, c1, 7);
      c.restore();
      c.lineWidth = 16;
      c.strokeStyle = c1;
      c.beginPath();
      c.arc(W / 2, W / 2, W / 2 - 12, 0, Math.PI * 2);
      c.stroke();
      c.fillStyle = dark;
      c.beginPath();
      c.arc(W / 2, W / 2, W * 0.22, 0, Math.PI * 2);
      c.fill();
      centered(c, 150, '#ffffff');
      c.fillText(initials, W / 2, W / 2 + 8);
    },
    true,
  );
  (crest.material as THREE.MeshBasicMaterial).opacity = 0.55;
  crest.rotation.set(-Math.PI / 2, 0, side * (Math.PI / 2));
  crest.position.set(cx - side * 3, 0.022, cz);
  g.add(crest);
  return g;
}

const TUBE_MAT = new THREE.MeshBasicMaterial({ color: 0xfff6e0 });

/** Móveis da sede (a colisão vem do mapa). Comprimento ao longo de Z. */
function movel(b: { hw: number; hd: number; h: number; movel?: 'sofa' | 'mesa' | 'engradados'; team?: TeamSide }): THREE.Group {
  const g = new THREE.Group();
  const c1 = TORCIDAS[b.team ?? 0]?.cores[1] ?? '#cccccc';
  if (b.movel === 'sofa') {
    // Sofá velho de couro marrom.
    const leather = std(0x5a3a28, 0.8, 0.05);
    const seat = new THREE.Mesh(new THREE.BoxGeometry(b.hw * 2, 0.42, b.hd * 2), leather);
    seat.position.y = 0.21;
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.85, b.hd * 2), leather);
    back.position.set(b.hw - 0.11, 0.425, 0);
    g.add(seat, back);
    for (const sz of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(b.hw * 2, 0.62, 0.22), leather);
      arm.position.set(0, 0.31, sz * (b.hd - 0.11));
      g.add(arm);
    }
    const pillow = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.42, 0.55), std(c1, 0.9, 0));
    pillow.position.set(b.hw - 0.3, 0.6, -0.8);
    pillow.rotation.x = 0.2;
    g.add(pillow);
  } else if (b.movel === 'mesa') {
    // Mesa de bar de plástico com quatro cadeiras.
    const plastic = std(0xd9c74a, 0.6, 0);
    const top = new THREE.Mesh(new THREE.BoxGeometry(b.hw * 1.6, 0.05, b.hd * 1.6), plastic);
    top.position.y = 0.72;
    g.add(top);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.72, 0.05), plastic);
        leg.position.set(sx * b.hw * 0.7, 0.36, sz * b.hd * 0.7);
        g.add(leg);
        const chair = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.06, 0.42), plastic);
        chair.position.set(sx * (b.hw + 0.05), 0.44, sz * b.hd * 0.55);
        const rest = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.42, 0.42), plastic);
        rest.position.set(sx * (b.hw + 0.24), 0.66, sz * b.hd * 0.55);
        g.add(chair, rest);
      }
    }
    // Garrafas e copo em cima.
    const glass = std(0x2f6b3b, 0.2, 0.3);
    for (const [x, z] of [[-0.2, 0.1], [0.1, -0.15], [0.25, 0.2]] as const) {
      const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.26, 8), glass);
      bottle.position.set(x, 0.88, z);
      g.add(bottle);
    }
  } else {
    // Engradados de cerveja empilhados.
    const crate = std(0xb32424, 0.7, 0);
    const n = 5;
    for (let i = 0; i < n; i++) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.3, 0.42), crate);
      box.position.set(((i % 2) - 0.5) * 0.65, 0.15 + Math.floor(i / 2) * 0.31, (i % 3) * 0.05 - 0.05);
      box.castShadow = true;
      g.add(box);
    }
  }
  g.traverse((o) => {
    if (o instanceof THREE.Mesh) o.castShadow = true;
  });
  return g;
}

/** Balcão da loja: tampo, geladeira e prateleira atrás (substitui a barraca de cone). */
function shopCounter(b: { hw: number; hd: number; h: number; team?: TeamSide }): THREE.Group {
  const g = new THREE.Group();
  const c1 = TORCIDAS[b.team ?? 0]?.cores[1] ?? '#cccccc';
  const front = new THREE.Mesh(wallBox(b.hw * 2, b.h, b.hd * 2, 3), corrugatedMat(b.team ?? 0));
  front.position.y = b.h / 2;
  front.castShadow = true;
  g.add(front);
  const top = new THREE.Mesh(new THREE.BoxGeometry(b.hw * 2 + 0.15, 0.06, b.hd * 2 + 0.15), std(0x7a5a3a, 0.6, 0));
  top.position.y = b.h + 0.03;
  g.add(top);
  // Produtos em cima: rolos de bandagem (brancos) e caixas de curativo (com a cor da torcida).
  for (let i = 0; i < 4; i++) {
    const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.1, 10), std(0xf2efe6, 0.9, 0));
    roll.position.set(-0.2 + (i % 2) * 0.18, b.h + 0.11, -0.9 + i * 0.22);
    g.add(roll);
  }
  const kit = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.18, 0.4), std(c1, 0.6, 0));
  kit.position.set(0.15, b.h + 0.15, 0.6);
  g.add(kit);
  // Geladeira vermelha ao lado.
  const fridge = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.8, 0.7), std(0xc0262d, 0.4, 0.3));
  fridge.position.set(0, 0.9, -b.hd - 0.5);
  fridge.castShadow = true;
  g.add(fridge);
  const door = new THREE.Mesh(new THREE.BoxGeometry(0.72, 1.1, 0.6), std(0x1b2c3a, 0.1, 0.6));
  door.position.set(0, 1.15, -b.hd - 0.5);
  g.add(door);
  return g;
}

// ---------------------------------------------------------------- prédios e casas
// Um material para cada tipo de parede; a cor de cada prédio vai por vértice (poucas draw calls).

/** Caixa com UV em metros (um quadro da textura = tw × th m). Topo e fundo pegam o canto liso da textura. */
function tiledBox(w: number, h: number, d: number, tw: number, th: number): THREE.BoxGeometry {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  const spans = [d, d, w, w, w, w];
  for (let face = 0; face < 6; face++)
    for (let i = 0; i < 4; i++) {
      const k = face * 4 + i;
      if (face === 2 || face === 3) uv.setXY(k, 0.002, 0.002);
      else uv.setXY(k, uv.getX(k) * ((spans[face] ?? 1) / tw), uv.getY(k) * (h / th));
    }
  return geo;
}

function painted<T extends THREE.BufferGeometry>(geo: T, color: THREE.ColorRepresentation): T {
  const c = new THREE.Color(color);
  const n = geo.attributes.position!.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

/** Telhado de quatro águas (pirâmide), faces chapadas. */
function hipRoof(w: number, h: number, d: number): THREE.BufferGeometry {
  const cone = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1).rotateY(Math.PI / 4).translate(0, 0.5, 0).scale(w, h, d);
  const flat = cone.toNonIndexed();
  cone.dispose();
  flat.computeVertexNormals();
  return mergeVertices(flat);
}

/** Textura de parede (`map`, clara para a cor do vértice tingir) e das janelas acesas (`glow`). */
function wallMat(key: string, w: number, h: number, draw: (g: CanvasRenderingContext2D, glow: CanvasRenderingContext2D, rnd: () => number) => void, vertexColors = true): THREE.MeshStandardMaterial {
  let m = MATS.get(key);
  if (m) return m;
  const r = { seed: key.length * 7919 + w };
  const rnd = () => nextRandom(r);
  const glowCanvas = document.createElement('canvas');
  glowCanvas.width = w;
  glowCanvas.height = h;
  const gg = glowCanvas.getContext('2d')!;
  gg.fillStyle = '#000';
  gg.fillRect(0, 0, w, h);
  const map = canvasTexture(w, h, (g) => draw(g, gg, rnd));
  const glow = new THREE.CanvasTexture(glowCanvas);
  glow.colorSpace = THREE.SRGBColorSpace;
  for (const t of [map, glow]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
  }
  MATS.set(key, (m = new THREE.MeshStandardMaterial({ map, emissive: 0xffffff, emissiveMap: glow, roughness: 0.85, metalness: 0, vertexColors })));
  return m;
}

const LIT = ['#ffd27a', '#ffe9b0', '#ffc46b', '#a8d8ff'];
/** Janela: moldura clara, vidro escuro com reflexo; acesa (às vezes com cortina) no glow. */
function windowPane(g: CanvasRenderingContext2D, glow: CanvasRenderingContext2D, rnd: () => number, x: number, y: number, w: number, h: number, litChance: number): void {
  g.fillStyle = '#e6e6e6';
  g.fillRect(x - 3, y - 3, w + 6, h + 7);
  g.fillStyle = '#26303f';
  g.fillRect(x, y, w, h);
  g.fillStyle = 'rgba(255,255,255,0.12)';
  g.beginPath();
  g.moveTo(x + w * 0.15, y + h);
  g.lineTo(x + w * 0.55, y);
  g.lineTo(x + w * 0.75, y);
  g.lineTo(x + w * 0.35, y + h);
  g.fill();
  if (rnd() < litChance) {
    glow.fillStyle = LIT[Math.floor(rnd() * LIT.length)]!;
    const curtain = rnd() < 0.4 ? h * (0.3 + rnd() * 0.4) : 0;
    glow.globalAlpha = 0.75 + rnd() * 0.25;
    glow.fillRect(x, y + curtain, w, h - curtain);
    glow.globalAlpha = 1;
  }
}

/** Andares de cima do prédio: quadro de 16 × 12 m (4 vãos de 4 m, 4 andares de 3 m). */
function predioMat(): THREE.MeshStandardMaterial {
  return wallMat('predio-wall', 512, 384, (g, glow, rnd) => {
    g.fillStyle = '#f4f4f4';
    g.fillRect(0, 0, 512, 384);
    for (let fl = 0; fl < 4; fl++) {
      const y = fl * 96;
      g.fillStyle = '#cfcfcf'; // laje
      g.fillRect(0, y, 512, 6);
      for (let c = 0; c < 4; c++) for (const wx of [14, 70]) windowPane(g, glow, rnd, c * 128 + wx, y + 24, 44, 48, 0.38);
    }
  });
}

const SIGN = ['#e63946', '#ffb703', '#2a9d8f', '#219ebc', '#8338ec', '#fb8500', '#06d6a0', '#ef476f'];
/** Térreo de lojas: quadro de 18 × 3,2 m com três portas de 6 m (vitrine acesa ou porta de enrolar). */
function lojaMat(): THREE.MeshStandardMaterial {
  return wallMat(
    'predio-loja',
    576,
    104,
    (g, glow, rnd) => {
      g.fillStyle = '#d9d6d0';
      g.fillRect(0, 0, 576, 104);
      for (let s = 0; s < 3; s++) {
        const x = s * 192 + 8;
        const sign = SIGN[Math.floor(rnd() * SIGN.length)]!;
        g.fillStyle = sign;
        g.fillRect(x, 4, 176, 20);
        glow.fillStyle = sign;
        glow.globalAlpha = 0.55;
        glow.fillRect(x, 4, 176, 20);
        glow.globalAlpha = 1;
        g.fillStyle = 'rgba(255,255,255,0.85)';
        for (let k = 0; k < 4; k++) g.fillRect(x + 30 + k * 30 + rnd() * 6, 11, 18 + rnd() * 6, 6); // letreiro sem marca
        if (rnd() < 0.6) {
          // vitrine e porta de vidro
          g.fillStyle = '#5a5f66';
          g.fillRect(x, 28, 176, 76);
          g.fillStyle = '#2a3a4a';
          g.fillRect(x + 6, 32, 110, 62);
          g.fillRect(x + 124, 32, 46, 72);
          glow.fillStyle = LIT[Math.floor(rnd() * 3)]!;
          glow.globalAlpha = 0.85;
          glow.fillRect(x + 6, 32, 110, 62);
          glow.fillRect(x + 124, 32, 46, 72);
          glow.globalAlpha = 1;
        } else {
          // porta de enrolar
          g.fillStyle = '#9aa0a6';
          g.fillRect(x, 28, 176, 76);
          g.fillStyle = 'rgba(0,0,0,0.25)';
          for (let y = 30; y < 104; y += 5) g.fillRect(x, y, 176, 2);
          if (rnd() < 0.5) {
            g.strokeStyle = SIGN[Math.floor(rnd() * SIGN.length)]!;
            g.lineWidth = 5;
            g.beginPath();
            g.moveTo(x + 20, 80);
            for (let k = 0; k < 6; k++) g.lineTo(x + 30 + k * 18, 55 + rnd() * 35);
            g.stroke();
          }
        }
      }
    },
    false,
  );
}

const DOOR = ['#6b4426', '#2d6a4f', '#1d3557', '#7f5539', '#495057'];
/** Parede de casa: quadro de 18 m (três fachadas de 6 m: porta e janela com grade) por um andar. */
function casaMat(): THREE.MeshStandardMaterial {
  return wallMat('casa-wall', 576, 96, (g, glow, rnd) => {
    g.fillStyle = '#f6f6f6';
    g.fillRect(0, 0, 576, 96);
    g.fillStyle = '#c4c0b8'; // rodapé
    g.fillRect(0, 86, 576, 10);
    for (let s = 0; s < 3; s++) {
      const x = s * 192;
      const door = x + 24 + Math.floor(rnd() * 3) * 8;
      g.fillStyle = '#e8e8e8';
      g.fillRect(door - 3, 22, 38, 74);
      g.fillStyle = DOOR[Math.floor(rnd() * DOOR.length)]!;
      g.fillRect(door, 25, 32, 71);
      g.fillStyle = 'rgba(0,0,0,0.2)';
      g.fillRect(door + 4, 30, 10, 26);
      g.fillRect(door + 18, 30, 10, 26);
      g.fillRect(door + 4, 62, 24, 28);
      const wx = x + 104 + Math.floor(rnd() * 3) * 10;
      windowPane(g, glow, rnd, wx, 28, 56, 36, 0.45);
      g.fillStyle = '#f0f0f0'; // grade
      for (let k = 1; k < 7; k++) g.fillRect(wx + k * 8, 28, 2, 36);
      g.fillRect(wx, 45, 56, 2);
    }
  });
}

let plainVC: THREE.MeshStandardMaterial | null = null;
const plain = () => (plainVC ??= new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0, vertexColors: true }));

const MARQUISE = ['#e63946', '#ffb703', '#2a9d8f', '#219ebc', '#f1faee', '#fb8500'];
const TELHA = ['#b5502f', '#a0442a', '#c0643d', '#8f3b26', '#9c5a3c'];
const darker = (c: string, k = 0.72) => new THREE.Color(c).multiplyScalar(k);

function addPart(g: THREE.Group, geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, cast = true): void {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = cast;
  m.receiveShadow = true;
  g.add(m);
}

/** Prédio do centro: térreo de lojas com marquise, andares com janelas, platibanda, caixa d'água e ar-condicionado. */
function predio(b: { hw: number; hd: number; h: number; color: string }, rnd: () => number): THREE.Group {
  const g = new THREE.Group();
  const w = b.hw * 2;
  const d = b.hd * 2;
  const shopH = 3.2;
  const upper = Math.max(1, b.h - shopH);
  const floors = Math.max(1, Math.round(upper / 3));
  addPart(g, tiledBox(w, shopH, d, 18, shopH), lojaMat(), 0, shopH / 2, 0);
  addPart(g, painted(tiledBox(w, upper, d, 16, (upper / floors) * 4), b.color), predioMat(), 0, shopH + upper / 2, 0);
  addPart(g, painted(new THREE.BoxGeometry(w + 1.2, 0.22, d + 1.2), MARQUISE[Math.floor(rnd() * MARQUISE.length)]!), plain(), 0, shopH, 0);
  addPart(g, painted(new THREE.BoxGeometry(w + 0.3, 0.8, d + 0.3), darker(b.color)), plain(), 0, b.h + 0.3, 0);
  addPart(g, painted(new THREE.BoxGeometry(w - 0.5, 0.1, d - 0.5), '#5f6266'), plain(), 0, b.h + 0.72, 0, false);
  const top = b.h + 0.77;
  const spot = (m: number) => [(rnd() - 0.5) * Math.max(0, w - m), (rnd() - 0.5) * Math.max(0, d - m)] as const;
  if (rnd() < 0.65 && w > 4 && d > 4) {
    const [x, z] = spot(3);
    addPart(g, painted(new THREE.BoxGeometry(1.6, 0.6, 1.6), '#8d8f93'), plain(), x, top + 0.3, z);
    addPart(g, painted(new THREE.CylinderGeometry(0.75, 0.65, 1.1, 10), '#2f6fb3'), plain(), x, top + 1.15, z);
  }
  for (let i = Math.floor(rnd() * 3); i > 0; i--) {
    const [x, z] = spot(2);
    addPart(g, painted(new THREE.BoxGeometry(0.9, 0.6, 0.6), '#cfd4da'), plain(), x, top + 0.3, z, false);
  }
  return g;
}

/** Casa de bairro: parede com porta e janela de grade; telhado de telha (ou laje com caixa d'água). */
function casa(b: { hw: number; hd: number; h: number; color: string }, rnd: () => number): THREE.Group {
  const g = new THREE.Group();
  const w = b.hw * 2;
  const d = b.hd * 2;
  const floors = b.h >= 4.8 ? 2 : 1;
  addPart(g, painted(tiledBox(w, b.h, d, 18, b.h / floors), b.color), casaMat(), 0, b.h / 2, 0);
  if (rnd() < 0.75) {
    addPart(g, painted(hipRoof(w + 0.7, 1.1 + rnd() * 0.9, d + 0.7), TELHA[Math.floor(rnd() * TELHA.length)]!), plain(), 0, b.h, 0);
  } else {
    addPart(g, painted(new THREE.BoxGeometry(w + 0.2, 0.5, d + 0.2), darker(b.color, 0.8)), plain(), 0, b.h + 0.2, 0);
    addPart(g, painted(new THREE.CylinderGeometry(0.6, 0.5, 0.9, 10), '#2f6fb3'), plain(), (rnd() - 0.5) * (w - 2), b.h + 0.9, (rnd() - 0.5) * (d - 2));
  }
  return g;
}

// ---------------------------------------------------------------- muro da borda da cidade

/** Muro rebocado e desbotado: reboco caído mostrando tijolo, mancha de chuva, rodapé sujo e pichação. Quadro de 8 m. */
function muroMat(): THREE.MeshStandardMaterial {
  const key = 'muro-borda';
  let m = MATS.get(key);
  if (m) return m;
  const r = { seed: 4242 };
  const rnd = () => nextRandom(r);
  const W = 512;
  const H = 208;
  const tex = canvasTexture(W, H, (g) => {
    g.fillStyle = '#c9bfa8';
    g.fillRect(0, 0, W, H);
    // Textura do reboco: pontinhos claros e escuros.
    for (let i = 0; i < 2600; i++) {
      g.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,0.07)' : 'rgba(255,255,255,0.08)';
      g.fillRect(rnd() * W, rnd() * H, 2, 2);
    }
    // Pilares a cada 4 m.
    for (const x of [0, W / 2]) {
      g.fillStyle = 'rgba(0,0,0,0.1)';
      g.fillRect(x, 0, 18, H);
      g.fillStyle = 'rgba(255,255,255,0.08)';
      g.fillRect(x + 18, 0, 3, H);
    }
    // Reboco caído: tijolo à mostra.
    for (let k = 0; k < 3; k++) {
      const px = 40 + rnd() * (W - 160);
      const py = 30 + rnd() * (H - 110);
      const pw = 50 + rnd() * 70;
      const ph = 30 + rnd() * 40;
      g.save();
      g.beginPath();
      g.ellipse(px + pw / 2, py + ph / 2, pw / 2, ph / 2, rnd() * 0.6, 0, Math.PI * 2);
      g.clip();
      g.fillStyle = '#7d5a48';
      g.fillRect(px, py, pw, ph);
      g.fillStyle = '#a0573a';
      for (let y = py; y < py + ph; y += 10) for (let x = px - ((y / 10) % 2) * 12; x < px + pw; x += 24) g.fillRect(x + 1, y + 1, 21, 7);
      g.restore();
    }
    // Escorrido de chuva do topo e rodapé de barro.
    for (let x = 0; x < W; x += 6 + rnd() * 14) {
      g.fillStyle = `rgba(60,55,45,${0.05 + rnd() * 0.12})`;
      g.fillRect(x, 12, 3 + rnd() * 5, 20 + rnd() * 60);
    }
    const dirt = g.createLinearGradient(0, H - 46, 0, H);
    dirt.addColorStop(0, 'rgba(90,64,40,0)');
    dirt.addColorStop(1, 'rgba(90,64,40,0.65)');
    g.fillStyle = dirt;
    g.fillRect(0, H - 46, W, 46);
    // Pichação genérica (rabiscos, sem nome de ninguém).
    g.lineCap = 'round';
    g.lineJoin = 'round';
    for (let k = 0; k < 2; k++) {
      g.strokeStyle = ['#1b1b1b', '#2b59c3', '#c1121f'][Math.floor(rnd() * 3)]!;
      g.lineWidth = 5;
      let x = 260 * k + 30 + rnd() * 80;
      const y0 = 70 + rnd() * 50;
      g.beginPath();
      g.moveTo(x, y0);
      for (let i = 0; i < 9; i++) {
        x += 10 + rnd() * 12;
        g.lineTo(x, y0 + (i % 2 ? -1 : 1) * (14 + rnd() * 16));
      }
      g.stroke();
    }
  });
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  MATS.set(key, (m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, metalness: 0 })));
  return m;
}

/** Muro nas bordas norte, oeste e leste da cidade (o sul é o mar). Só visual: o limite já é do sim. */
function borderWalls(map: GameMap): THREE.Group {
  const g = new THREE.Group();
  const H = 3.2;
  const T = 0.7;
  const W = map.halfW;
  const D = map.halfD;
  const cap = std(0x8f877a, 0.9, 0);
  const wall = (x: number, z: number, w: number, d: number) => {
    const m = new THREE.Mesh(wallBox(w, H, d, 8), muroMat());
    m.position.set(x, H / 2, z);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
    const top = new THREE.Mesh(new THREE.BoxGeometry(w + 0.2, 0.18, d + 0.2), cap);
    top.position.set(x, H + 0.09, z);
    g.add(top);
  };
  wall(0, -D - T / 2, 2 * W + 2 * T, T);
  for (const s of [-1, 1]) wall(s * (W + T / 2), 0, T, 2 * D);
  return g;
}
