import { BANCOS_MORRO, CALCADA_MORRO, CANTEIRO, naQuadra, quadrasMorro, barracaPecas, type Box, type Circle, BUSTO, DRAGAO, TUNEL, PILAR_SHOPPING_Z, PILARES_SHOPPING, type Decor, DUPLEX, duplexLayout, duplexPoint, GALPAO, type GameMap, type GroundKind, nextRandom, type SedeDef, type TeamSide, TORCIDAS } from '@torcidas/shared';
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { initialsOf, inkOn } from '../ui/kit';
import { buildSky, type SkyRig } from './sky';
import { addCadeiras, beira, cortadas, corteTunel, degraus, fileiras, PE, topo } from './arquibancada';
import { BASE_ESTADIO, fachadaAberta, trechosDe } from './fachada';
import { casaKit, predioKit } from './facades';
import { muralSede, muroSede, telaMural } from './sedeMural';
import { barracaComida, bilheteria, canteiro, container, foodtruck, paredao } from './ruaPecas';
import { leafMaterial } from './vegetation';
import { addEstacionados } from './carrosCartoon';
import { toonifyScene } from './toon';
import { lagoaMaterial, seaMaterial } from './water';

export const LAMP_MAT = new THREE.MeshBasicMaterial({ color: 0xffe9b0 });

// Monta o entorno do Castelão a partir do mesmo GameMap (seed) que o servidor usa para colisão.

/** `myTeam`: quem olha (o portão de membros da própria sede aparece aberto; o das rivais, fechado). */
export function buildScene(map: GameMap, myTeam?: number): { scene: THREE.Scene; sun: THREE.DirectionalLight; rig: SkyRig } {
  const STADIUM = map.stadium;
  groundTop = 3 * LAYER;
  const scene = new THREE.Scene();
  // Céu, sol, luz ambiente e névoa: a hora entra em `aplicarHora` (sky.ts).
  const rig = buildSky(scene);
  // Tudo o que é parado vai para `world` e é fundido por material no fim (poucas draw calls).
  const world = new THREE.Group();

  const m4 = new THREE.Matrix4();
  // O morro tem asfalto por baixo de tudo e os pisos de cada lugar (`ground`) por cima.
  if (map.size === 'cidade') {
    cityGround(world, map);
    world.add(borderWalls(map));
  } else {
    if (map.size === 'morro') {
      world.add(gradeDoEstacionamento(map), entorno(map), ...onibusNaRua(map).map(onibusNome));
      patioPintado(world, map);
      const pisos = map.ground!.filter((r) => r.kind !== 'asfalto');
      const niveis = groundLevels(pisos);
      pisos.forEach((r, i) => floorPlane(world)(r.x, r.z, r.hw, r.hd, (niveis[i]! + 1) * LAYER, floorMat(r.kind)));
    }
    /** Comprimento da avenida: de um portão de sede ao outro. */
    const avenida = map.halfW * 2 - 56;
    // Asfalto: até passar do Castelão e da borda.
    const fundo = map.size === 'morro' ? map.halfD + 130 : STADIUM.z + STADIUM.rz + 10;
    const largura = map.size === 'morro' ? fundo * 2 : map.halfW * 2 + 40;
    const asphalt = new THREE.Mesh(
      new THREE.PlaneGeometry(largura, fundo * 2),
      new THREE.MeshStandardMaterial({ color: 0xffffff, map: asphaltTexture(largura, fundo * 2), roughness: 0.95 }),
    );
    asphalt.rotation.x = -Math.PI / 2;
    asphalt.receiveShadow = true;
    world.add(asphalt);

    // Faixas das vagas (linhas brancas; no morro, vagasPintadas) e faixa amarela do corredor.
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xd9d9d9 });
    const lineGeo = new THREE.PlaneGeometry(0.1, 4.8);
    const lines = new THREE.InstancedMesh(lineGeo, lineMat, map.spots.length + 64);
    const rot = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
    let n = 0;
    for (const s of map.size === 'morro' ? [] : map.spots) {
      m4.compose(new THREE.Vector3(s.x - 1.35, 2 * LAYER, s.z), rot, new THREE.Vector3(1, 1, 1));
      lines.setMatrixAt(n++, m4);
    }
    lines.count = n;
    world.add(lines);
    const laneMat = new THREE.MeshBasicMaterial({ color: 0xe0b23a });
    if (map.size !== 'morro') for (const z of [-3.5, 3.5]) {
      const l = new THREE.Mesh(new THREE.PlaneGeometry(avenida, 0.15), laneMat);
      l.rotation.x = -Math.PI / 2;
      l.position.set(0, 2 * LAYER, z);
      world.add(l);
    }

    // Esplanada do Castelão (concreto mais claro) e canteiros de grama da avenida. O morro é só estacionamento.
    const espW = 30;
    const esplanada = new THREE.Mesh(new THREE.PlaneGeometry(espW, STADIUM.z - 8.5), std(0x55585e, 0.95, 0));
    esplanada.rotation.x = -Math.PI / 2;
    esplanada.position.set(STADIUM.x, LAYER, (STADIUM.z + 8.5) / 2);
    esplanada.receiveShadow = true;
    if (map.size !== 'morro') world.add(esplanada);
    if (map.size !== 'morro') for (const z of [-5, 5]) {
      const grass = new THREE.Mesh(new THREE.PlaneGeometry(avenida, 1.8), std(0x4c8a38, 1, 0));
      grass.rotation.x = -Math.PI / 2;
      grass.position.set(0, 2 * LAYER, z);
      grass.receiveShadow = true;
      world.add(grass);
      for (const s of [-0.95, 0.95]) {
        const guia = new THREE.Mesh(new THREE.BoxGeometry(avenida, 0.14, 0.16), std(0xd9d2c4, 0.9, 0));
        guia.position.set(0, 0.07, z + s);
        guia.receiveShadow = true;
        world.add(guia);
      }
    }
  }
  world.add(castelao(STADIUM, [map.sedes[0]!.team, map.sedes[1]!.team], map.size === 'cidade' || map.size === 'morro'));

  // Sedes: piso do galpão tingido com as cores da torcida e faixa na borda.
  map.sedes.forEach((sd) => {
    const team = sd.team; // o índice não é o time no morro (2×3)
    const t = TORCIDAS[team];
    if (!t) return;
    if (sd.patio) {
      world.add(baseDecor(sd));
      return;
    }
    if (sd.duplex) {
      world.add(duplexDecor(sd, team as TeamSide, team === myTeam));
      return;
    }
    const a = sd.area;
    const fill = new THREE.Mesh(
      new THREE.PlaneGeometry(a.hw * 2, a.hd * 2),
      new THREE.MeshBasicMaterial({ color: t.cores[0], transparent: true, opacity: 0.22 }),
    );
    fill.rotation.x = -Math.PI / 2;
    fill.position.set(a.x, 3 * LAYER, a.z);
    world.add(fill);
    const border = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.PlaneGeometry(a.hw * 2 - 0.4, a.hd * 2 - 0.4)),
      new THREE.LineBasicMaterial({ color: t.cores[1], transparent: true, opacity: 0.85 }),
    );
    border.rotation.x = -Math.PI / 2;
    border.position.set(a.x, 4 * LAYER, a.z);
    world.add(border);
    const light = new THREE.PointLight(new THREE.Color(t.cores[1]), 18, 18);
    light.position.set(a.x, 4.5, a.z);
    world.add(light);
    world.add(sedeDecor(a, team as TeamSide, sd.side));
  });

  // Obstáculos.
  const rng = { seed: map.seed ^ 0x5bd1e995 };
  for (const box of map.boxes) {
    // Portão de membros: desenhado com a sede (aberto ou fechado para quem olha).
    if (box.hidden || box.kind === 'portao') continue;
    // Morro: o muro da borda (borderWalls) já cobre estes limites; desenhar os dois no mesmo plano pisca.
    if (map.size === 'morro' && (Math.abs(box.x) > map.halfW || Math.abs(box.z) > map.halfD)) continue;
    // Pedalinho e cruz da lagoa: modelos do Tripo (addLagoa). A jangada da praia continua em caixa.
    if (naLagoa(map, box)) continue;
    if (box.modelo && box.kind === 'carro') continue; // carro estacionado da cidade: addEstacionados
    const g = new THREE.Group();
    // Peça do andar de cima (laje, parede, guarda-corpo): sobe para a base e desenha só a altura dela.
    const y0 = box.y0 ?? 0;
    const b = y0 ? { ...box, h: box.h - y0 } : box;
    g.position.set(b.x, y0, b.z);
    switch (b.kind) {
      case 'carro':
        g.add(car(b.hw, b.hd, b.color, nextRandom(rng) < 0.5, Math.floor(nextRandom(rng) * CAR_TYPES.length)));
        break;
      case 'marco':
        g.add(b.marco === 'shopping' ? shopping(b) : b.marco === 'coluna' ? colunaDaHora(b) : b.marco === 'cinema' ? cinema(b) : b.marco === 'fonte' ? fonte(b) : b.marco === 'igreja' ? igreja(b) : b.marco === 'toboagua' ? toboagua(b) : marco(b));
        break;
      case 'banco':
        g.add(b.hw < 1.5 ? bancoPraca(b) : marco(b));
        break;
      case 'onibus':
        g.add(bus(b));
        break;
      case 'quiosque':
        g.add(barracaComida(b));
        break;
      case 'barreira':
        g.add(barreira(b));
        break;
      case 'barraca':
        // Balcão da loja (sede) ou barraca de churrasquinho na rua.
        g.add(b.team === undefined ? barracaComida(b) : shopCounter(b));
        break;
      case 'foodtruck':
        g.add(foodtruck(b));
        break;
      case 'container':
        g.add(container(b));
        break;
      case 'canteiro':
        g.add(canteiro(b));
        break;
      case 'bilheteria':
        g.add(bilheteria(b));
        break;
      case 'som':
        g.add(paredao(b));
        break;
      case 'movel':
        g.add(movel(b));
        break;
      case 'galpao':
        g.add(galpaoWall(b));
        break;
      case 'predio':
        g.add(b.modelo ? torre(b, b.modelo, () => nextRandom(rng)) : predio(b, () => nextRandom(rng)));
        break;
      case 'casa':
        g.add(casa(b, () => nextRandom(rng)));
        break;
      default: {
        // Muro comprido: reboco, rodapé e pingadeira. Pilar e mureta fina continuam lisos.
        const muro = b.kind === 'muro' && Math.max(b.hw, b.hd) > 1.5;
        const wall = new THREE.Mesh(
          muro ? wallBox(b.hw * 2, b.h, b.hd * 2, 4) : new THREE.BoxGeometry(b.hw * 2, b.h, b.hd * 2),
          b.kind === 'grade' ? fence(b.color) : muro ? rebocoMat(b.color) : std(b.color, 0.9, 0),
        );
        if (muro) {
          const faixa = (extra: number, h: number, y: number, color: THREE.ColorRepresentation) => {
            const m = new THREE.Mesh(new THREE.BoxGeometry(b.hw * 2 + extra, h, b.hd * 2 + extra), std(color, 0.9, 0));
            m.position.y = y;
            m.castShadow = m.receiveShadow = true;
            g.add(m);
          };
          faixa(0.16, 0.12, b.h - 0.02, 0xd9d2c4);
          faixa(0.05, 0.3, 0.15, new THREE.Color(b.color).multiplyScalar(0.45).getHex());
        }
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
    else if (c.kind === 'semaforo') world.add(semaforo(c));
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
    pool.setMatrixAt(i, m4.compose(new THREE.Vector3(p.x, groundTop + LAYER, p.z), flat, one));
    beam.setMatrixAt(i, m4.compose(new THREE.Vector3(p.x, 0, p.z), new THREE.Quaternion(), one));
  });
  pool.renderOrder = beam.renderOrder = 1;
  // Luz falsa dos postes e brilho dos refletores: só à noite (aplicarHora).
  scene.add(pool, beam);
  rig.brilhos.push({ obj: pool, mat: pool.material, max: 1 }, { obj: beam, mat: beam.material, max: 0.06 });

  // Brilho dos refletores do estádio (cabeças desenhadas em `stadium`).
  const flareMat = new THREE.SpriteMaterial({ map: radialTexture('rgba(255,248,224,0.9)'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  for (let i = 0; i < 4; i++) {
    const a = Math.PI * (0.25 + i * 0.5);
    const flare = new THREE.Sprite(flareMat);
    flare.position.set(STADIUM.x + Math.cos(a) * STADIUM.rx * 0.62, STADIUM.h + 5, STADIUM.z + Math.sin(a) * STADIUM.rz * 0.62);
    flare.scale.set(30, 30, 1);
    scene.add(flare);
    rig.brilhos.push({ obj: flare, mat: flareMat, max: 1 });
  }

  mergeStatic(world, scene);
  addBusto(scene, map);
  addMoveisTripo(scene, map);
  addLagoa(scene, map);
  const dragao = map.boxes.find((b) => b.marco === 'dragao');
  if (dragao) addModelo(scene, 'dragao', [{ x: dragao.x - DRAGAO.x, y: groundTop, z: dragao.z - DRAGAO.z, rot: Math.PI / 2 }], (size) => DRAGAO.lado / size.x);
  addEstacionados(scene, map.size === 'morro' ? [...map.boxes, ...onibusNaRua(map)] : map.boxes);
  // Espigões: modelo do Tripo esticado até o decor.
  addModelo(scene, 'espigao', espigoes(map).map((d) => ({ x: d.x, y: -0.9, z: d.z, rot: Math.PI / 2, tam: new THREE.Vector3(d.d, d.h + 0.9, d.w) })) /* o modelo é comprido em x */, () => 1, 2.2);
  luzesSemaforo(scene, map.circles);
  addArvores(scene, map.size === 'morro' ? { ...map, decor: arvoresDaRua(map) } : map);
  if (map.size === 'morro' || map.size === 'cidade') {
    addCadeiras(scene, STADIUM, [map.sedes[0]!.team, map.sedes[1]!.team]);
    // Refletores do Tripo em volta do vão, virados para o campo.
    const REF = 20;
    addModelo(scene, 'refletor', Array.from({ length: REF }, (_, i) => {
      const a = ((i + 0.5) / REF) * Math.PI * 2;
      const [x, z] = [Math.sin(a) * STADIUM.rx * (beira(STADIUM) + 0.05), Math.cos(a) * STADIUM.rz * (beira(STADIUM) + 0.05)];
      return { x: STADIUM.x + x, y: STADIUM.h + 0.7, z: STADIUM.z + z, rot: Math.atan2(-x, -z) + REFLETOR_GIRO };
    }), (size) => 4.2 / Math.max(size.x, size.z), 1.5);
  }
  if (map.size === 'morro') addModelo(scene, 'banco-reservas', BANCOS_MORRO.map((b) => ({ x: b.x, y: 0, z: b.z, rot: (b.z < 0 ? 0 : Math.PI) + BANCO_GIRO })), (size) => 7.4 / Math.max(size.x, size.z));
  toonifyScene(scene);
  // O que muda com a hora: janelas, letreiros e a luz dos postes.
  scene.traverse((o) => {
    const m = (o as THREE.Mesh).material;
    if (m instanceof THREE.MeshToonMaterial && m.emissiveMap && !rig.janelas.includes(m)) rig.janelas.push(m);
    if (o instanceof THREE.PointLight && o.userData.poste) rig.postes.push({ luz: o, max: o.intensity });
  });
  return { scene, sun: rig.sun, rig };
}

const GROUND_COLORS: Record<GroundKind, number> = {
  asfalto: 0xffffff,
  patio: 0xffffff,
  calcada: 0x8a8580,
  areia: 0xcdb27c,
  grama: 0x3d6b35,
  agua: 0x1d4e6b,
  praca: 0x9c8f7d,
  terra: 0x6e5236,
  concreto: 0x5b5e63,
};
let asphaltMat: THREE.MeshStandardMaterial | null = null;

/** Coloca pisos em `world`, com UV em metros (todos dividem a mesma textura). */
const floorPlane = (world: THREE.Group) => (x: number, z: number, hw: number, hd: number, y: number, mat: THREE.Material) => {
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
/** Material de cada tipo de piso. */
function floorMat(k: GroundKind): THREE.Material {
  asphaltMat ??= new THREE.MeshStandardMaterial({ color: 0xffffff, map: asphaltTexture(8, 8), roughness: 0.95 });
  calcadaMat ??= new THREE.MeshStandardMaterial({ color: 0xffffff, map: pavingTexture(), roughness: 0.95 });
  concretoMat ??= new THREE.MeshStandardMaterial({ color: 0xffffff, map: slabTexture(), roughness: 0.95 });
  pracaMat ??= new THREE.MeshStandardMaterial({ color: 0xf0dcbc, map: calcadaMat.map, roughness: 0.95 });
  return k === 'praca' ? pracaMat! : k === 'asfalto' || k === 'patio' ? asphaltMat! : k === 'calcada' ? calcadaMat! : k === 'concreto' ? concretoMat! : std(GROUND_COLORS[k], k === 'agua' ? 0.2 : 0.95, k === 'agua' ? 0.3 : 0);
}

/** Chão da cidade: pisos em retângulos (UV em metros, então todos dividem a mesma textura) e o mar ao norte. */
function cityGround(world: THREE.Group, map: GameMap): void {
  const plane = floorPlane(world);
  const matFor = floorMat;
  // Mar e areia por baixo de tudo (até o horizonte).
  // O mar (shader com onda e espuma) vai até o horizonte; a beira é a do mar do mapa.
  const mar = map.water?.find((w) => w.z - w.hd >= map.halfD - 0.1);
  const seaMat = seaMaterial(mar ? mar.z - mar.hd : map.halfD, mar?.raso ?? 6, espigoes(map).map((d) => ({ x: d.x, z: d.z, hw: d.w / 2 - 0.6, hd: d.d / 2 - 0.6 })));
  plane(0, map.halfD + 150, map.halfW + 200, 150, -0.02, seaMat);
  plane(0, -map.halfD - 60, map.halfW + 200, 60, -0.02, std(0x3a3d42, 0.95, 0));
  // Piso por cima de outro sobe um nível (LAYER): a ordem da lista resolve a sobreposição sem piscar de longe.
  const levels = groundLevels(map.ground!);
  // A água tem malha própria, com margem redonda: o piso dela não é desenhado.
  map.ground!.forEach((r, i) => r.kind !== 'agua' && plane(r.x, r.z, r.hw, r.hd, levels[i]! * LAYER, matFor(r.kind)));
  // Água por cima dos pisos: beira rasa mais clara, fundo escuro e a linha de espuma da margem.
  const top = (Math.max(0, ...levels) + 1) * LAYER;
  groundTop = top + 3 * LAYER;
  if (mar) plane(mar.x, mar.z, mar.hw, mar.hd, top, seaMat);
  // Lagoas: os retângulos que se cruzam viram uma água só, com uma margem em volta de todos.
  const lagoas: NonNullable<GameMap['water']>[] = [];
  for (const w of map.water ?? []) {
    if (w === mar) continue;
    const g = lagoas.find((l) => l.some((o) => Math.abs(w.x - o.x) < w.hw + o.hw && Math.abs(w.z - o.z) < w.hd + o.hd));
    if (g) g.push(w);
    else lagoas.push([w]);
  }
  for (const l of lagoas) {
    const x0 = Math.min(...l.map((w) => w.x - w.hw));
    const x1 = Math.max(...l.map((w) => w.x + w.hw));
    const z0 = Math.min(...l.map((w) => w.z - w.hd));
    const z1 = Math.max(...l.map((w) => w.z + w.hd));
    plane((x0 + x1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (z1 - z0) / 2, top, lagoaMaterial(l, l[0]!.raso));
  }
  const roads = map.ground!.filter((r) => r.kind === 'asfalto');
  curbs(world, roads);
  roadMarkings(world, roads);
  drains(world, roads);
  vagasPintadas(world, map.spots, groundTop);
  poleWires(world, map.circles.filter((c) => c.kind === 'poste'));
}

/** Vagas pintadas dos estacionamentos: uma linha de cada lado de cada vaga. */
function vagasPintadas(world: THREE.Group, spots: GameMap['spots'], y: number): void {
  const lados = new Map(spots.flatMap((s) => [-1.6, 1.6].map((dx): [string, [number, number, number, number]] => [`${(s.x + dx).toFixed(1)}|${s.z}`, [s.x + dx, s.z, 0.12, 6]])));
  flatInstances(world, [...lados.values()], std(0xe4e2da, 0.8, 0), y);
}
/**
 * Estacionamento do morro: corredores de asfalto, vagas de concreto claro, calçada com meio-fio no meio de
 * cada quadra, em volta do estádio e junto da grade, e canteiro nas pontas.
 * O meio-fio é a única parte alta: ninguém afunda o pé na calçada.
 */
function patioPintado(world: THREE.Group, map: GameMap): void {
  type Ret = [number, number, number, number];
  const S = map.stadium;
  const quadras = quadrasMorro(S);
  const piso = floorPlane(world);
  const vaga = floorMat('concreto').clone(); // concreto claro e quente, como o do Castelão
  (vaga as THREE.MeshStandardMaterial).color.setRGB(1.5, 1.4, 1.22);
  const [calcada, grama] = [floorMat('calcada'), floorMat('grama')];
  const [Y, TINTA] = [2 * LAYER, 4 * LAYER];
  const M = 7; // meia-largura da quadra: calçada e uma vaga de cada lado
  const brancas: Ret[] = [];
  const guias: Ret[] = [];
  const linhas: Ret[] = [];
  const setas: { x: number; z: number; rot: number }[] = [];
  for (const q of quadras) {
    /** Retângulo da quadra (comprimento × largura) no mapa. */
    const ret = (u: number, v: number, lu: number, lv: number): Ret => {
      const { x, z } = naQuadra(q.lado, u, v);
      return q.lado ? [x, z, lv, lu] : [x, z, lu, lv];
    };
    const chao = (u: number, v: number, lu: number, lv: number, mat: THREE.Material) => {
      const [x, z, w, d] = ret(u, v, lu, lv);
      piso(x, z, w / 2, d / 2, Y, mat);
    };
    const [cu, lu] = [(q.u0 + q.u1) / 2, q.u1 - q.u0];
    const [a, b] = [q.u0 - CANTEIRO, q.u1 + CANTEIRO];
    chao(cu, q.v, b - a, CALCADA_MORRO * 2, calcada);
    for (const s of [-1, 1]) {
      const meio = q.v + (s * (CALCADA_MORRO + M)) / 2;
      const lv = M - CALCADA_MORRO;
      chao(cu, meio, lu, lv, vaga);
      for (let i = 0; i <= q.vagas; i++) linhas.push(ret(q.u0 + (i * lu) / q.vagas, meio, 0.12, lv));
      guias.push(ret(cu, q.v + s * CALCADA_MORRO, lu, 0.18));
      for (const [u, fora] of [[q.u0 - CANTEIRO / 2, a], [q.u1 + CANTEIRO / 2, b]] as const) {
        chao(u, meio, CANTEIRO, lv, grama);
        guias.push(ret(fora, meio, 0.18, lv), ret(2 * u - fora, meio, 0.18, lv), ret(u, q.v + s * M, CANTEIRO + 0.18, 0.18), ret(u, q.v + s * CALCADA_MORRO, CANTEIRO, 0.18));
      }
    }
    // Corredor ao lado: uma mão só, com uma seta a cada 25 m.
    const v = q.v + Math.sign(q.v) * 10;
    const volta = (Math.floor(Math.abs(q.v) / 20) % 2 ? 1 : -1) * Math.sign(q.v) < 0;
    for (let u = a + 12; u < b; u += 25) setas.push({ ...naQuadra(q.lado, u, v), rot: (volta ? Math.PI : 0) + (q.lado ? -Math.PI / 2 : 0) });
  }
  flatInstances(world, linhas, std(0xe4e2da, 0.8, 0), TINTA);

  // Calçada em volta do estádio, com meio-fio.
  const anel = (r0: number, y0: number, r1: number, y1: number, mat: THREE.Material) => {
    const geo = new THREE.LatheGeometry([new THREE.Vector2(r0, y0), new THREE.Vector2(r1, y1)], 96);
    // Lathe escala pelo raio; aqui a largura é em metros nos dois eixos do oval.
    const p = geo.attributes.position as THREE.BufferAttribute;
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const r = Math.hypot(p.getX(i), p.getZ(i));
      const [c, s] = [p.getX(i) / r, p.getZ(i) / r];
      p.setX(i, c * (S.rx + r));
      p.setZ(i, s * (S.rz + r));
      uv.setXY(i, p.getX(i) / 4, p.getZ(i) / 4);
    }
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat);
    m.position.set(S.x, 0, S.z);
    m.receiveShadow = true;
    world.add(m);
  };
  const guia = std(0xd8d4c8, 0.9, 0);
  const LARGURA = 12; // o resto dos 25 m sem carro é a via de contorno
  const doisLados = (calcada as THREE.MeshStandardMaterial).clone();
  doisLados.side = THREE.DoubleSide;
  const guiaDupla = guia.clone();
  guiaDupla.side = THREE.DoubleSide;
  anel(0.6, Y, LARGURA, Y, doisLados);
  anel(LARGURA, 0.14, LARGURA + 0.2, 0.14, guiaDupla);
  anel(LARGURA + 0.2, 0.14, LARGURA + 0.2, 0, guiaDupla);

  // Via de contorno: tracejado em volta.
  const contorno: { x: number; z: number; rot: number }[] = [];
  for (let i = 0; i < 96; i++) {
    const a = ((i + 0.5) / 96) * Math.PI * 2;
    const [x, z] = [Math.cos(a) * (S.rx + 19), Math.sin(a) * (S.rz + 19)];
    if (Math.min(Math.abs(x), Math.abs(z)) > 3) contorno.push({ x: S.x + x, z: S.z + z, rot: Math.atan2(-Math.cos(a) * (S.rz + 19), -Math.sin(a) * (S.rx + 19)) });
  }

  // Calçada junto da grade, com faixa de pedestre em cada entrada.
  const R = map.halfW;
  for (let lado = 0; lado < 4; lado++)
    for (let u = -R + 1; u < R; u += 3) {
      const m = u + 1.5;
      const s = lado < 2 ? -1 : 1;
      const emX = lado % 2 === 0;
      if (!emX && Math.abs(m) < ENTRADA) continue; // entradas só a leste e a oeste

      const [x, z] = emX ? [m, s * (R - 1)] : [s * (R - 1), m];
      piso(x, z, emX ? 1.5 : 1, emX ? 1 : 1.5, Y, calcada);
      guias.push(emX ? [x, s * (R - 2), 3, 0.18] : [s * (R - 2), z, 0.18, 3]);
    }
  for (const s of [-1, 1]) for (let u = -ENTRADA + 1; u < ENTRADA - 0.6; u += 0.95) brancas.push([s * (R - 1.4), u, 2, 0.5]);

  const m = new THREE.Matrix4();
  const blocos = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.14, 1), guia, guias.length);
  guias.forEach(([x, z, w, d], i) => blocos.setMatrixAt(i, m.makeScale(w, 1, d).setPosition(x, 0.07, z)));
  blocos.receiveShadow = true;
  world.add(blocos);
  const tinta = std(0xf4f4ee, 0.8, 0);
  flatInstances(world, brancas, tinta, TINTA);
  const faixas = new THREE.InstancedMesh(new THREE.PlaneGeometry(2.4, 0.14).rotateX(-Math.PI / 2), std(0xe8b923, 0.8, 0), contorno.length);
  contorno.forEach(({ x, z, rot }, i) => faixas.setMatrixAt(i, m.makeRotationY(rot).setPosition(x, TINTA, z)));
  world.add(faixas);
  /** Desenho no chão virado para a mão do corredor. */
  const pintura = (geo: THREE.BufferGeometry, mat: THREE.Material, onde: typeof setas) => {
    const inst = new THREE.InstancedMesh(geo, mat, onde.length);
    onde.forEach(({ x, z, rot }, i) => inst.setMatrixAt(i, m.makeRotationY(rot).setPosition(x, TINTA, z)));
    world.add(inst);
  };
  pintura(new THREE.ShapeGeometry(new THREE.Shape([[-1.6, -0.14], [0.5, -0.14], [0.5, -0.5], [1.6, 0], [0.5, 0.5], [0.5, 0.14], [-1.6, 0.14]].map(([x, y]) => new THREE.Vector2(x, y)))).rotateX(-Math.PI / 2), tinta, setas);
}

let calcadaMat: THREE.MeshStandardMaterial | null = null;
/** Praça: a mesma pedra da calçada, em tom de areia. */
let pracaMat: THREE.MeshStandardMaterial | null = null;

/** Folga entre camadas do chão (m): com o near em 0,2 m, não pisca nem do helicóptero (~100 m). */
export const LAYER = 0.02;
/** Altura das pinturas no chão (faixas, bueiros, escudos): acima de todo piso e da água. */
let groundTop = 3 * LAYER;

/** Nível de cada piso: 0 sem nada embaixo; senão 1 + o maior nível dos anteriores que ele cobre. */
export function groundLevels(rects: readonly { x: number; z: number; hw: number; hd: number }[]): number[] {
  const out: number[] = [];
  rects.forEach((r, i) => {
    let lv = 0;
    for (let j = 0; j < i; j++) {
      const o = rects[j]!;
      if (Math.abs(r.x - o.x) < r.hw + o.hw - 1e-3 && Math.abs(r.z - o.z) < r.hd + o.hd - 1e-3) lv = Math.max(lv, out[j]! + 1);
    }
    out.push(lv);
  });
  return out;
}
let concretoMat: THREE.MeshStandardMaterial | null = null;

type Road = { x: number; z: number; hw: number; hd: number };
/** Avenidas correm em x (largas), ruas em z. */
const alongX = (r: Road) => r.hw > r.hd;

/** Pedaços de uma via fora dos cruzamentos, com folga `pad` (m) antes de cada esquina. */
function roadSpans(r: Road, roads: Road[], pad: number): [number, number][] {
  if (alongX(r)) {
    const cuts = roads.filter((o) => o !== r && !alongX(o) && Math.abs(r.z - o.z) <= o.hd + r.hd).map((o): [number, number] => [o.x - o.hw - pad, o.x + o.hw + pad]);
    return subtractSpans(r.x - r.hw, r.x + r.hw, cuts);
  }
  const cuts = roads.filter((o) => o !== r && alongX(o) && Math.abs(r.x - o.x) <= o.hw + r.hw).map((o): [number, number] => [o.z - o.hd - pad, o.z + o.hd + pad]);
  return subtractSpans(r.z - r.hd, r.z + r.hd, cuts);
}

/** Planos finos instanciados (um draw call por cor): [x, z, largura em x, profundidade em z]. */
function flatInstances(world: THREE.Group, rects: [number, number, number, number][], mat: THREE.Material, y: number): void {
  if (!rects.length) return;
  const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const mesh = new THREE.InstancedMesh(geo, mat, rects.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  rects.forEach(([x, z, w, d], i) => mesh.setMatrixAt(i, m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(w, 1, d))));
  mesh.receiveShadow = true;
  world.add(mesh);
}

/**
 * Pintura das vias: tracejado amarelo no meio e linha de parada antes da faixa de pedestre de cada esquina.
 */
function roadMarkings(world: THREE.Group, roads: Road[]): void {
  const white: [number, number, number, number][] = [];
  const yellow: [number, number, number, number][] = [];
  const dashes = (a: number, b: number, on: number, off: number, put: (c: number, len: number) => void) => {
    for (let s = a + 1; s + on <= b - 1; s += on + off) put(s + on / 2, on);
  };
  for (const r of roads) {
    const x = alongX(r);
    for (const [a, b] of roadSpans(r, roads, 3.9)) {
      if (b - a < 4) continue;
      dashes(a, b, 2.5, 3.5, (c, l) => yellow.push(x ? [c, r.z, l, 0.14] : [r.x, c, 0.14, l]));
      // Linha de parada de cada mão, na pista da direita de quem chega na esquina (olhando para +z, a direita é -x).
      const meia = (x ? r.hd : r.hw) / 2;
      const l = meia * 2 - 0.4;
      if (x) white.push([b - 0.3, r.z + meia, 0.4, l], [a + 0.3, r.z - meia, 0.4, l]);
      else white.push([r.x - meia, b - 0.3, l, 0.4], [r.x + meia, a + 0.3, l, 0.4]);
    }
  }
  flatInstances(world, white, std(0xe4e2da, 0.8, 0), groundTop);
  flatInstances(world, yellow, std(0xe8b923, 0.8, 0), groundTop);
}

/** Bocas de lobo junto do meio-fio e tampas de esgoto no meio da pista. */
function drains(world: THREE.Group, roads: Road[]): void {
  const grate: [number, number, number, number][] = [];
  const hole: [number, number, number, number][] = [];
  for (const r of roads)
    for (const [a, b] of roadSpans(r, roads, 2)) {
      let k = 0;
      for (let s = a + 6; s < b - 4; s += 22, k++) {
        if (alongX(r)) {
          grate.push([s, r.z + (k % 2 ? 1 : -1) * (r.hd - 0.3), 1.0, 0.45]);
          if (k % 2 === 0) hole.push([s + 9, r.z + (k % 4 ? 2.4 : -2.4), 0.8, 0.8]);
        } else {
          grate.push([r.x + (k % 2 ? 1 : -1) * (r.hw - 0.3), s, 0.45, 1.0]);
          if (k % 3 === 0) hole.push([r.x + 2.4, s + 9, 0.8, 0.8]);
        }
      }
    }
  const grateMat = new THREE.MeshStandardMaterial({ map: grateTexture(), roughness: 0.6, metalness: 0.4 });
  const holeMat = new THREE.MeshStandardMaterial({ map: manholeTexture(), transparent: true, roughness: 0.6, metalness: 0.4 });
  flatInstances(world, grate, grateMat, groundTop);
  flatInstances(world, hole, holeMat, groundTop + LAYER);
}

/** Fios de poste a poste (três, com barriga), nos postes da mesma calçada. */
function poleWires(world: THREE.Group, poles: { x: number; z: number }[]): void {
  const pts: number[] = [];
  const byLine = new Map<number, { x: number; z: number }[]>();
  for (const p of poles) (byLine.get(p.z) ?? byLine.set(p.z, []).get(p.z)!).push(p);
  for (const line of byLine.values()) {
    line.sort((a, b) => a.x - b.x);
    for (let i = 1; i < line.length; i++) {
      const p = line[i - 1]!;
      const q = line[i]!;
      if (q.x - p.x > 50) continue;
      for (const [y, sag] of [[7.3, 0.7], [6.9, 0.9], [6.5, 1.1]] as const) {
        const N = 10;
        for (let k = 0; k < N; k++) {
          const t0 = k / N;
          const t1 = (k + 1) / N;
          pts.push(p.x + (q.x - p.x) * t0, y - sag * 4 * t0 * (1 - t0), p.z, p.x + (q.x - p.x) * t1, y - sag * 4 * t1 * (1 - t1), p.z);
        }
      }
    }
  }
  if (!pts.length) return;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  world.add(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0x111318 })));
}

