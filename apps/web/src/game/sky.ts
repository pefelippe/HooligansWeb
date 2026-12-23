import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { addCeu, type Ceu } from './ceu';
import { waterLight } from './water';

// Céu e hora do dia: um ciclo completo a cada CICLO_S, pelo relógio do servidor (todos na partida veem a mesma hora).
// Só mudam uniforms (cor, intensidade, névoa): ligar ou desligar luz e sombra recompilaria todos os shaders.
// O reflexo do céu (scene.environment) é gerado uma vez no carregamento; à noite só perde força.

/** Duração do dia completo (s). */
export const CICLO_S = 600;

/** Uma hora do ciclo. Cores em sRGB, menos as do céu (lineares, direto no shader). */
interface Chave {
  /** Momento no ciclo, 0..1. */
  t: number;
  sunColor: THREE.Color;
  sunIntensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  fog: THREE.Color;
  fogNear: number;
  fogFar: number;
  exposure: number;
  /** Força do reflexo do céu nos materiais PBR (lataria, vidro). */
  envIntensity: number;
  /** Janelas e letreiros acesos (emissive). */
  windowGlow: number;
  /** 0 = dia, 1 = noite: postes, refletores, estrelas e mar escuro. */
  noite: number;
  /** Altura (graus) do sol ou da lua desenhados no céu. */
  disco: number;
  zenite: THREE.Color;
  horizonte: THREE.Color;
  /** Brilho em volta do sol ou da lua. Zero na troca de um pelo outro. */
  brilho: THREE.Color;
  nuvem: THREE.Color;
}

const hex = (h: number) => new THREE.Color(h);
const lin = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b);

const TARDE: Omit<Chave, 't'> = {
  sunColor: hex(0xffdcae), sunIntensity: 2.6, hemiSky: hex(0xc4dcff), hemiGround: hex(0x8a6a4c), hemiIntensity: 1.5,
  fog: hex(0xb4d2ea), fogNear: 90, fogFar: 300, exposure: 1, envIntensity: 1, windowGlow: 0.25, noite: 0, disco: 22,
  zenite: lin(0.035, 0.2, 0.62), horizonte: lin(0.42, 0.68, 0.9), brilho: lin(1, 0.82, 0.55), nuvem: lin(1, 1, 1),
};
const NOITE: Omit<Chave, 't'> = {
  sunColor: hex(0xe4ebff), sunIntensity: 1.6, hemiSky: hex(0x8fa6d6), hemiGround: hex(0x2a241c), hemiIntensity: 0.95,
  fog: hex(0x161d2c), fogNear: 60, fogFar: 230, exposure: 1.15, envIntensity: 0.35, windowGlow: 1, noite: 1, disco: 46,
  zenite: lin(0.005, 0.011, 0.034), horizonte: lin(0.02, 0.03, 0.06), brilho: lin(0.55, 0.65, 0.85), nuvem: lin(0.035, 0.045, 0.075),
};
const DIA = { ...TARDE, sunColor: hex(0xfff0d6), hemiIntensity: 1.6, disco: 34 };
const POR_DO_SOL = {
  ...TARDE, sunColor: hex(0xff9a5c), sunIntensity: 1.7, hemiSky: hex(0xd8b0c8), hemiIntensity: 1.35, fog: hex(0xe3a284), fogNear: 75, fogFar: 270,
  envIntensity: 0.8, windowGlow: 0.6, noite: 0.25, disco: 4, zenite: lin(0.06, 0.1, 0.36), horizonte: lin(0.95, 0.42, 0.2), brilho: lin(1, 0.42, 0.16), nuvem: lin(1, 0.55, 0.45),
};
const AMANHECER = { ...POR_DO_SOL, sunColor: hex(0xffc09a), fog: hex(0xe6b9b4), horizonte: lin(0.9, 0.5, 0.42), zenite: lin(0.07, 0.16, 0.45) };
/** Sol já se pôs, lua ainda não saiu: luz direta em zero, para a sombra mudar de lado sem ninguém ver. */
const PENUMBRA = {
  ...NOITE, sunIntensity: 0, hemiSky: hex(0xa49ac8), hemiIntensity: 1.25, fog: hex(0x5a5372), fogNear: 65, fogFar: 245, exposure: 1.08,
  envIntensity: 0.5, windowGlow: 0.9, noite: 0.7, disco: -6, zenite: lin(0.02, 0.035, 0.13), horizonte: lin(0.2, 0.12, 0.2), brilho: lin(0, 0, 0), nuvem: lin(0.16, 0.12, 0.2),
};

