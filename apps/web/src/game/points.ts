import type { ControlPointDef, GameMap, MatchSnapshotInfo, TeamSide } from '@torcidas/shared';
import * as THREE from 'three';

// Dominações no mundo: o chão do lugar tingido pelo dono, borda na forma do lugar, barra de captura
// ao longo da borda e o nome flutuando. Sem luz própria (com muitas dominações, cada luz pesa em todo
// material do mapa). Cores relativas a você: aliado azul, rival vermelho, neutro cinza.

export const POINT_COLORS = { ally: '#4dabf7', enemy: '#ff4d5e', neutral: '#c9ced6' } as const;

type PointInfo = MatchSnapshotInfo['points'][number];

const BORDER = 0.3;

interface PointView {
  group: THREE.Group;
  floorMat: THREE.MeshBasicMaterial;
  borderMat: THREE.MeshBasicMaterial;
  /** Barra de captura: tiras sobre a borda, reveladas em ordem (fração do perímetro). */
  bar: { mesh: THREE.Mesh; from: number; len: number; horiz: boolean; x: number; z: number }[];
  barMat: THREE.MeshBasicMaterial;
  perimeter: number;
  label: THREE.Sprite;
  /** Feixe de luz alto: só onde está acontecendo (captura ou disputa), visível de longe. */
  beam: THREE.Mesh;
  beamMat: THREE.MeshBasicMaterial;
}

/** Altura do feixe: passa dos prédios do centro (até ~20 m) com folga. */
const BEAM_H = 70;
let beamTex: THREE.CanvasTexture | null = null;
/** Gradiente vertical: forte no chão, some no alto. */
function beamTexture(): THREE.CanvasTexture {
  if (beamTex) return beamTex;
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 128;
  const g = c.getContext('2d');
  if (g) {
    const grad = g.createLinearGradient(0, 128, 0, 0);
    grad.addColorStop(0, 'rgba(255,255,255,0.95)');
    grad.addColorStop(0.25, 'rgba(255,255,255,0.55)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 4, 128);
  }
  beamTex = new THREE.CanvasTexture(c);
  return beamTex;
}

export const CONTEST_COLOR = '#ffd166';

function nameSprite(text: string): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 96;
  const g = c.getContext('2d');
  if (g) {
    g.font = '800 64px "Barlow Condensed", Inter, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = 10;
    g.strokeStyle = 'rgba(0,0,0,0.85)';
    g.strokeText(text.toUpperCase(), 256, 52);
    g.fillStyle = '#ffffff';
    g.fillText(text.toUpperCase(), 256, 52);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false }));
  s.scale.set(8, 1.5, 1);
  return s;
}

function flat(w: number, d: number, mat: THREE.Material, x: number, z: number, y: number): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
  m.rotation.x = -Math.PI / 2;
  m.position.set(x, y, z);
  return m;
}

export class ControlPoints {
  private readonly views = new Map<string, PointView>();

  constructor(
    private readonly scene: THREE.Scene,
    map: GameMap,
    private readonly myTeam: TeamSide,
  ) {
    for (const d of map.controlPoints) this.views.set(d.id, this.build(d));
  }