/** Calçada de ladrilho (placas de 0,5 m), com placas manchadas, trincadas e remendadas. Repete a cada 8 m. */
function pavingTexture(): THREE.CanvasTexture {
  const rng = { seed: 0x51de };
  const r = () => nextRandom(rng);
  const tex = canvasTexture(1024, 1024, (g) => {
    g.scale(4, 4);
    g.fillStyle = '#7d7871';
    g.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 16; y++)
      for (let x = 0; x < 16; x++) {
        const v = 158 + Math.floor(r() * 30) - (r() < 0.07 ? 34 : 0);
        g.fillStyle = `rgb(${v},${v - 4},${v - 10})`;
        g.fillRect(x * 16 + 0.4, y * 16 + 0.4, 15.2, 15.2);
        if (r() < 0.08) {
          g.strokeStyle = 'rgba(40,38,36,0.6)';
          g.lineWidth = 1;
          g.beginPath();
          g.moveTo(x * 16 + 1 + r() * 14, y * 16 + 1);
          g.lineTo(x * 16 + 1 + r() * 14, y * 16 + 15);
          g.stroke();
        }
      }
    for (let i = 0; i < 2000; i++) {
      g.fillStyle = `rgba(0,0,0,${(r() * 0.12).toFixed(2)})`;
      g.fillRect(r() * 256, r() * 256, 1.5, 1.5);
    }
    for (let i = 0; i < 4; i++) {
      const x = r() * 256;
      const y = r() * 256;
      const rad = 8 + r() * 18;
      const grad = g.createRadialGradient(x, y, 0, x, y, rad);
      grad.addColorStop(0, 'rgba(30,28,26,0.3)');
      grad.addColorStop(1, 'rgba(30,28,26,0)');
      g.fillStyle = grad;
      g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

/** Concreto em placas de 2 m com juntas, manchas e emendas. Repete a cada 8 m. */
function slabTexture(): THREE.CanvasTexture {
  const rng = { seed: 0xc0c0 };
  const r = () => nextRandom(rng);
  const tex = canvasTexture(1024, 1024, (g) => {
    g.scale(4, 4);
    g.fillStyle = '#5b5e63';
    g.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 4; y++)
      for (let x = 0; x < 4; x++) {
        const v = 108 + Math.floor(r() * 18);
        g.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
        g.fillRect(x * 64 + 1, y * 64 + 1, 62, 62);
      }
    for (let i = 0; i < 5000; i++) {
      const v = 70 + Math.floor(r() * 50);
      g.fillStyle = `rgba(${v},${v},${v + 4},0.5)`;
      g.fillRect(r() * 256, r() * 256, 1.5, 1.5);
    }
    g.strokeStyle = 'rgba(30,32,36,0.55)';
    for (let i = 0; i < 3; i++) {
      g.beginPath();
      let x = r() * 256;
      let y = r() * 256;
      g.moveTo(x, y);
      for (let k = 0; k < 6; k++) g.lineTo((x += (r() - 0.5) * 30), (y += r() * 14));
      g.stroke();
    }
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function grateTexture(): THREE.CanvasTexture {
  return canvasTexture(64, 32, (g) => {
    g.fillStyle = '#3c3f44';
    g.fillRect(0, 0, 64, 32);
    g.fillStyle = '#0b0c0e';
    for (let x = 5; x < 60; x += 6) g.fillRect(x, 5, 3, 22);
  });
}

function manholeTexture(): THREE.CanvasTexture {
  return canvasTexture(64, 64, (g) => {
    g.fillStyle = '#34373c';
    g.beginPath();
    g.arc(32, 32, 30, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#22252a';
    g.lineWidth = 2;
    for (const r of [24, 16, 8]) {
      g.beginPath();
      g.arc(32, 32, r, 0, Math.PI * 2);
      g.stroke();
    }
    for (let a = 0; a < 8; a++) {
      g.beginPath();
      g.moveTo(32, 32);
      g.lineTo(32 + Math.cos((a * Math.PI) / 4) * 28, 32 + Math.sin((a * Math.PI) / 4) * 28);
      g.stroke();
    }
  });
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
  // Sarjeta: faixa escura no asfalto, colada no meio-fio.
  const sarjeta = std(0x3f4147, 0.95, 0);
  const put = (x: number, z: number, w: number, d: number, inX: number, inZ: number) => {
    const s = new THREE.Mesh(new THREE.PlaneGeometry(w > d ? w : 0.35, w > d ? 0.35 : d).rotateX(-Math.PI / 2), sarjeta);
    s.position.set(x + inX * (CW / 2 + 0.17), groundTop - LAYER / 2, z + inZ * (CW / 2 + 0.17));
    s.receiveShadow = true;
    world.add(s);
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, CH, d), mat);
    m.position.set(x, CH / 2, z);
    m.receiveShadow = true;
    world.add(m);
  };
  for (const r of roads)
    for (const s of [-1, 1]) {
      const z = r.z + s * (r.hd + CW / 2);
      const cutX = roads.filter((o) => o !== r && Math.abs(z - o.z) <= o.hd).map((o): [number, number] => [o.x - o.hw, o.x + o.hw]);
      for (const [a, b] of subtractSpans(r.x - r.hw - CW, r.x + r.hw + CW, cutX)) put((a + b) / 2, z, b - a, CW, 0, -s);
      const x = r.x + s * (r.hw + CW / 2);
      const cutZ = roads.filter((o) => o !== r && Math.abs(x - o.x) <= o.hw + CW).map((o): [number, number] => [o.z - o.hd - CW, o.z + o.hd + CW]);
      for (const [a, b] of subtractSpans(r.z - r.hd, r.z + r.hd, cutZ)) put(x, (a + b) / 2, CW, b - a, -s, 0);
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
      // Canteiro de terra em volta do tronco, com a borda de concreto; a árvore entra depois (addArvores).
      add(new THREE.BoxGeometry(1.3, 0.12, 1.3), std(0xa8a49c, 0.9, 0), 0.06, false);
      add(new THREE.PlaneGeometry(1.05, 1.05).rotateX(-Math.PI / 2), std(0x4a3a28, 1, 0), 0.125, false);
      break;
    case 'cobertura':
    case 'toldo':
      add(new THREE.BoxGeometry(d.w, 0.35, d.d), std(d.color ?? '#aaaaaa', 0.6, 0.2), d.h);
      break;
    case 'campinho': {
      // Grama em faixas, linhas brancas e a bola no meio; as traves são caixas do mapa.
      const flat = (w: number, dd: number, mat: THREE.Material, x: number, y: number, z = 0) => {
        const m = add(new THREE.PlaneGeometry(w, dd).rotateX(-Math.PI / 2), mat, y, false);
        m.position.x = x;
        m.position.z = z;
      };
      const y = d.h ? d.h + LAYER : groundTop;
      const n = Math.round(d.w / 3);
      for (let i = 0; i < n; i++) flat(d.w / n, d.d, std(i % 2 ? 0x4f9a3f : 0x468c38, 1, 0), -d.w / 2 + ((i + 0.5) * d.w) / n, y);
      const cal = std(0xf4f4ee, 1, 0);
      const [w, dd, ly] = [d.w - 1, d.d - 1, y + LAYER];
      for (const sz of [-1, 1]) flat(w, 0.1, cal, 0, ly, (sz * dd) / 2);
      for (const x of [-w / 2, 0, w / 2]) flat(0.1, dd, cal, x, ly);
      for (const sx of [-1, 1]) {
        flat(0.1, 7, cal, sx * (w / 2 - 3), ly);
        for (const sz of [-3.5, 3.5]) flat(3, 0.1, cal, sx * (w / 2 - 1.5), ly, sz);
      }
      add(new THREE.RingGeometry(1.9, 2, 32).rotateX(-Math.PI / 2), cal, ly, false);
      add(new THREE.IcosahedronGeometry(0.16, 2), std(0xffffff, 0.6, 0), y + 0.16);
      break;
    }
    case 'espigao':
      break; // modelo do Tripo (addModelo)
    case 'barraca-praia':
      g.add(barracaPraia(d));
      break;
    case 'guarda-sol':
      add(new THREE.CylinderGeometry(0.04, 0.04, d.h, 6), std(0xdddddd, 0.6, 0.2), d.h / 2, false);
      add(new THREE.ConeGeometry(d.w / 2, 0.6, 10, 1, true), std(d.color ?? '#e94f37', 0.8, 0), d.h);
      // Na areia (os da barraca não têm giro): duas cadeiras de praia e uma canga.
      if (d.rot !== undefined) {
        const lona = std(d.color ?? '#e94f37', 0.9, 0);
        for (const s of [-1, 1]) {
          add(new THREE.BoxGeometry(0.55, 0.05, 0.7), lona, 0.28, false).position.set(s * 0.45, 0.28, 0.35);
          const costas = add(new THREE.BoxGeometry(0.55, 0.05, 0.65), lona, 0.5, false);
          costas.position.set(s * 0.45, 0.5, -0.1);
          costas.rotation.x = -1.1;
        }
        const canga = ['#f6c445', '#e76f51', '#2a9d8f', '#ffffff', '#8ac926'][Math.abs(Math.round(d.x * 7)) % 5]!;
        add(new THREE.BoxGeometry(1, 0.02, 1.8), std(canga, 0.95, 0), 0.02, false).position.set(1.5, 0.02, -0.6);
      }
      break;
    case 'pier':
      // Estrado escuro e tábuas por cima, com fresta e tom variado.
      add(new THREE.BoxGeometry(d.w - 0.1, 0.16, d.d - 0.1), std(darker(d.color ?? '#8d6e63', 0.4).getHex(), 0.9, 0), d.h - 0.12);
      for (let i = 0, n = Math.round(d.d / 0.45); i < n; i++) {
        const tom = [1, 0.86, 1.1, 0.93, 0.8][(i * 7) % 5]!;
        const sobra = ((i * 5) % 3) * 0.05; // pontas desencontradas
        add(new THREE.BoxGeometry(d.w + sobra, 0.07, d.d / n - 0.05), std(darker(d.color ?? '#8d6e63', tom).getHex(), 0.9, 0), d.h - 0.035, false).position.z = -d.d / 2 + ((i + 0.5) * d.d) / n;
      }
      for (let z = -d.d / 2 + 1; z < d.d / 2; z += 3) for (const x of [-d.w / 2 + 0.3, d.w / 2 - 0.3]) add(new THREE.CylinderGeometry(0.15, 0.15, 1.6, 6), std(TRUNK, 0.9, 0), d.h - 0.9).position.set(x, d.h - 0.9, z);
      break;
    case 'faixa-pedestre':
      for (let x = -d.w / 2 + 0.5; x < d.w / 2; x += 1) {
        const s = add(new THREE.PlaneGeometry(0.5, d.d).rotateX(-Math.PI / 2), std(0xd9d9d9, 0.9, 0), groundTop + LAYER, false);
        s.position.x = x;
      }
      break;
    default:
      add(new THREE.BoxGeometry(d.w, d.h, d.d), std(d.color ?? '#888888', 0.8, 0), d.h / 2);
  }
  return g;
}

/** Lado (m) dos pedaços do cenário fundido: cada pedaço tem a própria esfera, e o culling descarta os de fora. */
const CHUNK = 150;

/**
 * Funde as malhas paradas de `world` por material (e por flags de sombra), em pedaços de CHUNK m, e põe o
 * resultado em `scene`. Luzes, linhas e instâncias vão como estão. Poucas draw calls, e o que está fora
 * da tela (ou da sombra) não desenha.
 */
function mergeStatic(world: THREE.Group, scene: THREE.Scene): void {
  world.updateMatrixWorld(true);
  const keep: THREE.Object3D[] = [];
  const meshes: THREE.Mesh[] = [];
  world.traverse((o) => {
    if (o === world) return;
    if (o instanceof THREE.Mesh && !(o instanceof THREE.InstancedMesh) && !Array.isArray(o.material)) meshes.push(o);
    else if (o instanceof THREE.Light || o instanceof THREE.LineSegments || o instanceof THREE.InstancedMesh) keep.push(o);
  });
  for (const o of keep) {
    const m = o.matrixWorld.clone();
    o.removeFromParent();
    m.decompose(o.position, o.quaternion, o.scale);
    scene.add(o);
  }
  for (const mesh of mergeMeshes(meshes, (o) => o.matrixWorld, CHUNK)) {
    mesh.matrixAutoUpdate = false;
    scene.add(mesh);
  }
}

// Cor chapada (`std`) vira cor de vértice: todas as cores do mesmo tipo de superfície cabem numa draw call.
const FLAT_VC = {
  toon: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 }),
  paint: Object.assign(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.45 }), { userData: { pbr: 'paint' } }),
  glass: Object.assign(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.06, metalness: 0.6 }), { userData: { pbr: 'glass' } }),
  matte: Object.assign(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.05 }), { userData: { pbr: 'matte' } }),
};
const LIGHT_VC = new THREE.MeshBasicMaterial({ vertexColors: true });

