import { nextRandom } from './rng';

// Desafios do dia e bônus da primeira vitória. Funções puras: a API grava, o cliente mostra e prevê
// com a mesma conta. O dia de jogo vira à meia-noite de Fortaleza (UTC−3 fixo, sem horário de verão).

const DAY_MS = 86_400_000;
const FORTALEZA_MS = -3 * 3_600_000;

/** Dia de jogo, "AAAA-MM-DD". */
export function gameDay(now: number = Date.now()): string {
  return new Date(now + FORTALEZA_MS).toISOString().slice(0, 10);
}

/** Quanto falta para o próximo dia de jogo (desafios novos). */
export function msToNextDay(now: number = Date.now()): number {
  const local = now + FORTALEZA_MS;
  return DAY_MS - (((local % DAY_MS) + DAY_MS) % DAY_MS);
}

export type DailyStat = 'kos' | 'assists' | 'wins' | 'matches' | 'mvp';

export interface DailyDef {
  id: string;
  texto: string;
  stat: DailyStat;
  meta: number;
  xp: number;
}

export const DAILY_POOL: readonly DailyDef[] = [
  { id: 'k3', texto: 'Derrube 3 rivais', stat: 'kos', meta: 3, xp: 100 },
  { id: 'k6', texto: 'Derrube 6 rivais', stat: 'kos', meta: 6, xp: 150 },
  { id: 'k12', texto: 'Derrube 12 rivais', stat: 'kos', meta: 12, xp: 250 },
  { id: 'a3', texto: 'Dê 3 assistências', stat: 'assists', meta: 3, xp: 100 },
  { id: 'a8', texto: 'Dê 8 assistências', stat: 'assists', meta: 8, xp: 200 },
  { id: 'w1', texto: 'Vença 1 partida', stat: 'wins', meta: 1, xp: 150 },
  { id: 'w2', texto: 'Vença 2 partidas', stat: 'wins', meta: 2, xp: 250 },
  { id: 'm2', texto: 'Jogue 2 partidas', stat: 'matches', meta: 2, xp: 100 },
  { id: 'm4', texto: 'Jogue 4 partidas', stat: 'matches', meta: 4, xp: 200 },
  { id: 'mvp', texto: 'Seja o MVP de uma partida', stat: 'mvp', meta: 1, xp: 200 },
];

export const DAILY_COUNT = 3;
/** XP extra na primeira vitória de cada dia de jogo. */
export const FIRST_WIN_XP = 150;

/** Os 3 desafios do dia do jogador: sorteio fixo por (dia, usuário), um de cada tipo de estatística. */
export function dailyChallenges(day: string, userId: string): DailyDef[] {
  let h = 2166136261;
  for (const c of `${day}|${userId}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const rng = { seed: (h >>> 1) || 1 };
  const pool = [...DAILY_POOL];
  const out: DailyDef[] = [];
  while (out.length < DAILY_COUNT && pool.length) {
    const d = pool.splice(Math.floor(nextRandom(rng) * pool.length), 1)[0]!;
    if (!out.some((o) => o.stat === d.stat)) out.push(d);
  }
  return out;
}

export interface DailyResult {
  kos: number;
  assists: number;
  won: boolean;
  mvp: boolean;
}

export interface DailyApplied {
  /** Progresso novo, um número por desafio (nunca passa da meta). */
  progress: number[];
  /** Índices dos desafios que completaram nesta partida. */
  completed: number[];
  /** XP ganho: desafios completados + primeira vitória do dia. */
  xp: number;
  firstWin: boolean;
}

/** Soma uma partida ao progresso do dia. `firstWinUsed`: já ganhou o bônus hoje. */
export function applyDaily(defs: readonly DailyDef[], progress: readonly number[], r: DailyResult, firstWinUsed: boolean): DailyApplied {
  const gain: Record<DailyStat, number> = { kos: r.kos, assists: r.assists, wins: r.won ? 1 : 0, matches: 1, mvp: r.mvp ? 1 : 0 };
  const completed: number[] = [];
  let xp = 0;
  const next = defs.map((d, i) => {
    const before = Math.min(d.meta, progress[i] ?? 0);
    const after = Math.min(d.meta, before + Math.max(0, gain[d.stat]));
    if (before < d.meta && after >= d.meta) {
      completed.push(i);
      xp += d.xp;
    }
    return after;
  });
  const firstWin = r.won && !firstWinUsed;
  if (firstWin) xp += FIRST_WIN_XP;
  return { progress: next, completed, xp, firstWin };
}
