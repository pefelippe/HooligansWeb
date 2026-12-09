import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { AnimDriver } from './animDriver';

// Esqueleto mínimo com os nomes do mannequin: pelve > (coxa, coluna > cabeça).
function rig() {
  const root = new THREE.Group();
  const pelvis = new THREE.Bone();
  pelvis.name = 'pelvis';
  const thigh = new THREE.Bone();
  thigh.name = 'thigh_l';
  const spine = new THREE.Bone();
  spine.name = 'spine_01';
  const head = new THREE.Bone();
  head.name = 'Head';
  root.add(pelvis);
  pelvis.add(thigh, spine);
  spine.add(head);
  const bones = new Map([pelvis, thigh, spine, head].map((b) => [b.name, b]));
  return { root, bones };
}

/** Clipe que gira todos os ossos em X pelo ângulo `a` (constante): dá para ler qual clipe venceu. */
function clip(name: string, a: number, dur = 1): THREE.AnimationClip {
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), a).toArray();
  const tracks = ['pelvis', 'thigh_l', 'spine_01', 'Head'].map((b) => new THREE.QuaternionKeyframeTrack(`${b}.quaternion`, [0, dur], [...q, ...q]));
  return new THREE.AnimationClip(name, dur, tracks);
}

const angle = (b: THREE.Object3D) => 2 * Math.acos(Math.min(1, Math.abs(b.quaternion.w)));

describe('AnimDriver', () => {
  const clips = new Map(
    [clip('Idle_Loop', 0.1), clip('Walk_Loop', 0.2, 1.333), clip('Jog_Fwd_Loop', 0.3, 0.933), clip('Sprint_Loop', 0.4, 0.667), clip('Punch_Jab', 1.0)].map((c) => [c.name, c]),
  );

  it('entra direto no clipe (sem sair da pose T) e faz o fade nas trocas', () => {
    const { root, bones } = rig();
    const d = new AnimDriver(new THREE.AnimationMixer(root), clips, root, (n) => bones.get(n));
    d.apply({ clip: 'Idle_Loop', speed: 1, loco: { speed: 0, running: false } }, 1 / 60);
    expect(angle(bones.get('thigh_l')!)).toBeCloseTo(0.1, 2);
    // Soco parado: corpo todo vai para o soco no tempo do fade (0,07 s).
    for (let i = 0; i < 10; i++) d.apply({ clip: 'Punch_Jab', time: 0.2, speed: 1 }, 1 / 60);
    expect(angle(bones.get('thigh_l')!)).toBeCloseTo(1.0, 2);
    expect(angle(bones.get('Head')!)).toBeCloseTo(1.0, 2);
  });

  it('soco andando: tronco no soco, pernas no passo; nunca NaN nem pose T no meio', () => {
    const { root, bones } = rig();
    const d = new AnimDriver(new THREE.AnimationMixer(root), clips, root, (n) => bones.get(n));
    for (let i = 0; i < 30; i++) {
      d.apply({ clip: 'Punch_Jab', time: 0.2, speed: 1, upper: true, loco: { speed: 1.5, running: false } }, 1 / 60, { legYaw: 0.3, lean: 0.1, look: 0.2 });
      for (const b of bones.values()) expect(Number.isNaN(b.quaternion.x)).toBe(false);
      // Pose T seria ângulo 0 nas pernas: a soma dos pesos fica em 1 durante o fade.
      expect(angle(bones.get('thigh_l')!)).toBeGreaterThan(0.05);
    }
    expect(angle(bones.get('thigh_l')!)).toBeCloseTo(0.2, 2); // andar
    // spine_01 tem o soco + os ajustes procedurais; a cabeça herda tudo — confere só que o soco venceu no tronco.
    d.apply({ clip: 'Punch_Jab', time: 0.2, speed: 1, upper: true, loco: { speed: 1.5, running: false } }, 1 / 60);
    expect(angle(bones.get('spine_01')!)).toBeCloseTo(1.0, 2);
  });

  it('o mesmo golpe recomeçando troca para a cópia (sem voltar o tempo num quadro)', () => {
    const { root, bones } = rig();
    const mixer = new THREE.AnimationMixer(root);
    const d = new AnimDriver(mixer, clips, root, (n) => bones.get(n));
    d.apply({ clip: 'Punch_Jab', time: 0.6, speed: 1 }, 1 / 60);
    d.apply({ clip: 'Punch_Jab', time: 0.1, speed: 1 }, 1 / 60);
    const names = mixer.stats.actions.inUse;
    expect(names).toBeGreaterThanOrEqual(4); // original + cópia, nas duas metades
  });
});