/** Tipo de superfície de um material de cor chapada (`std` ou luz), ou null se tem textura/transparência própria. */
function flatClass(m: THREE.Material, auto: boolean): keyof typeof FLAT_VC | 'light' | null {
  // Transparente, dos dois lados ou com vento: fica com o material dele.
  if (m.transparent || m.side !== THREE.FrontSide || m.userData.wind) return null;
  if (m instanceof THREE.MeshBasicMaterial) return !m.map && !m.vertexColors ? 'light' : null;
  if (!(m instanceof THREE.MeshStandardMaterial) || m.map || m.emissiveMap) return null;
  if (m.emissive.getHex() !== 0) return null;
  const pbr = m.userData.pbr as keyof typeof FLAT_VC | undefined;
  if (pbr || !auto) return pbr ?? 'toon';
  return m.metalness >= 0.3 ? (m.roughness < 0.15 ? 'glass' : 'paint') : 'matte';
}

/**
 * Funde malhas paradas: as de cor chapada por tipo de superfície (cor no vértice), as outras por material;
 * separadas por flags de sombra e, com `chunk`, em pedaços de `chunk` m (o culling descarta os de fora).
 * `auto`: classifica tudo por rugosidade/metal (veículos, que não viram toon); sem ele, só o marcado com `userData.pbr`.
 */
export function mergeMeshes(meshes: THREE.Mesh[], matrixOf: (o: THREE.Mesh) => THREE.Matrix4, chunk = 0, auto = false): THREE.Mesh[] {
  const buckets = new Map<string, { mat: THREE.Material; cast: boolean; recv: boolean; geos: THREE.BufferGeometry[] }>();
  const color = new THREE.Color();
  for (const o of meshes) {
    const src = o.material as THREE.Material;
    const cls = flatClass(src, auto);
    const mat = cls === 'light' ? LIGHT_VC : cls ? FLAT_VC[cls] : src;
    let g = (o.geometry as THREE.BufferGeometry).clone().applyMatrix4(matrixOf(o));
    // Mesmos atributos em todo o balde (o mergeGeometries exige): cor de vértice só onde o material usa.
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.uv && g.attributes.position) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    // O mergeGeometries exige todas indexadas: a que vier sem índice ganha um.
    if (!g.index) g = mergeVertices(g);
    if (mat.vertexColors) {
      const n = g.attributes.position!.count;
      const base = cls ? (src as THREE.MeshStandardMaterial | THREE.MeshBasicMaterial).color : color.set(0xffffff);
      const prev = g.attributes.color;
      const arr = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) arr.set(prev && src.vertexColors ? [prev.getX(i) * base.r, prev.getY(i) * base.g, prev.getZ(i) * base.b] : [base.r, base.g, base.b], i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    } else if (g.attributes.color) g.deleteAttribute('color');
    // Chapado: todo mundo recebe sombra (uma draw call a menos por pedaço, e não muda o visual).
    const recv = cls ? cls !== 'light' : o.receiveShadow;
    const cast = cls === 'light' ? false : o.castShadow;
    let cell = '';
    if (chunk) {
      g.computeBoundingBox();
      const c = g.boundingBox!.getCenter(new THREE.Vector3());
      cell = `${Math.floor(c.x / chunk)}|${Math.floor(c.z / chunk)}`;
    }
    const key = `${mat.uuid}|${cast}|${recv}|${cell}`;
    let b = buckets.get(key);
    if (!b) buckets.set(key, (b = { mat, cast, recv, geos: [] }));
    b.geos.push(g);
  }
  const out: THREE.Mesh[] = [];
  for (const b of buckets.values()) {
    // Geometria sem normal fica de fora (as do three vêm com normal).
    const ok = b.geos.filter((g) => g.index && g.attributes.normal);
    const merged = ok.length ? mergeGeometries(ok) : null;
    for (const g of b.geos) g.dispose();
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, b.mat);
    mesh.castShadow = b.cast;
    mesh.receiveShadow = b.recv;
    out.push(mesh);
  }
  return out;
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

function radialTexture(center: string): THREE.CanvasTexture {
  return canvasTexture(128, 128, (g) => {
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, center);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
  });
}

/** Asfalto gasto: ruído, remendos, manchas de óleo e rachaduras finas. Repete a cada 16 m. */
function asphaltTexture(w: number, d: number): THREE.CanvasTexture {
  const rng = { seed: 0x2f6b3b };
  const tex = canvasTexture(1024, 1024, (g) => {
    // Desenhado em 256 unidades (16 m), com 4 pixels por unidade.
    g.scale(4, 4);
    // Cinza médio (não preto): com o ACES o asfalto escuro virava piche e o lutador sumia nele.
    g.fillStyle = '#5a5d64';
    g.fillRect(0, 0, 256, 256);
    // Remendos: retângulos de asfalto mais novo ou mais velho, com a emenda escura.
    for (let i = 0; i < 3; i++) {
      const [x, y, w2, h2] = [nextRandom(rng) * 200, nextRandom(rng) * 200, 22 + nextRandom(rng) * 50, 14 + nextRandom(rng) * 30];
      g.fillStyle = nextRandom(rng) < 0.5 ? 'rgba(50,52,58,0.3)' : 'rgba(125,128,134,0.16)';
      g.fillRect(x, y, w2, h2);
      g.strokeStyle = 'rgba(30,31,35,0.35)';
      g.lineWidth = 0.6;
      g.strokeRect(x, y, w2, h2);
    }
    for (let i = 0; i < 26000; i++) {
      const v = 68 + Math.floor(nextRandom(rng) * 50);
      g.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
      g.fillRect(nextRandom(rng) * 256, nextRandom(rng) * 256, 0.5, 0.5);
    }
    for (let i = 0; i < 6; i++) {
      const x = nextRandom(rng) * 256;
      const y = nextRandom(rng) * 256;
      const r = 4 + nextRandom(rng) * 14;
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, 'rgba(20,20,24,0.3)');
      grad.addColorStop(1, 'rgba(10,10,12,0)');
      g.fillStyle = grad;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // Rachaduras seladas com piche (riscos escuros e tortos).
    g.strokeStyle = 'rgba(28,29,33,0.5)';
    g.lineWidth = 0.5;
    for (let i = 0; i < 9; i++) {
      let x = nextRandom(rng) * 256;
      let y = nextRandom(rng) * 256;
      g.beginPath();
      g.moveTo(x, y);
      for (let k = 0; k < 8; k++) g.lineTo((x += (nextRandom(rng) - 0.3) * 18), (y += (nextRandom(rng) - 0.5) * 18));
      g.stroke();
    }
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(w / 16, d / 16);
  tex.anisotropy = 4;
  return tex;
}

/** Lataria e vidro de carro: continuam PBR no cenário toon, para refletir o céu. */
const pbr = (m: THREE.MeshStandardMaterial, kind: 'paint' | 'glass') => ((m.userData.pbr = kind), m);

// Materiais iguais são o mesmo objeto: é o que deixa o mergeStatic fundir carros da mesma cor.
const MATS = new Map<string, THREE.MeshStandardMaterial>();
export function std(color: THREE.ColorRepresentation, roughness = 0.6, metalness = 0.1) {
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

/** Ônibus: carroceria com rodas; o de torcida leva a pintura e o nome dela na lateral. */
function bus(b: Pick<Box, 'hw' | 'hd' | 'h' | 'color' | 'team'>): THREE.Group {
  const g = new THREE.Group();
  const [w, l] = [Math.min(b.hw, b.hd) * 2, Math.max(b.hw, b.hd) * 2];
  const t = b.team === undefined ? undefined : TORCIDAS[b.team];
  const c1 = t?.cores[1] ?? '#e8e8e8';
  const peca = (pw: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(pw, h, d), mat);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    g.add(m);
  };
  const vidro = std(0x10161f, 0.1, 0.7);
  peca(w, b.h - 0.45, l, std(b.color, 0.4, 0.3), 0, (b.h + 0.45) / 2, 0);
  peca(w * 0.8, 0.22, l * 0.3, std(0xd8dce2, 0.6, 0.2), 0, b.h + 0.1, -l * 0.15); // ar-condicionado
  peca(w * 0.9, 1.25, 0.06, vidro, 0, b.h - 1.05, l / 2 + 0.02);
  peca(w * 0.8, 0.7, 0.06, vidro, 0, b.h - 0.8, -l / 2 - 0.02);
  for (const s of [-1, 1]) {
    peca(0.4, 0.22, 0.06, HEADLIGHT_MAT, s * w * 0.34, 0.95, l / 2 + 0.03);
    peca(0.25, 0.4, 0.06, TAILLIGHT_MAT, s * w * 0.4, 1.1, -l / 2 - 0.03);
    for (const z of [l * 0.32, -l * 0.27]) {
      const roda = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.3, 14).rotateZ(Math.PI / 2), std(0x17191e, 0.9));
      roda.position.set(s * (w / 2 - 0.1), 0.5, z);
      g.add(roda);
    }
    const lado = textPlane(l - 0.1, b.h - 0.55, [1024, 270], (c, W, H) => {
      c.fillStyle = b.color;
      c.fillRect(0, 0, W, H);
      c.fillStyle = c1;
      for (const x of [0.04, 0.12, 0.88]) {
        c.beginPath();
        c.moveTo(W * x + 70, 0);
        c.lineTo(W * x + 120, 0);
        c.lineTo(W * x, H);
        c.lineTo(W * x - 50, H);
        c.fill();
      }
      c.fillRect(0, H - 22, W, 10);
      c.fillStyle = '#10161f';
      for (let i = 0; i < 8; i++) c.fillRect(24 + i * 123, 26, 114, 84);
      c.fillStyle = '#ffffff';
      c.strokeStyle = '#141821';
      c.lineWidth = 10;
      c.font = FONT(86);
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.strokeText(t?.nome.toUpperCase() ?? '', W / 2, 180, W * 0.7);
      c.fillText(t?.nome.toUpperCase() ?? '', W / 2, 180, W * 0.7);
    });
    lado.position.set(s * (w / 2 + 0.02), (b.h + 0.45) / 2, 0);
    lado.rotation.y = s * (Math.PI / 2);
    g.add(lado);
  }
  if (b.hw <= b.hd) return g;
  g.rotation.y = Math.PI / 2;
  return new THREE.Group().add(g) as THREE.Group;
}

/** Ônibus das torcidas na rua, encostados na entrada de cada uma, com a porta para o estádio: acabaram de chegar. */
function onibusNaRua(map: GameMap): Box[] {
  return map.sedes.flatMap((sd) => [-13, 0, 13].map((z): Box => ({ x: sd.side * (map.halfW + 6.2), z, hw: 1.3, hd: 5.4, h: 3.5, kind: 'onibus', modelo: 'onibus', team: sd.team, color: TORCIDAS[sd.team].cores[0] })));
}

/** Nome da torcida nas laterais do ônibus (a malha entra em addEstacionados). */
function onibusNome(b: Box): THREE.Group {
  const g = new THREE.Group();
  const t = TORCIDAS[b.team ?? 0]!;
  for (const s of [-1, 1]) {
    const lado = textPlane(5.2, 1, [832, 160], (c, W, H) => {
      c.clearRect(0, 0, W, H);
      c.fillStyle = '#ffffff';
      c.strokeStyle = t.cores[0] === '#111111' ? '#000000' : t.cores[1];
      c.lineWidth = 16;
      c.lineJoin = 'round';
      c.font = FONT(128);
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.strokeText(t.nome.toUpperCase(), W / 2, H / 2 + 6, W - 30);
      c.fillText(t.nome.toUpperCase(), W / 2, H / 2 + 6, W - 30);
    }, true);
    lado.position.set(b.x + s * (b.hw + 0.04), 1.45, b.z + Math.sign(b.x) * -0.9);
    lado.rotation.y = s * (Math.PI / 2);
    g.add(lado);
  }
  return g;
}

/** Arquibancada cheia: pontinhos nas cores das duas torcidas, uma metade para cada, com corredores. */
function torcidaTexture(teams: readonly [TeamSide, TeamSide]): THREE.CanvasTexture {
  return canvasTexture(2048, 256, (c) => {
    c.fillStyle = '#5c6470';
    c.fillRect(0, 0, 2048, 256);
    const rng = { seed: 77 };
    for (let y = 4; y < 252; y += 9)
      for (let x = 0; x < 2048; x += 8) {
        if (x % 128 < 10 || nextRandom(rng) < 0.12) continue;
        const cores = TORCIDAS[teams[x < 1024 ? 0 : 1]].cores;
        c.fillStyle = cores[nextRandom(rng) < 0.6 ? 0 : 1];
        c.fillRect(x, y + 3, 6, 5);
        c.fillStyle = ['#8d5a3a', '#d9a066', '#f0c8a0'][Math.floor(nextRandom(rng) * 3)]!;
        c.fillRect(x + 1.5, y, 3, 3);
      }
  });
}

/**
 * Castelão (pelas fotos da Arena): fachada de placas prateadas, treliças de aço curvas subindo por fora e passando
 * do teto, cobertura branca larga e o anel de vidro em volta do vão.
 * Portões e faixas das torcidas no pé da fachada, gramado e arquibancada por dentro. Fechado é um bloco só, com a
 * rua em volta; `aberto` (na cidade) tem o gramado no nível da rua e quatro túneis até ele.
 */
function castelao(S: GameMap['stadium'], teams: readonly [TeamSide, TeamSide], aberto: boolean): THREE.Group {
  const g = new THREE.Group();
  g.position.set(S.x, 0, S.z);
  const oval = (m: THREE.Mesh) => {
    m.scale.x *= S.rx;
    m.scale.z *= S.rz;
    return m;
  };
  const baseH = BASE_ESTADIO;
  const beiraG = beira(S);
  // Os quatro trechos de parede entre os túneis: [ângulo inicial, comprimento], a partir do norte.
  const trechos = trechosDe(S);
  for (const [a, len] of aberto ? [] : [[0, Math.PI * 2]]) {
    const base = oval(new THREE.Mesh(new THREE.CylinderGeometry(1, 1.02, baseH, 72, 1, aberto, a, len), std(0x858b93, 0.9, 0)));
    base.position.y = baseH / 2;
    base.receiveShadow = true;
    g.add(base);
  }
  // Placas metálicas em tons de prata, barrigudas: abrem no meio e fecham no teto.
  const placas = canvasTexture(512, 256, (c) => {
    const rng = { seed: 31 };
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 16; x++) {
        const l = 150 + Math.floor(nextRandom(rng) * 52);
        c.fillStyle = `rgb(${l - 22},${l - 4},${l + 18})`;
        c.fillRect(x * 32, y * 32, 32, 32);
        c.fillStyle = 'rgba(40,48,60,0.55)';
        c.fillRect(x * 32, y * 32, 2, 32);
        c.fillRect(x * 32, y * 32, 32, 3);
      }
  });
  placas.wrapS = THREE.RepeatWrapping;
  placas.repeat.set(12, 1);
  const facadeH = S.h - baseH;
  const perfil = [[0.99, 0], [1.045, 0.25], [1.07, 0.55], [1.07, 0.8], [1.05, 1]].map(([r, k]) => new THREE.Vector2(r!, baseH + k! * facadeH));
  const facade = oval(new THREE.Mesh(new THREE.LatheGeometry(perfil, 96), new THREE.MeshStandardMaterial({ map: placas, roughness: 0.45, metalness: 0.5 })));
  if (!aberto) g.add(facade);
  // Faixa de luz entre a base e a fachada (o anel iluminado do Castelão à noite).
  const band = oval(new THREE.Mesh(new THREE.CylinderGeometry(1.025, 1.025, 0.6, 96, 1, true), new THREE.MeshBasicMaterial({ color: 0xbfe3ff })));
  band.position.y = baseH + 0.3;
  g.add(band);
  // Treliças: dois banzos curvos e o zigue-zague entre eles, do chão até a ponta acima do teto (uma malha, instanciada).
  const N = aberto ? 16 : 36;
  const ponta = S.h * 1.4;
  const banzo = (pts: [number, number][]) => pts.map(([r, y]): [number, number, number] => [0, y, r]);
  const fora = banzo([[1.2, 1.5], [3.4, S.h * 0.25], [4.6, S.h * 0.5], [4.8, S.h * 0.75], [4, S.h], [2.8, S.h * 1.2], [1.6, ponta]]);
  const dentro = banzo([[1.2, 1.5], [1.6, S.h * 0.25], [2.2, S.h * 0.5], [2.4, S.h * 0.75], [1.8, S.h], [1.5, S.h * 1.2], [1.6, ponta]]);
  const barras: THREE.BufferGeometry[] = [];
  for (let i = 0; i < fora.length - 1; i++) {
    barras.push(tube(fora[i]!, fora[i + 1]!, 0.16, 4), tube(dentro[i]!, dentro[i + 1]!, 0.16, 4));
    if (i) barras.push(tube(dentro[i]!, fora[i]!, 0.1, 4), tube(fora[i]!, dentro[i + 1]!, 0.1, 4));
  }
  const trelica = new THREE.InstancedMesh(mergeGeometries(barras)!, new THREE.MeshStandardMaterial({ color: 0xe6ebf0, roughness: 0.5, metalness: 0.1 }), N);
  const eixo = new THREE.Matrix4();
  let postas = 0;
  for (let i = 0; i < N; i++) {
    const a = ((i + (aberto ? 0.5 : 0)) / N) * Math.PI * 2;
    if (aberto && Math.min(Math.abs(Math.cos(a) * S.rx), Math.abs(Math.sin(a) * S.rz)) < 7) continue; // nenhuma na frente do portão
    eixo.makeRotationY(Math.atan2(Math.cos(a) / S.rx, Math.sin(a) / S.rz)).setPosition(Math.cos(a) * S.rx * 1.03, 0, Math.sin(a) * S.rz * 1.03);
    trelica.setMatrixAt(postas++, eixo);
  }
  trelica.count = postas;
  trelica.castShadow = true;
  g.add(trelica);
  // Gomos da lona: costura escura e um cabo claro a cada um.
  const coberturaTex = canvasTexture(256, 64, (c) => {
    const grad = c.createLinearGradient(0, 0, 256, 0);
    grad.addColorStop(0, '#d3dae1');
    grad.addColorStop(0.5, '#f7f9fb');
    grad.addColorStop(1, '#d3dae1');
    c.fillStyle = grad;
    c.fillRect(0, 0, 256, 64);
    c.fillStyle = '#9aa7b4';
    c.fillRect(0, 0, 7, 64);
  });
  coberturaTex.wrapS = THREE.RepeatWrapping;
  coberturaTex.repeat.set(36, 1);
  // Cobertura: lona branca larga subindo para o meio e o anel de vidro na beira do vão.
  const anel = (r0: number, y0: number, r1: number, y1: number, mat: THREE.Material) => g.add(oval(new THREE.Mesh(new THREE.LatheGeometry([new THREE.Vector2(r0, y0), new THREE.Vector2(r1, y1)], 96), mat)));
  const roofMat = new THREE.MeshStandardMaterial({ map: coberturaTex, roughness: 0.5, side: THREE.DoubleSide });
  anel(1.1, S.h - 0.6, 1.1, S.h + 0.6, roofMat);
  anel(1.1, S.h + 0.6, beiraG + 0.12, S.h + 3.4, roofMat);
  const vidroTex = canvasTexture(128, 64, (c) => {
    c.fillStyle = '#7d93ab';
    c.fillRect(0, 0, 128, 64);
    c.fillStyle = '#a9bccf';
    for (let x = 0; x < 128; x += 16) c.fillRect(x, 0, 2, 64);
    for (let y = 0; y < 64; y += 16) c.fillRect(0, y, 128, 2);
    c.fillStyle = '#e8eef4';
    c.fillRect(0, 0, 4, 64);
  });
  vidroTex.wrapS = THREE.RepeatWrapping;
  vidroTex.repeat.set(48, 1);
  anel(beiraG + 0.12, S.h + 3.4, beiraG - 0.02, S.h + 3.1, new THREE.MeshStandardMaterial({ map: vidroTex, roughness: 0.3, side: THREE.DoubleSide }));
  // Gramado (listras e linhas) e arquibancada cheia, vistos do alto pelo vão da cobertura.
  const campo = new THREE.Mesh(
    new THREE.CircleGeometry(1, 64),
    new THREE.MeshStandardMaterial({
      roughness: 0.95,
      map: canvasTexture(512, 512, (c) => {
        for (let i = 0; i < 16; i++) {
          c.fillStyle = i % 2 ? '#4f9a3c' : '#5cae46';
          c.fillRect(i * 32, 0, 32, 512);
        }
        c.strokeStyle = '#ffffff';
        c.lineWidth = 4;
        c.strokeRect(90, 110, 332, 292);
        c.strokeRect(90, 186, 46, 140);
        c.strokeRect(376, 186, 46, 140);
        c.beginPath();
        c.moveTo(256, 110);
        c.lineTo(256, 402);
        c.ellipse(256, 256, 34, 60, 0, -Math.PI / 2, Math.PI * 1.5);
        c.stroke();
      }),
    }),
  );
  campo.rotation.x = -Math.PI / 2;
  campo.scale.set(S.rx * 0.62, S.rz * 0.62, 1);
  campo.position.y = baseH + 0.1;
  if (aberto) g.add(fachadaAberta(S, teams));
  if (aberto) dentroDoCastelao(g, S, trechos, teams);
  else {
    g.add(campo);
    const torcida = new THREE.MeshStandardMaterial({ map: torcidaTexture(teams), roughness: 0.95, side: THREE.BackSide });
    const arquibancada = oval(new THREE.Mesh(new THREE.CylinderGeometry(0.98, 0.58, facadeH, 72, 1, true, Math.PI), torcida));
    arquibancada.position.y = baseH + facadeH / 2 + 0.2;
    g.add(arquibancada);
  }

  // Pé da fachada sul, entre os pilares: portão, faixa de torcida, portão...
  const escuro = std(0x14171d, 0.9, 0);
  const moldura = std(0xf2f4f6, 0.6, 0);
  const catraca = std(0xe8b923, 0.6, 0);
  for (let i = 0; i < (aberto ? 0 : 15); i++) {
    const a = Math.PI * (1.5 + (i - 7) / 18) + Math.PI / 36;
    const peca = new THREE.Group();
    peca.position.set(Math.cos(a) * S.rx * 1.02, 0, Math.sin(a) * S.rz * 1.02);
    peca.rotation.y = Math.atan2(Math.cos(a) / S.rx, Math.sin(a) / S.rz);
    const parte = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      peca.add(m);
    };
    if (i % 2) {
      const t = TORCIDAS[teams[Math.cos(a) < 0 ? 0 : 1]];
      const faixa = textPlane(5.6, 3.6, [448, 288], (c, W, H) => {
        stripes(c, W, H, t.cores[0], t.cores[1], 7);
        c.fillStyle = t.cores[0];
        c.fillRect(0, H * 0.3, W, H * 0.4);
        c.fillStyle = inkOn(t.cores[0]);
        c.font = FONT(84);
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillText(t.nome.toUpperCase(), W / 2, H / 2 + 4, W - 24);
      });
      faixa.position.set(0, 4, 0.75);
      peca.add(faixa);
    } else {
      parte(new THREE.BoxGeometry(5, 4.4, 1.2), escuro, 0, 2.2, 0);
      for (const x of [-2.7, 2.7]) parte(new THREE.BoxGeometry(0.4, 4.6, 1.8), moldura, x, 2.3, 0.1);
      parte(new THREE.BoxGeometry(6.4, 0.5, 2.8), moldura, 0, 4.8, 0.6);
      for (const x of [-1.6, 0, 1.6]) parte(new THREE.BoxGeometry(0.25, 1.1, 0.9), catraca, x, 0.55, 0.8);
      const placa = textPlane(4.6, 0.95, [460, 95], (c, W, H) => {
        c.fillStyle = '#15324f';
        c.fillRect(0, 0, W, H);
        c.fillStyle = '#ffffff';
        c.font = FONT(74);
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillText(`PORTÃO ${i / 2 + 1}`, W / 2, H / 2 + 4);
      });
      placa.position.set(0, 5.6, 0.9);
      peca.add(placa);
    }
    g.add(peca);
  }
  // Letreiro na fachada sul (virada para a avenida).
  const sign = textPlane(28, 3.5, [1024, 128], (c, W, H) => {
    c.clearRect(0, 0, W, H);
    c.fillStyle = '#ffffff';
    c.font = '900 92px Inter, Arial, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('ARENA CASTELÃO', W / 2, H / 2 + 6);
  }, true);
  sign.rotation.y = Math.PI;
  sign.position.set(0, baseH + facadeH * 0.6, -(S.rz * 1.03 + (aberto ? 3.6 : 5.2))); // por fora das treliças
  g.add(sign);
  if (!aberto) {
  // Fachada de vidro escuro com montantes brancos, na frente (sul), como a de verdade; o resto é de placas.
  const vidro = canvasTexture(256, 256, (c) => {
    const grad = c.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, '#5f93ad');
    grad.addColorStop(0.45, '#1f5168');
    grad.addColorStop(1, '#0c1c26');
    c.fillStyle = grad;
    c.fillRect(0, 0, 256, 256);
    c.fillStyle = 'rgba(10,18,26,0.7)';
    for (let x = 32; x < 256; x += 32) c.fillRect(x, 0, 2, 256);
    for (let y = 64; y < 256; y += 64) c.fillRect(0, y, 256, 3);
    c.fillStyle = '#f1f4f7';
    c.fillRect(0, 0, 16, 256);
  });
  vidro.wrapS = THREE.RepeatWrapping;
  vidro.repeat.set(12, 1);
  g.add(oval(new THREE.Mesh(new THREE.LatheGeometry(perfil.map((p) => new THREE.Vector2(p.x + 0.004, p.y)), 40, Math.PI - 1.05, 2.1), new THREE.MeshStandardMaterial({ map: vidro, roughness: 0.3 }))));
  }
  return g;
}

