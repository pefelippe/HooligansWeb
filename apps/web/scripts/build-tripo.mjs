/* global console, process */
// Deixa leves os modelos exportados do Tripo (milhões de faces, texturas 4K) e grava em public/models.
// Os originais ficam em assets-src/tripo (gitignored).
//
//   pnpm --filter @torcidas/web models:tripo          (todos)
//   pnpm --filter @torcidas/web models:tripo toto     (só os citados)
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dequantize, meshopt, prune, simplify, textureCompress, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
/** [origem, saída, triângulos, lado da textura, quantiza]. O lutador não quantiza: o contorno usa a malha em metros. */
const MODELS = [
  ['gei-cearamor', 'busto', 15_000, 1024, true],
  ['personagem-rig', 'torcedor', 10_000, 1024, false],
  ['gei-rig', 'gei', 10_000, 1024, false],
  ['trancas-rig', 'trancas', 10_000, 1024, false],
  ['arvore-1', 'arvore-1', 900, 512, false],
  ['arvore-2', 'arvore-2', 900, 512, false],
  ['estante', 'estante', 2_000, 512, true],
  ['luneta', 'luneta', 1_500, 512, true],
  ['churrasqueira', 'churrasqueira', 1_800, 512, true],
  ['toto', 'toto', 2_000, 512, true],
  ['pedalinho', 'pedalinho', 1_500, 512, true],
  ['cruzeiro', 'cruzeiro', 1_000, 512, true],
  ['dragao', 'dragao', 6_000, 1024, true],
  ['espigao', 'espigao', 3_000, 1024, true],
  ['nuvem-1', 'nuvem-1', 3_000, 512, false],
  ['banco-reservas', 'banco-reservas', 2_500, 512, true],
  ['refletor', 'refletor', 500, 512, true],
  ['lua', 'lua', 1_500, 1024, false],
];

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

const count = (doc) => doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives()).reduce((s, p) => s + p.getIndices().getCount() / 3, 0);

for (const [from, to, tris, size, quantize] of MODELS.filter(([n]) => process.argv.length < 3 || process.argv.includes(n))) {
  const doc = await io.read(path.join(root, 'assets-src/tripo', `${from}.glb`));
  // Vindo comprimido do Tripo: solta a compressão, que o `quantiza` refaz quando é para ter.
  for (const e of doc.getRoot().listExtensionsUsed()) if (e.extensionName === 'EXT_meshopt_compression') e.dispose();
  // O jogo é toon: só a cor interessa (sem normal map, brilho nem tangentes).
  for (const m of doc.getRoot().listMaterials()) m.setNormalTexture(null).setMetallicRoughnessTexture(null).setMetallicFactor(0).setRoughnessFactor(1);
  for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) p.setAttribute('TANGENT', null);
  await doc.transform(
    prune(),
    weld(),
    ...(count(doc) > tris ? [simplify({ simplifier: MeshoptSimplifier, ratio: tris / count(doc), error: 0.02 })] : []),
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [size, size] }),
    ...(quantize ? [meshopt({ encoder: MeshoptEncoder, level: 'medium' })] : [dequantize()]), // o jogo mexe nos vértices: em inteiro comprimido, tudo que passa de ±1 é cortado
    prune(),
  );
  const out = path.join(root, 'apps/web/public/models', `${to}.glb`);
  await io.write(out, doc);
  console.log(`ok: ${path.relative(root, out)} · ${count(doc)} triângulos`);
}
