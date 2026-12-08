import { CAR, type MatchSnapshotInfo } from '@torcidas/shared';
import * as THREE from 'three';
import { car } from './scene';

type CarInfo = NonNullable<MatchSnapshotInfo['cars']>[number];

/** Carros dirigíveis: um modelo por carro, suavizado até a posição do último snapshot. */
export class CarViews {
  private readonly views = new Map<string, THREE.Group>();

  constructor(private readonly scene: THREE.Scene) {}

  update(cars: readonly CarInfo[] | undefined, dt: number): void {
    const seen = new Set<string>();
    for (const c of cars ?? []) {
      seen.add(c.id);
      let g = this.views.get(c.id);
      if (!g) {
        g = new THREE.Group();
        // O modelo tem os faróis em +z (sem girar); yaw 0 = +z.
        g.add(car(CAR.hw, CAR.hd, c.color, false, 0));
        g.position.set(c.x, 0, c.z);
        g.rotation.y = c.yaw;
        this.views.set(c.id, g);
        this.scene.add(g);
      }
      g.visible = !c.dead;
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