/** Meias-medidas do campo desenhado (m): o maior que cabe na beira oval. */
const campoDe = (S: GameMap['stadium']) => ({ hw: S.rx * beira(S) * 0.73, hd: S.rz * beira(S) * 0.63 });
/** Gramado do estádio aberto: listras do corte e as linhas do campo, em metros. */
function campoTexture(S: GameMap['stadium']): THREE.CanvasTexture {
  const [hw, hd] = [S.rx * (beira(S) + 0.02), S.rz * (beira(S) + 0.02)];
  const tex = canvasTexture(2048, 1536, (c) => {
    c.setTransform(1024 / hw, 0, 0, 768 / hd, 1024, 768);
    for (let i = 0; i < 20; i++) {
      c.fillStyle = i % 2 ? '#3f8a35' : '#4a9a3e';
      c.fillRect(-hw + (i * hw) / 10, -hd, hw / 10 + 0.05, hd * 2);
    }
    c.strokeStyle = '#f4f7f2';
    c.lineWidth = 0.16;
    const { hw: L, hd: A } = campoDe(S);
    c.strokeRect(-L, -A, L * 2, A * 2);
    c.beginPath();
    c.moveTo(0, -A);
    c.lineTo(0, A);
    c.moveTo(5.5, 0);
    c.arc(0, 0, 5.5, 0, Math.PI * 2);
    c.stroke();
    for (const s of [-1, 1]) {
      c.strokeRect(s > 0 ? L - 9.5 : -L, -11, 9.5, 22);
      c.strokeRect(s > 0 ? L - 3.2 : -L, -5.5, 3.2, 11);
      c.beginPath();
      c.arc(s * (L - 6.5), 0, 5.5, s > 0 ? Math.PI * 0.685 : -Math.PI * 0.315, s > 0 ? Math.PI * 1.315 : Math.PI * 0.315);
      c.stroke();
    }
  });
  tex.anisotropy = 8;
  return tex;
}

/** Tela de barras (grade) ou de malha (rede), com o fundo vazado: uma célula de `w` × `h` m por repetição. */
function gradeMat(tipo: 'grade' | 'rede', w: number, h: number): THREE.MeshStandardMaterial {
  const key = `tela|${tipo}`;
  let m = MATS.get(key);
  if (m) return m;
  const tex = canvasTexture(64, 64, (c) => {
    c.clearRect(0, 0, 64, 64);
    c.fillStyle = '#ffffff';
    c.fillRect(0, 0, tipo === 'grade' ? 18 : 6, 64);
    if (tipo === 'rede') c.fillRect(0, 0, 64, 6);
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1 / w, 1 / h);
  tex.anisotropy = 8;
  MATS.set(key, (m = new THREE.MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.8 })));
  return m;
}
/** Passa a UV (0..1) de um plano para metros. */
function metros(geo: THREE.BufferGeometry, w: number, h: number): void {
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w, uv.getY(i) * h);
}

/** Castelão por dentro: campo com traves, mureta, degraus, vigas da cobertura, telões e os quatro túneis. As cadeiras entram em addCadeiras. */
function dentroDoCastelao(g: THREE.Group, S: GameMap['stadium'], trechos: [number, number][], teams: readonly [TeamSide, TeamSide]): void {
  const grama = new THREE.Mesh(new THREE.CircleGeometry(1, 64).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: campoTexture(S), roughness: 1 }));
  grama.scale.set(S.rx * (beira(S) + 0.02), 1, S.rz * (beira(S) + 0.02));
  grama.position.y = groundTop - LAYER;
  grama.receiveShadow = true;
  g.add(grama);
  // Traves, nas pontas do campo desenhado.
  const branco = std(0xf6f6f6, 0.5, 0);
  for (const s of [-1, 1]) {
    const trave = new THREE.Group();
    trave.position.set(s * campoDe(S).hw, 0, 0);
    trave.rotation.y = -s * (Math.PI / 2); // a boca para o meio do campo
    addPart(trave, new THREE.CylinderGeometry(0.07, 0.07, 7.3, 8).rotateZ(Math.PI / 2), branco, 0, 2.44, 0);
    for (const x of [-3.65, 3.65]) {
      addPart(trave, new THREE.CylinderGeometry(0.07, 0.07, 2.44, 8), branco, x, 1.22, 0);
      addPart(trave, new THREE.CylinderGeometry(0.04, 0.04, 2.9, 6).rotateX(0.55), branco, x, 1.22, -0.75, false);
    }
    const rede = new THREE.Mesh(new THREE.PlaneGeometry(7.3, 2.9).rotateX(0.55), gradeMat('rede', 0.14, 0.14));
    metros(rede.geometry, 7.3, 2.9);
    rede.position.set(0, 1.22, -0.75);
    trave.add(rede);
    g.add(trave);
  }
  // Mureta com placas de publicidade, e os degraus: embaixo em quatro trechos (os túneis cortam), em cima a volta inteira.
  const placas = canvasTexture(2048, 64, (c) => {
    ['CEARALOVE', 'LIONS DO PICI', 'SIGMA', 'CASTELÃO', 'REI DO MORRO', 'TORCIDAS', 'FORTALEZA', 'É GUERRA'].forEach((nome, i) => {
      c.fillStyle = ['#111111', '#0033a0', '#15324f', '#1b7f3b'][i % 4]!;
      c.fillRect(i * 256, 0, 256, 64);
      c.fillStyle = '#ffffff';
      c.font = FONT(42);
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(nome, i * 256 + 128, 35, 236);
    });
  });
  placas.wrapS = THREE.RepeatWrapping;
  // Vista por dentro, a textura sairia espelhada.
  const mureta = new THREE.MeshStandardMaterial({ map: placas, roughness: 0.8, side: THREE.BackSide });
  const concreto = new THREE.MeshStandardMaterial({ color: 0xb4b8bd, roughness: 0.95, side: THREE.DoubleSide });
  const corte = corteTunel(S);
  const cimento = (k0: number, k1: number, t: [number, number]) => {
    const m = new THREE.Mesh(degraus(S, k0, k1, t), concreto);
    m.receiveShadow = true;
    g.add(m);
  };
  for (const t of trechos) {
    const geo = new THREE.CylinderGeometry(beira(S), beira(S), PE, 24, 1, true, ...t);
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setX(i, -2 * uv.getX(i));
    const m = new THREE.Mesh(geo.scale(S.rx, 1, S.rz), mureta);
    m.position.y = PE / 2;
    g.add(m);
    cimento(0, cortadas(S), t);
  }
  cimento(cortadas(S), fileiras(S), [0, Math.PI * 2]);
  // Do alto da arquibancada até a cobertura: camarotes de vidro.
  const camarotes = canvasTexture(256, 128, (c) => {
    c.fillStyle = '#dfe4e9';
    c.fillRect(0, 0, 256, 128);
    c.fillStyle = '#16222e';
    c.fillRect(8, 22, 240, 78);
    c.fillStyle = '#ffdf9a';
    c.fillRect(8, 22, 240, 7);
    c.fillStyle = '#dfe4e9';
    for (const x of [86, 166]) c.fillRect(x, 22, 5, 78);
  });
  camarotes.wrapS = THREE.RepeatWrapping;
  camarotes.repeat.set(40, 1);
  g.add(new THREE.Mesh(new THREE.LatheGeometry([new THREE.Vector2(0.98, topo(S)), new THREE.Vector2(0.98, S.h + 0.8)], 96).scale(S.rx, 1, S.rz), new THREE.MeshStandardMaterial({ map: camarotes, roughness: 0.6, side: THREE.DoubleSide })));
  // Vigas brancas por baixo da cobertura, da fachada até o anel de vidro.
  const vigas = new THREE.InstancedMesh(new THREE.BoxGeometry(0.35, 0.7, 1), std(0xe4e8ec, 0.6, 0.1), 48);
  const de = new THREE.Vector3();
  const ate = new THREE.Vector3();
  const viga = new THREE.Object3D();
  for (let i = 0; i < 48; i++) {
    const a = ((i + 0.5) / 48) * Math.PI * 2;
    de.set(Math.sin(a) * S.rx * 1.06, S.h + 0.3, Math.cos(a) * S.rz * 1.06);
    ate.set(Math.sin(a) * S.rx * (beira(S) + 0.12), S.h + 2.8, Math.cos(a) * S.rz * (beira(S) + 0.12));
    viga.position.lerpVectors(de, ate, 0.5);
    viga.scale.set(1, 1, de.distanceTo(ate));
    viga.lookAt(ate);
    viga.updateMatrix();
    vigas.setMatrixAt(i, viga.matrix);
  }
  g.add(vigas);
  // Dois telões, atrás das traves.
  for (const s of [-1, 1]) {
    const telao = new THREE.Group();
    telao.position.set(s * S.rx * (0.62 + beira(S) * 0.4), S.h - 1.6, 0);
    telao.rotation.y = -s * (Math.PI / 2);
    addPart(telao, new THREE.BoxGeometry(13, 5, 0.5), std(0x1b1f26, 0.8, 0), 0, 0, -0.3);
    telao.add(textPlane(12.4, 4.4, [992, 352], (c, W, H) => {
      c.fillStyle = '#07101c';
      c.fillRect(0, 0, W, H);
      teams.forEach((t, i) => {
        const { nome, cores } = TORCIDAS[t];
        c.fillStyle = cores[0] === '#111111' ? '#f5f5f5' : cores[0];
        c.fillRect(i * (W / 2 + 40), 70, W / 2 - 40, H - 140);
        c.fillStyle = cores[0] === '#111111' ? '#111111' : '#ffffff';
        c.font = FONT(84);
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillText(nome.toUpperCase(), i * (W / 2 + 40) + W / 4 - 20, H / 2, W / 2 - 80);
      });
      c.fillStyle = '#ffd60a';
      c.fillText('×', W / 2, H / 2);
    }));
    g.add(telao);
  }
  // Túneis: duas paredes, o teto e a placa do portão na boca de fora.
  const parede = std(0x9aa1aa, 0.9, 0);
  const [portico, filete] = [std(0xf4f6f8, 0.7, 0), std(0x1f5fae, 0.7, 0)];
  ['PORTÃO NORTE', 'PORTÃO OESTE', 'PORTÃO SUL', 'PORTÃO LESTE'].forEach((nome, i) => {
    const R = i % 2 ? S.rx : S.rz;
    const t = new THREE.Group();
    t.rotation.y = (i * Math.PI) / 2; // +z do grupo aponta para fora
    const bloco = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.castShadow = m.receiveShadow = true;
      t.add(m);
    };
    const [z0, z1] = [R * beira(S), R * 1.04];
    for (const s of [-1, 1]) {
      bloco(0.4, TUNEL.h, z1 - z0, s * (TUNEL.hw + 0.2), TUNEL.h / 2, (z0 + z1) / 2, parede);
    }
    const dentro = R * corte.r - 0.6;
    bloco(TUNEL.hw * 2 + 0.8, 7.2 - TUNEL.h, z1 - dentro, 0, (7.2 + TUNEL.h) / 2, (z1 + dentro) / 2, parede);
    const placa = textPlane(6.6, 1.1, [576, 96], (c, W, H) => {
      c.fillStyle = '#15324f';
      c.fillRect(0, 0, W, H);
      c.fillStyle = '#ffffff';
      c.font = FONT(64);
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(nome, W / 2, H / 2 + 4);
    });
    placa.position.set(0, 7.5, z1 + 2.12);
    // Pórtico: dois pilares brancos, a viga com o nome e um filete azul.
    for (const s of [-1, 1]) {
      bloco(1.8, 6.4, 3.4, s * (TUNEL.hw + 1.2), 3.2, z1 + 0.3, portico);
      bloco(0.5, 5, 0.1, s * (TUNEL.hw + 1.2), 3.2, z1 + 2.02, filete);
    }
    bloco(TUNEL.hw * 2 + 5.4, 2.4, 3.8, 0, 7.5, z1 + 0.18, portico);
    bloco(TUNEL.hw * 2 + 6, 0.4, 4.4, 0, 8.9, z1 + 0.2, filete);
    t.add(placa);
    g.add(t);
  });
}

/** Grade de contenção da fila: dois tubos e a tela entre eles. */
function barreira(b: { hw: number; hd: number; h: number; color: string }): THREE.Group {
  if (b.hd > b.hw) {
    const de = barreira({ ...b, hw: b.hd, hd: b.hw });
    de.rotation.y = Math.PI / 2;
    return new THREE.Group().add(de) as THREE.Group;
  }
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
const FROND_MAT = leafMaterial(0x2f7a35, THREE.DoubleSide);
const COCO_MAT = new THREE.MeshStandardMaterial({ color: 0x6d8a2e, roughness: 0.8 });
/** Tronco em 6 gomos, cada um mais largo embaixo, numa curva suave para +x. */
const PALM_BEND = (y: number) => 0.9 * (y / 7) ** 2;
const TRUNK_GEO = mergeGeometries(
  Array.from({ length: 6 }, (_, i) => {
    const [y0, y1] = [(i * 7) / 6, ((i + 1) * 7) / 6];
    const r = 0.25 - i * 0.018;
    const geo = new THREE.CylinderGeometry(r * 0.86, r * 1.08, y1 - y0 + 0.04, 8);
    return geo.applyMatrix4(new THREE.Matrix4().makeShear(0, 0, (PALM_BEND(y1) - PALM_BEND(y0)) / (y1 - y0), 0, 0, 0)).translate((PALM_BEND(y0) + PALM_BEND(y1)) / 2, (y0 + y1) / 2, 0);
  }),
)!;
/** Folha do coqueiro: nervura em arco que sobe e cai, com folíolos pontudos pendurados dos dois lados. */
const FROND_GEO = (() => {
  const pos: number[] = [];
  const spine = (t: number): [number, number] => [3.3 * t * (1 - 0.18 * t), 0.75 * t - 2.1 * t * t]; // (para fora, altura)
  const N = 11;
  for (let i = 0; i < N; i++) {
    const [z0, y0] = spine(i / N);
    const [z1, y1] = spine((i + 1) / N);
    const len = 0.95 * Math.sin(Math.PI * (0.16 + 0.8 * (i / N)));
    const [zt, yt] = [z1 + len * 0.45, y1 - len * 0.5];
    for (const s of [1, -1]) {
      const tri = [[0, y0, z0], [s * len * 0.8, yt, zt], [0, y1, z1]];
      pos.push(...(s > 0 ? tri : tri.reverse()).flat());
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  geo.computeVertexNormals();
  return mergeVertices(geo);
})();

/** Coqueiro: tronco curvo em gomos, folhas em arco e cocos. */
function coqueiro(x: number, z: number, r: number): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const trunk = new THREE.Mesh(TRUNK_GEO, TRUNK_MAT);
  trunk.castShadow = true;
  g.add(trunk);
  const top = new THREE.Vector3(PALM_BEND(7), 6.95, 0);
  for (let i = 0; i < 11; i++) {
    const f = new THREE.Mesh(FROND_GEO, FROND_MAT);
    f.position.copy(top);
    // Uma sim, uma não: as de cima mais em pé, as de baixo mais caídas.
    f.rotation.set(i % 2 ? -0.42 : 0.12, (i / 11) * Math.PI * 2, 0, 'YXZ');
    f.scale.setScalar(0.92 + ((i * 37) % 5) * 0.05);
    f.castShadow = true;
    g.add(f);
  }
  for (let i = 0; i < 4; i++) {
    const coco = new THREE.Mesh(new THREE.IcosahedronGeometry(0.17, 1), COCO_MAT);
    coco.position.set(top.x + Math.cos(i * 1.6) * 0.24, top.y - 0.22, Math.sin(i * 1.6) * 0.24);
    g.add(coco);
  }
  g.rotation.y = r * Math.PI * 2;
  g.scale.setScalar(0.9 + r * 0.25);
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
    l.userData.poste = true;
    g.add(l);
  }
  return g;
}

// ---------------------------------------------------------------- carros

/** Peça já posicionada, para fundir as do mesmo material numa malha só (uma draw call por material). */
export function at(geo: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.BufferGeometry {
  return geo.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
}

/** Tubo (cilindro) de `a` até `b`. */
export function tube(a: [number, number, number], b: [number, number, number], r: number, seg = 6): THREE.BufferGeometry {
  const va = new THREE.Vector3(...a);
  const d = new THREE.Vector3(...b).sub(va);
  const geo = new THREE.CylinderGeometry(r, r, d.length(), seg);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
  return geo.applyMatrix4(new THREE.Matrix4().compose(va.addScaledVector(d, 0.5), q, new THREE.Vector3(1, 1, 1)));
}

/** Caixa afunilada: base e topo com meia-largura e trecho em z próprios (cabine, colunas). */
function taper(bottom: [number, number, number, number], top: [number, number, number, number]): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const p = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const [hw, y, z0, z1] = p.getY(i) > 0 ? top : bottom;
    p.setXYZ(i, Math.sign(p.getX(i)) * hw, y, p.getZ(i) < 0 ? z0 : z1);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Tom escuro da cor (frisos de porta, retrovisor, tampa lateral). */
export const shade = (color: string, k = 0.55) => `#${new THREE.Color(color).multiplyScalar(k).getHexString()}`;

const SHIELD = 'M4 4H96V60C96 88 74 104 50 112C26 104 4 88 4 60Z';
const crestMats = new Map<TeamSide, THREE.MeshStandardMaterial>();

/** Escudo A da torcida (o mesmo do Badge da UI) num decal: um material por torcida. */
export function crestMaterial(team: TeamSide): THREE.MeshStandardMaterial {
  let m = crestMats.get(team);
  if (m) return m;
  const t = TORCIDAS[team];
  const [a, b] = t.cores;
  const draw = (g: CanvasRenderingContext2D) => {
    g.setTransform(1.28, 0, 0, 1.28, 0, 0);
    g.clearRect(0, 0, 100, 116);
    g.fillStyle = a;
    g.fill(new Path2D(SHIELD));
    g.fillStyle = b;
    g.fillRect(4, 4, 92, 24);
    g.fillStyle = a;
    g.beginPath();
    const star = [50, 9, 52, 14, 57.5, 14.3, 53.2, 17.6, 54.6, 23, 50, 20, 45.4, 23, 46.8, 17.6, 42.5, 14.3, 48, 14];
    for (let i = 0; i < star.length; i += 2) g.lineTo(star[i]!, star[i + 1]!);
    g.fill();
    g.strokeStyle = b;
    g.lineWidth = 4;
    g.stroke(new Path2D(SHIELD));
    g.fillStyle = inkOn(a);
    g.font = "400 42px Anton, 'Arial Narrow', sans-serif";
    g.textAlign = 'center';
    g.fillText(initialsOf(t), 50, 82);
  };
  const tex = canvasTexture(128, 148, draw);
  // A Anton pode não ter carregado ainda: redesenha quando chegar.
  document.fonts
    ?.load("400 42px Anton")
    .then(() => {
      const g = (tex.image as HTMLCanvasElement).getContext('2d');
      if (!g) return;
      draw(g);
      tex.needsUpdate = true;
    })
    .catch(() => {});
  m = new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.5, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -1 });
  crestMats.set(team, m);
  return m;
}

interface CarType {
  /** Altura da traseira, da linha de cintura e do bico. */
  rearH: number;
  belt: number;
  noseH: number;
  /** Estufa (vidros): base traseira, topo traseiro, topo dianteiro, base dianteira (z para um carro de 4,4 m, frente em +z). */
  glass: [number, number, number, number];
  roofH: number;
  lift: number;
  /** Caçamba aberta atrás da cabine. */
  bed?: boolean;
}

