import { CAR, type MatchSnapshotInfo } from '@torcidas/shared';
import * as THREE from 'three';
import { car } from './scene';

type CarInfo = NonNullable<MatchSnapshotInfo['cars']>[number];

const mat = (color: THREE.ColorRepresentation, roughness = 0.6, metalness = 0.1) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const DARK = mat(0x1c1e22, 0.7, 0.3);
const CHROME = mat(0xc8ccd2, 0.25, 0.9);
const JACKET = mat(0x2b2f36, 0.8, 0);
const LIGHT = new THREE.MeshBasicMaterial({ color: 0xfff1c4 });

function part(g: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, rx = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(geo, m);
  mesh.position.set(x, y, z);
  mesh.rotation.x = rx;
  mesh.castShadow = true;
  g.add(mesh);
  return mesh;
}

/** Quem vai na moto aparece de capacete (o lutador some como no carro); z = posição no banco. */
function rider(z: number, helmet: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  part(g, new THREE.BoxGeometry(0.42, 0.55, 0.28), JACKET, 0, 1.25, z + 0.05, 0.3);
  part(g, new THREE.SphereGeometry(0.17, 12, 10), helmet, 0, 1.68, z + 0.12);
  for (const s of [-1, 1]) {
    part(g, new THREE.BoxGeometry(0.14, 0.14, 0.55), JACKET, s * 0.16, 0.95, z + 0.2); // coxa
    part(g, new THREE.BoxGeometry(0.12, 0.5, 0.14), JACKET, s * 0.2, 0.62, z + 0.42); // canela
    part(g, new THREE.BoxGeometry(0.1, 0.1, 0.5), JACKET, s * 0.22, 1.32, z + 0.38, 0.5); // braço
  }
  return g;
}

/** Moto de rua: rodas, tanque na cor, banco, guidão e farol. Frente em +z. */
function moto(color: string): THREE.Group {
  const g = new THREE.Group();
  const paint = mat(color, 0.3, 0.45);
  for (const z of [-0.68, 0.72]) {
    const w = part(g, new THREE.TorusGeometry(0.3, 0.09, 8, 18), DARK, 0, 0.36, z);
    w.rotation.y = Math.PI / 2;
    const hub = part(g, new THREE.CylinderGeometry(0.1, 0.1, 0.14, 10), CHROME, 0, 0.36, z);
    hub.rotation.z = Math.PI / 2;
  }
  part(g, new THREE.BoxGeometry(0.22, 0.3, 0.9), DARK, 0, 0.58, -0.05); // motor e quadro
  part(g, new THREE.BoxGeometry(0.34, 0.26, 0.5), paint, 0, 0.92, 0.25, 0.12); // tanque
  part(g, new THREE.BoxGeometry(0.3, 0.1, 0.75), DARK, 0, 0.92, -0.35); // banco
  part(g, new THREE.BoxGeometry(0.24, 0.16, 0.5), paint, 0, 0.84, -0.78, -0.15); // rabeta
  part(g, new THREE.CylinderGeometry(0.03, 0.03, 0.7, 6), CHROME, 0, 0.7, 0.62, 0.45); // garfo
  const bar = part(g, new THREE.CylinderGeometry(0.025, 0.025, 0.7, 6), CHROME, 0, 1.08, 0.5);
  bar.rotation.z = Math.PI / 2;
  part(g, new THREE.CylinderGeometry(0.09, 0.07, 0.08, 12), LIGHT, 0, 0.98, 0.66, Math.PI / 2); // farol
  part(g, new THREE.CylinderGeometry(0.05, 0.06, 0.6, 8), CHROME, 0.16, 0.45, -0.55, Math.PI / 2 - 0.15); // escape
  return g;
}

/** Carros e motos dirigíveis: um modelo cada, suavizado até a posição do último snapshot. */
export class CarViews {
  private readonly views = new Map<string, THREE.Group>();
  private readonly riders = new Map<string, THREE.Group[]>();

  constructor(private readonly scene: THREE.Scene) {}

  update(cars: readonly CarInfo[] | undefined, dt: number): void {
    const seen = new Set<string>();
    for (const c of cars ?? []) {
      seen.add(c.id);
      let g = this.views.get(c.id);
      if (!g) {
        g = new THREE.Group();
        // O modelo tem os faróis em +z (sem girar); yaw 0 = +z.
        if (c.moto) {
          g.add(moto(c.color));
          const rs = [rider(-0.15, mat(c.color, 0.3, 0.4)), rider(-0.68, mat(0xe9ecef, 0.3, 0.2))];
          g.add(...rs);
          this.riders.set(c.id, rs);
        } else g.add(car(CAR.hw, CAR.hd, c.color, false, 0));
        g.position.set(c.x, 0, c.z);
        g.rotation.y = c.yaw;
        this.views.set(c.id, g);
        this.scene.add(g);
      }
      g.visible = !c.dead;
      this.riders.get(c.id)?.forEach((r, i) => (r.visible = !!c.seats[i]));
      // Snapshot chega a ~20 Hz: aproxima rápido; salto grande (vaga, respawn) vai direto.
      const far = Math.hypot(g.position.x - c.x, g.position.z - c.z) > 6;
      const k = far ? 1 : 1 - Math.exp(-dt * 18);
      g.position.x += (c.x - g.position.x) * k;
      g.position.z += (c.z - g.position.z) * k;
      g.rotation.y += Math.atan2(Math.sin(c.yaw - g.rotation.y), Math.cos(c.yaw - g.rotation.y)) * k;
    }
    for (const [id, g] of this.views) {
      if (seen.has(id)) continue;
      this.scene.remove(g);
      this.views.delete(id);
      this.riders.delete(id);
    }
  }

  /** Posição desenhada (a câmera de quem está dentro segue o carro, não o snapshot cru). */
  drawn(id: string): THREE.Vector3 | undefined {
    return this.views.get(id)?.position;
  }

  dispose(): void {
    for (const g of this.views.values()) this.scene.remove(g);
    this.views.clear();
  }
}
