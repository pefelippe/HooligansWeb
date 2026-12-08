import { applyDaily, FIRST_WIN_XP, levelFromXp, unlocksAt, XP } from '@torcidas/shared';
import { useEffect, useState } from 'react';
import type { Daily } from '../App';
import { playSound } from '../game/sfx';

export interface MatchProgress {
  /** XP total antes da partida. */
  xp: number;
  daily: Daily;
}

interface Props {
  r: { kos: number; assists: number; captures: number; won: boolean; mvp: boolean };
  /** Só na partida rápida: XP de antes e desafios do dia, para prever os bônus que a API vai dar. */
  progress?: MatchProgress;
}

/**
 * Fim de partida: os ganhos em linhas, a barra de XP enchendo de antes até depois e o "subiu de nível"
 * com o que liberou. Os bônus são previsão com a mesma conta do servidor; a home mostra o número oficial.
 */
export function ResultProgress({ r, progress }: Props) {
  const lines: [string, number][] = [['Partida', XP.match]];
  if (r.won) lines.push(['Vitória', XP.win]);
  if (r.kos) lines.push([`${r.kos} ${r.kos === 1 ? 'nocaute' : 'nocautes'}`, r.kos * XP.ko]);
  if (r.assists) lines.push([`${r.assists} ${r.assists === 1 ? 'assistência' : 'assistências'}`, r.assists * XP.assist]);
  if (r.captures) lines.push([`${r.captures} ${r.captures === 1 ? 'captura' : 'capturas'}`, r.captures * XP.capture]);
  if (r.mvp) lines.push(['Melhor em campo', XP.mvp]);
  if (progress) {
    const d = applyDaily(progress.daily.list, progress.daily.list.map((c) => c.progress), r, progress.daily.firstWinUsed);
    for (const i of d.completed) lines.push([`Desafio: ${progress.daily.list[i]!.texto}`, progress.daily.list[i]!.xp]);
    if (d.firstWin) lines.push(['1ª vitória do dia', FIRST_WIN_XP]);
  }
  const total = lines.reduce((a, [, v]) => a + v, 0);

  const before = progress ? levelFromXp(progress.xp) : null;
  const after = progress ? levelFromXp(progress.xp + total) : null;
  const leveled = before && after && after.level > before.level;
  const unlocked = leveled ? Array.from({ length: after.level - before.level }, (_, i) => unlocksAt(before.level + 1 + i)).flat() : [];

  // 0: barra no valor de antes; 1: enche (até o fim do nível, se subiu); 2: nível novo.
  const [step, setStep] = useState(0);
  useEffect(() => {
    const a = setTimeout(() => setStep(1), 400);
    const b = leveled
      ? setTimeout(() => {
          setStep(2);
          playSound('buy', { volume: 1 });
        }, 1500)
      : undefined;
    return () => {
      clearTimeout(a);
      clearTimeout(b);
    };
  }, [leveled]);

  const pct = (x: { into: number; need: number }) => `${(x.into / x.need) * 100}%`;
  const width = !before || !after ? '0%' : step === 0 ? pct(before) : step === 1 ? (leveled ? '100%' : pct(after)) : pct(after);
  const shownLevel = step === 2 && after ? after.level : before?.level;

  return (
    <div className="rp">
      <ul className="rp-lines">
        {lines.map(([k, v], i) => (
          <li key={k} style={{ animationDelay: `${i * 90}ms` }}>
            <span>{k}</span>
            <b>+{v}</b>
          </li>
        ))}
      </ul>
      <p className="result-xp">+{total} XP</p>
      {before && after && (
        <div className="rp-bar">
          <div>
            <b>Nível {shownLevel}</b>
            <small>{step === 2 || !leveled ? `${after.into} / ${after.need} XP` : `${before.into} / ${before.need} XP`}</small>
          </div>
          <i>
            <em key={step === 2 ? 'novo' : 'antes'} style={{ width, transition: step === 2 ? 'none' : undefined }} />
          </i>
        </div>
      )}
      {leveled && step === 2 && (
        <div className="rp-up" role="status">
          <b>Subiu para o nível {after.level}!</b>
          {unlocked.length > 0 && <span>Liberou: {unlocked.map((u) => u.nome).join(', ')}</span>}
        </div>
      )}
    </div>
  );
}