const CAR_TYPES: CarType[] = [
  // Hatch popular (o dirigível): traseira quase reta, cabine comprida.
  { rearH: 0.88, belt: 0.9, noseH: 0.66, glass: [-1.82, -1.58, 0.65, 1.18], roofH: 1.44, lift: 0 },
  // Sedã: porta-malas e capô.
  { rearH: 0.84, belt: 0.92, noseH: 0.66, glass: [-1.15, -0.7, 0.35, 1.0], roofH: 1.4, lift: 0 },
  // SUV: mais alto, cabine comprida.
  { rearH: 0.98, belt: 1.04, noseH: 0.8, glass: [-1.95, -1.86, 0.5, 1.1], roofH: 1.62, lift: 0.08 },
  // Picape: cabine curta e caçamba aberta.
  { rearH: 0.92, belt: 0.96, noseH: 0.76, glass: [-0.5, -0.38, 0.55, 1.15], roofH: 1.5, lift: 0.06, bed: true },
];

interface CarGeos {
  paint: THREE.BufferGeometry;
  glass: THREE.BufferGeometry;
  shade: THREE.BufferGeometry;
  trim: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  tail: THREE.BufferGeometry;
  tire: THREE.BufferGeometry;
  hub: THREE.BufferGeometry;
  bolt: THREE.BufferGeometry;
  stripe: THREE.BufferGeometry;
  /** Centro do escudo na porta da frente (y, z). */
  crest: [number, number];
}

const carGeoCache = new Map<string, CarGeos>();

/** Extrusão de um perfil lateral (x do perfil = comprimento, frente em +x) com o comprimento em Z do mundo. */
function extrudeProfile(shape: THREE.Shape, width: number, bevel: number): THREE.BufferGeometry {
  const depth = Math.max(0.01, width - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel * 0.5, bevelSegments: 2, curveSegments: 4 });
  geo.translate(0, 0, -depth / 2);
  geo.rotateY(-Math.PI / 2);
  // O mergeStatic só funde geometria indexada.
  return mergeVertices(geo);
}

/** Geometria do carro por tipo e tamanho, já fundida por material (compartilhada por todos os carros iguais). */
function carGeometries(type: number, hw: number, hd: number): CarGeos {
  const key = `${type}|${hw}|${hd}`;
  const cached = carGeoCache.get(key);
  if (cached) return cached;
  const t = CAR_TYPES[type] ?? CAR_TYPES[0]!;
  const L = t.lift;
  const k = hd / 2.2;
  const h = hd;
  const r = 0.42;
  const wz = hd - 0.87;
  const y0 = 0.34 + L;
  const belt = t.belt + L;
  const roof = t.roofH + L;
  // Lataria de baixo: traseira, cintura, capô caindo até o bico; embaixo, as duas caixas de roda.
  const s = new THREE.Shape();
  s.moveTo(-h, y0);
  s.lineTo(-h, t.rearH + L - 0.08);
  s.quadraticCurveTo(-h, belt - 0.02, -h + 0.24, belt - 0.02);
  s.lineTo(h - 1.0, belt);
  s.lineTo(h - 0.16, t.noseH + L + 0.16);
  s.quadraticCurveTo(h, t.noseH + L + 0.14, h, t.noseH + L);
  s.lineTo(h, y0);
  s.lineTo(wz + r, y0);
  s.absarc(wz, y0, r, 0, Math.PI, false);
  s.lineTo(-wz + r, y0);
  s.absarc(-wz, y0, r, 0, Math.PI, false);
  s.lineTo(-h, y0);
  const [rb, rt, ft, fb] = t.glass.map((z) => z * k) as [number, number, number, number];
  const topHw = hw * 0.84;
  // Coluna do meio (entre as portas) e o friso da porta da frente.
  const zb = (rt + ft) / 2 + 0.04;
  const zf = fb - 0.13;
  const paint = [
    extrudeProfile(s, hw * 2, 0.13),
    // Teto na cor, por cima dos vidros.
    taper([topHw + 0.02, roof - 0.04, rt - 0.04, ft + 0.04], [topHw - 0.03, roof + 0.03, rt + 0.02, ft - 0.04]),
    taper([hw - 0.06, belt - 0.04, zb - 0.06, zb + 0.06], [topHw + 0.01, roof - 0.04, zb - 0.06, zb + 0.06]),
  ];
  for (const sx of [-1, 1]) {
    // Colunas da frente e de trás nas quinas dos vidros, e o arco de para-lama em cada roda.
    paint.push(tube([sx * (hw - 0.08), belt - 0.05, fb], [sx * (topHw - 0.01), roof - 0.02, ft], 0.045, 5));
    paint.push(tube([sx * (hw - 0.08), belt - 0.05, rb], [sx * (topHw - 0.01), roof - 0.02, rt], 0.06, 5));
    for (const c of [-wz, wz]) paint.push(at(new THREE.TorusGeometry(r, 0.045, 4, 10, Math.PI), sx * (hw - 0.01), y0, c, 0, Math.PI / 2));
  }
  const glass = taper([hw - 0.07, belt - 0.04, rb, fb], [topHw, roof - 0.04, rt, ft]);
  // Onde o friso da porta começa: acima da caixa de roda, se cair nela.
  const archTop = (z: number) => Math.max(y0, ...[-wz, wz].map((c) => (Math.abs(z - c) < r ? y0 + Math.sqrt(r * r - (z - c) ** 2) + 0.02 : y0)));
  const shadeParts: THREE.BufferGeometry[] = [];
  for (const zl of [zb, zf]) {
    const yb = archTop(zl);
    shadeParts.push(at(new THREE.BoxGeometry(hw * 2 + 0.012, belt - 0.02 - yb, 0.025), 0, (yb + belt - 0.02) / 2, zl));
    shadeParts.push(at(new THREE.BoxGeometry(hw * 2 + 0.03, 0.035, 0.18), 0, belt - 0.13, zl - 0.2)); // maçaneta
  }
  for (const sx of [-1, 1]) shadeParts.push(at(new THREE.BoxGeometry(0.08, 0.08, 0.14), sx * (hw + 0.04), belt + 0.08, fb - 0.12)); // retrovisor
  // Para-choques, pé escuro entre as rodas e grade.
  const trim = [
    at(new THREE.BoxGeometry(hw * 2 + 0.012, 0.1, 2 * (wz - r) - 0.04), 0, y0 + 0.05, 0),
    at(new THREE.BoxGeometry(0.85, 0.17, 0.08), 0, t.noseH + L - 0.06, h + 0.01),
  ];
  // Fundo escuro das caixas de roda (sem ele dá para ver o outro lado do carro) e limpador.
  for (const c of [-wz, wz]) trim.push(at(new THREE.BoxGeometry(hw * 2 - 0.5, r + 0.1, r * 2), 0, y0 + r / 2 - 0.05, c));
  if (t.bed) trim.push(at(new THREE.BoxGeometry(hw * 2 - 0.3, 0.02, h + rb - 0.3), 0, belt + 0.005, (-h + rb) / 2));
  const head: THREE.BufferGeometry[] = [];
  const tail: THREE.BufferGeometry[] = [];
  for (const sz of [-1, 1]) trim.push(at(new THREE.BoxGeometry(hw * 2 + 0.04, 0.14, 0.3), 0, y0 + 0.09, sz * (h - 0.06)));
  for (const sx of [-1, 1]) {
    head.push(at(new THREE.BoxGeometry(0.32, 0.13, 0.12), sx * (hw - 0.3), t.noseH + L - 0.06, h + 0.03));
    trim.push(at(new THREE.BoxGeometry(0.4, 0.21, 0.1), sx * (hw - 0.3), t.noseH + L - 0.06, h + 0.02));
    tail.push(at(new THREE.BoxGeometry(0.3, 0.18, 0.06), sx * (hw - 0.35), t.rearH + L - 0.16, -h - 0.07));
  }
  // Rodas: pneu, calota cinza e 5 parafusos.
  const tire: THREE.BufferGeometry[] = [];
  const hub: THREE.BufferGeometry[] = [];
  const bolt: THREE.BufferGeometry[] = [];
  const wy = 0.32 + L * 0.5;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const x = sx * (hw - 0.14);
      const z = sz * wz;
      tire.push(at(new THREE.CylinderGeometry(0.33, 0.33, 0.24, 16, 1, false), x, wy, z, 0, 0, Math.PI / 2));
      // Cubo e parafusos: lados baixos (centenas de carros parados; de perto ninguém conta faces).
      hub.push(at(new THREE.CylinderGeometry(0.2, 0.2, 0.26, 8), x, wy, z, 0, 0, Math.PI / 2));
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        bolt.push(at(new THREE.CylinderGeometry(0.03, 0.03, 0.28, 4, 1, true), x, wy + Math.cos(a) * 0.12, z + Math.sin(a) * 0.12, 0, 0, Math.PI / 2));
      }
    }
  }
  // Faixa lateral da torcida, interrompida nas caixas de roda.
  const sy = 0.63 + L;
  const stripe = [
    [-h + 0.06, -wz - 0.33],
    [-wz + 0.33, wz - 0.33],
    [wz + 0.33, h - 0.1],
  ].map(([z0, z1]) => at(new THREE.BoxGeometry(hw * 2 + 0.02, 0.06, z1! - z0!), 0, sy, (z0! + z1!) / 2));
  const out: CarGeos = {
    paint: mergeGeometries(paint)!,
    glass,
    shade: mergeGeometries(shadeParts)!,
    trim: mergeGeometries(trim)!,
    head: mergeGeometries(head)!,
    tail: mergeGeometries(tail)!,
    tire: mergeGeometries(tire)!,
    hub: mergeGeometries(hub)!,
    bolt: mergeGeometries(bolt)!,
    stripe: mergeGeometries(stripe)!,
    crest: [0.67 + L, (zb + zf) / 2 - 0.05],
  };
  carGeoCache.set(key, out);
  return out;
}

const HEADLIGHT_MAT = new THREE.MeshBasicMaterial({ color: 0xfff1c4 });
export const TAILLIGHT_MAT = new THREE.MeshBasicMaterial({ color: 0xe30613 });
const PLACA_CAR = new THREE.BoxGeometry(0.42, 0.14, 0.02);
const PLACA_MAT = new THREE.MeshBasicMaterial({ color: 0xdfe4ea });
const CREST_CAR = new THREE.PlaneGeometry(0.28, 0.325);

/**
 * Carro (frente em +z; `frontNorth` vira). Com `team`, é da torcida: faixa na cor secundária e o escudo nas
 * duas portas da frente. Peças fundidas por material e geometria em cache: barato para muitos carros.
 */
/** `rodas: false`: só a carroceria (o carro dirigível tem as rodas à parte, que giram e viram). */
export function car(hw: number, hd: number, color: string, frontNorth: boolean, type: number, team?: TeamSide, rodas = true): THREE.Group {
  const g = new THREE.Group();
  const geos = carGeometries(type, hw, hd);
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, cast = true) => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.castShadow = cast;
    g.add(mesh);
    return mesh;
  };
  // Lataria no mesmo traço de HQ do resto: com o reflexo do céu todo carro ficava desbotado.
  add(geos.paint, std(color, 0.5, 0.05)).receiveShadow = true;
  add(geos.glass, pbr(std(0x141b26, 0.08, 0.7), 'glass'));
  add(geos.shade, std(shade(color), 0.5, 0.3), false);
  add(geos.trim, std(0x24262c, 0.7, 0.2));
  add(geos.head, HEADLIGHT_MAT, false);
  add(geos.tail, TAILLIGHT_MAT, false);
  // Placas: branca na frente e atrás.
  for (const s of [-1, 1]) {
    const placa = add(PLACA_CAR, PLACA_MAT, false);
    placa.position.set(0, 0.47, s * (hd + 0.13));
  }
  if (rodas) {
    add(geos.tire, std(0x17191e, 0.9));
    add(geos.hub, std(0xc3c8d0, 0.5, 0.2), false);
    add(geos.bolt, std(0x5d6670, 0.5, 0.6), false);
  }
  if (team !== undefined) {
    add(geos.stripe, std(TORCIDAS[team].cores[1], 0.4, 0.2), false);
    const [cy, cz] = geos.crest;
    for (const sx of [-1, 1]) {
      const c = add(CREST_CAR, crestMaterial(team), false);
      c.position.set(sx * (hw + 0.012), cy, cz);
      c.rotation.y = (sx * Math.PI) / 2;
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
  crest.position.set(cx - side * 3, groundTop, cz);
  g.add(crest);
  return g;
}

const TUBE_MAT = new THREE.MeshBasicMaterial({ color: 0xfff6e0 });

/**
 * Sede duplex (a colisão vem do mapa: paredes, laje, escadas, móveis): aqui fica o que é só de ver. Escudo pintado
 * debaixo do vão, bandeirão, portão de enrolar, letreiro, treliças do telhado vazado, vagas,
 * a cancela e o portão de membros (aberto para a própria torcida, fechado para as rivais).
 */
/** Busto do Gei no pedestal da Cearalove (busto.glb, do Tripo via scripts/build-tripo.mjs). Sem o arquivo, fica só o pedestal. */
function addArvores(scene: THREE.Scene, map: GameMap): void {
  const trees = (map.decor ?? []).filter((d) => d.kind === 'arvore');
  if (!trees.length) return;
  const loader = new GLTFLoader();
  for (const kind of [0, 1])
    loader
      .loadAsync(`${import.meta.env.BASE_URL}models/arvore-${kind + 1}.glb`)
      .then(({ scene: model }) => {
        model.updateMatrixWorld(true);
        // Tamanho, giro e tipo saem do lugar: todo mundo vê a mesma cidade.
        const rnd = (d: Decor, k: number) => Math.abs(Math.sin(d.x * 12.9898 + d.z * 78.233 + k * 37.7) * 43758.5453) % 1;
        const chunks = new Map<string, Decor[]>();
        for (const d of trees) {
          if ((rnd(d, 0) < 0.5 ? 0 : 1) !== kind) continue;
          const key = `${Math.floor(d.x / CHUNK)},${Math.floor(d.z / CHUNK)}`;
          chunks.set(key, [...(chunks.get(key) ?? []), d]);
        }
        model.traverse((o) => {
          if (!(o instanceof THREE.Mesh)) return;
          (o.material as THREE.Material).userData.wind = true;
          const geo = (o.geometry as THREE.BufferGeometry).applyMatrix4(o.matrixWorld); // 1 m de altura, base em y = 0
          const group = new THREE.Group();
          for (const list of chunks.values()) {
            const inst = new THREE.InstancedMesh(geo, o.material as THREE.Material, list.length);
            list.forEach((d, i) => {
              const h = d.h * (0.95 + rnd(d, 1) * 0.35);
              const w = d.w * (1.15 + rnd(d, 2) * 0.3);
              inst.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(d.x, 0.1, d.z), new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, rnd(d, 3) * Math.PI * 2), new THREE.Vector3(w, h, w)));
            });
            inst.castShadow = inst.receiveShadow = true;
            group.add(inst);
          }
          toonifyScene(group);
          scene.add(...group.children);
        });
      })
      .catch((e: unknown) => console.warn('[torcidas] árvore indisponível', e));
}

/** Busto do diretor na entrada da sede (modelo carregado depois; o pedestal já está no cenário). */
function addBusto(scene: THREE.Scene, map: GameMap): void {
  const sd = map.sedes[0];
  const lot = sd?.duplex;
  if (!sd || !lot) return;
  new GLTFLoader()
    .setMeshoptDecoder(MeshoptDecoder)
    .loadAsync(`${import.meta.env.BASE_URL}models/busto.glb`)
    .then(({ scene: b }) => {
      const { busto } = duplexLayout(lot.hw * 2, lot.hd * 2);
      const p = duplexPoint(lot, sd.side, busto.d, busto.e);
      b.scale.setScalar(BUSTO.altura); // o modelo tem 1 m de altura, com a base em y = 0
      b.position.set(p.x, BUSTO.base, p.z);
      b.rotation.y = -sd.side * (Math.PI / 2); // de frente para o portão
      toonifyScene(b);
      b.traverse((o) => (o.castShadow = true));
      scene.add(b);
    })
    .catch((e: unknown) => console.warn('[torcidas] busto.glb indisponível', e));
}

/** Móveis da sede que vêm do Tripo: o modelo cabe inteiro na caixa de colisão, com o lado comprido junto. */
const MOVEIS_TRIPO = ['estante', 'luneta', 'churrasqueira', 'toto'] as const;
function addMoveisTripo(scene: THREE.Scene, map: GameMap): void {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  for (const kind of MOVEIS_TRIPO) {
    const list = map.boxes.filter((b) => b.movel === kind);
    if (!list.length) continue;
    loader
      .loadAsync(`${import.meta.env.BASE_URL}models/${kind}.glb`)
      .then(({ scene: model }) => {
        model.updateMatrixWorld(true);
        const bb = new THREE.Box3().setFromObject(model);
        const size = bb.getSize(new THREE.Vector3());
        const mid = bb.getCenter(new THREE.Vector3());
        const group = new THREE.Group();
        model.traverse((o) => {
          if (!(o instanceof THREE.Mesh)) return;
          const inst = new THREE.InstancedMesh(o.geometry as THREE.BufferGeometry, o.material as THREE.Material, list.length);
          list.forEach((b, i) => {
            const y0 = b.y0 ?? 0;
            const giro = size.x > size.z !== b.hw > b.hd;
            const [bw, bd] = giro ? [b.hd * 2, b.hw * 2] : [b.hw * 2, b.hd * 2];
            const k = Math.min(bw / size.x, (b.h - y0) / size.y, bd / size.z);
            // Estante estica até encher a vaga; o resto mantém a proporção.
            const sc = kind === 'estante' ? new THREE.Vector3(bw / size.x, (b.h - y0) / size.y, bd / size.z) : new THREE.Vector3(k, k, k);
            const m = new THREE.Matrix4()
              .makeTranslation(b.x, y0, b.z)
              .multiply(new THREE.Matrix4().makeRotationY(giro ? Math.PI / 2 : 0))
              .multiply(new THREE.Matrix4().makeScale(sc.x, sc.y, sc.z))
              .multiply(new THREE.Matrix4().makeTranslation(-mid.x, -bb.min.y, -mid.z))
              .multiply(o.matrixWorld);
            inst.setMatrixAt(i, m);
          });
          inst.castShadow = inst.receiveShadow = true;
          group.add(inst);
        });
        toonifyScene(group);
        scene.add(...group.children);
      })
      .catch((e: unknown) => console.warn(`[torcidas] ${kind}.glb indisponível`, e));
  }
}

/** Pedalinho (`jangada`) ou cruz da ilhota (`muro`) dentro de uma lagoa (o mar é a água que encosta no limite norte). */
const naLagoa = (map: GameMap, b: Box) =>
  (b.kind === 'jangada' || b.kind === 'muro') && (map.water ?? []).some((w) => w.z - w.hd < map.halfD - 0.1 && Math.abs(b.x - w.x) < w.hw && Math.abs(b.z - w.z) < w.hd);
function addLagoa(scene: THREE.Scene, map: GameMap): void {
  const pecas = map.boxes.filter((b) => naLagoa(map, b));
  const haste = pecas.filter((b) => b.kind === 'muro').sort((a, b) => b.h - a.h)[0];
  const ilhota = haste && map.boxes.find((b) => b.kind === 'laje' && b.x === haste.x && b.z === haste.z);
  // O pedalinho é um pouco maior que a caixa de colisão, para caber gente sentada, e o casco fica dentro da água.
  const barcos = pecas.filter((b) => b.kind === 'jangada').map((b, i) => ({ x: b.x, y: -0.22, z: b.z, rot: i * 1.9 + 0.5 }));
  addModelo(scene, 'pedalinho', barcos, (size) => 2.9 / Math.max(size.x, size.z));
  if (haste) addModelo(scene, 'cruzeiro', [{ x: haste.x, y: ilhota?.h ?? 0, z: haste.z, rot: 0 }], (size) => (haste.h - (ilhota?.h ?? 0)) / size.y);
}
/** Modelo do Tripo em vários lugares, numa draw call: base em `y`, centrado em (x, z), na escala de `fit`. */
const espigoes = (map: GameMap) => (map.decor ?? []).filter((d) => d.kind === 'espigao');

/** `tam`: estica o modelo até essas medidas (x, y, z) em vez da escala única de `fit`. `clarear`: multiplica a cor (textura escura demais). */
function addModelo(scene: THREE.Scene, nome: string, lugares: { x: number; y: number; z: number; rot: number; tam?: THREE.Vector3 }[], fit: (size: THREE.Vector3) => number, clarear = 1): void {
  if (!lugares.length) return;
  new GLTFLoader()
    .setMeshoptDecoder(MeshoptDecoder)
    .loadAsync(`${import.meta.env.BASE_URL}models/${nome}.glb`)
    .then(({ scene: model }) => {
      model.updateMatrixWorld(true);
      const bb = new THREE.Box3().setFromObject(model);
      const mid = bb.getCenter(new THREE.Vector3());
      const size = bb.getSize(new THREE.Vector3());
      const k = fit(size);
      const group = new THREE.Group();
      model.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        const inst = new THREE.InstancedMesh(o.geometry as THREE.BufferGeometry, o.material as THREE.Material, lugares.length);
        lugares.forEach((l, i) =>
          inst.setMatrixAt(
            i,
            new THREE.Matrix4()
              .makeTranslation(l.x, l.y, l.z)
              .multiply(new THREE.Matrix4().makeRotationY(l.rot))
              .multiply(l.tam ? new THREE.Matrix4().makeScale(l.tam.x / size.x, l.tam.y / size.y, l.tam.z / size.z) : new THREE.Matrix4().makeScale(k, k, k))
              .multiply(new THREE.Matrix4().makeTranslation(-mid.x, -bb.min.y, -mid.z))
              .multiply(o.matrixWorld),
          ),
        );
        inst.castShadow = inst.receiveShadow = true;
        group.add(inst);
      });
      toonifyScene(group);
      if (clarear !== 1) group.traverse((o) => o instanceof THREE.Mesh && (o.material as THREE.MeshStandardMaterial).color?.multiplyScalar(clarear));
      scene.add(...group.children);
    })
    .catch((e: unknown) => console.warn(`[torcidas] ${nome}.glb indisponível`, e));
}

/** Base do morro: só pintura no chão (contorno na cor da torcida e escudo) e a bandeira no fundo. */
function baseDecor(sd: SedeDef): THREE.Group {
  const g = new THREE.Group();
  const [c0, c1] = TORCIDAS[sd.team].cores;
  const dark = c0 === '#111111' ? '#141518' : c0;
  const { x, z, hw, hd } = sd.area;
  const linha = std(new THREE.Color(dark === c0 ? c0 : c1).getHex(), 0.8, 0);
  flatInstances(g, [-1, 1].flatMap((s): [number, number, number, number][] => [[x, z + s * hd, hw * 2, 0.4], [x + s * hw, z, 0.4, hd * 2 + 0.4]]), linha, groundTop);
  const crest = new THREE.Mesh(new THREE.PlaneGeometry(5, 5.8), crestMaterial(sd.team));
  crest.position.set(x - sd.side * 4, groundTop, z);
  crest.rotation.set(-Math.PI / 2, 0, sd.side * (Math.PI / 2));
  const mastro = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 11, 8), std(0xc7ccd2, 0.4, 0.7));
  mastro.position.set(x + sd.side * (hw - 0.6), 5.5, z + hd);
  const flag = textPlane(6, 3.4, [256, 146], (c, W, H) => stripes(c, W, H, dark, c1, 6));
  (flag.material as THREE.MeshBasicMaterial).side = THREE.DoubleSide;
  flag.position.set(x + sd.side * (hw - 0.6), 9.1, z + hd + 3.1);
  flag.rotation.y = -sd.side * (Math.PI / 2);
  g.add(crest, mastro, flag);
  return g;
}