  private build(d: ControlPointDef): PointView {
    const group = new THREE.Group();
    const floorMat = new THREE.MeshBasicMaterial({ color: POINT_COLORS.neutral, transparent: true, opacity: 0.12, depthWrite: false });
    const borderMat = new THREE.MeshBasicMaterial({ color: POINT_COLORS.neutral, transparent: true, opacity: 0.85, depthWrite: false });
    const barMat = new THREE.MeshBasicMaterial({ color: POINT_COLORS.ally, transparent: true, opacity: 0.95, depthWrite: false });
    const bar: PointView['bar'] = [];
    let perimeter = 0;
    for (const r of d.area) {
      group.add(flat(r.hw * 2, r.hd * 2, floorMat, r.x, r.z, 0.018));
      // Borda: quatro tiras (norte, leste, sul, oeste), e a barra de captura por cima delas.
      const edges: [number, number, number, number][] = [
        [r.hw * 2, BORDER, r.x, r.z - r.hd + BORDER / 2],
        [BORDER, r.hd * 2, r.x + r.hw - BORDER / 2, r.z],
        [r.hw * 2, BORDER, r.x, r.z + r.hd - BORDER / 2],
        [BORDER, r.hd * 2, r.x - r.hw + BORDER / 2, r.z],
      ];
      for (const [w, dd, x, z] of edges) {
        group.add(flat(w, dd, borderMat, x, z, 0.022));
        const len = Math.max(w, dd);
        const strip = flat(w + (w > dd ? 0 : 0.2), dd + (w > dd ? 0.2 : 0), barMat, x, z, 0.026);
        strip.visible = false;
        group.add(strip);
        bar.push({ mesh: strip, from: perimeter, len, horiz: w > dd, x, z });
        perimeter += len;
      }
    }
    const label = nameSprite(d.nome);
    label.position.set(d.label.x, 4.2, d.label.z);
    group.add(label);
    const beamMat = new THREE.MeshBasicMaterial({ map: beamTexture(), transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.8, BEAM_H, 20, 1, true), beamMat);
    beam.position.set(d.label.x, BEAM_H / 2, d.label.z);
    beam.visible = false;
    beam.renderOrder = 2;
    group.add(beam);
    this.scene.add(group);
    return { group, floorMat, borderMat, bar, barMat, perimeter, label, beam, beamMat };
  }

  colorOf(team: TeamSide | null): string {
    return team === null ? POINT_COLORS.neutral : team === this.myTeam ? POINT_COLORS.ally : POINT_COLORS.enemy;
  }

  update(points: readonly PointInfo[], now: number): void {
    for (const p of points) {
      const v = this.views.get(p.id);
      if (!v) continue;
      const owner = this.colorOf(p.owner);
      v.floorMat.color.set(owner);
      v.borderMat.color.set(owner);
      // Disputado: o chão pisca.
      v.floorMat.opacity = p.contested ? 0.12 + 0.14 * (0.5 + 0.5 * Math.sin(now / 90)) : p.owner === null ? 0.1 : 0.2;
      v.label.position.y = 4.2 + Math.sin(now / 600) * 0.12;
      // Barra só enquanto enche/esvazia: revela as tiras da borda em ordem, a última pela metade.
      const showing = p.capTeam !== null && p.progress > 0 && !(p.owner === p.capTeam && p.progress >= 1);
      const filled = showing ? p.progress * v.perimeter : 0;
      // Feixe: onde está rolando dominação (enchendo, esvaziando ou em disputa).
      v.beam.visible = showing || p.contested;
      if (v.beam.visible) {
        v.beamMat.color.set(p.contested ? CONTEST_COLOR : this.colorOf(p.capTeam));
        v.beamMat.opacity = 0.45 + 0.25 * (0.5 + 0.5 * Math.sin(now / (p.contested ? 110 : 260)));
        v.beam.rotation.y = now / 1500;
      }
      if (showing) v.barMat.color.set(this.colorOf(p.capTeam));
      for (const s of v.bar) {
        const k = Math.max(0, Math.min(1, (filled - s.from) / s.len));
        s.mesh.visible = k > 0;
        if (k <= 0) continue;
        // A tira cresce de uma ponta: no plano deitado, o X é o X do mundo e o Y é o -Z.
        const off = (s.len * (1 - k)) / 2;
        if (s.horiz) {
          s.mesh.scale.set(k, 1, 1);
          s.mesh.position.set(s.x - off, 0.026, s.z);
        } else {
          s.mesh.scale.set(1, k, 1);
          s.mesh.position.set(s.x, 0.026, s.z - off);
        }
      }
    }
  }

  dispose(): void {
    for (const v of this.views.values()) {
      this.scene.remove(v.group);
      v.group.traverse((o) => {
        if (o instanceof THREE.Mesh) o.geometry.dispose();
      });
      v.floorMat.dispose();
      v.borderMat.dispose();
      v.barMat.dispose();
      v.beamMat.dispose();
      v.label.material.map?.dispose();
      v.label.material.dispose();
    }
    this.views.clear();
  }
}
