import { type ControlPointDef, type MatchSnapshotInfo, MORRO, type TeamSide } from '@torcidas/shared';

/** Rei do Morro: a única coisa a fazer agora, para o topo do HUD. null = o modo não é o morro. */
export function objetivo(match: MatchSnapshotInfo, team: TeamSide, lugares: readonly ControlPointDef[]): { titulo: string; nota: string; urgente: boolean } | null {
  const p = match.points[0];
  const def = p && lugares.find((d) => d.id === p.id);
  if (!match.conquistas || !p || !def) return null;
  if (def.sede !== undefined) {
    const nota = match.ticksLeft === 0 ? 'Última invasão: decide a partida' : def.sede === team ? 'Derrube quem entrar até a invasão acabar' : 'Tenha mais gente que eles no ponto';
    return { titulo: def.sede === team ? 'Defenda a base!' : 'Invada a base rival!', nota, urgente: true };
  }
  const falta = MORRO.dominacoesParaInvadir - match.conquistas[team];
  return {
    titulo: `${p.owner === team ? 'Segure' : 'Domine'}: ${def.curto}`,
    nota: falta === 1 ? 'Falta 1 dominação para invadir a base rival' : `Faltam ${falta} dominações para invadir a base rival`,
    urgente: false,
  };
}
