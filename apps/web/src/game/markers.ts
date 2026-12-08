import { type GameMap, inDominacao, type MatchSnapshotInfo, type TeamSide, type Vec2 } from '@torcidas/shared';
import * as THREE from 'three';

// Marcadores de dominação na tela: onde o seu time está dominando e quais locais seus estão sob
// ataque, com a distância. Fora da tela (ou atrás da câmera), ficam presos na borda apontando.
// Atualizados a cada quadro direto no DOM (o HUD do React roda a 10 Hz e o marcador tremeria).

export type MarkerKind = 'capturing' | 'attack';

const MARGIN = 56;
const _v = new THREE.Vector3();

interface Marker {
  el: HTMLDivElement;
  name: HTMLElement;
  dist: HTMLElement;
}

export class ScreenMarkers {
  private readonly items = new Map<string, Marker>();

  constructor(
    private readonly layer: HTMLElement,
    private readonly map: GameMap,
    private readonly team: TeamSide,
  ) {}

  /** Quais locais marcar agora (testável sem câmera). */
  static pick(match: Pick<MatchSnapshotInfo, 'points' | 'capturing'>, team: TeamSide): { id: string; kind: MarkerKind }[] {
    const out: { id: string; kind: MarkerKind }[] = [];
    for (const p of match.points) {
      if (match.capturing?.[team] === p.id) out.push({ id: p.id, kind: 'capturing' });
      else if (p.owner === team && (p.contested || (p.capTeam !== null && p.capTeam !== team && p.progress > 0))) out.push({ id: p.id, kind: 'attack' });
    }
    return out;
  }

  update(camera: THREE.Camera, me: Vec2 | null, match: Pick<MatchSnapshotInfo, 'points' | 'capturing'>): void {
    const w = this.layer.clientWidth;
    const h = this.layer.clientHeight;
    const want = me ? ScreenMarkers.pick(match, this.team) : [];
    const seen = new Set<string>();
    for (const { id, kind } of want) {
      const cp = this.map.controlPoints.find((x) => x.id === id);
      if (!cp || !me || inDominacao(me, cp)) continue; // já está lá: o chão e o aviso bastam
      seen.add(id);
      let m = this.items.get(id);
      if (!m) {
        const el = document.createElement('div');
        const name = document.createElement('b');
        const dist = document.createElement('small');
        name.textContent = cp.nome;
        el.append(name, dist);
        this.layer.append(el);
        m = { el, name, dist };
        this.items.set(id, m);
      }
      _v.set(cp.label.x, 3, cp.label.z).project(camera);
      let x = (_v.x * 0.5 + 0.5) * w;
      let y = (-_v.y * 0.5 + 0.5) * h;
      const behind = _v.z > 1;
      if (behind) {
        // Atrás da câmera a projeção sai espelhada: desvira e manda para a borda.
        x = w - x;
        y = h - y;
      }
      const edge = behind || x < MARGIN || x > w - MARGIN || y < MARGIN || y > h - MARGIN;
      if (edge) {
        const dx = x - w / 2 || 0.001;
        const dy = y - h / 2 || 0.001;
        const k = Math.min((w / 2 - MARGIN) / Math.abs(dx), (h / 2 - MARGIN) / Math.abs(dy));
        x = w / 2 + dx * k;
        y = h / 2 + dy * k;
      }
      m.el.className = `h-marker ${kind}${edge ? ' edge' : ''}`;
      m.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      m.dist.textContent = `${Math.round(Math.hypot(cp.label.x - me.x, cp.label.z - me.z))} m`;
    }
    for (const [id, m] of this.items) {
      if (seen.has(id)) continue;
      m.el.remove();
      this.items.delete(id);
    }
  }

  dispose(): void {
    for (const m of this.items.values()) m.el.remove();
    this.items.clear();
  }
}