function duplexDecor(sd: SedeDef, team: TeamSide, mine: boolean): THREE.Group {
  const g = new THREE.Group();
  const t = TORCIDAS[team];
  const lot = sd.duplex;
  if (!t || !lot) return g;
  const side = sd.side;
  const L = duplexLayout(lot.hw * 2, lot.hd * 2);
  const { floor: F, top } = DUPLEX;
  const { galpao: G, vao, gate, ec } = L;
  const [c0, c1] = t.cores;
  const dark = c0 === '#111111' ? '#141518' : c0;
  const P = (d: number, e: number) => duplexPoint(lot, side, d, e);
  /** Giro de um plano vertical virado para -d (para o portão de membros). */
  const toGate = -side * (Math.PI / 2);
  const at = (o: THREE.Object3D, d: number, y: number, e: number, rotY = 0) => {
    const p = P(d, e);
    o.position.set(p.x, y, p.z);
    o.rotation.y = rotY;
    g.add(o);
    return o;
  };
  const box = (w: number, h: number, dd: number, mat: THREE.Material, d: number, y: number, e: number) => at(new THREE.Mesh(new THREE.BoxGeometry(w, h, dd), mat), d, y, e, Math.PI / 2);
  const centered = (c: CanvasRenderingContext2D, px: number, color: string) => {
    c.fillStyle = color;
    c.font = FONT(px);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
  };

  // Escudo da torcida pintado no chão, debaixo do vão (o topo virado para o fundo).
  const cw = Math.min(vao.d1 - vao.d0, vao.e1 - vao.e0) * 0.75;
  const crest = new THREE.Mesh(new THREE.PlaneGeometry(cw, cw * 1.16), crestMaterial(team));
  const cp = P((vao.d0 + vao.d1) / 2, ec);
  crest.rotation.set(-Math.PI / 2, 0, side * (Math.PI / 2));
  crest.position.set(cp.x, groundTop, cp.z);
  g.add(crest);
  // Bandeirão: mastro no meio do escudo e a bandeira listrada lá em cima, à vista dos dois andares.
  at(new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, F + 4, 8), std(0xc7ccd2, 0.4, 0.7)), (vao.d0 + vao.d1) / 2, (F + 4) / 2, ec);
  const flag = textPlane(6, 3.4, [256, 146], (c, W, Hh) => stripes(c, W, Hh, dark, c1, 6));
  (flag.material as THREE.MeshBasicMaterial).side = THREE.DoubleSide;
  at(flag, (vao.d0 + vao.d1) / 2 + 3, F + 2.2, ec, toGate);

  // Portão do galpão (de enrolar, aberto): o rolo em cima da abertura, por fora.
  const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, gate.e1 - gate.e0 + 0.4, 12), std(0x7a808b, 0.5, 0.6));
  roll.rotation.x = Math.PI / 2;
  at(roll, G.d0 - 0.5, F - 0.75, ec);

  // Fachada: letreiro no alto.
  const sign = textPlane(18, 1.6, [1024, 92], (c, W, Hh) => {
    c.fillStyle = dark;
    c.fillRect(0, 0, W, Hh);
    c.fillStyle = c1;
    c.fillRect(0, Hh - 8, W, 8);
    centered(c, 70, '#ffffff');
    c.fillText(`SEDE · ${t.nome.toUpperCase()}`, W / 2, Hh / 2, W - 30);
  });
  at(sign, G.d0 - 0.05, top - 1.1, ec, toGate);
  // Cearalove, como a sede de verdade: parede preta com cobogó, o mascote de um lado e "SEDE SOCIAL" do outro.
  if (team === 0) {
    for (const [lado, arte] of [[side, 'mascote'], [-side, 'texto']] as const) at(textPlane(10.8, top, telaMural, (c, W, Hh) => muralSede(c, W, Hh, arte)), G.d0 - 0.06, top / 2, ec + lado * 14.5, toGate);
    at(textPlane(11, DUPLEX.muro, [1024, 224], muroSede), -0.06, DUPLEX.muro / 2, ec + side * 11.5, toGate);
  }
  // Silhueta: friso claro em cada laje e a bandeira da torcida no alto do mirante, vista de longe.
  const friso = std(c1, 0.8, 0);
  for (const y of [F, top]) for (const e of [G.e0 - 0.06, G.e1 + 0.06]) at(new THREE.Mesh(new THREE.BoxGeometry(G.d1 - G.d0, 0.36, 0.12), friso), (G.d0 + G.d1) / 2, y - 0.14, e);
  const mi = L.mirante;
  const my = top + DUPLEX.mirante;
  at(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 6, 8), std(0xc7ccd2, 0.4, 0.7)), mi.d1 - 0.5, my + 3, mi.e0 + 0.5);
  const alta = textPlane(4, 2.4, [256, 154], (c, W, Hh) => stripes(c, W, Hh, dark, c1, 6));
  (alta.material as THREE.MeshBasicMaterial).side = THREE.DoubleSide;
  at(alta, mi.d1 - 2.5, my + 4.7, mi.e0 + 0.5);

  // Faixa pendurada na parede do fundo, de frente para quem entra.
  const fundo = textPlane(14, 2.2, [1024, 160], (c, W, Hh) => {
    c.fillStyle = dark;
    c.fillRect(0, 0, W, Hh);
    c.fillStyle = c1;
    c.fillRect(0, 10, W, 8);
    c.fillRect(0, Hh - 18, W, 8);
    centered(c, 110, '#ffffff');
    c.fillText(`${t.nome.toUpperCase()} · DESDE SEMPRE`, W / 2, Hh / 2 + 4, W - 40);
  });
  at(fundo, G.d1 - 0.65, 2.6, ec, toGate);
  if (team === 0) {
    const placa = textPlane(1.3, 0.5, [416, 160], (c, W, Hh) => {
      c.fillStyle = '#b08d3c';
      c.fillRect(0, 0, W, Hh);
      centered(c, 84, '#17120a');
      c.fillText('GEI', W / 2, 58, W - 30);
      centered(c, 40, '#17120a');
      c.fillText('DIRETORIA', W / 2, 122, W - 30);
    });
    at(placa, L.busto.d - 0.67, BUSTO.base * 0.55, L.busto.e, toGate);
  }

  for (let d = G.d0 + 5; d < G.d1 - 2; d += 8) for (const e of [G.e0 + 7, G.e1 - 7]) for (const y of [F, top]) box(0.14, 0.08, 1.6, TUBE_MAT, d, y - 0.35, e);
  const warm = new THREE.PointLight(0xffe4b8, 60, 34, 1.4);
  const wp = P((G.d0 + G.d1) / 2, ec);
  warm.position.set(wp.x, F - 0.8, wp.z);
  g.add(warm);
  const glow = new THREE.PointLight(new THREE.Color(c1), 30, 26, 1.4);
  glow.position.set(wp.x, top - 1, wp.z);
  g.add(glow);

  // "SÓ MEMBROS" no corredor do estacionamento.
  const membros = textPlane(10, 2, [512, 102], (c, W, Hh) => {
    centered(c, 70, '#f2c94c');
    c.fillText('SÓ MEMBROS', W / 2, Hh / 2 + 4);
  }, true);
  membros.rotation.set(-Math.PI / 2, 0, -side * (Math.PI / 2)); // lido por quem chega da rua
  const mp = P(Math.min(14, L.patio.d0 - 6), ec);
  membros.position.set(mp.x, groundTop, mp.z);
  g.add(membros);

  // Portão de membros (grade listrada de correr) e a cancela da guarita: abertos para a própria torcida.
  const listra = textPlane(10, 2.4, [256, 64], (c, W, Hh) => {
    for (let i = 0; i < 14; i++) {
      c.fillStyle = i % 2 ? '#141821' : '#f2c94c';
      c.fillRect((i * W) / 14, 0, W / 14 + 1, Hh);
    }
  });
  (listra.material as THREE.MeshBasicMaterial).side = THREE.DoubleSide;
  // Aberto: correu para trás do muro (ao lado da abertura, por dentro).
  const eixo = new THREE.Group();
  listra.position.y = 1.2;
  eixo.add(listra);
  at(eixo, 0.9, 0.05, mine ? gate.e1 + 5.2 : ec, toGate);
  const post = std(0xe9e4d8, 0.6, 0);
  box(0.4, 1.1, 0.4, post, 4.5, 0.55, gate.e0 + 0.4);
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, gate.e1 - gate.e0 - 0.8), std(0xe30613, 0.5, 0));
  const armPivot = new THREE.Group();
  const pp = P(4.5, gate.e0 + 0.4);
  armPivot.position.set(pp.x, 1.05, pp.z);
  arm.position.z = -(gate.e1 - gate.e0 - 0.8) / 2; // do poste para o sul (e crescente = -z)
  armPivot.add(arm);
  armPivot.rotation.x = mine ? 1.35 : 0; // cancela erguida para quem é da casa
  g.add(armPivot);
  // Leitor e janela da guarita.
  box(2.6, 1, 0.06, new THREE.MeshStandardMaterial({ color: 0x9fc0dc, roughness: 0.1, metalness: 0.3, transparent: true, opacity: 0.35 }), 5.03, 1.8, ec - 8.25);
  return g;
}

