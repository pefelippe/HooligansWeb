/* global console */
// Corta os clipes do Tripo (assets-src/tripo/torcedor-anims.glb, um export com todas as animações) nos
// trechos que o jogo usa e grava public/models/torcedor-anims.glb: só o esqueleto, 30 quadros por segundo.
//
//   pnpm --filter @torcidas/web models:tripo-anims
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import * as THREE from 'three';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const FPS = 30;
/**
 * Nome no jogo → clipe do Tripo (`from`: nome no export; `file`: arquivo próprio, com um clipe só). `cut`: trechos em segundos, emendados. `impact`: segundo do clipe original em
 * que o golpe encosta. `yaw`: gira o clipe (graus) para o golpe sair para a frente. `sway`: quanto do balanço do
 * quadril fica (0 = preso no lugar, porque quem anda é o jogo). `flat`: quadril na altura de repouso (no ar). `lean`: inclina o tronco (graus; negativo endireita).
 */
const CLIPS = {
  Punch_Jab: { from: 'box_01', cut: [[0.2, 1.2]], impact: 0.6 },
  Punch_Cross: { from: 'box_02', cut: [[1.92, 2.6]], impact: 2.24 },
  Melee_Hook: { from: 'box_03', cut: [[0.35, 1.35]], impact: 0.7 },
  Kick: { from: 'front_kick_01', cut: [[0.4, 0.85], [1.42, 2]], impact: 0.83, yaw: -90 },
  Hit_Head: { from: 'hit_to_head', cut: [[0.07, 1.2]], sway: 1 },
  Hit_Chest: { from: 'hit_to_body_01', cut: [[0.13, 1.2]], sway: 1 },
  Hit_Stomach: { from: 'hit_to_stomach', cut: [[0.13, 1.4]], sway: 1 },
  Hit_Side: { from: 'hit_to_side', cut: [[0.17, 1.2]], sway: 1 },
  Walk_Loop: { from: 'walk', cut: [[1 / 30, 1.2]], loop: true },
  Jog_Fwd_Loop: { from: 'run', cut: [[0.4, 31 / 30]], loop: true, lean: -20 },
  Sprint_Loop: { from: 'run', cut: [[0.4, 31 / 30]], loop: true, lean: -14 },
  Jump: { from: 'jump', cut: [[0.55, 0.92]], flat: true },
  Jump_Land: { from: 'jump', cut: [[0.9, 1.1]] },
  Heal: { file: 'anims/curativo', cut: [[0, 2.96]] }, // gerado por texto: enfaixa o antebraço esquerdo
};

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const read = async (f) => (await io.read(path.join(root, 'assets-src/tripo', `${f}.glb`))).getRoot();
const src = await read('torcedor-anims');

const out = new Document();
const buffer = out.createBuffer();
const scene = out.createScene('torcedor');
const bones = new Map(); // nome do osso → [nó de saída, quaternion do pai no mundo]
const isBone = (n) => /^mixamorig:/.test(n.getName()) && !/Hand(Index|Middle|Ring|Pinky|Thumb)|_End/.test(n.getName());
const copy = (n, parent, parentQ) => {
  const keep = isBone(n) || n.listChildren().some((c) => isBone(c) || c.listChildren().some(isBone));
  if (!keep) return;
  const o = out.createNode(n.getName()).setTranslation(n.getTranslation()).setRotation(n.getRotation()).setScale(n.getScale());
  parent.addChild(o);
  bones.set(n.getName(), [o, parentQ]);
  const q = parentQ.clone().multiply(new THREE.Quaternion().fromArray(n.getRotation()));
  for (const c of n.listChildren()) copy(c, o, q);
};
for (const n of src.listScenes()[0].listChildren()) copy(n, scene, new THREE.Quaternion());

