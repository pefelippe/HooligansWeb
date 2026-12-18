import * as THREE from 'three';

// Mar no shader (plano-visual, passo 12): raso claro na beira, fundo escuro, ondinhas correndo e espuma
// batendo na areia. Uma draw call para o mar inteiro; o tempo é um uniform só, atualizado pelo engine.

/** Relógio da água (s): `waterTime.value = agora` a cada frame. */
export const waterTime = { value: 0 };
/** Luz da hora no mar (o shader não usa as luzes da cena): escurece à noite. */
export const waterLight = { value: new THREE.Color(1, 1, 1) };

const VERT = /* glsl */ `
  #include <common>
  #include <fog_pars_vertex>
  varying vec2 vW;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vW = w.xz;
    vec4 mvPosition = viewMatrix * w;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const SEA_VERT = VERT.replace('varying vec2 vW;', 'varying vec2 vW;\n  varying vec3 vP;').replace('vW = w.xz;', 'vW = w.xz;\n    vP = w.xyz;');

/** Até 4 espigões (x, z, meia-largura, meia-profundidade): a onda bate e espuma em volta deles. */
const MAX_PEDRAS = 4;

const FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uShore;
  uniform float uRaso;
  uniform vec3 uShallow;
  uniform vec3 uMid;
  uniform vec3 uDeep;
  uniform vec3 uFoam;
  uniform vec3 uSky;
  uniform vec3 uLight;
  uniform vec4 uRocks[${MAX_PEDRAS}];
  varying vec2 vW;
  varying vec3 vP;
  #include <common>
  #include <fog_pars_fragment>
  vec2 cell(vec2 p) {
    return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453);
  }
  // Renda (espuma e luz no raso): a borda entre células que se mexem.
  float net(vec2 p, float speed) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    float a = 8.0;
    float b = 8.0;
    for (int y = -1; y <= 1; y++)
      for (int x = -1; x <= 1; x++) {
        vec2 o = vec2(float(x), float(y));
        vec2 h = 0.5 + 0.4 * sin(uTime * speed + 6.2831 * cell(i + o));
        float d = length(o + h - f);
        if (d < a) { b = a; a = d; } else if (d < b) b = d;
      }
    return b - a;
  }
  void main() {
    float d = vW.y - uShore;
    float w1 = sin(vW.x * 0.35 + vW.y * 0.6 - uTime * 1.6);
    float w2 = sin(vW.x * -0.5 + vW.y * 0.27 - uTime * 1.1 + 1.7);
    float w3 = sin(vW.x * 0.11 - uTime * 0.4);
    float wave = (w1 + w2) * 0.25 + w3 * 0.15;
    // Esmeralda no raso, azul-petróleo no fundo (o mar de Fortaleza).
    vec3 col = mix(uShallow, uMid, smoothstep(0.0, uRaso * 1.6, d + wave));
    col = mix(col, uDeep, smoothstep(uRaso * 1.6, uRaso * 7.0, d + wave * 2.0));
    // Céu refletido: quanto mais rasante o olhar, mais claro.
    vec3 eye = normalize(cameraPosition - vP);
    col = mix(col, uSky, 0.4 * pow(1.0 - clamp(eye.y, 0.0, 1.0), 4.0) * (0.85 + 0.15 * w1));
    // Luz no fundo do raso; some de longe antes de serrilhar.
    vec2 p = vW * 0.7 + vec2(w2, w1) * 0.12;
    float px = max(length(dFdx(p)), length(dFdy(p)));
    float perto = 1.0 - smoothstep(0.15, 0.6, px);
    col += (1.0 - smoothstep(0.0, 0.05 + px, net(p, 0.8))) * perto * 0.07 * (1.0 - smoothstep(0.0, uRaso * 2.0, d));
    // Arrebentação: cristas paralelas à praia correndo para a areia, picadas ao longo da costa.
    float P = 9.0;
    float k = (d + uTime * 2.2) / P;
    float ph = fract(k);
    float n = sin(vW.x * 0.09 + floor(k) * 2.3) + 0.6 * sin(vW.x * 0.31 - uTime * 0.25 + floor(k));
    float zona = smoothstep(uRaso * 4.0, uRaso * 1.2, d) * smoothstep(-0.5, 1.5, d);
    float crista = smoothstep(0.80, 0.96, ph) * (1.0 - smoothstep(0.96, 1.0, ph));
    float rastro = smoothstep(0.55, 0.96, ph) * (1.0 - smoothstep(0.96, 1.0, ph)) * 0.45;
    float renda = 1.0 - smoothstep(0.0, 0.12 + px, net(vW * 0.9, 1.4));
    float quebra = max(crista, rastro * mix(0.5, 0.8, renda)) * smoothstep(-0.4, 0.5, n) * zona;
    // Beira: a água sobe e desce na areia, com renda de espuma atrás.
    float reach = 1.0 + 0.9 * sin(uTime * 0.7) + w3 * 0.4;
    float beira = 1.0 - smoothstep(reach - 0.5, reach, d);
    beira = max(beira, (1.0 - smoothstep(reach, reach + 2.5, d)) * renda * 0.45);
    // Espigões: espuma batendo nas pedras.
    float pedra = 0.0;
    for (int i = 0; i < ${MAX_PEDRAS}; i++) {
      vec4 r = uRocks[i];
      if (r.z <= 0.0) continue;
      vec2 q = abs(vW - r.xy) - r.zw;
      float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
      float alcance = 1.6 + 0.8 * sin(uTime * 1.3 + r.x);
      pedra = max(pedra, (1.0 - smoothstep(0.2, alcance, sd)) * mix(0.55, 1.0, renda) * smoothstep(-1.0, 2.0, d));
    }
    float foam = clamp(max(max(quebra, beira), pedra), 0.0, 1.0);
    col = mix(col, uFoam, foam);
    gl_FragColor = vec4(col * uLight, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

type Pedra = { x: number; z: number; hw: number; hd: number };

/** Material do mar com a beira em z = `shore`; dá pé nos primeiros `raso` m. `pedras`: espigões (espuma em volta). */
export function seaMaterial(shore: number, raso: number, pedras: readonly Pedra[] = []): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({
    vertexShader: SEA_VERT,
    fragmentShader: FRAG,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uShore: { value: shore },
        uRaso: { value: raso },
        uShallow: { value: new THREE.Color('#3fd2b8') },
        uMid: { value: new THREE.Color('#12a3a8') },
        uDeep: { value: new THREE.Color('#0b5f86') },
        uFoam: { value: new THREE.Color('#f4fbff') },
        uSky: { value: new THREE.Color('#a9dcf2') },
      },
    ]),
  });
  m.uniforms.uRocks = { value: Array.from({ length: MAX_PEDRAS }, (_, i) => (pedras[i] ? new THREE.Vector4(pedras[i].x, pedras[i].z, pedras[i].hw, pedras[i].hd) : new THREE.Vector4())) };
  // O relógio e a luz são os mesmos objetos para todo mar (o merge clona; eles entram depois).
  m.uniforms.uTime = waterTime;
  m.uniforms.uLight = waterLight;
  return m;
}

type Rect = { x: number; z: number; hw: number; hd: number };

const LAGOA_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec4 uRects[2];
  uniform float uRaso;
  uniform vec3 uLight;
  uniform vec3 uShallow;
  uniform vec3 uDeep;
  uniform vec3 uFoam;
  uniform vec3 uSky;
  uniform vec3 uMud;
  varying vec2 vW;
  varying vec3 vP;
  #include <common>
  #include <fog_pars_fragment>
  // A regra do jogo (lagoaDepth, em shared/map.ts) faz a mesma conta: mudou aqui, muda lá.
  // Distância até a margem (m, positiva dentro) de um retângulo de cantos redondos.
  float inside(vec4 r) {
    float c = min(r.z, r.w) * 0.6;
    vec2 q = abs(vW - r.xy) - r.zw + c;
    return c - length(max(q, 0.0)) - min(max(q.x, q.y), 0.0);
  }
  vec2 cell(vec2 p) {
    return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453);
  }
  // Rede de luz na água: a borda entre células que se mexem.
  float net(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    float a = 8.0;
    float b = 8.0;
    for (int y = -1; y <= 1; y++)
      for (int x = -1; x <= 1; x++) {
        vec2 o = vec2(float(x), float(y));
        vec2 h = 0.5 + 0.4 * sin(uTime * 0.7 + 6.2831 * cell(i + o));
        float d = length(o + h - f);
        if (d < a) { b = a; a = d; } else if (d < b) b = d;
      }
    return b - a;
  }
  void main() {
    // A margem é a da união dos retângulos, com a quina entre eles suavizada.
    float a = inside(uRects[0]);
    float b = inside(uRects[1]);
    float h = max(4.0 - abs(a - b), 0.0) / 4.0;
    float d = max(a, b) + h * h * step(0.001, distance(uRects[0], uRects[1]));
    d += 0.22 * sin(vW.x * 0.9 + sin(vW.y * 0.7)) + 0.18 * sin(vW.y * 1.3 + vW.x * 0.4) - 0.4;
    if (d < -0.35) discard;
    float w1 = sin(vW.x * 0.5 + vW.y * 0.8 - uTime * 0.9);
    float w2 = sin(vW.x * -0.7 + vW.y * 0.4 - uTime * 0.7 + 1.7);
    vec3 col = mix(uShallow, uDeep, smoothstep(0.2, uRaso * 1.8, d + (w1 + w2) * 0.2));
    // Reflexo do céu: quanto mais rasante o olhar, mais claro.
    vec3 eye = normalize(cameraPosition - vP);
    col = mix(col, uSky, 0.55 * pow(1.0 - clamp(eye.y, 0.0, 1.0), 3.0) * (0.85 + 0.15 * w1));
    // De longe a rede some antes de serrilhar.
    vec2 p = vW * 0.95 + vec2(w2, w1) * 0.15;
    float px = max(length(dFdx(p)), length(dFdy(p)));
    float line = 1.0 - smoothstep(0.0, 0.1 + px, net(p));
    col += line * (1.0 - smoothstep(0.15, 0.6, px)) * mix(0.2, 0.06, smoothstep(0.0, uRaso * 1.6, d)) * (0.6 + 0.4 * w1 * w2);
    // Espuma fina na margem e uma segunda linha que vai e volta.
    float foam = 1.0 - smoothstep(0.12, 0.22, d + 0.06 * w1);
    float band = 0.75 + 0.25 * sin(uTime * 0.7);
    foam = max(foam, (1.0 - smoothstep(0.03, 0.1, abs(d - band + 0.12 * w2))) * 0.45);
    col = mix(col, uFoam, foam);
    col = mix(uMud, col, smoothstep(-0.04, 0.04, d));
    gl_FragColor = vec4(col * uLight, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

/** Lagoa de um ou dois retângulos que se cruzam: uma margem só, redonda, com espuma, rede de luz e reflexo do céu. */
export function lagoaMaterial(rects: readonly Rect[], raso: number): THREE.ShaderMaterial {
  const v = (r: Rect) => new THREE.Vector4(r.x, r.z, r.hw, r.hd);
  const m = new THREE.ShaderMaterial({
    vertexShader: SEA_VERT,
    fragmentShader: LAGOA_FRAG,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uRaso: { value: raso },
        uShallow: { value: new THREE.Color('#4fc0bd') },
        uDeep: { value: new THREE.Color('#0e6484') },
        uFoam: { value: new THREE.Color('#f4fbff') },
        uSky: { value: new THREE.Color('#a9dcf2') },
        uMud: { value: new THREE.Color('#4a3622') },
      },
    ]),
  });
  m.uniforms.uRects = { value: [v(rects[0]!), v(rects[1] ?? rects[0]!)] };
  m.uniforms.uTime = waterTime;
  m.uniforms.uLight = waterLight;
  return m;
}