/** Móveis da sede (a colisão vem do mapa). Desenhados com o comprimento ao longo de Z; peça comprida em X gira. */
function movel(box: Pick<Box, 'hw' | 'hd' | 'h' | 'movel' | 'team' | 'color'>): THREE.Group {
  if (box.hw > box.hd && box.movel !== 'mesa' && box.movel !== 'engradados') {
    const g = movel({ ...box, hw: box.hd, hd: box.hw });
    g.rotation.y = Math.PI / 2;
    const outer = new THREE.Group();
    outer.add(g);
    return outer;
  }
  const b = box;
  const g = new THREE.Group();
  const [c0, c1] = TORCIDAS[b.team ?? 0]?.cores ?? ['#777777', '#cccccc'];
  const wood = std(0x6b4f33, 0.7, 0);
  const piece = (w: number, h: number, d: number, mat: THREE.Material, x = 0, y = h / 2, z = 0) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    g.add(m);
    return m;
  };
  if (b.movel === 'balcao') {
    // Balcão do bar: chapa da torcida, tampo de madeira e garrafas.
    const front = new THREE.Mesh(wallBox(b.hw * 2, b.h, b.hd * 2, 3), corrugatedMat(b.team ?? 0));
    front.position.y = b.h / 2;
    g.add(front);
    piece(b.hw * 2 + 0.15, 0.06, b.hd * 2 + 0.15, wood, 0, b.h + 0.03);
    for (let z = -b.hd + 0.4; z < b.hd - 0.2; z += 0.9) piece(0.08, 0.28, 0.08, std(0x2f6b3b, 0.2, 0.3), 0, b.h + 0.2, z);
  } else if (b.movel === 'sinuca') {
    piece(b.hw * 2, 0.16, b.hd * 2, wood, 0, b.h - 0.08);
    piece(b.hw * 2 - 0.3, 0.02, b.hd * 2 - 0.3, std(0x2e7d4f, 0.9, 0), 0, b.h + 0.01);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) piece(0.14, b.h - 0.16, 0.14, wood, sx * (b.hw - 0.2), (b.h - 0.16) / 2, sz * (b.hd - 0.2));
  } else if (b.movel === 'bateria') {
    // Surdos, caixas e repiques espalhados na área.
    const shell = std(c1, 0.5, 0.3);
    const skin = std(0xeeeae0, 0.8, 0);
    let i = 0;
    for (let x = -b.hw + 0.6; x <= b.hw - 0.5; x += 1.3)
      for (let z = -b.hd + 0.6; z <= b.hd - 0.5; z += 1.5, i++) {
        const r = i % 3 === 0 ? 0.45 : 0.3;
        const h = i % 3 === 0 ? 0.75 : 0.4;
        const ox = x + (i % 2) * 0.3;
        const drum = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 14), shell);
        drum.position.set(ox, h / 2, z);
        const top = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.96, r * 0.96, 0.02, 14), skin);
        top.position.set(ox, h + 0.01, z);
        g.add(drum, top);
      }
  } else if (b.movel === 'prateleira') {
    // Estante de bandeiras enroladas, nas cores da torcida.
    const frame = std(0x7a5a3a, 0.8, 0);
    for (const y of [0.05, 1.05, 2.1]) piece(b.hw * 2, 0.08, b.hd * 2, frame, 0, y);
    for (const z of [-b.hd + 0.05, b.hd - 0.05]) piece(b.hw * 2, b.h, 0.08, frame, 0, b.h / 2, z);
    const mats = [std(c0, 0.8, 0), std(c1, 0.8, 0), std(0xf2f2f2, 0.8, 0)];
    let i = 0;
    for (const y of [0.35, 1.35])
      for (let z = -b.hd + 0.5; z < b.hd - 0.3; z += 0.75, i++) {
        const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, b.hw * 1.8, 10), mats[i % 3]!);
        roll.rotation.z = Math.PI / 2;
        roll.position.set(0, y, z);
        g.add(roll);
      }
  } else if (b.movel === 'tv') {
    piece(b.hw * 2, 0.6, b.hd * 2, std(0x2b2f36, 0.6, 0.2), 0, 0.3);
    piece(b.hw * 0.6, b.h - 0.7, b.hd * 2 + 0.02, std(0x0b0d12, 0.2, 0.5), 0, 0.7 + (b.h - 0.7) / 2);
  } else if (b.movel === 'gol') {
    // Trave de ferro com rede.
    const ferro = std(0xf4f4ee, 0.5, 0.2);
    for (const z of [-b.hd, b.hd]) piece(0.1, b.h, 0.1, ferro, 0, b.h / 2, z);
    piece(0.1, 0.1, b.hd * 2 + 0.1, ferro, 0, b.h);
    const rede = new THREE.Mesh(new THREE.BoxGeometry(b.hw * 1.6, b.h - 0.05, b.hd * 2 - 0.1), fence('#e8ecef'));
    rede.position.y = b.h / 2;
    g.add(rede);
  } else if (b.movel === 'palete') {
    // Palete de madeira com sacos empilhados.
    for (const x of [-0.5, 0, 0.5]) piece(0.3, 0.14, b.hd * 2, wood, x * b.hw * 1.5);
    for (let k = 0; k < 4; k++) {
      const saco = std(k % 2 ? 0xe6d6b0 : 0xd9c393, 1, 0);
      for (const t of [-1, 1]) {
        const m = piece(k % 2 ? b.hw * 1.8 : b.hw * 0.9, 0.27, k % 2 ? b.hd * 0.9 : b.hd * 1.8, saco, k % 2 ? 0 : t * b.hw * 0.47, 0.28 + k * 0.28, k % 2 ? t * b.hd * 0.47 : 0);
        m.rotation.y = t * 0.04;
      }
    }
  } else if ((MOVEIS_TRIPO as readonly (string | undefined)[]).includes(b.movel)) {
    // Modelo do Tripo: entra depois de carregar (addMoveisTripo).
  } else if (b.movel === 'pedestal') {
    // Concreto com o friso da torcida; o busto entra depois (addBusto).
    const concreto = std(0x8f8d88, 0.9, 0);
    piece(b.hw * 2, 0.16, b.hd * 2, concreto);
    piece(b.hw * 2 - 0.1, BUSTO.base - 0.16, b.hd * 2 - 0.1, concreto, 0, 0.16 + (BUSTO.base - 0.16) / 2);
    piece(b.hw * 2, 0.1, b.hd * 2, std(c0, 0.6, 0), 0, BUSTO.base - 0.05);
  } else if (b.movel === 'sofa') {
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

/** Fachadas de Fortaleza: amarelo, azul piscina, verde água, rosa, terracota (e um creme de respiro). */
export const FACHADAS = ['#f2c14e', '#3fb8d9', '#5cc8b0', '#ef8fb3', '#c9673f', '#f1e6cf'];
/**
 * Cor da fachada: o cinza/bege genérico do mapa vira uma cor da paleta (escolhida pela posição, estável);
 * cor com intenção (saturada ou bem escura, como a da balada) fica como veio.
 */
export function fachada(b: { x?: number; z?: number; color: string }): string {
  const hsl = { h: 0, s: 0, l: 0 };
  new THREE.Color(b.color).getHSL(hsl);
  if (hsl.s >= 0.3 || hsl.l < 0.25) return b.color;
  const k = Math.abs(Math.round((b.x ?? 0) * 7.3 + (b.z ?? 0) * 3.1));
  return FACHADAS[k % FACHADAS.length]!;
}

const MARQUISE = ['#e63946', '#ffb703', '#2a9d8f', '#219ebc', '#f1faee', '#fb8500'];
/** Giros (rad) que viram os modelos do Tripo para +z. */
const REFLETOR_GIRO = -Math.PI / 2;
const BANCO_GIRO = -Math.PI / 2;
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
function predio(box: { x?: number; z?: number; hw: number; hd: number; h: number; color: string }, rnd: () => number): THREE.Group {
  const b = { ...box, color: fachada(box) };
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
  predioKit(g, w, d, shopH, floors, upper, rnd, (c) => std(c, 0.6, 0));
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

/** Vidro das torres da orla: 4 andares × 16 m, caixilho fino, azul-esverdeado com reflexo; algumas janelas acesas à noite. */
function vidroMat(): THREE.MeshStandardMaterial {
  return wallMat('torre-vidro', 512, 384, (g, glow, rnd) => {
    g.fillStyle = '#dfe3e6';
    g.fillRect(0, 0, 512, 384);
    for (let fl = 0; fl < 4; fl++) {
      const y = fl * 96;
      for (let c = 0; c < 8; c++) {
        const x = c * 64;
        const grad = g.createLinearGradient(x, y, x + 64, y + 96);
        grad.addColorStop(0, '#5f9fb4');
        grad.addColorStop(1, '#2c5f78');
        g.fillStyle = grad;
        g.fillRect(x + 3, y + 10, 58, 80);
        g.fillStyle = 'rgba(255,255,255,0.18)';
        g.fillRect(x + 3, y + 10, 58, 14);
        if (rnd() < 0.3) {
          glow.fillStyle = LIT[Math.floor(rnd() * LIT.length)]!;
          glow.fillRect(x + 3, y + 10, 58, 80);
        }
      }
    }
  });
}

/** Cores de fachada e tons de vidro das torres da orla (sorteados por torre: nenhuma sai igual à vizinha). */
const TORRE_FACHADA = ['#f3f1ec', '#e8dcc4', '#f1d9cf', '#dbe6ee', '#cfd2d6', '#efe3b8', '#e4efe6'];
const TORRE_VIDRO = ['#ffffff', '#cfe9ff', '#d8f2e4', '#e6ddff', '#ffe8d2', '#b9c7d6'];

/**
 * Torre da Beira-Mar: base de 2 andares, corpo de vidro e o acabamento do estilo: `a` sacada branca em volta de cada andar,
 * `b` sacadas só de frente para o mar com aletas nas quinas, `c` faixa branca em cada andar. Cor da fachada, tom do vidro,
 * topo recuado (parte das torres) e coroa (caixa d'água, pirâmide ou heliponto) mudam de uma para outra.
 */
function torre(b: { hw: number; hd: number; h: number }, estilo: string, rnd: () => number): THREE.Group {
  const g = new THREE.Group();
  const base = 6.4;
  const branco = TORRE_FACHADA[Math.floor(rnd() * TORRE_FACHADA.length)]!;
  const vidro = TORRE_VIDRO[Math.floor(rnd() * TORRE_VIDRO.length)]!;
  addPart(g, tiledBox(b.hw * 2 - 0.6, base, b.hd * 2 - 0.6, 18, 3.2), lojaMat(), 0, base / 2, 0);
  addPart(g, painted(new THREE.BoxGeometry(b.hw * 2 + 0.8, 0.3, b.hd * 2 + 0.8), '#9aa0a6'), plain(), 0, base, 0);
  // Trecho de andares de y0 a y1 com largura w × d.
  const trecho = (y0: number, y1: number, w: number, d: number) => {
    const alt = y1 - y0;
    const andares = Math.max(1, Math.round(alt / 3));
    const fl = alt / andares;
    addPart(g, painted(tiledBox(w - 1.4, alt, d - 1.4, 16, fl * 4), vidro), vidroMat(), 0, y0 + alt / 2, 0);
    for (let k = 1; k <= andares; k++) {
      const y = y0 + k * fl - (estilo === 'torre-c' ? 0.25 : 0.12);
      if (estilo === 'torre-b') addPart(g, painted(new THREE.BoxGeometry(w - 2, 0.22, 1.6), branco), plain(), 0, y, d / 2 - 0.4, false);
      else if (estilo === 'torre-a') addPart(g, painted(new THREE.BoxGeometry(w + 0.4, 0.24, d + 0.4), branco), plain(), 0, y, 0, false);
      else addPart(g, painted(new THREE.BoxGeometry(w - 1.1, 0.5, d - 1.1), branco), plain(), 0, y, 0, false);
    }
    if (estilo === 'torre-b') for (const s of [-1, 1]) addPart(g, painted(new THREE.BoxGeometry(0.6, alt, 1.2), branco), plain(), s * (w / 2 - 0.5), y0 + alt / 2, d / 2 - 0.2);
  };
  // Parte das torres afina no último quarto (recuo); as outras sobem retas.
  const recuo = b.h > 45 && rnd() < 0.4 ? b.h - Math.round((b.h - base) * 0.25) : b.h;
  trecho(base, recuo, b.hw * 2, b.hd * 2);
  const w = recuo < b.h ? b.hw * 2 - 3 : b.hw * 2;
  const d = recuo < b.h ? b.hd * 2 - 3 : b.hd * 2;
  if (recuo < b.h) {
    addPart(g, painted(new THREE.BoxGeometry(b.hw * 2 - 0.6, 0.5, b.hd * 2 - 0.6), branco), plain(), 0, recuo + 0.25, 0);
    trecho(recuo, b.h, w, d);
  }
  addPart(g, painted(new THREE.BoxGeometry(w - 0.6, 1.2, d - 0.6), branco), plain(), 0, b.h + 0.6, 0);
  const coroa = rnd();
  if (coroa < 0.45) {
    // Andar técnico com caixa d'água.
    addPart(g, painted(new THREE.BoxGeometry(w * 0.45, 3, d * 0.45), branco), plain(), 0, b.h + 2.7, 0);
    addPart(g, painted(new THREE.BoxGeometry(w * 0.3, 1.4, d * 0.3), '#8d8f93'), plain(), (rnd() - 0.5) * w * 0.2, b.h + 4.9, (rnd() - 0.5) * d * 0.2);
  } else if (coroa < 0.75) {
    // Pirâmide de vidro no topo.
    const p = new THREE.ConeGeometry(Math.min(w, d) * 0.5, 4.5, 4);
    p.rotateY(Math.PI / 4);
    p.scale(w / Math.min(w, d), 1, d / Math.min(w, d));
    addPart(g, painted(p, darker(branco, 0.8)), plain(), 0, b.h + 3.45, 0);
  } else {
    // Heliponto: laje com o "H" e a antena.
    addPart(g, painted(new THREE.CylinderGeometry(Math.min(w, d) * 0.42, Math.min(w, d) * 0.42, 0.3, 16), '#5b6068'), plain(), 0, b.h + 1.35, 0);
    for (const [hw, hd, x] of [[0.3, 2.4, -1], [0.3, 2.4, 1], [1, 0.3, 0]] as const) addPart(g, painted(new THREE.BoxGeometry(hw * 2, 0.05, hd * 2), '#f4d35e'), plain(), x, b.h + 1.52, 0, false);
    addPart(g, painted(new THREE.CylinderGeometry(0.08, 0.08, 6, 6), '#c7ccd2'), plain(), w / 2 - 1.5, b.h + 4.2, d / 2 - 1.5, false);
  }
  return g;
}

/** Barraca de praia (dominação): palhoça de palha em postes de madeira, letreiro, balcão, isopor e mesas de plástico com cadeiras. */
function barracaPraia(d: Decor): THREE.Group {
  const g = new THREE.Group();
  const pecas = barracaPecas(d);
  const madeira = std(0x7a5534, 0.85, 0);
  const palha = std(0xc9a25a, 0.95, 0);
  for (const p of pecas.postes) addPart(g, new THREE.CylinderGeometry(0.16, 0.2, d.h, 8), madeira, p.x - d.x, d.h / 2, p.z - d.z);
  // Telhado de palha (quatro águas) com a franja pendurada em volta.
  addPart(g, hipRoof(d.w + 2, 2.4, d.d + 2), palha, 0, d.h, 0);
  const franja = std(0xb08a45, 0.95, 0);
  for (const [w, dd, x, z] of [[d.w + 2, 0.08, 0, d.d / 2 + 1], [d.w + 2, 0.08, 0, -d.d / 2 - 1], [0.08, d.d + 2, d.w / 2 + 1, 0], [0.08, d.d + 2, -d.w / 2 - 1, 0]] as const) addPart(g, new THREE.BoxGeometry(w, 0.5, dd), franja, x, d.h - 0.2, z, false);
  // Letreiro de frente para o mar e outro para o calçadão.
  for (const s of [1, -1]) {
    const placa = textPlane(9, 1.4, [720, 112], (c, W, H) => {
      c.fillStyle = '#1d7f8c';
      c.fillRect(0, 0, W, H);
      c.fillStyle = '#f4d35e';
      c.fillRect(0, H - 10, W, 10);
      c.fillStyle = '#ffffff';
      c.font = FONT(64);
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('BARRACA DO ESPIGÃO', W / 2, H / 2 - 4, W - 30);
    });
    placa.position.set(0, d.h + 0.9, s * (d.d / 2 + 1.15));
    if (s < 0) placa.rotation.y = Math.PI;
    g.add(placa);
  }
  // Balcão com tampo, geladeira atrás e isopores.
  const bc = pecas.balcao;
  addPart(g, painted(new THREE.BoxGeometry(bc.hw * 2, 1.05, bc.hd * 2), '#2a9d8f'), plain(), bc.x - d.x, 0.52, bc.z - d.z);
  addPart(g, painted(new THREE.BoxGeometry(bc.hw * 2 + 0.3, 0.08, bc.hd * 2 + 0.3), '#e9d8a6'), plain(), bc.x - d.x, 1.09, bc.z - d.z);
  addPart(g, painted(new THREE.BoxGeometry(1.4, 2, 0.8), '#e63946'), plain(), bc.x - d.x - 3, 1, bc.z - d.z - 1.1);
  for (const x of [1.5, 3.2]) addPart(g, painted(new THREE.BoxGeometry(1, 0.6, 0.6), x < 2 ? '#3d85c6' : '#f4f4f4'), plain(), bc.x - d.x + x, 0.3, bc.z - d.z - 1.1);
  // Mesas de plástico com quatro cadeiras cada.
  const cores = ['#f4f4f4', '#f6c445', '#e94f37'];
  pecas.mesas.forEach((m, i) => {
    const cor = cores[i % cores.length]!;
    const x = m.x - d.x;
    const z = m.z - d.z;
    addPart(g, painted(new THREE.CylinderGeometry(0.55, 0.55, 0.06, 14), cor), plain(), x, 0.74, z);
    addPart(g, painted(new THREE.CylinderGeometry(0.05, 0.08, 0.72, 6), cor), plain(), x, 0.36, z, false);
    for (const [cx, cz] of [[0.95, 0], [-0.95, 0], [0, 0.95], [0, -0.95]] as const) {
      addPart(g, painted(new THREE.BoxGeometry(0.45, 0.05, 0.45), cor), plain(), x + cx, 0.45, z + cz, false);
      addPart(g, painted(new THREE.BoxGeometry(cx ? 0.05 : 0.45, 0.45, cz ? 0.05 : 0.45), cor), plain(), x + cx * 1.22, 0.68, z + cz * 1.22, false);
    }
  });
  return g;
}

/** Casa de bairro: parede com porta e janela de grade; telhado de telha (ou laje com caixa d'água). */
function casa(box: { x?: number; z?: number; hw: number; hd: number; h: number; color: string }, rnd: () => number): THREE.Group {
  const b = { ...box, color: fachada(box) };
  const g = new THREE.Group();
  const w = b.hw * 2;
  const d = b.hd * 2;
  const floors = b.h >= 4.8 ? 2 : 1;
  addPart(g, painted(tiledBox(w, b.h, d, 18, b.h / floors), b.color), casaMat(), 0, b.h / 2, 0);
  const laje = rnd() >= 0.75;
  casaKit(g, w, d, b.h, laje, rnd, (c) => std(c, 0.6, 0));
  if (!laje) {
    addPart(g, painted(hipRoof(w + 0.7, 1.1 + rnd() * 0.9, d + 0.7), TELHA[Math.floor(rnd() * TELHA.length)]!), plain(), 0, b.h, 0);
  } else {
    addPart(g, painted(new THREE.BoxGeometry(w + 0.2, 0.5, d + 0.2), darker(b.color, 0.8)), plain(), 0, b.h + 0.2, 0);
    addPart(g, painted(new THREE.CylinderGeometry(0.6, 0.5, 0.9, 10), '#2f6fb3'), plain(), (rnd() - 0.5) * (w - 2), b.h + 0.9, (rnd() - 0.5) * (d - 2));
  }
  return g;
}

// ---------------------------------------------------------------- marcos e semáforos

/** Marco sem desenho próprio: bloco liso na cor dele. */
function marco(b: Box): THREE.Group {
  const g = new THREE.Group();
  addPart(g, new THREE.BoxGeometry(b.hw * 2, b.h, b.hd * 2), std(b.color, 0.9, 0), 0, b.h / 2, 0);
  return g;
}

/** Coluna da Hora (Praça do Ferreira): torre art déco em degraus, com relógio nas quatro faces. */
function colunaDaHora(b: Box): THREE.Group {
  const g = new THREE.Group();
  const claro = std(0xe9e2d0, 0.9, 0);
  const friso = std(0xbfae8c, 0.9, 0);
  const escuro = std(0x6f6250, 0.9, 0);
  const bloco = (w: number, h: number, y: number, m: THREE.Material) => addPart(g, new THREE.BoxGeometry(w, h, w), m, 0, y + h / 2, 0);
  const L = b.hw * 2;
  bloco(L, 0.9, 0, escuro);
  bloco(L * 0.88, 1.1, 0.9, friso);
  bloco(L * 0.72, b.h - 5.2, 2, claro);
  // Caneluras verticais nas quatro faces.
  for (const giro of [0, 1, 2, 3])
    for (const x of [-0.7, 0, 0.7]) {
      const r = (giro * Math.PI) / 2;
      const d = L * 0.36 + 0.03;
      addPart(g, new THREE.BoxGeometry(giro % 2 ? 0.1 : 0.28, b.h - 6, giro % 2 ? 0.28 : 0.1), friso, Math.sin(r) * d + Math.cos(r) * x, 2.4 + (b.h - 6) / 2, Math.cos(r) * d - Math.sin(r) * x);
    }
  bloco(L * 0.84, 0.35, b.h - 3.2, friso);
  bloco(L * 0.78, 2.2, b.h - 2.85, claro);
  bloco(L * 0.88, 0.3, b.h - 0.65, friso);
  bloco(L * 0.55, 0.6, b.h - 0.35, claro);
  bloco(L * 0.3, 0.6, b.h + 0.25, friso);
  for (let i = 0; i < 4; i++) {
    const r = (i * Math.PI) / 2;
    const face = textPlane(2, 2, [128, 128], (c) => {
      c.fillStyle = '#6f6250';
      c.fillRect(0, 0, 128, 128);
      c.beginPath();
      c.arc(64, 64, 58, 0, Math.PI * 2);
      c.fillStyle = '#fdf8e8';
      c.fill();
      c.strokeStyle = '#22252b';
      c.lineCap = 'round';
      const traco = (a: number, r0: number, r1: number, w: number) => {
        c.lineWidth = w;
        c.beginPath();
        c.moveTo(64 + Math.sin(a) * r0, 64 - Math.cos(a) * r0);
        c.lineTo(64 + Math.sin(a) * r1, 64 - Math.cos(a) * r1);
        c.stroke();
      };
      for (let h = 0; h < 12; h++) traco((h * Math.PI) / 6, 44, 52, h % 3 ? 3 : 6);
      traco((10.15 / 12) * Math.PI * 2, 0, 27, 7);
      traco((9 / 60) * Math.PI * 2, 0, 42, 5);
    });
    face.position.set(Math.sin(r) * (L * 0.39 + 0.03), b.h - 1.75, Math.cos(r) * (L * 0.39 + 0.03));
    face.rotation.y = r;
    g.add(face);
  }
  return g;
}

/** Cine São Luiz: fachada clara com pilastras, marquise acesa e cartazes, virada para a praça (sul, -z). */
function cinema(b: Box): THREE.Group {
  const g = new THREE.Group();
  const f = -b.hd;
  const claro = std(b.color, 0.9, 0);
  const friso = std(0xb08d4f, 0.8, 0);
  addPart(g, new THREE.BoxGeometry(b.hw * 2, b.h, b.hd * 2), claro, 0, b.h / 2, 0);
  for (let i = 0; i < 7; i++) addPart(g, new THREE.BoxGeometry(0.5, b.h - 5.5, 0.4), friso, -b.hw + 1 + (i * (b.hw * 2 - 2)) / 6, 5.5 + (b.h - 5.5) / 2, f - 0.15);
  for (const y of [b.h, b.h - 1.6]) addPart(g, new THREE.BoxGeometry(b.hw * 2 + 0.5, 0.35, b.hd * 2 + 0.5), friso, 0, y, 0);
  const janelas = textPlane(b.hw * 2 - 2.4, b.h - 8.6, [512, 256], (c, W, H) => {
    c.fillStyle = '#e8dcc0';
    c.fillRect(0, 0, W, H);
    for (let x = 0; x < 6; x++)
      for (let y = 0; y < 3; y++) {
        c.fillStyle = (x + y * 2) % 4 ? '#33475a' : '#ffd98a';
        c.fillRect((x + 0.25) * (W / 6), (y + 0.15) * (H / 3), W / 12, (H / 3) * 0.7);
      }
  });
  janelas.position.set(0, 6.2 + (b.h - 8.6) / 2, f - 0.03);
  janelas.rotation.y = Math.PI;
  g.add(janelas);
  // Marquise com o letreiro e, embaixo, portas de vidro e cartazes.
  addPart(g, new THREE.BoxGeometry(b.hw * 2 - 1, 1.5, 2.6), std(0x8b1e2d, 0.7, 0), 0, 4.6, f - 1.3);
  const letreiro = textPlane(b.hw * 2 - 1.4, 1.3, [1024, 80], (c, W, H) => {
    c.fillStyle = '#fff3cf';
    c.fillRect(0, 0, W, H);
    c.fillStyle = '#8b1e2d';
    c.font = FONT(74);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('CINE SÃO LUIZ', W / 2, H / 2 + 4);
  });
  letreiro.position.set(0, 4.6, f - 2.63);
  letreiro.rotation.y = Math.PI;
  g.add(letreiro);
  const entrada = textPlane(b.hw * 2 - 1, 3.7, [1024, 224], (c, W, H) => {
    c.fillStyle = '#5a2a22';
    c.fillRect(0, 0, W, H);
    ['#f6c445', '#2a9d8f', '#e94f37', '#3d5a80'].forEach((cor, i) => {
      const x = i < 2 ? 30 + i * 140 : W - 290 + (i - 2) * 140;
      c.fillStyle = '#f7f1de';
      c.fillRect(x, 24, 118, 170);
      c.fillStyle = cor;
      c.fillRect(x + 8, 32, 102, 120);
      c.fillStyle = 'rgba(0,0,0,0.45)';
      c.beginPath();
      c.arc(x + 59, 84, 26, 0, Math.PI * 2);
      c.fill();
      c.fillRect(x + 26, 112, 66, 40);
      c.fillStyle = '#22252b';
      c.fillRect(x + 16, 162, 86, 8);
      c.fillRect(x + 30, 176, 58, 6);
    });
    for (let i = 0; i < 4; i++) {
      c.fillStyle = '#b08d4f';
      c.fillRect(330 + i * 92, 24, 86, H);
      c.fillStyle = '#ffe2a0';
      c.fillRect(337 + i * 92, 32, 72, H);
    }
  });
  entrada.position.set(0, 1.85, f - 0.03);
  entrada.rotation.y = Math.PI;
  g.add(entrada);
  return g;
}

/** Fonte: tanque redondo de pedra com água, prato no meio e o jato. */
function fonte(b: Box): THREE.Group {
  const g = new THREE.Group();
  const pedra = std(b.color, 0.9, 0);
  const agua = std(0x4fb3d1, 0.3, 0);
  const R = b.hw;
  addPart(g, new THREE.CylinderGeometry(R, R, b.h, 28, 1, true), pedra, 0, b.h / 2, 0);
  addPart(g, new THREE.RingGeometry(R - 0.45, R, 28).rotateX(-Math.PI / 2), pedra, 0, b.h, 0);
  addPart(g, new THREE.CircleGeometry(R - 0.4, 28).rotateX(-Math.PI / 2), agua, 0, b.h - 0.12, 0, false);
  addPart(g, new THREE.CylinderGeometry(0.35, 0.5, 1.7, 12), pedra, 0, 0.85, 0);
  addPart(g, new THREE.CylinderGeometry(1.5, 0.5, 0.45, 20), pedra, 0, 1.8, 0);
  addPart(g, new THREE.CircleGeometry(1.35, 20).rotateX(-Math.PI / 2), agua, 0, 2.04, 0, false);
  const jato = std(0xd9f3fa, 0.3, 0);
  addPart(g, new THREE.ConeGeometry(0.22, 1.6, 8), jato, 0, 2.8, 0, false);
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    addPart(g, tube([Math.cos(a) * 1.4, 1.95, Math.sin(a) * 1.4], [Math.cos(a) * 1.9, b.h - 0.1, Math.sin(a) * 1.9], 0.06, 4), jato, 0, 0, 0, false);
  }
  return g;
}

/** Igreja matriz: nave com telhado de duas águas e a torre do sino na frente (sul, -z). */
function igreja(b: Box): THREE.Group {
  const g = new THREE.Group();
  const parede = std(b.color, 0.9, 0);
  const azul = std(0x3d6fa5, 0.8, 0);
  const telha = std(0xa0442a, 0.9, 0);
  const porta = std(0x5a3a22, 0.9, 0);
  const w = b.hw * 2;
  const f = -b.hd;
  addPart(g, new THREE.BoxGeometry(w, b.h, b.hd * 2), parede, 0, b.h / 2, 0);
  const aguas = new THREE.Shape([new THREE.Vector2(-b.hw - 0.5, 0), new THREE.Vector2(b.hw + 0.5, 0), new THREE.Vector2(0, 4)]);
  addPart(g, new THREE.ExtrudeGeometry(aguas, { depth: b.hd * 2, bevelEnabled: false }).translate(0, 0, -b.hd), telha, 0, b.h, 0);
  // Torre colada na fachada, com a pirâmide e a cruz.
  addPart(g, new THREE.BoxGeometry(4.2, b.h + 7, 1.2), parede, 0, (b.h + 7) / 2, f + 0.3);
  for (const y of [b.h - 1, b.h + 6.9]) addPart(g, new THREE.BoxGeometry(4.7, 0.35, 1.7), azul, 0, y, f + 0.3);
  addPart(g, new THREE.ConeGeometry(2.8, 3.6, 4).rotateY(Math.PI / 4).scale(1, 1, 0.45), azul, 0, b.h + 8.8, f + 0.3);
  addPart(g, new THREE.BoxGeometry(0.16, 1.6, 0.16), parede, 0, b.h + 11.2, f + 0.3);
  addPart(g, new THREE.BoxGeometry(0.9, 0.16, 0.16), parede, 0, b.h + 11.4, f + 0.3);
  addPart(g, new THREE.BoxGeometry(2, 3.6, 0.2), porta, 0, 1.8, f - 0.32);
  addPart(g, new THREE.BoxGeometry(1.3, 2.2, 0.2), porta, 0, b.h + 3.4, f - 0.32);
  for (const s of [-1, 1]) {
    addPart(g, new THREE.BoxGeometry(1.4, 2.8, 0.2), porta, s * (b.hw - 1.8), 1.4, f - 0.02);
    addPart(g, new THREE.BoxGeometry(0.5, b.h, 0.5), azul, s * b.hw, b.h / 2, f);
    for (const z of [-5, 0, 5]) addPart(g, new THREE.BoxGeometry(0.2, 2.6, 1.1), azul, s * b.hw, 5, z);
  }
  return g;
}

/** Toboágua: torre com plataforma e dois tubos em curva que caem na piscina (para +x). */
function toboagua(b: Box): THREE.Group {
  const g = new THREE.Group();
  const ferro = std(0x3d5a80, 0.7, 0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) addPart(g, new THREE.BoxGeometry(0.35, b.h, 0.35), ferro, sx * (b.hw - 0.2), b.h / 2, sz * (b.hd - 0.2));
  for (let y = 2; y < b.h; y += 2) addPart(g, new THREE.BoxGeometry(b.hw * 2, 0.18, b.hd * 2), std(b.color, 0.8, 0), 0, y, 0);
  addPart(g, new THREE.BoxGeometry(b.hw * 2 + 0.8, 0.3, b.hd * 2 + 0.8), std(b.color, 0.8, 0), 0, b.h, 0);
  addPart(g, new THREE.ConeGeometry(b.hw * 1.7, 1.8, 4).rotateY(Math.PI / 4), std(0xe94f37, 0.8, 0), 0, b.h + 3.4, 0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) addPart(g, new THREE.BoxGeometry(0.15, 2.5, 0.15), ferro, sx * 1.6, b.h + 1.25, sz * 1.6);
  [0xe94f37, 0x2a9d8f].forEach((cor, i) => {
    const s = i ? 1 : -1;
    const curva = new THREE.CatmullRomCurve3([[1.5, b.h + 0.4, s], [6, b.h - 1.2, s * 5], [11, b.h - 3.6, s * 7], [15, b.h - 6, s * 3], [19, 2, s * 2.5], [23, 0.7, s * 3]].map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    addPart(g, new THREE.TubeGeometry(curva, 36, 0.8, 8), std(cor, 0.6, 0), 0, 0, 0);
    for (const t of [0.35, 0.6]) {
      const p = curva.getPoint(t);
      addPart(g, tube([p.x, 0, p.z], [p.x, p.y - 0.6, p.z], 0.14), ferro, 0, 0, 0);
    }
  });
  return g;
}

/** Banco de praça: assento e encosto de ripas, pés de ferro. A caixa de colisão é só o assento. */
function bancoPraca(b: Box): THREE.Group {
  const g = new THREE.Group();
  const ripa = std(b.color, 0.9, 0);
  const ferro = std(0x2b303a, 0.7, 0.2);
  for (const z of [-0.18, 0, 0.18]) addPart(g, new THREE.BoxGeometry(b.hw * 2, 0.07, 0.15), ripa, 0, b.h, z);
  for (const y of [0.25, 0.45]) addPart(g, new THREE.BoxGeometry(b.hw * 2, 0.14, 0.06), ripa, 0, b.h + y, 0.3);
  for (const s of [-1, 1]) {
    addPart(g, new THREE.BoxGeometry(0.08, b.h, 0.5), ferro, s * (b.hw - 0.2), b.h / 2, 0);
    addPart(g, new THREE.BoxGeometry(0.08, 0.6, 0.06), ferro, s * (b.hw - 0.2), b.h + 0.25, 0.34);
  }
  return g;
}

/**
 * Shopping (o Iguatemi de Fortaleza): caixa clara com a frente (sul, -z) toda de vidro em quadros, cobertura em
 * cunha que sobe e avança sobre a entrada, e o pergolado branco de pilares inclinados por cima da praça.
 */
function shopping(b: Box): THREE.Group {
  const g = new THREE.Group();
  const branco = std(0xf2f4f6, 0.7, 0);
  const aco = std(0xcfd4da, 0.6, 0);
  const frente = -b.hd;
  addPart(g, new THREE.BoxGeometry(b.hw * 2, b.h, b.hd * 2 - 0.3), std(b.color, 0.9, 0), 0, b.h / 2, 0.15);
  // Pele de vidro: um painel com os quadros na textura (reflexo do céu em degradê) e as lojas acesas no térreo.
  const vidro = textPlane(b.hw * 2 - 1, b.h - 0.6, [1024, 256], (c, W, H) => {
    const ceu = c.createLinearGradient(0, 0, 0, H);
    ceu.addColorStop(0, '#6fa3bd');
    ceu.addColorStop(0.6, '#35596c');
    ceu.addColorStop(1, '#20323e');
    c.fillStyle = ceu;
    c.fillRect(0, 0, W, H);
    for (let i = 0; i < 90; i++) {
      c.fillStyle = i % 3 ? 'rgba(190,225,240,0.16)' : 'rgba(10,25,35,0.22)';
      c.fillRect(((i * 37) % 48) * (W / 48), ((i * 5) % 8) * (H / 8), W / 48, H / 8);
    }
    c.fillStyle = 'rgba(255,226,160,0.75)';
    for (let i = 0; i < 12; i++) if (i < 5 || i > 6) c.fillRect((i + 0.12) * (W / 12), H * 0.8, (W / 12) * 0.76, H * 0.17);
    c.fillStyle = '#dfe7ea';
    for (let i = 0; i <= 48; i++) c.fillRect((i * W) / 48 - 1, 0, 2, H);
    for (let i = 0; i <= 8; i++) c.fillRect(0, (i * H) / 8 - 1, W, 2);
    // Portas de entrada no meio.
    c.fillStyle = '#f2f4f6';
    c.fillRect(W / 2 - 66, H * 0.74, 132, H * 0.26);
    c.fillStyle = '#152028';
    for (let i = 0; i < 4; i++) c.fillRect(W / 2 - 60 + i * 31, H * 0.78, 27, H * 0.22);
  });
  vidro.position.set(0, (b.h - 0.6) / 2, frente - 0.02);
  vidro.rotation.y = Math.PI;
  g.add(vidro);
  // Cobertura em cunha: baixa no oeste, alta e avançada no leste.
  const cunha = new THREE.Shape([new THREE.Vector2(-b.hw - 2, 0), new THREE.Vector2(b.hw + 3, 4.4), new THREE.Vector2(b.hw + 3, 5.6), new THREE.Vector2(-b.hw - 2, 0.7)]);
  addPart(g, new THREE.ExtrudeGeometry(cunha, { depth: b.hd * 2 + 5, bevelEnabled: false }).translate(0, 0, frente - 5), new THREE.MeshStandardMaterial({ color: 0xd9d3c7, emissive: 0x6b665d, roughness: 0.8 }), 0, b.h - 0.3, 0);
  // Letreiro branco na frente da cobertura.
  const letreiro = textPlane(15, 3.4, [1024, 232], (c, W, H) => {
    c.fillStyle = '#ffffff';
    c.fillRect(0, 0, W, H);
    c.fillStyle = '#f2a900';
    c.beginPath();
    c.arc(118, H / 2, 74, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#ffffff';
    c.beginPath();
    c.arc(118, H / 2, 40, 0.5, Math.PI * 1.7);
    c.arc(118, H / 2, 22, Math.PI * 1.7, 0.5, true);
    c.fill();
    c.fillStyle = '#3a3a3a';
    c.font = FONT(150);
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    c.fillText('Enguatemir', 225, H / 2 + 8, W - 250);
  });
  letreiro.position.set(-20, b.h - 2.6, frente - 0.35);
  letreiro.rotation.y = Math.PI;
  g.add(letreiro);
  // Pergolado: vigas brancas subindo do prédio para a rua.
  const [z0, z1] = [frente, PILAR_SHOPPING_Z - 4];
  const [y0, y1] = [b.h - 4.4, b.h - 1];
  const [x0, x1] = [PILARES_SHOPPING[0]! - 4, PILARES_SHOPPING.at(-1)! + 4];
  const alturaEm = (z: number) => y0 + ((z - z0) / (z1 - z0)) * (y1 - y0);
  const vigas: THREE.BufferGeometry[] = [];
  for (let x = x0; x <= x1 + 0.01; x += (x1 - x0) / 10) vigas.push(tube([x, y0, z0], [x, y1, z1], 0.13, 4));
  for (let z = z0; z >= z1 - 0.01; z -= (z0 - z1) / 8) vigas.push(tube([x0, alturaEm(z), z], [x1, alturaEm(z), z], 0.1, 4));
  for (const z of [z0 - 4, z1 + 1.5]) vigas.push(tube([x0, alturaEm(z) - 0.25, z], [x1, alturaEm(z) - 0.25, z], 0.22, 5));
  for (const v of vigas) addPart(g, v, branco, 0, 0, 0);
  // Pilares tortos: do pé (caixa de colisão em PILARES_SHOPPING) até a viga, abrindo para fora.
  for (const x of PILARES_SHOPPING) {
    const topo = z1 + 1.5;
    addPart(g, tube([x, 0, PILAR_SHOPPING_Z], [x + Math.sign(x) * 2.2, alturaEm(topo) - 0.25, topo], 0.2, 8), branco, 0, 0, 0);
    addPart(g, new THREE.CylinderGeometry(0.42, 0.5, 0.3, 10), aco, x, 0.15, PILAR_SHOPPING_Z);
  }
  return g;
}

/** Semáforo: altura da caixa e até onde o braço avança sobre a pista (m). */
const SEM_Y = 5.4;
const SEM_BRACO = 3.4;
type Semaforo = Pick<Circle, 'x' | 'z' | 'yaw' | 'via'>;
/** Poste com o braço por cima da mão que ele controla. As luzes entram à parte (luzesSemaforo), porque mudam. */
function semaforo(c: Semaforo): THREE.Group {
  const g = new THREE.Group();
  g.position.set(c.x, 0, c.z);
  // Frente da luz em +z; o braço sai para o lado da pista (+x de quem está dentro do grupo).
  g.rotation.y = c.yaw ?? 0;
  const cinza = std(0x4c525b, 0.6, 0.2);
  const caixa = std(0x1b1e23, 0.8, 0);
  addPart(g, new THREE.CylinderGeometry(0.1, 0.14, SEM_Y + 0.9, 8), cinza, 0, (SEM_Y + 0.9) / 2, 0);
  addPart(g, tube([0, SEM_Y + 0.6, 0], [-SEM_BRACO, SEM_Y + 0.6, 0], 0.07), cinza, 0, 0, 0);
  addPart(g, new THREE.BoxGeometry(0.56, 1.6, 0.34), caixa, -SEM_BRACO, SEM_Y, 0);
  return g;
}

/** Ciclo: verde, amarelo e vermelho (s). A outra via fica meia volta atrás. */
const SEM_CICLO = { verde: 8, amarelo: 2, total: 20 };
/** Qual luz está acesa (0 vermelho, 1 amarelo, 2 verde) na `via`, no instante `s` (segundos). */
export function luzAcesa(via: 0 | 1, s: number): 0 | 1 | 2 {
  const t = (s + (via * SEM_CICLO.total) / 2) % SEM_CICLO.total;
  return t < SEM_CICLO.verde ? 2 : t < SEM_CICLO.verde + SEM_CICLO.amarelo ? 1 : 0;
}

/** As três luzes de todos os semáforos numa draw call; a cor troca quando o ciclo anda (hora do relógio: igual para todos). */
function luzesSemaforo(scene: THREE.Scene, circles: readonly Circle[]): void {
  const sem = circles.filter((c) => c.kind === 'semaforo');
  if (!sem.length) return;
  const mesh = new THREE.InstancedMesh(new THREE.CircleGeometry(0.2, 14), new THREE.MeshBasicMaterial({ color: 0xffffff }), sem.length * 3);
  const giro = new THREE.Matrix4();
  sem.forEach((c, i) => {
    giro.makeRotationY(c.yaw ?? 0).setPosition(c.x, 0, c.z);
    for (let k = 0; k < 3; k++) mesh.setMatrixAt(i * 3 + k, giro.clone().multiply(new THREE.Matrix4().makeTranslation(-SEM_BRACO, SEM_Y + 0.5 - k * 0.5, 0.18)));
  });
  const ACESA = [0xff2d20, 0xffc21a, 0x2bff6a].map((c) => new THREE.Color(c));
  const apagada = ACESA.map((c) => c.clone().multiplyScalar(0.12));
  let antes = '';
  const pintar = () => {
    const s = Date.now() / 1000;
    const luz = [luzAcesa(0, s), luzAcesa(1, s)] as const;
    if (antes === luz.join()) return;
    antes = luz.join();
    sem.forEach((c, i) => {
      for (let k = 0; k < 3; k++) mesh.setColorAt(i * 3 + k, (luz[c.via ?? 0] === k ? ACESA : apagada)[k]!);
    });
    mesh.instanceColor!.needsUpdate = true;
  };
  pintar();
  mesh.onBeforeRender = pintar;
  scene.add(mesh);
}

// ---------------------------------------------------------------- muro da borda da cidade

/** Reboco pintado da cor do muro: pontinhos, manchas e escorrido de chuva. Repete a cada 4 m. */
function rebocoMat(color: string): THREE.MeshStandardMaterial {
  const key = `reboco|${color}`;
  let m = MATS.get(key);
  if (m) return m;
  const rng = { seed: 0x4eb0 };
  const r = () => nextRandom(rng);
  const tex = canvasTexture(256, 256, (g) => {
    g.fillStyle = color;
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 7; i++) {
      const [x, y, rad] = [r() * 256, r() * 256, 20 + r() * 45];
      const grad = g.createRadialGradient(x, y, 0, x, y, rad);
      const ink = r() < 0.5 ? '255,255,255' : '40,30,20';
      grad.addColorStop(0, `rgba(${ink},0.13)`);
      grad.addColorStop(1, `rgba(${ink},0)`);
      g.fillStyle = grad;
      g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    for (let i = 0; i < 2600; i++) {
      g.fillStyle = r() < 0.5 ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.09)';
      g.fillRect(r() * 256, r() * 256, 1.5, 1.5);
    }
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  MATS.set(key, (m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, metalness: 0 })));
  return m;
}

/** Cores de muro de casa, uma por variação. */
const MURO_CORES = ['#d8cbb0', '#9fc3c9', '#e0b48a', '#cfd3c2', '#e3cf86', '#c9a7a0'];
/** Muro rebocado e desbotado (6 variações): reboco caído mostrando tijolo, mancha de chuva, rodapé sujo, pichação e, em parte delas, letreiro pintado. Quadro de 8 × 6 m. */
function muroMat(v: number, H = 384): THREE.MeshStandardMaterial {
  const key = `muro-borda-${v}`;
  let m = MATS.get(key);
  if (m) return m;
  const r = { seed: 4242 + v * 977 };
  const rnd = () => nextRandom(r);
  const W = 512;
  const tex = canvasTexture(W, H, (g) => {
    g.fillStyle = MURO_CORES[v % MURO_CORES.length]!;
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
    // Reboco caído: tijolo à mostra (um por trecho: três viravam bolinhas).
    for (let k = 0; k < 1; k++) {
      const px = 40 + rnd() * (W - 160);
      const py = 30 + rnd() * (H - 140);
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
      const y0 = H - 150 + rnd() * 60;
      g.beginPath();
      g.moveTo(x, y0);
      for (let i = 0; i < 9; i++) {
        x += 10 + rnd() * 12;
        g.lineTo(x, y0 + (i % 2 ? -1 : 1) * (14 + rnd() * 16));
      }
      g.stroke();
    }
    // Letreiro pintado à mão em parte dos trechos (anúncio de bairro, genérico).
    const SIGNS: [string, string, string][] = [['ALUGA-SE', '#1b1b1b', ''], ['DISK GÁS', '#c1121f', '#f2e8cf'], ['PROIBIDO JOGAR LIXO', '#1b1b1b', ''], ['BAILE SÁBADO', '#2b59c3', '#f2c94c']];
    const sign = SIGNS[v % 6];
    if (sign) {
      const [text, ink, bg] = sign;
      g.font = "900 46px 'Arial Black', Impact, sans-serif";
      const tw = Math.min(W - 80, g.measureText(text).width);
      const x = (W - tw) / 2;
      const y = 70 + rnd() * 40;
      if (bg) {
        g.fillStyle = bg;
        g.fillRect(x - 16, y - 44, tw + 32, 62);
      }
      g.fillStyle = ink;
      g.globalAlpha = 0.85;
      g.fillText(text, x, y, W - 80);
      g.globalAlpha = 1;
    }
  });
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  MATS.set(key, (m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, metalness: 0 })));
  return m;
}

