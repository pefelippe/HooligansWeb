import { type GameMap, type TeamSide, TORCIDAS, TUNEL } from '@torcidas/shared';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Trecho } from './arquibancada';

// Lado de fora do Castelão, no traço do jogo (cor chapada, volume grande): nervuras brancas e curvas, vidro azul
// entre elas e o térreo claro com pilares e portões na cor de cada torcida.

type Estadio = GameMap['stadium'];
/** Altura do térreo (m): dali para cima é a fachada. */
export const BASE_ESTADIO = 7;
/** Nervuras em volta. */
const N = 32;
/** Raio da fachada (fração do oval) em cada altura (0 = térreo, 1 = cobertura): barriguda no meio. */
const PERFIL = [[0, 1.01], [0.18, 1.04], [0.38, 1.06], [0.6, 1.07], [0.8, 1.068], [1, 1.055]] as const;

/** Os quatro trechos de parede entre os túneis, a partir do norte. */
export function trechosDe(S: Estadio): Trecho[] {
  const [vaoNS, vaoLO] = [Math.asin(TUNEL.hw / S.rx), Math.asin(TUNEL.hw / S.rz)];
  return [0, 1, 2, 3].map((q): Trecho => [(q * Math.PI) / 2 + (q % 2 ? vaoLO : vaoNS), Math.PI / 2 - vaoNS - vaoLO]);
}

export function fachadaAberta(S: Estadio, teams: readonly [TeamSide, TeamSide]): THREE.Group {
  const g = new THREE.Group();
  const mat = (color: THREE.ColorRepresentation, side: THREE.Side = THREE.FrontSide) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, side });
  const por = (geo: THREE.BufferGeometry, m: THREE.Material, sombra = true) => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.castShadow = sombra;
    mesh.receiveShadow = true;
    g.add(mesh);
  };
  const altura = S.h - BASE_ESTADIO;
  const torno = (pts: [number, number][], [a, len]: Trecho = [0, Math.PI * 2]) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), Math.ceil((len / (Math.PI * 2)) * 96), a, len).scale(S.rx, 1, S.rz);

  // Vidro: três tons chapados e um brilho na diagonal, um quadro por vão.
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const x = c.getContext('2d')!;
  ['#8ed3ec', '#4fa9d6', '#2f83b8'].forEach((cor, i) => {
    x.fillStyle = cor;
    x.fillRect(0, i * 86, 256, 86);
  });
  x.fillStyle = 'rgba(255,255,255,0.28)';
  for (const [u, w] of [[70, 46], [140, 16]] as const) {
    x.beginPath();
    x.moveTo(u + 60, 0);
    x.lineTo(u + 60 + w, 0);
    x.lineTo(u - 60 + w, 256);
    x.lineTo(u - 60, 256);
    x.fill();
  }
  x.fillStyle = '#eaf4fa';
  for (const y of [82, 168]) x.fillRect(0, y, 256, 7);
  x.fillRect(125, 0, 6, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.repeat.set(N, 1);
  tex.anisotropy = 8;
  por(torno(PERFIL.map(([v, r]) => [r, BASE_ESTADIO + v * altura])), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }));

  // Nervuras: uma barra que acompanha a curva, da base à cobertura.
  const barras: THREE.BufferGeometry[] = [];
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const fora = new THREE.Vector3(Math.sin(a) / S.rx, 0, Math.cos(a) / S.rz).normalize();
    const lado = new THREE.Vector3(fora.z, 0, -fora.x);
    const p: number[] = [];
    const canto = (k: number, s: number, d: number) => {
      const [v, r] = PERFIL[k]!;
      return new THREE.Vector3(Math.sin(a) * r * S.rx, BASE_ESTADIO + v * altura, Math.cos(a) * r * S.rz).addScaledVector(lado, s * 0.4).addScaledVector(fora, d);
    };
    const quad = (...q: THREE.Vector3[]) => {
      for (const j of [0, 1, 2, 0, 2, 3]) p.push(...q[j]!.toArray());
    };
    for (let k = 0; k < PERFIL.length - 1; k++) {
      quad(canto(k, -1, 0.9), canto(k, 1, 0.9), canto(k + 1, 1, 0.9), canto(k + 1, -1, 0.9));
      quad(canto(k, 1, 0.9), canto(k, 1, -0.2), canto(k + 1, 1, -0.2), canto(k + 1, 1, 0.9));
      quad(canto(k, -1, -0.2), canto(k, -1, 0.9), canto(k + 1, -1, 0.9), canto(k + 1, -1, -0.2));
    }
    const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    geo.computeVertexNormals();
    barras.push(geo);
  }
  const branco = mat(0xf6f8fa);
  por(mergeGeometries(barras)!, branco);

  // Térreo: parede clara com rodapé, e a laje branca que o separa do vidro.
  const parede = mat(0xe6dfd2, THREE.DoubleSide);
  const rodape = mat(0x8a94a3, THREE.DoubleSide);
  for (const t of trechosDe(S)) {
    por(torno([[1, 0.9], [1, BASE_ESTADIO]], t), parede);
    por(torno([[1.008, 0], [1.008, 0.9], [1, 0.9]], t), rodape);
  }
  por(torno([[0.99, BASE_ESTADIO - 0.35], [1.045, BASE_ESTADIO - 0.35], [1.045, BASE_ESTADIO + 0.35], [0.99, BASE_ESTADIO + 0.35]]), branco);

  /** Caixa encostada na parede, virada para fora; `u` metros para o lado. */
  const caixa = (a: number, w: number, h: number, d: number, y: number, m: THREE.Material, u = 0, sai = 0) => {
    const giro = Math.atan2(Math.sin(a) / S.rx, Math.cos(a) / S.rz);
    por(new THREE.BoxGeometry(w, h, d).translate(u, y, sai).rotateY(giro).translate(Math.sin(a) * S.rx, 0, Math.cos(a) * S.rz), m, false);
  };
  const longeDoTunel = (a: number, m: number) => Math.min(Math.abs(Math.sin(a) * S.rx), Math.abs(Math.cos(a) * S.rz)) > m;
  const cores = teams.map((t) => mat(TORCIDAS[t].cores[0] === '#111111' ? '#2b2e35' : TORCIDAS[t].cores[0]));
  const [friso, janela] = [mat(0xffffff), mat(0x3f97c8)];
  for (let i = 0; i < N; i++) {
    const pilar = (i / N) * Math.PI * 2;
    if (longeDoTunel(pilar, 7.5)) caixa(pilar, 1.3, BASE_ESTADIO, 1.6, BASE_ESTADIO / 2, branco);
    const vao = ((i + 0.5) / N) * Math.PI * 2;
    if (!longeDoTunel(vao, 8)) continue;
    if (i % 2) {
      // Portão de enrolar na cor da torcida daquele lado.
      const cor = cores[Math.sin(vao) < 0 ? 0 : 1]!;
      caixa(vao, 4.6, 4.5, 0.5, 2.25, friso);
      caixa(vao, 4, 4.2, 0.7, 2.1, cor);
      for (const y of [1.1, 2.1, 3.1]) caixa(vao, 4, 0.1, 0.76, y, friso);
    } else {
      // Janelas altas.
      for (const u of [-1.5, 0, 1.5]) {
        caixa(vao, 1.25, 2.3, 0.4, 3.6, friso, u);
        caixa(vao, 0.95, 2, 0.5, 3.6, janela, u);
      }
    }
  }
  return g;
}
