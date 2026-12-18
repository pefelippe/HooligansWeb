/* global console, process */
// Veículos do Tripo (assets-src/tripo/<nome>.glb, frente em +x) → public/models/veiculo-<nome>.glb, frente em +z,
// na medida das fichas (shared/cars.ts, antes do VEHICLE_SCALE), com um nó por parte que se mexe.
// As partes saem das "ilhas" da malha (node scripts/glb-info.mjs <arquivo> lista todas).
// Os `parado-*` são os carros estacionados (não dirigíveis): uma peça só, leves, já no tamanho da caixa de colisão.
//   pnpm --filter @torcidas/web models:veiculos [moto carro tanque helicoptero parado-gol ...]
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { prune, simplify, textureCompress, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { ilhas, lerMalha } from './ilhas.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const perto = (i, x, y, z, r) => Math.hypot(i.centro[0] - x, i.centro[1] - y, i.centro[2] - z) < r;

/** Carro estacionado: largura (m) e altura dadas; comprimento 5,9 m (a caixa de CAR tem 2,57 × 5,94). */
const parado = (fonte, largura, altura, extra = {}) => ({ fonte, tris: 900, lado: 512, centroX: 0, escala: [2.5 / largura, altura, 5.9], parte: () => null, ...extra });

/**
 * `escala`: largura, altura e comprimento. `centroX`: o x do modelo que vira o meio do veículo. `parte`: de que nó é
 * cada ilha (sem nome = corpo). `pivo`: centro do giro (sem ele, o meio da parte). `uniforme`: escala própria da
 * parte em volta do pivô (roda precisa ser redonda mesmo com a lataria esticada). `sobe`: lataria acima do chão.
 */
const VEICULOS = {
  carro: {
    rodas: true, // endireita pelas quatro rodas
    escala: [3.55, 3.0, 4.55],
    centroX: 0,
    sobe: 0.05,
    uniforme: { roda: 3.45 },
    parte: (i) => (i.tris.length > 400 && i.tris.length < 600 && i.centro[1] < 0.15 ? `roda_${i.centro[0] > 0 ? 'f' : 't'}${i.centro[2] < 0 ? 'e' : 'd'}` : null),
  },
  moto: {
    escala: [2.05, 2.05, 2.05],
    centroX: 0.0185,
    parte: (i) => {
      if (perto(i, 0.366, 0.141, 0, 0.01)) return 'roda_f';
      if (i.tris.length > 250 && perto(i, -0.328, 0.143, 0, 0.01)) return 'roda_t';
      return (i.centro[0] > 0.3 && i.max[0] - i.min[0] < 0.3) || (i.centro[0] > 0.19 && i.centro[1] > 0.48) ? 'garfo' : null;
    },
    pivo: { garfo: [0.28, 0.46, 0] },
  },
  tanque: {
    escala: [6.2, 5.0, 7.0],
    centroX: -0.084,
    parte: (i) => (i.min[1] > 0.3 ? 'torre' : null),
    pivo: { torre: [-0.084, 0, 0] },
  },
  helicoptero: {
    escala: [7.2, 7.2, 7.2],
    centroX: -0.03,
    uniforme: { rotor: 9.6 },
    parte: (i) => {
      if (i.centro[0] < -0.35 && (perto(i, -0.467, 0.331, -0.016, 0.01) || (i.centro[1] < 0.27 && i.centro[2] < -0.025))) return 'cauda';
      return i.min[1] > 0.342 && i.centro[0] > -0.3 ? 'rotor' : null;
    },
    pivo: { rotor: [0.132, 0.366, 0], cauda: [-0.431, 0.25, -0.04] },
  },
  'parado-gol': parado('gol', 0.455, 5, { frenteZ: true }),
  'parado-fiesta': parado('fiesta', 0.459, 4.8),
  'parado-tiggo': parado('tiggo', 0.47, 4.7),
  'parado-civic': parado('civic', 0.443, 5.2),
  'parado-picape': parado('picape', 0.518, 4.2),
  'parado-kombi': parado('kombi', 0.572, 4.5),
};

await Promise.all([MeshoptDecoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

for (const [nome, v] of Object.entries(VEICULOS).filter(([n]) => process.argv.length < 3 || process.argv.includes(n))) {
  const src = await io.read(path.join(root, 'assets-src/tripo', `${v.fonte ?? nome}.glb`));
  const malha = lerMalha(src);
  // Modelo que veio de frente para +z: gira para +x, como os outros.
  if (v.frenteZ) for (const arr of [malha.pos, malha.nor]) for (let i = 0; i < arr.length; i += 3) [arr[i], arr[i + 2]] = [arr[i + 2], -arr[i]];
  let pedacos = ilhas(malha.pos, malha.idx);
  if (v.rodas) {
    const rodas = pedacos.filter((i) => i.tris.length > 400 && i.tris.length < 600 && i.centro[1] < 0.15).sort((a, b) => b.centro[0] - a.centro[0]);
    if (rodas.length !== 4) throw new Error(`${nome}: esperava 4 rodas, achei ${rodas.length}`);
    // Da roda de trás até a da frente, do mesmo lado: essa é a direção do carro.
    const [tras, frente] = [rodas.slice(2), rodas.slice(0, 2)].map((p) => [(p[0].centro[0] + p[1].centro[0]) / 2, (p[0].centro[2] + p[1].centro[2]) / 2]);
    const a = Math.atan2(frente[1] - tras[1], frente[0] - tras[0]);
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const [mx, mz] = [(frente[0] + tras[0]) / 2, (frente[1] + tras[1]) / 2];
    for (const [arr, ox, oz] of [[malha.pos, mx, mz], [malha.nor, 0, 0]])
      for (let i = 0; i < arr.length; i += 3) {
        const [x, z] = [arr[i] - ox, arr[i + 2] - oz];
        arr[i] = x * c + z * s;
        arr[i + 2] = -x * s + z * c;
      }
    pedacos = ilhas(malha.pos, malha.idx);
  }
  const partes = new Map();
  for (const i of pedacos) {
    const k = v.parte(i) ?? 'corpo';
    const p = partes.get(k) ?? partes.set(k, { tris: [], min: [...i.min], max: [...i.max] }).get(k);
    p.tris.push(...i.tris);
    for (const e of [0, 1, 2]) {
      p.min[e] = Math.min(p.min[e], i.min[e]);
      p.max[e] = Math.max(p.max[e], i.max[e]);
    }
  }
  const doc = new Document();
  doc.createExtension(EXTTextureWebP).setRequired(true);
  const buf = doc.createBuffer();
  const img = src.getRoot().listMaterials()[0].getBaseColorTexture();
  const mat = doc.createMaterial(nome).setMetallicFactor(0).setRoughnessFactor(1).setBaseColorTexture(doc.createTexture(nome).setImage(img.getImage()).setMimeType(img.getMimeType()));
  const cena = doc.createScene();
  const [ew, eh, el] = v.escala;
  /** Modelo (x = frente) → jogo (z = frente, +x = esquerda). */
  const jogo = ([x, y, z]) => [-z * ew, y * eh + (v.sobe ?? 0), (x - v.centroX) * el];
  for (const [k, p] of partes) {
    const tipo = k.split('_')[0];
    const centro = v.pivo?.[k] ?? (k === 'corpo' ? [v.centroX, -(v.sobe ?? 0) / eh, 0] : p.min.map((a, e) => (a + p.max[e]) / 2));
    const u = v.uniforme?.[tipo];
    const no = jogo(centro);
    // Roda pousa no chão com o raio dela.
    if (tipo === 'roda') no[1] = ((p.max[1] - p.min[1]) / 2) * (u ?? eh);
    const [P, N, T, I] = [[], [], [], []];
    const novo = new Map();
    for (const t of p.tris)
      for (let j = 0; j < 3; j++) {
        const o = malha.idx[t * 3 + j];
        if (!novo.has(o)) {
          novo.set(o, P.length / 3);
          const d = [0, 1, 2].map((e) => malha.pos[o * 3 + e] - centro[e]);
          P.push(-d[2] * (u ?? ew), d[1] * (u ?? eh), d[0] * (u ?? el));
          const n = [-malha.nor[o * 3 + 2] / (u ?? ew), malha.nor[o * 3 + 1] / (u ?? eh), malha.nor[o * 3] / (u ?? el)];
          const l = Math.hypot(...n) || 1;
          N.push(n[0] / l, n[1] / l, n[2] / l);
          T.push(malha.uv[o * 2], malha.uv[o * 2 + 1]);
        }
        I.push(novo.get(o));
      }
    const acc = (type, arr) => doc.createAccessor().setType(type).setArray(arr).setBuffer(buf);
    const prim = doc.createPrimitive().setMaterial(mat).setAttribute('POSITION', acc('VEC3', new Float32Array(P))).setAttribute('NORMAL', acc('VEC3', new Float32Array(N))).setAttribute('TEXCOORD_0', acc('VEC2', new Float32Array(T))).setIndices(acc('SCALAR', new Uint16Array(I)));
    cena.addChild(doc.createNode(k).setMesh(doc.createMesh(k).addPrimitive(prim)).setTranslation(no));
    const ys = P.filter((_, i) => i % 3 === 1);
    console.log(`  ${nome}/${k}: ${p.tris.length} tris, nó ${no.map((x) => x.toFixed(2))}, altura ${Math.min(...ys).toFixed(2)}..${Math.max(...ys).toFixed(2)}`);
  }
  const total = [...partes.values()].reduce((s, p) => s + p.tris.length, 0);
  const lado = v.lado ?? 1024;
  await doc.transform(
    weld(),
    ...(v.tris && total > v.tris ? [simplify({ simplifier: MeshoptSimplifier, ratio: v.tris / total, error: 0.02 })] : []),
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [lado, lado] }),
    prune(),
  );
  const out = path.join(root, 'apps/web/public/models', `veiculo-${nome}.glb`);
  await io.write(out, doc);
}
