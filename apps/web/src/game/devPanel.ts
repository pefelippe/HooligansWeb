import GUI from 'lil-gui';
import type { DevCmd, VehicleKind } from '@torcidas/shared';
import type * as THREE from 'three';
import { horaFixa, type SkyRig } from './sky';

// Painel de dev (F2 no `pnpm dev` ou `?dev`, carregado sob demanda: não entra no bundle de produção).
// Hora do dia troca na próxima partida/recarga (guardada no navegador); o resto vale na hora, mas só
// com a hora travada (no ciclo, cada frame reescreve as cores).

export function openDevPanel(renderer: THREE.WebGLRenderer, scene: THREE.Scene, rig: SkyRig, mandar: (cmd: DevCmd, kind?: VehicleKind) => void): () => void {
  const gui = new GUI({ title: 'Dev (F2)' });
  const jogo = gui.addFolder('Partida');
  const botao = (nome: string, cmd: DevCmd, kind?: VehicleKind) => jogo.add({ f: () => mandar(cmd, kind) }, 'f').name(nome);
  botao('Voar / pousar (X)', 'voar');
  botao('Vida cheia', 'vida');
  botao('+ $5000', 'grana');
  for (const [nome, kind] of [['Carro', 'carro'], ['Moto', 'moto'], ['Bicicleta', 'bicicleta'], ['Kombi', 'van'], ['Tanque', 'tanque'], ['Helicóptero', 'helicoptero']] as const) botao(`${nome} na minha frente`, 'veiculo', kind);
  const state = {
    hora: { 0.38: 'tarde', 0.7: 'noite' }[horaFixa() ?? -1] ?? 'ciclo',
    exposure: renderer.toneMappingExposure,
    sun: rig.sun.intensity,
    sunColor: `#${rig.sun.color.getHexString()}`,
    hemi: rig.hemi.intensity,
    fogColor: `#${(scene.fog as THREE.Fog).color.getHexString()}`,
    fogNear: (scene.fog as THREE.Fog).near,
    fogFar: (scene.fog as THREE.Fog).far,
    env: scene.environmentIntensity,
    fps: 0,
    calls: 0,
    tris: 0,
  };
  gui
    .add(state, 'hora', { 'Ciclo (10 min)': 'ciclo', 'Fim de tarde': 'tarde', 'Noite de jogo': 'noite' })
    .name('Hora (recarrega)')
    .onChange((h: string) => {
      try {
        localStorage.setItem('hora', h);
      } catch {
        /* sem storage */
      }
      location.reload();
    });
  gui.add(state, 'exposure', 0.3, 2.5, 0.01).name('Exposição').onChange((v: number) => (renderer.toneMappingExposure = v));
  gui.add(state, 'sun', 0, 6, 0.05).name('Sol').onChange((v: number) => (rig.sun.intensity = v));
  gui.addColor(state, 'sunColor').name('Cor do sol').onChange((v: string) => rig.sun.color.set(v));
  gui.add(state, 'hemi', 0, 3, 0.05).name('Luz ambiente').onChange((v: number) => (rig.hemi.intensity = v));
  gui.add(state, 'env', 0, 3, 0.05).name('Reflexo do céu').onChange((v: number) => (scene.environmentIntensity = v));
  const fog = gui.addFolder('Névoa');
  fog.addColor(state, 'fogColor').name('Cor').onChange((v: string) => (scene.fog as THREE.Fog).color.set(v));
  fog.add(state, 'fogNear', 0, 300, 1).name('Começo').onChange((v: number) => ((scene.fog as THREE.Fog).near = v));
  fog.add(state, 'fogFar', 10, 600, 1).name('Fim').onChange((v: number) => ((scene.fog as THREE.Fog).far = v));
  const perf = gui.addFolder('Desempenho');
  for (const k of ['fps', 'calls', 'tris'] as const) perf.add(state, k).name(k === 'fps' ? 'FPS' : k === 'calls' ? 'Draw calls' : 'Triângulos').disable().listen();

  // FPS do próprio rAF; draw calls e triângulos do último frame (o renderer zera a cada render).
  let frames = 0;
  let since = performance.now();
  let raf = 0;
  const tick = (now: number) => {
    raf = requestAnimationFrame(tick);
    frames++;
    if (now - since >= 500) {
      state.fps = Math.round((frames * 1000) / (now - since));
      state.calls = renderer.info.render.calls;
      state.tris = renderer.info.render.triangles;
      frames = 0;
      since = now;
    }
  };
  raf = requestAnimationFrame(tick);
  return () => {
    cancelAnimationFrame(raf);
    gui.destroy();
  };
}
