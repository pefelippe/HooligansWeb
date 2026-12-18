/* global console, process */
// Olha um glb por dentro: tamanho e "ilhas" (pedaços soltos da malha), para achar roda, torre e hélice.
//   node scripts/glb-info.mjs ../../assets-src/tripo/carro.glb
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { ilhas, lerMalha } from './ilhas.mjs';

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const { pos, idx, min, max } = lerMalha(await io.read(process.argv[2]));
const f = (v) => v.map((x) => x.toFixed(3)).join(' ');
console.log(`min ${f(min)}  max ${f(max)}  tris ${idx.length / 3}`);
for (const i of ilhas(pos, idx).slice(0, 60)) console.log(String(i.tris.length).padStart(5), 'tris  centro', f(i.centro), ' tam', f(i.tam));
