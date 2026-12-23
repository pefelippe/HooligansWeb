import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

// Nuvens e lua do Tripo. Ficam a quilômetros, além do alcance da câmera (300 m): a profundidade é espremida
// numa fatia fina no fundo, na frente do céu e atrás de todo o resto. O sol é luz, no shader do céu (sky.ts).

/** Entre 0,9999 (perto) e 0,99999 (longe): as nuvens ainda se tapam na ordem certa. */
const FUNDO = 'gl_Position.z = gl_Position.w * ( 0.9999 + 0.00009 * clamp( gl_Position.w / 4000.0, 0.0, 1.0 ) );';

export interface Ceu {
  nuvens: THREE.Group;
  lua: THREE.Group;
  luaMat: THREE.MeshBasicMaterial;
}

/** [rumo, altura (graus), distância (m), largura (m), formato (0 = gorda, 1 = comprida e baixa)]. Fixo: o céu é o mesmo para todos. */
const NUVENS = [
  [10, 13, 1900, 620, 0], [38, 24, 1500, 380, 1], [62, 9, 2300, 800, 1], [95, 17, 1700, 520, 0], [128, 30, 1400, 330, 0], [150, 10, 2200, 760, 1],
  [183, 20, 1700, 470, 0], [212, 8, 2400, 700, 0], [262, 11, 2300, 640, 1], [285, 27, 1500, 360, 0], [312, 14, 1900, 600, 1], [340, 34, 1300, 300, 1],
] as const;

const nuvemMat = (u: Record<string, THREE.IUniform>) =>
  new THREE.ShaderMaterial({
    uniforms: { uNuvem: u.uNuvem!, uZenite: u.uZenite!, uHorizonte: u.uHorizonte!, uBrilho: u.uBrilho!, uLuz: u.uLuz! },
    vertexShader: `
      varying vec3 vN; varying vec3 vP;
      void main() {
        vec4 p = modelMatrix * instanceMatrix * vec4( position, 1.0 );
        vN = normalize( mat3( modelMatrix ) * mat3( instanceMatrix ) * normal );
        vP = p.xyz - cameraPosition;
        gl_Position = projectionMatrix * viewMatrix * p;
        ${FUNDO}
      }`,
    fragmentShader: `
      uniform vec3 uNuvem, uZenite, uHorizonte, uBrilho, uLuz;
      varying vec3 vN; varying vec3 vP;
      void main() {
        vec3 n = normalize( vN );
        vec3 dir = normalize( vP );
        // Dois tons, como o resto do jogo: lado da luz (ou de cima) claro, barriga na cor do céu.
        float luz = smoothstep( -0.6, 0.6, dot( n, normalize( uLuz + vec3( 0.0, 0.5, 0.0 ) ) ) );
        vec3 sombra = mix( uNuvem, mix( uHorizonte, uZenite, 0.35 ), 0.5 ) * 0.8;
        vec3 cor = mix( sombra, uNuvem, luz );
        // Contraluz perto do sol e da lua, e o ar que apaga a nuvem no horizonte.
        cor += uBrilho * 0.35 * pow( max( dot( dir, uLuz ), 0.0 ), 12.0 );
        cor = mix( cor, uHorizonte, smoothstep( 0.32, 0.02, dir.y ) * 0.55 );
        gl_FragColor = vec4( cor, 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });

/** Carrega nuvens e lua em `scene`. Sem os arquivos, fica o céu do shader. `u`: uniforms do céu, que mudam com a hora. */
export function addCeu(scene: THREE.Scene, u: Record<string, THREE.IUniform>): Ceu {
  const nuvens = new THREE.Group();
  const lua = new THREE.Group();
  const luaMat = new THREE.MeshBasicMaterial({ fog: false, transparent: true, opacity: 0 });
  luaMat.onBeforeCompile = (s) => (s.vertexShader = s.vertexShader.replace('#include <fog_vertex>', FUNDO));
  scene.add(nuvens, lua);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  /** Geometria do modelo com 1 m de largura, centrada. */
  const carregar = async (nome: string) => {
    const { scene: m } = await loader.loadAsync(`${import.meta.env.BASE_URL}models/${nome}.glb`);
    m.updateMatrixWorld(true);
    const mesh = m.getObjectsByProperty('isMesh', true)[0] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
    const geo = mesh.geometry.applyMatrix4(mesh.matrixWorld);
    if (!geo.getAttribute('normal')) geo.computeVertexNormals();
    geo.center().computeBoundingBox();
    const s = geo.boundingBox!.getSize(new THREE.Vector3());
    geo.scale(1 / Math.max(s.x, s.z), 1 / Math.max(s.x, s.z), 1 / Math.max(s.x, s.z));
    if (s.z > s.x) geo.rotateY(Math.PI / 2);
    return { geo, map: mesh.material.map };
  };
  const falhou = (e: unknown) => console.warn('[torcidas] céu do Tripo indisponível', e);
  const mat = nuvemMat(u);
  void carregar('nuvem-1').then(({ geo }) => {
      const inst = new THREE.InstancedMesh(geo, mat, NUVENS.length);
      const o = new THREE.Object3D();
      NUVENS.forEach(([az, el, d, w, comprida], i) => {
        const [a, b] = [THREE.MathUtils.degToRad(az), THREE.MathUtils.degToRad(el)];
        o.position.set(Math.cos(b) * Math.sin(a) * d, Math.sin(b) * d, Math.cos(b) * Math.cos(a) * d);
        o.rotation.y = a + (i % 2 ? Math.PI : 0); // de lado para quem está no mapa
        o.scale.set(w * (comprida ? 1.35 : 1), w * (comprida ? 0.6 : 1), w);
        o.updateMatrix();
        inst.setMatrixAt(i, o.matrix);
      });
      inst.frustumCulled = false;
      nuvens.add(inst);
    }).catch(falhou);
  void carregar('lua').then(({ geo, map }) => {
    luaMat.map = map;
    luaMat.needsUpdate = true;
    const m = new THREE.Mesh(geo, luaMat);
    m.scale.setScalar(300);
    m.rotation.y = 2.4; // a emenda da textura fica para o lado de trás
    m.frustumCulled = false;
    lua.add(m);
  }).catch(falhou);
  return { nuvens, lua, luaMat };
}
