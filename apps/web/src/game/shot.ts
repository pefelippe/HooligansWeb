import { AVENIDAS, cityBlocks, RUAS_NS, type CharacterVisual, createFighter, DEFAULT_VISUAL, createMatch, createSim, DEFAULT_COMBAT_DATA, DUPLEX, duplexLayout, duplexPoint, EMOTES, findMove, type TeamSide, toMatchInfo, TORCIDAS, toSnapshot } from '@torcidas/shared';
import * as THREE from 'three';
import { CarViews } from './carViews';
import { CombatFx } from './fx';
import { CharacterView, EMOTE_CLIP } from './character';
import { createRenderer, NEAR } from './engine';
import { pixelRatioFor } from './quality';
import { aplicarHora, bakeEnvironment, followSun, SHADOW_FOOT, horaFixa, SHADOW_HELI, setShadowArea } from './sky';
import { ControlPoints } from './points';
import { buildScene } from './scene';
import { loadVeiculos } from './veiculosTripo';
import { loadVrmModel, vrmAsset, VrmFighter } from './vrmFighter';
import { outlineMaterial, toonMaterial } from './toon';
import { ArmasChao } from './armasChao';
import { weaponGeometry } from './weaponModels';
import { waterTime } from './water';

// Modo `?shot=orla|centro|sede|heli`: cena fixa, sem servidor nem HUD, para prints e medição de custo
// (scripts/shots.mjs). Quando termina, deixa o resultado em `window.__shot`.

const SEED = 20261209;
const MY_TEAM: TeamSide = 0;

type Shot = { cam: THREE.Vector3; look: THREE.Vector3; heli?: boolean };

/** `?shot=emotes-<torcida>`: folha transparente (linha = provocação, coluna = quadro) para a roda do T. Ver EMOTE_SHEET em ui/Game.tsx. */
async function emoteSheet(torcida: string): Promise<void> {
  await loadVrmModel();
  const a = vrmAsset()!;
  const t = TORCIDAS.find((x) => x.id === torcida)!;
  const CELL = 152;
  const COLS = 16;
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(CELL * COLS, CELL * EMOTES.length, false);
  renderer.autoClear = false;
  const scene = new THREE.Scene();
  const sun = new THREE.DirectionalLight(0xffffff, 2.6);
  sun.position.set(1.5, 3, 4);
  scene.add(sun, new THREE.HemisphereLight(0xffffff, 0x8a8fa8, 1.6));
  const camera = new THREE.PerspectiveCamera(24, 1, 0.1, 30);
  camera.position.set(0, 1.35, 5.6);
  camera.lookAt(0, 0.98, 0);
  renderer.setScissorTest(true);
  const secs: Record<string, number> = {};
  for (const [r, e] of EMOTES.entries()) {
    const v = new VrmFighter(a, new THREE.Color(t.cores[0]), new THREE.Color(t.cores[1]));
    v.setOutline(0xffffff);
    scene.add(v.object);
    const clip = EMOTE_CLIP[e]!;
    secs[e] = v.info(clip).duration;
    for (let i = 0; i < COLS; i++) {
      v.apply({ clip, time: (secs[e] * i) / COLS, speed: 1 }, i ? 1 / 60 : 1);
      renderer.setViewport(i * CELL, (EMOTES.length - 1 - r) * CELL, CELL, CELL);
      renderer.setScissor(i * CELL, (EMOTES.length - 1 - r) * CELL, CELL, CELL);
      renderer.render(scene, camera);
    }
    scene.remove(v.object);
  }
  (window as unknown as { __shot: unknown }).__shot = { name: `emotes-${torcida}`, secs, png: renderer.domElement.toDataURL('image/png') };
}

/** `?shot=veiculos`: cada veículo no meio de uma curva (linha de cima, de frente) e arrancando (embaixo, de lado). */
async function vehicleSheet(): Promise<void> {
  await loadVrmModel();
  const [W, H] = [480, 400];
  await loadVeiculos();
  const kinds = ['moto', 'moto', 'carro', 'tanque', 'helicoptero'] as const;
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(W * kinds.length, H * 2, false);
  renderer.setClearColor(0x8fb0c8);
  renderer.setScissorTest(true);
  const cam = new THREE.PerspectiveCamera(35, W / H, 0.05, 60);
  const sim = createSim([{ id: 'a', team: 0 }, { id: 'b', team: 0 }]);
  const base = sim.fighters.map((f) => toSnapshot(sim, f));
  for (const [i, kind] of kinds.entries())
    for (const row of [0, 1]) {
      const scene = new THREE.Scene();
      const sun = new THREE.DirectionalLight(0xffffff, 2.4);
      sun.position.set(1.5, 4, 3);
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x6d7076 }));
      scene.add(sun, new THREE.HemisphereLight(0xffffff, 0x8a8fa8, 1.5), floor);
      const cars = new CarViews(scene);
      const two = i === 1;
      const riders = kind === 'moto' ? base.slice(0, two ? 2 : 1).map((s, k) => ({ s, v: new CharacterView(`r${k}`, 0, '', true, true, { ...DEFAULT_VISUAL, personagem: two === (k === 0) ? 'trancas' : 'gei' }) })) : [];
      for (const r of riders) scene.add(r.v.root);
      const c = { id: 'c', kind, x: 0, z: 0, yaw: 0, speed: row ? 0 : 11, hp: 100, color: '#c8322b', seats: ['a', two ? 'b' : null], dead: false, team: 0 };
      for (let k = 0; k < 50; k++) {
        const dt = 1 / 60;
        if (row) c.speed += 11 * dt;
        else c.yaw += 0.75 * dt;
        c.x += Math.sin(c.yaw) * c.speed * dt;
        c.z += Math.cos(c.yaw) * c.speed * dt;
        cars.update([c], dt);
        for (const [seat, r] of riders.entries()) {
          r.v.riding = seat + 1;
          r.v.update(r.s, cam, dt);
          r.v.placeOn(cars.riderAnchor('c', seat)!);
        }
      }
      const far = { moto: 5.2, carro: 9.5, tanque: 15, helicoptero: 16 }[kind];
      const ang = c.yaw + (row ? Math.PI / 2 : 0.35);
      cam.position.set(c.x + Math.sin(ang) * far, 1.7, c.z + Math.cos(ang) * far);
      cam.lookAt(c.x, 1, c.z);
      renderer.setViewport(i * W, (1 - row) * H, W, H);
      renderer.setScissor(i * W, (1 - row) * H, W, H);
      renderer.render(scene, cam);
    }
  (window as unknown as { __shot: unknown }).__shot = { name: 'veiculos', png: renderer.domElement.toDataURL('image/png') };
}

