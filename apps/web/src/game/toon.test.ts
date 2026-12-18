import * as THREE from 'three';
import { expect, test } from 'vitest';
import { allyOutline, smoothOutlineNormals } from './toon';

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

test('allyOutline: preto e branco vira branco; colorida vira a cor clareada, fugindo do vermelho', () => {
  expect(allyOutline(['#111111', '#f5f5f5'])).toBe(0xffffff);
  const c = new THREE.Color(allyOutline(['#0033a0', '#e30613']));
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  expect(hsl.h).toBeGreaterThan(0.55); // azul, não o vermelho
  expect(hsl.l).toBeGreaterThanOrEqual(0.54);
});