/** Dia ~5 min, noite ~3,5 min, o resto nas passagens. A partida abre em t = 0. */
export const CHAVES: readonly Chave[] = [
  { t: 0, ...DIA },
  { t: 0.38, ...TARDE },
  { t: 0.5, ...POR_DO_SOL },
  { t: 0.55, ...PENUMBRA },
  { t: 0.56, ...PENUMBRA, disco: 46 },
  { t: 0.61, ...NOITE },
  { t: 0.87, ...NOITE },
  { t: 0.91, ...PENUMBRA, disco: 46 },
  { t: 0.92, ...PENUMBRA },
  { t: 0.96, ...AMANHECER },
  { t: 1, ...DIA },
];
/** Entre estes momentos a luz direta é a da lua; fora, a do sol. */
const LUA = [0.555, 0.915] as const;

/** Hora `t` (qualquer número; dá a volta) interpolada em `out`. */
export function horaEm(t: number, out: Chave): Chave {
  const x = ((t % 1) + 1) % 1;
  let i = 1;
  while (CHAVES[i]!.t < x) i++;
  const a = CHAVES[i - 1]!;
  const b = CHAVES[i]!;
  const k = (x - a.t) / (b.t - a.t);
  for (const key of Object.keys(a) as (keyof Chave)[]) {
    const va = a[key];
    const vb = b[key];
    if (va instanceof THREE.Color) (out[key] as THREE.Color).lerpColors(va, vb as THREE.Color, k);
    else (out[key] as number) = va + ((vb as number) - va) * k;
  }
  out.t = x;
  return out;
}

const novaChave = (): Chave => {
  const c = { ...CHAVES[0]! };
  for (const key of Object.keys(c) as (keyof Chave)[]) if (c[key] instanceof THREE.Color) (c[key] as THREE.Color) = (c[key] as THREE.Color).clone();
  return c;
};

/** Hora fixa para prints e ajuste: `?hora=tarde`, `?hora=noite` ou `?hora=0.5` (0..1), senão a do painel de dev. null = ciclo. */
export function horaFixa(): number | null {
  let q = new URLSearchParams(location.search).get('hora');
  try {
    q ??= localStorage.getItem('hora');
  } catch {
    /* sem storage */
  }
  if (q === 'tarde') return 0.38;
  if (q === 'noite') return 0.7;
  const n = q ? Number(q) : NaN;
  return Number.isFinite(n) ? n : null;
}

/** Direção (unitária) do chão para um ponto do céu (graus; rumo 0 = norte/+z, 90 = leste/+x). */
export function skyDirection(elevation: number, azimuth: number, out = new THREE.Vector3()): THREE.Vector3 {
  const el = THREE.MathUtils.degToRad(elevation);
  const az = THREE.MathUtils.degToRad(azimuth);
  return out.set(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az));
}

// shortcut: a sombra fica parada o dia todo (girando devagar, a borda dela treme); se quiser sol andando, girar em passos.
const SOL = { azimuth: 250, dir: skyDirection(26, 250) }; // dezembro em Fortaleza: o sol se põe a oés-sudoeste
const LUAR = { azimuth: 230, dir: skyDirection(50, 230) };

function makeSky(): Sky {
  const sky = new Sky();
  sky.scale.setScalar(10000);
  sky.frustumCulled = false;
  const u = sky.material.uniforms;
  // Azul forte, pouca névoa em volta do sol (senão meia tela estoura de branco) e nuvens fofas.
  u.turbidity!.value = 1.1;
  u.rayleigh!.value = 2.1;
  u.mieCoefficient!.value = 0.0012;
  u.mieDirectionalG!.value = 0.86;
  u.cloudCoverage!.value = 0.5;
  u.cloudDensity!.value = 0.65;
  // Fixo: só ilumina as nuvens (a cor da hora entra por uNuvem). O sol e a lua desenhados usam uLuz.
  u.sunPosition!.value.copy(skyDirection(22, SOL.azimuth));
  return sky;
}