/** `?shot=pegada`: a mão de perto com cada arma, dos dois lados (linha de baixo: mirando ou golpeando). */
async function gripSheet(): Promise<void> {
  await loadVrmModel();
  const CELL = 340;
  type Pose = Partial<ReturnType<typeof toSnapshot>>;
  const ids: Pose[] = [{ weapon: 'pistola' }, { weapon: 'revolver' }, { weapon: 'faca' }, { weapon: 'punhal' }, { weapon: 'taco' }, { weapon: 'cassetete' }, { weapon: 'barra' }, { weapon: 'garrafa' }, { weapon: 'caco' }, { weapon: 'soqueira' }, { inHand: 'bomba' }, { inHand: 'gas' }];
  const COLS = 6;
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(CELL * COLS, CELL * 4, false);
  renderer.setClearColor(0x8fb0c8);
  renderer.setScissorTest(true);
  const scene = new THREE.Scene();
  const sun = new THREE.DirectionalLight(0xffffff, 2.6);
  sun.position.set(1.5, 3, 4);
  scene.add(sun, new THREE.HemisphereLight(0xffffff, 0x8a8fa8, 1.6));
  const cam = new THREE.PerspectiveCamera(30, 1, 0.05, 30);
  const sim = createSim([{ id: 'a', team: 0 }]);
  const base = toSnapshot(sim, sim.fighters[0]!);
  for (const [i, e] of ids.entries())
    for (const lado of [0, 1]) {
      const gun = e.weapon === 'pistola' || e.weapon === 'revolver';
      const v = new CharacterView('a', 0, '', true, true);
      scene.add(v.root);
      for (let k = 0; k < 30; k++) v.update({ ...base, facing: 0, ...e, ...(gun ? { aiming: true } : {}) }, cam, 1 / 60);
      const p = v.gripWorld();
      cam.position.set(p.x + (lado ? (gun ? 0.9 : 0.1) : -1.1), p.y + (lado ? 0 : 0.25), p.z + (lado ? (gun ? 0.5 : 1.2) : 0.75));
      cam.lookAt(p);
      const row = Math.floor(i / COLS) * 2 + lado;
      renderer.setViewport((i % COLS) * CELL, (3 - row) * CELL, CELL, CELL);
      renderer.setScissor((i % COLS) * CELL, (3 - row) * CELL, CELL, CELL);
      renderer.render(scene, cam);
      scene.remove(v.root);
    }
  (window as unknown as { __shot: unknown }).__shot = { name: 'pegada', png: renderer.domElement.toDataURL('image/png') };
}

/** `?shot=personagens`: um por linha, nas poses que mais entortam o corpo; as três últimas são a mira para cima, reta e para baixo. */
async function personagemSheet(rosto: boolean): Promise<void> {
  await loadVrmModel();
  const [W, H] = [250, 330];
  type Pose = Partial<ReturnType<typeof toSnapshot>>;
  const poses: [Pose, number?][] = [
    [{}], [{ state: 'attack', move: 'punhos.l1', stateTick: 8 }], [{ state: 'attack', move: 'chute', stateTick: 10 }], [{ state: 'block' }], [{ state: 'knockdown', stateTick: 40, stateDuration: 70 }],
    [{ weapon: 'taco' }], [{ weapon: 'revolver', aiming: true }, -0.6], [{ weapon: 'revolver', aiming: true }, 0], [{ weapon: 'revolver', aiming: true }, 0.8],
  ];
  const quem = [{ personagem: 'barbudo' }, { personagem: 'gei' }, { personagem: 'trancas', pele: 'p5' }, { personagem: 'trancas', chapeu: 'palha', oculos: 'juliet', pescoco: 'cordaoOuro', extra: 'capa' }] as Partial<CharacterVisual>[];
  // `personagensRosto`: cada chapéu e óculos de perto.
  if (rosto) {
    const chapeus = ['bone', 'touca', 'bandana', 'palha', 'cangaceiro', 'cartola', 'capacete', 'coroa', 'chifre'] as const;
    const oculos = ['escuro', 'juliet', 'aviador', 'grau', 'tresD', 'coracao', 'estrela', 'bigode', 'escuro'] as const;
    poses.splice(0, poses.length, ...chapeus.map((): [Pose] => [{}]));
    quem.splice(0, quem.length, { personagem: 'trancas' }, { personagem: 'trancas' }, { personagem: 'gei' });
    Object.assign(quem, { vestir: (r: number, c: number): Partial<CharacterVisual> => (r === 0 ? { chapeu: chapeus[c]! } : { oculos: oculos[c]! }) });
  }
  const vestir = (quem as { vestir?: (r: number, c: number) => Partial<CharacterVisual> }).vestir;
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(W * poses.length, H * quem.length, false);
  renderer.setClearColor(0x8fb0c8);
  renderer.setScissorTest(true);
  const scene = new THREE.Scene();
  const sun = new THREE.DirectionalLight(0xffffff, 2.6);
  sun.position.set(1.5, 3, 4);
  scene.add(sun, new THREE.HemisphereLight(0xffffff, 0x8a8fa8, 1.6));
  const cam = new THREE.PerspectiveCamera(30, W / H, 0.05, 30);
  cam.position.set(0, 1.2, 4.6);
  cam.lookAt(0, 0.95, 0);
  if (rosto) {
    cam.position.set(0, 1.7, 2);
    cam.lookAt(0, 1.6, 0);
  }
  const sim = createSim([{ id: 'a', team: 0 }]);
  const base = { ...toSnapshot(sim, sim.fighters[0]!), pos: { x: 0, z: 0 } };
  for (const [r, visual] of quem.entries())
    for (const [c, [pose, mira]] of poses.entries()) {
      const v = new CharacterView('a', 0, '', true, true, { ...DEFAULT_VISUAL, ...visual, ...vestir?.(r, c) });
      v.aimPitch = mira ?? 0;
      scene.add(v.root);
      for (let k = 0; k < 60; k++) v.update({ ...base, facing: mira === undefined ? 0.5 : 1.3, ...pose }, cam, 1 / 60);
      renderer.setViewport(c * W, (quem.length - 1 - r) * H, W, H);
      renderer.setScissor(c * W, (quem.length - 1 - r) * H, W, H);
      renderer.render(scene, cam);
      scene.remove(v.root);
    }
  (window as unknown as { __shot: unknown }).__shot = { name: rosto ? 'personagensRosto' : 'personagens', png: renderer.domElement.toDataURL('image/png') };
}

