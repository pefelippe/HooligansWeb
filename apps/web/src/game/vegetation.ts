import * as THREE from 'three';
import { waterTime } from './water';

// Vento nas folhas (plano-visual, passo 12): coqueiros e copas balançam no vertex shader, custo quase zero.
// As folhas continuam fundidas no cenário (mergeStatic); o balanço sai da posição no mundo (fase por lugar)
// e cresce com a altura, então o tronco fica parado e a ponta da folha mexe mais.

/** Folhagem que balança: marque o material de origem com `userData.wind` (o toon copia). */
export function leafMaterial(color: THREE.ColorRepresentation, side: THREE.Side = THREE.FrontSide): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.85, side });
  m.userData.wind = true;
  return m;
}

/** Trecho de vertex shader do vento (usa o relógio da água). */
export function windShader(s: THREE.WebGLProgramParametersWithUniforms): void {
  s.uniforms.uWindTime = waterTime;
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uWindTime;').replace(
    '#include <begin_vertex>',
    `#include <begin_vertex>
{
  vec4 wp = vec4(transformed, 1.0);
  float tall = 1.0;
#ifdef USE_INSTANCING
  // Árvores instanciadas: a altura e o lugar vêm da matriz de cada uma.
  wp = instanceMatrix * wp;
  tall = length(instanceMatrix[1].xyz);
#endif
  wp = modelMatrix * wp;
  float k = max(0.0, wp.y - 1.5);
  k = k * k * 0.01 / tall;
  float ph = wp.x * 0.21 + wp.z * 0.17;
  transformed.x += (sin(uWindTime * 1.6 + ph) + 0.4 * sin(uWindTime * 3.7 + ph * 2.3)) * k;
  transformed.z += cos(uWindTime * 1.2 + ph * 1.3) * k * 0.6;
}`,
  );
}