export interface SkyRig {
  hora: Chave;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  sky: Sky;
  ceu: Ceu;
  /** Janelas e letreiros (emissive segue `windowGlow`). */
  janelas: THREE.MeshToonMaterial[];
  /** Luz dos postes: intensidade de noite. */
  postes: { luz: THREE.PointLight; max: number }[];
  /** Brilhos que só existem à noite (cone do poste, refletor). */
  brilhos: { obj: THREE.Object3D; mat: THREE.Material; max: number }[];
}

/** Luz, céu e névoa em `scene`; as cores entram em `aplicarHora`. */
export function buildSky(scene: THREE.Scene): SkyRig {
  const hora = novaChave();
  const hemi = new THREE.HemisphereLight();
  const sun = new THREE.DirectionalLight();
  sun.userData.dir = SOL.dir.clone();
  sun.position.copy(SOL.dir).multiplyScalar(SUN_DIST);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0004;
  setShadowArea(sun, SHADOW_FOOT);
  scene.add(hemi, sun, sun.target);
  scene.fog = new THREE.Fog(0);
  const sky = makeSky();
  // Céu de desenho por baixo das nuvens: o físico, nesta exposição, fica branco em metade da tela.
  Object.assign(sky.material.uniforms, {
    uZenite: { value: hora.zenite },
    uHorizonte: { value: hora.horizonte },
    uBrilho: { value: hora.brilho },
    uNuvem: { value: hora.nuvem },
    uNoite: { value: 0 },
    uSol: { value: 1 },
    uLuz: { value: new THREE.Vector3(0, 1, 0) },
  });
  sky.material.fragmentShader = sky.material.fragmentShader
    .replace('uniform float showSunDisc;', 'uniform float showSunDisc;\nuniform vec3 uZenite, uHorizonte, uBrilho, uNuvem, uLuz;\nuniform float uNoite, uSol;')
    .replace(
      '// Clouds',
      `float up = clamp( direction.y, 0.0, 1.0 );
      float luz = max( dot( direction, uLuz ), 0.0 );
      texColor = mix( uHorizonte, uZenite, pow( up, 0.55 ) );
      vec3 grade = direction * 160.0;
      vec3 h = fract( floor( grade ) * vec3( 0.1031, 0.1030, 0.0973 ) );
      h += dot( h, h.yzx + 33.33 );
      float estrela = step( 0.996, fract( ( h.x + h.y ) * h.z ) ) * smoothstep( 0.45, 0.1, length( fract( grade ) - 0.5 ) );
      texColor += estrela * uNoite * smoothstep( 0.03, 0.3, up ) * vec3( 0.7, 0.8, 1.0 );
      // Sol: disco quase branco, coroa e o clarão em volta. A lua é um modelo (ceu.ts): aqui fica só o halo dela.
      texColor += uBrilho * ( 0.35 * pow( luz, 24.0 ) + 0.5 * pow( luz, 400.0 ) );
      texColor += uSol * step( 0.001, uBrilho.r ) * mix( uBrilho, vec3( 1.0 ), 0.6 ) * 3.0 * smoothstep( 0.9982, 0.9988, luz );`,
    )
    .replace('cloudColor *= max( dayFactor, 0.03 );', 'cloudColor *= max( dayFactor, 0.03 ) * uNuvem;');
  scene.add(sky);
  // Com as nuvens de modelo, as do shader viram só um véu alto.
  sky.material.uniforms.cloudCoverage!.value = 0.2;
  return { hora, sun, hemi, sky, ceu: addCeu(scene, sky.material.uniforms), janelas: [], postes: [], brilhos: [] };
}