export async function runShot(name: string, frames = 120): Promise<void> {
  if (name === 'veiculos') return vehicleSheet();
  if (name === 'pegada') return gripSheet();
  if (name.startsWith('personagens')) return personagemSheet(name === 'personagensRosto');
  if (name.startsWith('emotes-')) return emoteSheet(name.slice(7));
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;display:block';
  document.body.style.margin = '0';
  document.body.appendChild(canvas);
  await loadVrmModel();
  await document.fonts?.ready;

  // `morro*`: o mapa da fila Morro (o resto das cenas é na cidade).
  const match = name.startsWith('morro') ? createMatch('shot', SEED, null, 'morro', 'morro', null, [0, 1]) : createMatch('shot', SEED, null, 'briga', 'cidade');
  const map = match.map;
  const sd = map.sedes[MY_TEAM]!;
  const shots: Record<string, Shot> = {
    orla: { cam: new THREE.Vector3(-30, 7, map.halfD - 18), look: new THREE.Vector3(10, 1, map.halfD + 6) },
    // Como a foto da Beira-Mar: do alto, sobre o mar, olhando a praia e o paredão de prédios.
    orlaFoto: { cam: new THREE.Vector3(70, 55, map.halfD + 80), look: new THREE.Vector3(-30, 8, map.halfD - 40) },
    centro: { cam: new THREE.Vector3(-22, 9, -18), look: new THREE.Vector3(0, 1, 0) },
    sede: { cam: new THREE.Vector3(sd.area.x - sd.side * 26, 8, sd.area.z - 14), look: new THREE.Vector3(sd.area.x, 1.5, sd.area.z) },
    // Sede de longe e do alto: conferir que nada pisca (pinturas do chão, faixas, vidro).
    'sede-30': { cam: new THREE.Vector3(sd.area.x - sd.side * 30, 14, sd.area.z - 22), look: new THREE.Vector3(sd.area.x, 0, sd.area.z) },
    'sede-heli': { cam: new THREE.Vector3(sd.area.x - sd.side * 40, 100, sd.area.z - 50), look: new THREE.Vector3(sd.area.x, 0, sd.area.z), heli: true },
    heli: { cam: new THREE.Vector3(0, 100, -70), look: new THREE.Vector3(0, 0, 30), heli: true },
  };
  // Espigão visto da areia e as torres da Beira-Mar vistas da calçada.
  const esp = map.decor?.find((d) => d.kind === 'espigao');
  if (esp) shots.espigao = { cam: new THREE.Vector3(esp.x + 7, 4, esp.z - esp.d / 2 - 6), look: new THREE.Vector3(esp.x, 1, esp.z + 10) };
  const tr = map.boxes.find((b) => b.kind === 'predio' && b.modelo);
  // Barraca do Espigão (dominação da praia) e os quarteirões de casas de Pacajus.
  const praia = map.decor?.find((d) => d.kind === 'barraca-praia');
  if (praia) shots.barraca = { cam: new THREE.Vector3(praia.x - 16, 7, praia.z + 22), look: new THREE.Vector3(praia.x, 1.5, praia.z) };
  shots.pacajus = { cam: new THREE.Vector3(-map.halfW + 30, 55, -map.halfD + 10), look: new THREE.Vector3(-map.halfW + 120, 0, -map.halfD + 100) };
  // Ponta oeste da orla (Paracuru), que também virou torres.
  shots.orlaOeste = { cam: new THREE.Vector3(map.halfW - 20, 45, map.halfD - 150), look: new THREE.Vector3(map.halfW - 120, 10, map.halfD - 30) };
  if (tr) shots.torres = { cam: new THREE.Vector3(tr.x + 30, 12, tr.z + 40), look: new THREE.Vector3(tr.x - 10, 25, tr.z) };
  // Sede por andar: fachada, depósito, recreação e a vista do mirante.
  // A base do morro não tem duplex: estas câmeras só valem na cidade.
  const lote = sd.duplex ?? { ...sd.area, hw: DUPLEX.minLen / 2, hd: DUPLEX.minDep / 2 };
  const sl = duplexLayout(lote.hw * 2, lote.hd * 2);
  const na = (d: number, y: number, e: number) => {
    const p = duplexPoint(lote, sd.side, d, e);
    return new THREE.Vector3(p.x, y, p.z);
  };
  const { galpao: sg, ec: se } = sl;
  shots.morroFora = { cam: na(sg.d0 - 24, 5, se + 14), look: na(sg.d0 + 8, 5, se) };
  shots.morroDeposito = { cam: na(sg.d0 + 3, 6.6, sg.e1 - 12), look: na(sg.d1 - 4, 5, se - 8) };
  shots.morroLazer = { cam: na(sg.d0 + 1, 13.5, sg.e1 - 1), look: na(sg.d1 - 8, 8.5, se - 8) };
  shots.morroMirante = { cam: na(sg.d0 + 6, 12, se - 10), look: na(sg.d1 - 4, 11, sg.e1 - 4) };
  // Ruas: a frente da sede, um cruzamento, a calçada de perto, o estacionamento e o shopping.
  const cruz = { x: RUAS_NS[1]!.x, z: AVENIDAS[3]!.z };
  const mall = map.boxes.find((b) => b.marco === 'shopping');
  shots.ruaSede = { cam: na(-11, 2.6, se + 22), look: na(-6, 2.5, se - 14) };
  shots.ruaCruz = { cam: new THREE.Vector3(cruz.x + 3, 3, cruz.z - 22), look: new THREE.Vector3(cruz.x - 1, 2.6, cruz.z + 10) };
  shots.ruaAlto = { cam: new THREE.Vector3(cruz.x + 26, 42, cruz.z - 44), look: new THREE.Vector3(cruz.x, 0, cruz.z), heli: true };
  if (mall) {
    shots.ruaShopping = { cam: new THREE.Vector3(mall.x + 24, 2.6, mall.z - 42), look: new THREE.Vector3(mall.x - 4, 6, mall.z - 12) };
    shots.ruaFrente = { cam: new THREE.Vector3(mall.x - 6, 3, mall.z - 52), look: new THREE.Vector3(mall.x - 3, 7, mall.z) };
    shots.ruaVagas = { cam: new THREE.Vector3(mall.x - 2, 4, mall.z - 27), look: new THREE.Vector3(mall.x + 22, 0.5, mall.z - 42) };
    shots.shoppingAlto = { cam: new THREE.Vector3(mall.x - 90, 70, mall.z - 140), look: new THREE.Vector3(mall.x, 0, mall.z - 30) };
  }
  const coluna = map.boxes.find((b) => b.marco === 'coluna');
  if (coluna) shots.ruaFerreira = { cam: new THREE.Vector3(coluna.x + 14, 4.5, coluna.z - 36), look: new THREE.Vector3(coluna.x - 1, 5, coluna.z + 6) };
  const dragao = map.boxes.find((b) => b.marco === 'dragao');
  if (dragao) shots.ruaDragao = { cam: new THREE.Vector3(dragao.x - 8, 9, dragao.z - 48), look: new THREE.Vector3(dragao.x - 15, 4, dragao.z) };
  for (const [nome, c, r] of [['ruaNautico', 4, 0], ['ruaRaimundao', 7, 4], ['ruaCaju', 3, 7], ['ruaParque', 0, 3]] as const) {
    const q = cityBlocks().find((b) => b.c === c && b.r === r)!;
    const p = { x: q.x, z: q.z - 10 };
    shots[nome] = { cam: new THREE.Vector3(p.x + 20, 12, p.z - 34), look: new THREE.Vector3(p.x, 2, p.z + 8) };
  }
  // Um quarteirão comum de cada região, do alto.
  for (const [nome, i] of [['ruaParacuru', 15], ['ruaPousada', 14], ['ruaMercado', 38], ['ruaPracinha', 49], ['ruaCaucaia', 39], ['ruaPacajus', 52], ['ruaAquiraz', 17], ['ruaBeira', 11]] as const) {
    const q = cityBlocks().find((b) => b.r * 8 + b.c === i)!;
    shots[nome] = { cam: new THREE.Vector3(q.x + 50, 34, q.z - 62), look: new THREE.Vector3(q.x, 0, q.z), heli: true };
  }
  if (map.size === 'cidade') {
    const st = map.stadium;
    shots.ruaCastelao = { cam: new THREE.Vector3(st.x + 14, 2.6, st.z - 88), look: new THREE.Vector3(st.x, 9, st.z - 40) };
    shots.ruaCastelaoTunel = { cam: new THREE.Vector3(st.x + 1, 2.4, st.z - 60), look: new THREE.Vector3(st.x, 3, st.z) };
    shots.ruaCastelaoDentro = { cam: new THREE.Vector3(st.x - 26, 2.4, st.z - 10), look: new THREE.Vector3(st.x + 20, 8, st.z + 8) };
    shots.ruaCastelaoAlto = { cam: new THREE.Vector3(st.x + 40, 85, st.z - 105), look: new THREE.Vector3(st.x, 0, st.z - 8), heli: true };
  }
  if (dragao) shots.ruaTudo = { cam: new THREE.Vector3(0, 100, -330), look: new THREE.Vector3(0, 0, -200), heli: true };
  // Busto da sede, de perto e sem lutadores na frente.
  const bl = duplexLayout(lote.hw * 2, lote.hd * 2).busto;
  const bp = duplexPoint(lote, sd.side, bl.d, bl.e);
  shots.busto = { cam: new THREE.Vector3(bp.x - sd.side * 4, 2.3, bp.z + 1.6), look: new THREE.Vector3(bp.x, 1.5, bp.z) };
  // Golpes lado a lado no momento do impacto: jab, direto, gancho, chute, bloqueio e parado.
  shots.golpes = { cam: new THREE.Vector3(0, 1.8, -12.6), look: new THREE.Vector3(0, 1, -18) };
  // Rua na altura do jogador: a árvore de calçada mais perto do centro, vista da pista; e o muro da borda.
  const tree = [...(map.decor ?? [])].filter((d) => d.kind === 'arvore').sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))[0] ?? { x: 0, z: 0 };
  shots.rua = { cam: new THREE.Vector3(tree.x + 11, 2.4, tree.z - 9), look: new THREE.Vector3(tree.x - 6, 2.2, tree.z + 4) };
  const dl = map.controlPoints.find((c) => c.id === 'lagoa')?.label ?? { x: 0, z: 0 };
  shots.lagoa = { cam: new THREE.Vector3(dl.x - 20, 4.5, dl.z - 3), look: new THREE.Vector3(dl.x + 4, 0, dl.z - 25) };
  shots.lagoaPerto = { cam: new THREE.Vector3(dl.x + 11, 2.2, dl.z - 12), look: new THREE.Vector3(dl.x + 4, 0.4, dl.z - 24) };
  shots.lagoaCruz = { cam: new THREE.Vector3(dl.x - 3, 2.4, dl.z - 19), look: new THREE.Vector3(dl.x - 8, 1.6, dl.z - 26) };
  shots.muro = { cam: new THREE.Vector3(-14, 2.4, -map.halfD + 13), look: new THREE.Vector3(4, 3, -map.halfD) };
  shots.portao = { cam: new THREE.Vector3(sd.area.x - sd.side * 47, 2.6, sd.area.z), look: new THREE.Vector3(sd.area.x, 2, sd.area.z) };
  // Morro: saindo do portão da sede, os carros de perto, o Castelão pela avenida e do alto.
  // Invasão: a base rival aberta, de fora e de dentro.
  if (name.startsWith('morroInvasao')) {
    const r = map.sedes[1]!;
    const p = (d: number, y: number, e: number) => {
      return new THREE.Vector3(r.area.x + r.side * (d - r.area.hw), y, r.area.z + r.side * e);
    };
    shots.morroInvasao = { cam: p(-13, 3.2, 3), look: p(8, 1, 0) };
    shots.morroInvasaoDentro = { cam: p(3, 2.6, 6), look: p(16, 1.4, 0) };
    const i = map.controlPoints.findIndex((c) => c.sede === 1);
    match.morro!.active = i;
    Object.assign(match.points[i]!, { owner: 1, capTeam: 1, progress: 0.6 });
  }
  shots.morro = { cam: new THREE.Vector3(-72, 3, -104), look: new THREE.Vector3(-20, 6, -40) };
  shots.morroOeste = { cam: new THREE.Vector3(62, 5, -62), look: new THREE.Vector3(84, 1, -32) };
  shots.morroGramado = { cam: new THREE.Vector3(-26, 5, -8), look: new THREE.Vector3(4, 3, 2) };
  shots.morroRuas = { cam: new THREE.Vector3(14, 28, -102), look: new THREE.Vector3(60, 0, -58), heli: true };
  shots.morroFora = { cam: new THREE.Vector3(20, 5, 66), look: new THREE.Vector3(-4, 8, 36), heli: true };
  shots.morroCadeiras = { cam: new THREE.Vector3(6, 2, -14), look: new THREE.Vector3(12, 2.4, -24) };
  shots.morroEntrada = { cam: new THREE.Vector3(-88, 2.6, -3), look: new THREE.Vector3(-110, 2.6, 1) };
  shots.morroVagas = { cam: new THREE.Vector3(33, 4, -83), look: new THREE.Vector3(10, 3, -50) };
  shots.morroBairro = { cam: new THREE.Vector3(60, 55, -60), look: new THREE.Vector3(150, 0, -150), heli: true };
  shots.morroTunel = { cam: new THREE.Vector3(-3, 3, -66), look: new THREE.Vector3(0, 3, -40) };
  shots.morroAlto = { cam: new THREE.Vector3(0, 125, -145), look: new THREE.Vector3(0, 0, -20), heli: true };
  shots.morroCamp = { cam: new THREE.Vector3(-66, 4, 5), look: new THREE.Vector3(-100, 2, 0) };
  shots.morroCampAlto = { cam: new THREE.Vector3(-66, 22, 28), look: new THREE.Vector3(-104, 0, 0) };
  shots.morroCampDentro = { cam: new THREE.Vector3(-102, 2.6, -3), look: new THREE.Vector3(-72, 2, 0) };
  shots.morroCeu = { cam: new THREE.Vector3(-20, 2, -90), look: new THREE.Vector3(-60, 24, -108) };
  shots.morroCeuNorte = { cam: new THREE.Vector3(0, 2, -100), look: new THREE.Vector3(10, 22, -20) };
  shots.morroBorda = { cam: new THREE.Vector3(-99, 5, 60), look: new THREE.Vector3(-60, 6, -20) };
  // Fundo da tela inicial (public/menu/fundo-<modo>.webp): a Arena, o centro e a praia, na altura de quem está na rua.
  shots.cidadeMenu = { cam: new THREE.Vector3(-13, 1.9, -24), look: new THREE.Vector3(-9, 5.2, 14) };
  shots.orlaMenu = { cam: new THREE.Vector3(-34, 2.2, map.halfD - 8), look: new THREE.Vector3(-4, 4.6, map.halfD + 1) };
  // Os lugares do mapa rápido, na altura de quem chega neles.
  shots.morroArma = { cam: new THREE.Vector3(-4, 2.6, 9), look: new THREE.Vector3(0, 1, 15.5) };
  shots.morroFundo = { cam: new THREE.Vector3(-60, 8, 154), look: new THREE.Vector3(10, 3, 140) };
  shots.morroMenu = { cam: new THREE.Vector3(1, 1.9, -13), look: new THREE.Vector3(1, 5.2, 30) };
  shots.arsenal = { cam: new THREE.Vector3(0, 20.2, -14.8), look: new THREE.Vector3(0, 20.1, -18) };
  for (const n of ['movimento', 'movimento2', 'movimento3']) shots[n] = { cam: new THREE.Vector3(0, 21, -10.5), look: new THREE.Vector3(0, 21, -18) };
  const GOLPES = ['punhos.l1', 'punhos.l2', 'punhos.l3', 'chute', 'block', 'idle'];
  const only = /^(morro|rua)[A-Z]/.test(name) || ['arsenal', 'busto', 'lagoa', 'lagoaPerto', 'lagoaCruz', 'rua', 'muro', 'portao', 'morroCarros', 'morroEstadio', 'morroAlto', 'morroMenu', 'cidadeMenu', 'orlaMenu'].includes(name) || name.startsWith('movimento') ? 0 : name === 'golpes' ? GOLPES.length : name === 'multidao' ? 80 : 10;
  // "fx": o centro com os efeitos do bloco C no ar (faísca, rastro, confete, fogos, destroços, derrapagem).
  shots.pecas = shots.pecas2 = shots.armas = { cam: new THREE.Vector3(0, 1.6, -15), look: new THREE.Vector3(0, 1.05, -18) };
  shots.armas2 = shots.cura = { cam: new THREE.Vector3(0, 2.6, -12.4), look: new THREE.Vector3(0, 1, -19) };
  shots.estados = { cam: new THREE.Vector3(0, 3.6, -11.6), look: new THREE.Vector3(0, 0.9, -19) };
  for (const n of ['pulo', 'corrida', 'apanha', 'chuta']) shots[n] = { cam: new THREE.Vector3(0, 2.2, -10.5), look: new THREE.Vector3(0, 1.3, -18) };
  const s = shots[name] ?? shots.centro!;
  const withFx = name === 'fx';

  const renderer = createRenderer(canvas);
  const camera = new THREE.PerspectiveCamera(65, 1, NEAR, 300);
  const resize = () => {
    renderer.setPixelRatio(pixelRatioFor(0, innerWidth, innerHeight));
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  };
  resize();
  const { scene, sun, rig } = buildScene(map, MY_TEAM);
  bakeEnvironment(renderer, scene);
  aplicarHora(rig, scene, renderer, horaFixa() ?? 0.38);
  for (const c of scene.children) c.userData.src ??= 'cena';
  const points = new ControlPoints(scene, map, MY_TEAM);
  for (const c of scene.children) {
    c.userData.src ??= 'dominacoes';
    if (name.endsWith('Menu') && c.userData.src === 'dominacoes') c.scale.setScalar(0);
  }
  const combat = withFx ? new CombatFx(scene) : null;
  const cars = new CarViews(scene, map.boxes, combat);
  const info = toMatchInfo(match, null);
  // Carro derrapando de lado na frente da câmera (gera fumaça e marca de pneu de verdade).
  const drift = withFx ? info.cars?.find((c) => c.kind === 'carro') : undefined;
  if (drift) Object.assign(drift, { x: s.look.x + 6, z: s.look.z - 8, yaw: 0, speed: 10 });

  // Briga de 10 bots (5 × 5) no ponto para onde a câmera olha.
  const fx = s.look.x;
  const fz = s.look.z;
  const sim = createSim([]);
  const views: CharacterView[] = [];
  for (let i = 0; i < only; i++) {
    const team = (i % 2) as TeamSide;
    const a = (i / 10) * Math.PI * 2;
    // `multidao`: 80 lutadores, dois terços fora da tela (como na cidade cheia).
    const r = name === 'multidao' ? 3 + Math.floor(i / 10) * 8 : 3;
    const f = createFighter({ id: `bot${i}`, team, pos: { x: fx + Math.cos(a) * r, z: fz + Math.sin(a) * r }, facing: a + Math.PI });
    sim.fighters.push(f);
  }
  const snaps = sim.fighters.map((f) => toSnapshot(sim, f));
  if (name === 'golpes')
    for (const [i, g] of GOLPES.entries()) {
      const def = findMove(DEFAULT_COMBAT_DATA, g);
      const pose = def ? { state: 'attack' as const, move: g, stateTick: def.startup + 1 } : { state: g as 'block' | 'idle' };
      Object.assign(snaps[i]!, pose, { pos: { x: (2.5 - i) * 2, z: -18 }, facing: 0.6 });
    }
  // Fila parada de frente: `estados` (o que a briga usa além dos golpes), `armas` (mão de perto e o piloto da moto) e `pecas` (o que o editor põe no boneco).
  const PECAS: Partial<CharacterVisual>[] = [{ oculos: 'escuro', pele: 'p0' }, { oculos: 'juliet', pele: 'p9', corTenis: 'vermelho' }, { pescoco: 'cordaoOuro', pele: 'p5' }, { pescoco: 'gravata' }, { oculos: 'coracao', corBaixo: 'azul' }, { extra: 'boia' }, { extra: 'asas' }, { extra: 'capa' }, { extra: 'mochila' }, { extra: 'pochete' }];
  const ESTADOS = [
    { weapon: 'taco' }, { weapon: 'taco', state: 'attack', move: 'taco.l1' }, { weapon: 'faca' }, { weapon: 'pistola', aiming: true }, { state: 'block' },
    { state: 'dodge', dodgeKind: 'roll', stateTick: 12 }, { state: 'knockdown', stateTick: 30, stateDuration: 70 }, { state: 'getup', stateTick: 6, stateDuration: 20 }, { water: 'fundo' }, { state: 'healing' },
  ] as Partial<(typeof snaps)[number]>[];
  // Cura: cada um num instante do curativo.
  const CURA = Array.from({ length: 10 }, (_, i) => ({ state: 'healing', stateTick: 8 + i * 12, stateDuration: 120 })) as typeof ESTADOS;
  const ARMAS = [{ weapon: 'taco' }, { weapon: 'faca' }, { weapon: 'pistola', aiming: true }, { inHand: 'bomba' }, {}] as typeof ESTADOS;
  const ARMAS2 = [{ weapon: 'soqueira' }, { weapon: 'garrafa' }, { weapon: 'caco' }, { weapon: 'punhal' }, { weapon: 'cassetete' }, { weapon: 'barra' }, { weapon: 'revolver', aiming: true }, { inHand: 'gas' }, { weapon: 'revolver' }, { weapon: 'taco' }] as typeof ESTADOS;
  const pecas = name.startsWith('pecas') || name === 'armas';
  const fila = pecas || name === 'estados' || name === 'cura' || name === 'armas2';
  if (fila)
    for (const [i, f] of snaps.entries()) {
      const e = name === 'estados' ? ESTADOS[i]! : name === 'cura' ? CURA[i]! : name === 'armas2' ? ARMAS2[i]! : name === 'armas' ? (ARMAS[i] ?? {}) : {};
      const def = e.move ? findMove(DEFAULT_COMBAT_DATA, e.move) : null;
      Object.assign(f, e, def ? { stateTick: def.startup + 1 } : {}, { pos: { x: (2 - (i % 5)) * (pecas ? 1.25 : 2.2), z: pecas ? (i < 5 === (name !== 'pecas2') ? -18 : 60) : i < 5 ? -18 : -20.6 }, facing: name === 'armas' ? 0.9 : pecas && i > 5 && i < 9 ? 2.6 : 0.35 });
    }
  for (const [i, f] of snaps.entries()) {
    const v = new CharacterView(f.id, f.team, f.id, f.id === 'bot0', f.team === MY_TEAM, pecas ? { ...DEFAULT_VISUAL, ...(name === 'armas' ? {} : PECAS[i]!) } : undefined);
    if (name === 'armas' && i === 4) v.riding = 1;
    views.push(v);
    scene.add(v.root);
  }

  // `movimento`: cada linha é um clipe e cada coluna um instante dele (só no boneco de esqueleto redirecionado).
  const strip = name.startsWith('movimento') ? vrmAsset() : null;
  if (strip) {
    const rows = name === 'movimento' ? ['Punch_Jab', 'Punch_Cross', 'Melee_Hook', 'Kick'] : name === 'movimento2' ? ['Hit_Head', 'Hit_Chest', 'Hit_Stomach', 'Hit_Side'] : ['Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Jump'];
    for (const [r, clip] of rows.entries())
      for (let i = 0; i < 8; i++) {
        const v = new VrmFighter(strip, new THREE.Color('#1f3f7a'), new THREE.Color('#ffffff'));
        v.apply({ clip, time: (v.info(clip).duration * i) / 7.01, speed: 1 }, 1 / 60);
        v.object.position.set((3.5 - i) * 2.1, 20 + (1.5 - r) * 2.2, -18);
        v.object.rotation.y = -1.1;
        scene.add(v.object);
      }
  }
  if (name.startsWith('morro')) new ArmasChao(scene).update(match.armas.map((a) => ({ arma: a.arma, ...a.pos })), 600);
  // `arsenal`: todas as armas soltas, de perto.
  if (name === 'arsenal')
    for (const [i, id] of [...Object.keys(DEFAULT_COMBAT_DATA.weapons).filter((w) => w !== 'punhos'), 'bomba', 'gas', 'curativo'].entries()) {
      const geo = weaponGeometry(id)!;
      const grande = ['taco', 'barra', 'cassetete'].includes(id);
      const g = new THREE.Group();
      g.add(new THREE.Mesh(geo, Object.assign(toonMaterial(0xffffff), { vertexColors: true })), new THREE.Mesh(geo, outlineMaterial(0x12141b, true)));
      g.scale.setScalar(grande ? 1.1 : 3);
      g.position.set(2.4 - (i % 5) * 1.2, 21.1 - Math.floor(i / 5) * 1.05, -18);
      g.rotation.set(0.25, -1.15, 0);
      scene.add(g);
    }
  for (const c of scene.children) c.userData.src ??= 'lutadores';
  camera.position.copy(s.cam);
  camera.lookAt(s.look);
  setShadowArea(sun, s.heli ? SHADOW_HELI : SHADOW_FOOT);
  followSun(sun, s.look.x, s.look.z);

  let frame = 0;
  const BASE = fx + 9;
  const still = { state: 'idle' as const, airborne: false, y: 0, stateTick: 0 };
  const plays: Record<string, (f: (typeof snaps)[number], t: number, i: number) => void> = {
    // Pulo com a gravidade do jogo (6,5 m/s, 24 m/s²) e a chegada.
    pulo: (f, t, i) => {
      const s = t / 60;
      const y = Math.max(0, 6.5 * s - 12 * s * s);
      Object.assign(f, still, { airborne: t > 0 && y > 0, y, pos: { x: BASE - i * 2, z: fz }, facing: 0.9 });
    },
    corrida: (f, t, i) => Object.assign(f, still, { running: true, pos: { x: BASE - i * 2 + (t - i * 4) * (7 / 60), z: fz }, facing: Math.PI / 2 }),
    apanha: (f, t, i) => Object.assign(f, still, t < 22 ? { state: 'hitstun', stateTick: t, stateDuration: 22 } : {}, { pos: { x: BASE - i * 2, z: fz }, facing: 0.9 }),
    chuta: (f, t, i) => Object.assign(f, still, t > 0 && t <= 32 ? { state: 'attack', move: 'chute', stateTick: t } : {}, { pos: { x: BASE - i * 2, z: fz }, facing: 0.9 }),
  };
  const play = plays[name];
  const step = (dt: number) => {
    frame++;
    if (drift && frame < 60) drift.x -= 9 * dt;
    // Foguete leva 0,8 s: sai no 1º frame para estourar junto com o resto (congela no 60º).
    if (combat && frame === 1) combat.firework(new THREE.Vector3(s.look.x, 0, s.look.z + 10), new THREE.Vector3(s.look.x + 2, 14, s.look.z + 12), '#ffd23f');
    if (combat && frame === 46) {
      const a = views[0]!.root.position;
      const b = views[5]!.root.position;
      combat.spark(views[5]!.root, '#ffb020', 24);
      combat.trail(a, b, '#ffb84a');
      combat.confetti(new THREE.Vector3(s.look.x - 3, 1.5, s.look.z + 2), ['#ffd23f', '#1f3f7a', '#ffffff']);
      cars.debris({ x: s.look.x - 8, z: s.look.z + 4 });
    }
    if (frame < 60) combat?.update(dt);
    for (const [i, v] of views.entries()) {
      if (play) {
        // Congela cada um 4 ticks depois do anterior: a fila mostra a sequência inteira, com as passagens.
        const t = frame - 20;
        if (t > i * 4) continue;
        play(snaps[i]!, Math.max(0, t), i);
      }
      v.update(snaps[i]!, camera, dt);
    }
    cars.update(info.cars, dt);
    points.update(info.points, performance.now(), camera.position);
    waterTime.value = 12;
    renderer.render(scene, camera);
  };
  // Aquece (compila shaders) antes de medir.
  for (let i = 0; i < 10; i++) step(1 / 60);
  for (const c of scene.children) c.userData.src ??= 'carros';
  await new Promise<void>((done) => {
    let n = 0;
    let t0 = 0;
    const tick = (now: number) => {
      if (n === 0) t0 = now;
      step(1 / 60);
      if (++n <= frames) requestAnimationFrame(tick);
      else {
        const ms = (now - t0) / frames;
        const calls = renderer.info.render.calls;
        const tris = renderer.info.render.triangles;
        // Só a passada principal (sem o mapa de sombra), para separar o custo da sombra.
        renderer.shadowMap.autoUpdate = false;
        renderer.render(scene, camera);
        renderer.shadowMap.autoUpdate = true;
        const mainCalls = renderer.info.render.calls;
        const mainTris = renderer.info.render.triangles;
        // Quem tem mais peças desenháveis (por filho direto da cena).
        const census: Record<string, number> = {};
        for (const c of scene.children) {
          let n = 0;
          let t = 0;
          c.traverseVisible((o) => {
            if ((o as THREE.Mesh).isMesh || (o as THREE.Sprite).isSprite || (o as THREE.Line).isLine || (o as THREE.Points).isPoints) n++;
            const g = (o as THREE.Mesh).isMesh ? (o as THREE.Mesh).geometry : null;
            if (g) t += ((g.index?.count ?? g.attributes.position?.count ?? 0) / 3) * ((o as THREE.InstancedMesh).count ?? 1);
          });
          const k = `${String(c.userData.src)}:${c.type}`;
          if (n) census[k] = (census[k] ?? 0) + n;
          if (t) census[`${k} tris`] = (census[`${k} tris`] ?? 0) + Math.round(t);
        }
        // Triângulos do cenário por material (o que pesa no chão da cidade).
        const byMat: Record<string, number> = {};
        for (const c of scene.children) {
          const m = c as THREE.Mesh;
          if (c.userData.src !== 'cena' || !m.isMesh) continue;
          const mat = m.material as THREE.Material & { map?: THREE.Texture | null; color?: THREE.Color };
          const k = `${mat.type}|${String(mat.userData.pbr ?? '')}|${mat.vertexColors ? 'vc' : (mat.color?.getHexString() ?? '')}|${mat.map ? 'tex' : ''}`;
          byMat[k] = (byMat[k] ?? 0) + Math.round((m.geometry.index?.count ?? m.geometry.attributes.position!.count) / 3);
        }
        (window as unknown as { __shot: unknown }).__shot = {
          byMat,
          // Peças de um lutador (o que custa draw call nele).
          fighter: (() => {
            const out: string[] = [];
            views[0]?.root.traverseVisible((o) => {
              const m = o as THREE.Mesh;
              if (m.isMesh || (o as THREE.Sprite).isSprite) out.push(`${o.type}:${o.name}:${(m.material as THREE.Material).type}:${(m.material as THREE.Material).visible}`);
            });
            return out;
          })(),
          name,
          fps: Math.round(1000 / ms),
          ms: Math.round(ms * 10) / 10,
          calls,
          tris,
          mainCalls,
          mainTris,
          census,
          w: innerWidth,
          h: innerHeight,
          pixelRatio: renderer.getPixelRatio(),
        };
        done();
      }
    };
    requestAnimationFrame(tick);
  });
}
