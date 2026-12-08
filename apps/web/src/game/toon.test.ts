import * as THREE from 'three';
import { expect, test } from 'vitest';
import { smoothOutlineNormals } from './toon';

test('casca do contorno: quina do cubo vira uma normal só, na diagonal', () => {
  const g = new THREE.BoxGeometry(1, 1, 1);
  smoothOutlineNormals(g);
  const pos = g.attributes.position!;
  const on = g.attributes.outlineNormal!;
  const n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    n.fromBufferAttribute(on, i);
    const diag = new THREE.Vector3(Math.sign(pos.getX(i)), Math.sign(pos.getY(i)), Math.sign(pos.getZ(i))).normalize();
    expect(n.distanceTo(diag)).toBeLessThan(1e-6);
  }
});
