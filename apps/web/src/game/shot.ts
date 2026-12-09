import { createFighter, createMatch, createSim, type TeamSide, toMatchInfo, toSnapshot } from '@torcidas/shared';
import * as THREE from 'three';
import { CarViews } from './carViews';
import { CharacterView } from './character';
import { createRenderer } from './engine';
import { ControlPoints } from './points';
import { buildScene } from './scene';
import { loadVrmModel } from './vrmFighter';

// Modo `?shot=orla|centro|sede|heli`: cena fixa, sem servidor nem HUD, para prints e medição de custo
// (scripts/shots.mjs). Quando termina, deixa o resultado em `window.__shot`.

const SEED = 20261209;
const MY_TEAM: TeamSide = 0;

type Shot = { cam: THREE.Vector3; look: THREE.Vector3; heli?: boolean };

export async function runShot(name: string, frames = 120): Promise<void> {
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;display:block';
  document.body.style.margin = '0';
  document.body.appendChild(canvas);
  await loadVrmModel();
  await document.fonts?.ready;

  const match = createMatch('shot', SEED, null, 'briga', 'cidade');
  const map = match.map;
  const sd = map.sedes[MY_TEAM]!;
  const shots: Record<string, Shot> = {
    orla: { cam: new THREE.Vector3(-30, 7, map.halfD - 18), look: new THREE.Vector3(10, 1, map.halfD + 6) },
    centro: { cam: new THREE.Vector3(-22, 9, -18), look: new THREE.Vector3(0, 1, 0) },
    sede: { cam: new THREE.Vector3(sd.area.x - sd.side * 26, 8, sd.area.z - 14), look: new THREE.Vector3(sd.area.x, 1.5, sd.area.z) },
    heli: { cam: new THREE.Vector3(0, 100, -70), look: new THREE.Vector3(0, 0, 30), heli: true },
  };
  const s = shots[name] ?? shots.centro!;

  const renderer = createRenderer(canvas);
  const camera = new THREE.PerspectiveCamera(65, 1, 0.1, 300);
  const resize = () => {
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  };
  resize();
  const { scene, sun } = buildScene(map, MY_TEAM);
  for (const c of scene.children) c.userData.src ??= 'cena';
  const points = new ControlPoints(scene, map, MY_TEAM);
  for (const c of scene.children) c.userData.src ??= 'dominacoes';
  const cars = new CarViews(scene, map.boxes);
  const info = toMatchInfo(match, null);

  // Briga de 10 bots (5 × 5) no ponto para onde a câmera olha.
  const fx = s.look.x;
  const fz = s.look.z;
  const sim = createSim([]);
  const views: CharacterView[] = [];
  for (let i = 0; i < 10; i++) {
    const team = (i % 2) as TeamSide;
    const a = (i / 10) * Math.PI * 2;
    const f = createFighter({ id: `bot${i}`, team, pos: { x: fx + Math.cos(a) * 3, z: fz + Math.sin(a) * 3 }, facing: a + Math.PI });
    sim.fighters.push(f);
  }
  const snaps = sim.fighters.map((f) => toSnapshot(sim, f));
  for (const f of snaps) {
    const v = new CharacterView(f.id, f.team, f.id, f.id === 'bot0', f.team === MY_TEAM);
    views.push(v);
    scene.add(v.root);
  }

  for (const c of scene.children) c.userData.src ??= 'lutadores';
  camera.position.copy(s.cam);
  camera.lookAt(s.look);
  sun.position.set(s.look.x - 25, 40, s.look.z - 20);
  sun.target.position.set(s.look.x, 0, s.look.z);
  sun.target.updateMatrixWorld();

  const step = (dt: number) => {
    for (const [i, v] of views.entries()) v.update(snaps[i]!, camera, dt);
    cars.update(info.cars, dt);
    points.update(info.points, performance.now());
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
        // Quem tem mais peças desenháveis (por filho direto da cena).
        const census: Record<string, number> = {};
        for (const c of scene.children) {
          let n = 0;
          c.traverseVisible((o) => {
            if ((o as THREE.Mesh).isMesh || (o as THREE.Sprite).isSprite || (o as THREE.Line).isLine || (o as THREE.Points).isPoints) n++;
          });
          const k = `${String(c.userData.src)}:${c.type}`;
          if (n) census[k] = (census[k] ?? 0) + n;
        }
        (window as unknown as { __shot: unknown }).__shot = {
          name,
          fps: Math.round(1000 / ms),
          ms: Math.round(ms * 10) / 10,
          calls,
          tris,
          mainCalls,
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