/** Põe a cena na hora `t` (0..1). Barato: roda a cada frame. */
export function aplicarHora(rig: SkyRig, scene: THREE.Scene, renderer: THREE.WebGLRenderer, t: number): void {
  if (rig.sky.userData.t === t) return; // hora fixa: deixa os ajustes do painel de dev valerem
  rig.sky.userData.t = t;
  const h = horaEm(t, rig.hora);
  const astro = h.t > LUA[0] && h.t < LUA[1] ? LUAR : SOL;
  (rig.sun.userData.dir as THREE.Vector3).copy(astro.dir);
  rig.sun.color.copy(h.sunColor);
  rig.sun.intensity = h.sunIntensity;
  rig.hemi.color.copy(h.hemiSky);
  rig.hemi.groundColor.copy(h.hemiGround);
  rig.hemi.intensity = h.hemiIntensity;
  const fog = scene.fog as THREE.Fog;
  fog.color.copy(h.fog);
  fog.near = h.fogNear;
  fog.far = h.fogFar;
  renderer.toneMappingExposure = h.exposure;
  scene.environmentIntensity = h.envIntensity;
  const u = rig.sky.material.uniforms;
  u.uNoite!.value = h.noite;
  const luz = skyDirection(h.disco, astro.azimuth, u.uLuz!.value as THREE.Vector3);
  u.uSol!.value = astro === SOL ? 1 : 0;
  const { nuvens, lua, luaMat } = rig.ceu;
  nuvens.rotation.y = t * 0.8; // vento: `t` cresce sem voltar a zero, então não há salto na virada do dia
  lua.position.copy(luz).multiplyScalar(3500);
  luaMat.opacity = astro === LUAR ? THREE.MathUtils.clamp((h.noite - 0.7) / 0.3, 0, 1) : 0;
  lua.visible = luaMat.opacity > 0;
  waterLight.value.setRGB(1 - 0.84 * h.noite, 1 - 0.8 * h.noite, 1 - 0.68 * h.noite);
  for (const m of rig.janelas) m.emissiveIntensity = h.windowGlow;
  for (const p of rig.postes) p.luz.intensity = p.max * h.noite;
  for (const b of rig.brilhos) {
    b.obj.visible = h.noite > 0.01;
    b.mat.opacity = b.max * h.noite;
  }
}

/** Reflexo do céu (uma vez só): PMREM do céu da tarde vira o scene.environment. */
export function bakeEnvironment(renderer: THREE.WebGLRenderer, scene: THREE.Scene): void {
  const env = new THREE.Scene();
  const sky = makeSky();
  sky.material.uniforms.showSunDisc!.value = 0;
  env.add(sky);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(env, 0, 0.1, 20000).texture;
  pmrem.dispose();
  sky.geometry.dispose();
  sky.material.dispose();
}

/** Distância do sol até o alvo da sombra (m): cabe o prédio mais alto entre os dois. */
const SUN_DIST = 90;
/** Meia-largura da sombra (m): a pé, perto e nítida; no helicóptero, grande e mais grossa. */
export const SHADOW_FOOT = 40;
export const SHADOW_HELI = 130;

export function setShadowArea(sun: THREE.DirectionalLight, half: number): void {
  const sc = sun.shadow.camera;
  if (sc.right === half) return;
  sc.left = sc.bottom = -half;
  sc.right = sc.top = half;
  sc.near = 1;
  sc.far = SUN_DIST * 2.2;
  // Folga na proporção do texel: com a sombra grossa do helicóptero, 0,07 deixava a parede listrada.
  sun.shadow.normalBias = 0.07 * (half / SHADOW_FOOT);
  sc.updateProjectionMatrix();
}

const _r = new THREE.Vector3();
const _u = new THREE.Vector3();
const _p = new THREE.Vector3();
/**
 * Sombra centrada em (x, z), presa à grade de texels no espaço da luz: andando, a borda das sombras não tremula.
 */
export function followSun(sun: THREE.DirectionalLight, x: number, z: number): void {
  const dir = (sun.userData.dir as THREE.Vector3 | undefined) ?? _p.set(0, 1, 0);
  const sc = sun.shadow.camera;
  const texel = (sc.right - sc.left) / sun.shadow.mapSize.x;
  _r.crossVectors(THREE.Object3D.DEFAULT_UP, dir).normalize();
  _u.crossVectors(dir, _r).normalize();
  _p.set(x, 0, z);
  const a = Math.round(_p.dot(_r) / texel) * texel;
  const b = Math.round(_p.dot(_u) / texel) * texel;
  const c = _p.dot(dir);
  _p.copy(_r).multiplyScalar(a).addScaledVector(_u, b).addScaledVector(dir, c);
  sun.target.position.copy(_p);
  sun.position.copy(_p).addScaledVector(dir, SUN_DIST);
  sun.target.updateMatrixWorld();
}
