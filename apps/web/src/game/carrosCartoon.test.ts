import { existsSync } from 'node:fs';
import { createMatch } from '@torcidas/shared';
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { ARQUIVO, corViva } from './carrosCartoon';

it('todo carro do mapa tem modelo em public/models', () => {
  for (const arquivo of new Set(Object.values(ARQUIVO))) expect(existsSync(new URL(`../../public/models/veiculo-toon-${arquivo}.glb`, import.meta.url)), arquivo).toBe(true);
  const usados = createMatch('t', 1, null, 'morro', 'morro', null, [0, 1]).map.boxes.filter((b) => b.kind === 'carro' || b.kind === 'onibus');
  expect(usados.length).toBeGreaterThan(0);
  for (const b of usados) expect(ARQUIVO[b.modelo!], b.modelo).toBeTruthy();
});

it('preto vira grafite, não some nem fica cinza claro', () => {
  const { l } = corViva('#050505').getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
  expect(l).toBeCloseTo(0.27, 2);
});