/** Valor do canal no segundo `t` (interpolado). */
function sample(channel, t) {
  const times = channel.getSampler().getInput().getArray();
  const values = channel.getSampler().getOutput();
  let i = 0;
  while (i < times.length - 2 && times[i + 1] <= t) i++;
  const k = Math.min(1, Math.max(0, (t - times[i]) / (times[i + 1] - times[i])));
  const a = values.getElement(i, []);
  const b = values.getElement(i + 1, []);
  if (channel.getTargetPath() !== 'rotation') return a.map((v, j) => v + (b[j] - v) * k);
  return new THREE.Quaternion().fromArray(a).normalize().slerp(new THREE.Quaternion().fromArray(b).normalize(), k).toArray();
}

for (const [name, c] of Object.entries(CLIPS)) {
  const anim = c.file ? (await read(c.file)).listAnimations()[0] : src.listAnimations().find((a) => a.getName() === c.from);
  if (!anim) throw new Error(`falta a animação ${c.from ?? c.file}`);
  const at = c.cut.flatMap(([a, b]) => Array.from({ length: Math.round((b - a) * FPS) + 1 }, (_, i) => Math.min(b, a + i / FPS)));
  const input = out.createAccessor().setType('SCALAR').setArray(new Float32Array(at.map((_, i) => i / FPS))).setBuffer(buffer);
  const dst = out.createAnimation(name);
  const extras = { duration: (at.length - 1) / FPS };
  if (c.impact !== undefined) extras.impact = at.findIndex((t) => t >= c.impact - 1e-3) / FPS;
  for (const ch of anim.listChannels()) {
    const bone = bones.get(ch.getTargetNode().getName());
    const prop = ch.getTargetPath();
    const hips = ch.getTargetNode().getName() === 'mixamorig:Hips';
    if (!bone || (prop !== 'rotation' && !(hips && prop === 'translation'))) continue;
    const [node, parentQ] = bone;
    let values = at.map((t) => sample(ch, t));
    if (hips && prop === 'rotation' && c.yaw) {
      const yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(c.yaw));
      const local = parentQ.clone().invert().multiply(yaw).multiply(parentQ);
      values = values.map((v) => local.clone().multiply(new THREE.Quaternion().fromArray(v)).toArray());
    }
    if (c.lean && prop === 'rotation' && ch.getTargetNode().getName() === 'mixamorig:Spine') {
      const hipsNode = ch.getTargetNode().getParentNode();
      const hipsRot = anim.listChannels().find((x) => x.getTargetNode() === hipsNode && x.getTargetPath() === 'rotation');
      const lean = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), THREE.MathUtils.degToRad(c.lean));
      values = values.map((v, i) => {
        const parent = bones.get(hipsNode.getName())[1].clone().multiply(new THREE.Quaternion().fromArray(sample(hipsRot, at[i])));
        return parent.clone().invert().multiply(lean).multiply(parent).multiply(new THREE.Quaternion().fromArray(v)).toArray();
      });
    }
    if (prop === 'translation') {
      const rest = ch.getTargetNode().getTranslation();
      const world = values.map((v) => new THREE.Vector3().fromArray(v).applyQuaternion(parentQ));
      const base = new THREE.Vector3().fromArray(rest).applyQuaternion(parentQ);
      if (c.loop) extras.travel = Math.abs(world.at(-1).z - world[0].z);
      const back = parentQ.clone().invert();
      values = world.map((w) => {
        const s = c.sway ?? 0;
        return new THREE.Vector3(base.x + (w.x - world[0].x) * s, c.flat ? base.y : w.y, base.z + (w.z - world[0].z) * s).applyQuaternion(back).toArray();
      });
    }
    // O último quadro do ciclo é igual ao primeiro: sem tranco na volta.
    if (c.loop) values[values.length - 1] = values[0];
    const output = out.createAccessor().setType(prop === 'rotation' ? 'VEC4' : 'VEC3').setArray(new Float32Array(values.flat())).setBuffer(buffer);
    const sampler = out.createAnimationSampler().setInput(input).setOutput(output).setInterpolation('LINEAR');
    dst.addSampler(sampler).addChannel(out.createAnimationChannel().setTargetNode(node).setTargetPath(prop).setSampler(sampler));
  }
  dst.setExtras(extras);
  console.log(name.padEnd(14), JSON.stringify(extras));
}
await new NodeIO().write(path.join(root, 'apps/web/public/models/torcedor-anims.glb'), out);