/**
 * Muro nas bordas sul, oeste e leste da cidade (o norte é o mar). Só visual: o limite já é do sim.
 * Trechos de 8 m com 6 texturas sorteadas (sem a mesma pichação em fila), pilares a cada 4 m e
 * concertina em cima, presa em suportes.
 */
/** Rua e bairro em volta do morro (m a partir da grade): canteiro, pista, calçada e o começo das casas. */
const RUA = { canteiro: 4, pista: 6, calcada: 3.5 };
/** Meia-largura das duas entradas, no meio dos lados leste e oeste (na frente das bases). */
const ENTRADA = 8;

/** Grade branca com base de concreto em volta do estacionamento e a entrada de cada torcida, aberta, com o nome dela. */
function gradeDoEstacionamento(map: GameMap): THREE.Group {
  const g = new THREE.Group();
  const R = map.halfW; // o mapa é quadrado
  const [branco, concreto] = [std(0xeef1f4, 0.6, 0.1), std(0xb9b4a8, 0.95, 0)];
  const tela = gradeMat('grade', 0.22, 1);
  for (let lado = 0; lado < 4; lado++) {
    const l = new THREE.Group();
    l.rotation.y = (lado * Math.PI) / 2; // +z do grupo aponta para a rua
    g.add(l);
    // Ao norte e ao sul a grade é inteira.
    const vao = lado % 2 ? ENTRADA : 0;
    const len = R - vao;
    for (const s of [-1, 1]) {
      const x = s * (vao + len / 2);
      addPart(l, new THREE.BoxGeometry(len, 0.5, 0.3), concreto, x, 0.25, R + 0.3);
      for (const y of [0.75, 2.6]) addPart(l, new THREE.BoxGeometry(len, 0.08, 0.08), branco, x, y, R + 0.3, false);
      const plano = new THREE.PlaneGeometry(len, 2.1);
      metros(plano, len, 1);
      const m = new THREE.Mesh(plano, tela);
      m.position.set(x, 1.6, R + 0.3);
      l.add(m);
      for (let u = 0; u <= len; u += len / 30) addPart(l, new THREE.BoxGeometry(0.14, 2.8, 0.14), branco, s * (vao + u), 1.4, R + 0.3);
      if (!vao) continue;
      // Entrada: um pilar de cada lado e a folha do portão aberta para dentro da grade.
      addPart(l, new THREE.BoxGeometry(0.9, 5.4, 0.9), branco, s * ENTRADA, 2.7, R + 0.4);
    }
    if (!vao) continue;
    const t = TORCIDAS[map.sedes.find((sd) => sd.side === (lado === 1 ? 1 : -1))!.team];
    const fundo = t.cores[0] === '#111111' ? '#141518' : t.cores[0];
    for (const f of [0, 1]) {
      const placa = textPlane(16.6, 1.3, [1328, 104], (c, W, H) => {
        c.fillStyle = fundo;
        c.fillRect(0, 0, W, H);
        c.fillStyle = t.cores[1];
        c.fillRect(0, H - 9, W, 9);
        c.fillStyle = '#ffffff';
        c.font = FONT(72);
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillText(`ENTRADA · ${t.nome.toUpperCase()}`, W / 2, H / 2 + 4, W - 180);
      });
      placa.position.set(0, 4.75, R + 0.4 + (f ? 0.2 : -0.2));
      placa.rotation.y = f ? 0 : Math.PI;
      l.add(placa);
    }
  }
  return g;
}

/** Árvores do canteiro da avenida e algumas entre as casas. */
function arvoresDaRua(map: GameMap): Decor[] {
  const out: Decor[] = [];
  const R = map.halfW;
  const pe = (x: number, z: number, lado: number) => {
    const a = (lado * Math.PI) / 2;
    out.push({ kind: 'arvore', x: x * Math.cos(a) + z * Math.sin(a), z: z * Math.cos(a) - x * Math.sin(a), w: 4.5, d: 4.5, h: 6.5 });
  };
  for (let lado = 0; lado < 4; lado++) {
    for (let u = -R + 9; u < R; u += 19) if (!(lado % 2) || Math.abs(u) > ENTRADA + 5) pe(u, R + 2.3, lado);
    for (let u = -R; u < R + 60; u += 27) pe(u, R + 34 + ((u * 7) % 3), lado);
  }
  return out;
}

/** Em volta do morro: avenida com canteiro, e o bairro de casas de telha com umas torres ao longe. Só cenário. */
function entorno(map: GameMap): THREE.Group {
  const g = new THREE.Group();
  const R = map.halfW;
  const rng = { seed: 4242 };
  const rnd = () => nextRandom(rng);
  const piso = floorPlane(g);
  piso(0, 0, R + 0.3, R + 0.3, LAYER, floorMat('asfalto'));
  const meio = R + RUA.canteiro + RUA.pista;
  roadMarkings(g, [-1, 1].flatMap((s) => [
    { x: 0, z: s * meio, hw: meio - RUA.pista, hd: RUA.pista },
    { x: s * meio, z: 0, hw: RUA.pista, hd: meio - RUA.pista },
  ]));
  const ini = meio + RUA.pista + RUA.calcada;
  /** Ponto do lado `lado` (u ao longo da rua, v para longe do mapa) no mundo. */
  const giro = (u: number, v: number, lado: number): [number, number] => {
    const a = (lado * Math.PI) / 2;
    return [u * Math.cos(a) + v * Math.sin(a), v * Math.cos(a) - u * Math.sin(a)];
  };
  const chao = (u: number, v: number, hu: number, hv: number, lado: number, mat: THREE.Material) => {
    const [x, z] = giro(u, v, lado);
    piso(x, z, lado % 2 ? hv : hu, lado % 2 ? hu : hv, LAYER, mat);
  };
  const casas: { x: number; z: number; rot: number; h: number; s: number; cor: string; telha: string }[] = [];
  const sorteia = (l: readonly string[]) => l[Math.floor(rnd() * l.length)]!;
  const PAREDE = ['#f4efe4', '#f4efe4', '#e8e2d4', '#efe3b8', '#f1d9cf', '#cfe3ea', '#d5e6d2'];
  // Quarteirões de 60 m, com duas fileiras de casas de costas uma para a outra. Cada lado vai até o fim de um canto
  // só (em cata-vento): os quatro cantos ficam cheios sem casa em cima de casa.
  const [QUADRA, TRAVESSA, FUNDO] = [60, 8, 21];
  for (let lado = 0; lado < 4; lado++) {
    for (const s of [-1, 1]) {
      const vao = lado % 2 ? ENTRADA : 0;
      const len = R - vao;
      chao(s * (vao + len / 2), R + 0.6 + RUA.canteiro / 2 - 0.3, len / 2, RUA.canteiro / 2 - 0.3, lado, floorMat('grama'));
    }
    for (let fila = 0; fila < 4; fila++)
      for (let u0 = -ini, q = 0; u0 < ini + 110; u0 += QUADRA + TRAVESSA, q++) {
        const v0 = ini + fila * (FUNDO + TRAVESSA);
        chao(u0 + QUADRA / 2, v0 + FUNDO / 2 - (fila ? 0 : RUA.calcada / 2), QUADRA / 2, FUNDO / 2 + (fila ? 0 : RUA.calcada / 2), lado, floorMat('calcada'));
        // Umas poucas quadras do fundo são condomínio de torres; o resto é casa.
        if (fila >= 2 && (q * 5 + fila * 3 + lado * 2) % 9 === 0) {
          for (const k of [14, 44]) {
            const p = torre({ hw: 8, hd: 7, h: 33 + Math.floor(rnd() * 5) * 3 }, sorteia(['torre-a', 'torre-c']), rnd);
            const [x, z] = giro(u0 + k, v0 + FUNDO / 2, lado);
            p.position.set(x, 0, z);
            p.rotation.y = (lado * Math.PI) / 2;
            g.add(p);
          }
          continue;
        }
        for (const linha of [0, 1])
          for (let u = u0 + 0.5; u < u0 + QUADRA - 7; ) {
            const larg = 8 + rnd() * 2.5;
            const [x, z] = giro(u + larg / 2, v0 + 5.2 + linha * 10.6, lado);
            const rot = (lado * Math.PI) / 2 + (linha ? 0 : Math.PI);
            // Na frente da avenida, casas e predinhos de comércio com todos os detalhes.
            if (!fila && !linha) {
              const b = { x: u, z: lado * 40, hw: larg / 2 - 0.3, hd: 4.6, color: '#d9d4c7' };
              const p = rnd() < 0.3 ? predio({ ...b, h: 6.2 + Math.floor(rnd() * 2) * 3 }, rnd) : casa({ ...b, h: rnd() < 0.35 ? 5.4 : 3.2 }, rnd);
              p.position.set(x, 0, z);
              p.rotation.y = rot;
              g.add(p);
            } else casas.push({ x, z, rot, h: rnd() < 0.22 ? 1.8 : 1, s: larg / 9, cor: sorteia(PAREDE), telha: sorteia(TELHA) });
            u += larg + rnd() * 0.8;
          }
      }
  }
  // As outras centenas de casas: uma parede e um telhado repetidos, com a cor de cada uma.
  const parede = new THREE.InstancedMesh(painted(tiledBox(8.6, 3.2, 9, 18, 3.2), '#ffffff'), casaMat(), casas.length);
  const telhado = new THREE.InstancedMesh(painted(hipRoof(9.3, 1.7, 9.7), '#ffffff'), plain(), casas.length);
  const o = new THREE.Object3D();
  const cor = new THREE.Color();
  casas.forEach((c, i) => {
    o.rotation.y = c.rot;
    o.position.set(c.x, 1.6 * c.h, c.z);
    o.scale.set(c.s, c.h, 1);
    o.updateMatrix();
    parede.setMatrixAt(i, o.matrix);
    parede.setColorAt(i, cor.set(c.cor));
    o.position.y = 3.2 * c.h;
    o.scale.y = 1;
    o.updateMatrix();
    telhado.setMatrixAt(i, o.matrix);
    telhado.setColorAt(i, cor.set(c.telha));
  });
  g.add(parede, telhado);
  // Longe da área de sombra: não vale a passada extra.
  g.traverse((x) => (x.castShadow = false));
  return g;
}

function borderWalls(map: GameMap): THREE.Group {
  const g = new THREE.Group();
  const H = 6;
  const T = 0.5;
  const SEG = 8;
  const W = map.halfW;
  const D = map.halfD;
  const cap = std(0x8f877a, 0.9, 0);
  const pillarMat = std(0xb3a993, 0.9, 0);
  const steel = std(0x4a4f57, 0.5, 0.6);
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, shadow = true) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = shadow;
    m.receiveShadow = true;
    g.add(m);
  };
  const coil: number[] = [];
  let seg = 0;
  let last = -1;
  /** Um muro reto de `a` até `b` ao longo de x (alongX) ou de z, na linha `c` do outro eixo. */
  const run = (a: number, b: number, c: number, alongX: boolean) => {
    const at = (u: number, y: number, v = 0): [number, number, number] => (alongX ? [u, y, c + v] : [c + v, y, u]);
    for (let u = a; u < b - 0.01; u += SEG) {
      const len = Math.min(SEG, b - u);
      let v = (seg++ * 7 + 3) % 6;
      if (v === last) v = (v + 1) % 6;
      last = v;
      const [x, , z] = at(u + len / 2, 0);
      add(wallBox(alongX ? len : T, H, alongX ? T : len, SEG), muroMat(v), x, H / 2, z);
      add(new THREE.BoxGeometry(alongX ? len + 0.1 : T + 0.2, 0.2, alongX ? T + 0.2 : len + 0.1), cap, x, H + 0.1, z, false);
    }
    for (let u = a; u <= b + 0.01; u += SEG / 2) {
      const [x, , z] = at(u, 0);
      add(new THREE.BoxGeometry(alongX ? 0.45 : T + 0.3, H + 0.3, alongX ? T + 0.3 : 0.45), pillarMat, x, (H + 0.3) / 2, z);
      // Suporte da concertina: haste fina acima do pilar.
      const [sx, , sz] = at(u, 0);
      add(new THREE.BoxGeometry(0.06, 0.9, 0.06), steel, sx, H + 0.75, sz, false);
    }
    // Concertina: espiral de arame em cima do muro (linhas, um draw call para tudo).
    const R = 0.32;
    const pitch = 0.35;
    const steps = Math.ceil((b - a) / pitch) * 6;
    let prev = at(a, H + 0.6 + R, 0);
    for (let i = 1; i <= steps; i++) {
      const t = (i / 6) * Math.PI * 2;
      const u = a + (i / 6) * pitch;
      const p = at(u + Math.sin(t) * 0.05, H + 0.6 + Math.cos(t) * R, Math.sin(t) * R);
      coil.push(...prev, ...p);
      prev = p;
    }
  };
  run(-W - T, W + T, -D - T / 2, true);
  if (map.size === 'morro') run(-W - T, W + T, D + T / 2, true); // na cidade o norte é o mar
  for (const s of [-1, 1]) run(-D - T, D, s * (W + T / 2), false);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(coil, 3));
  g.add(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0x9aa0a8 })));
  return g;
}
