import type { MatchSnapshotInfo } from '@torcidas/shared';
import * as THREE from 'three';
import { outlineMaterial, toonMaterial } from './toon';
import { weaponGeometry } from './weaponModels';

/** Armas do Rei do Morro esperando no chão: a peça girando em pé sobre um anel, visível de longe. */
export class ArmasChao {
  private readonly views = new Map<string, THREE.Group>();
  private readonly mat = Object.assign(toonMaterial(0xffffff), { vertexColors: true });
  private readonly borda = outlineMaterial(0x12141b, true);
  private readonly anelGeo = new THREE.RingGeometry(0.75, 0.95, 32).rotateX(-Math.PI / 2);
  private readonly anelMat = new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.85, depthWrite: false });

  constructor(private readonly scene: THREE.Scene) {}

  update(armas: MatchSnapshotInfo['armas'] = [], now: number): void {
    const seen = new Set<string>();
    for (const a of armas) {
      const key = `${a.arma}:${a.x}:${a.z}`;
      seen.add(key);
      let g = this.views.get(key);
      if (!g) {
        const geo = weaponGeometry(a.arma);
        if (!geo) continue;
        g = new THREE.Group();
        const peca = new THREE.Group();
        peca.add(new THREE.Mesh(geo, this.mat), new THREE.Mesh(geo, this.borda));
        geo.computeBoundingSphere();
        peca.scale.setScalar(1.1 / geo.boundingSphere!.radius); // todas do mesmo tamanho: o punhal sumiria no chão
        peca.rotation.z = 0.35;
        const anel = new THREE.Mesh(this.anelGeo, this.anelMat);
        anel.position.y = 0.06;
        g.add(peca, anel);
        g.position.set(a.x, 0, a.z);
        this.scene.add(g);
        this.views.set(key, g);
      }
      g.children[0]!.position.y = 1.3 + Math.sin(now * 0.003) * 0.1;
      g.rotation.y = now * 0.0015;
    }
    for (const [key, g] of this.views) {
      if (seen.has(key)) continue;
      this.scene.remove(g);
      this.views.delete(key);
    }
  }

  /** A geometria das armas é guardada entre partidas (weaponModels): só o que é daqui sai. */
  dispose(): void {
    for (const g of this.views.values()) this.scene.remove(g);
    this.views.clear();
    for (const r of [this.mat, this.borda, this.anelGeo, this.anelMat]) r.dispose();
  }
}
