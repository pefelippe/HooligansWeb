import { describe, expect, it } from 'vitest';
import { applyDaily, dailyChallenges, FIRST_WIN_XP, gameDay, msToNextDay } from '../src';

describe('desafios do dia', () => {
  it('o dia vira à meia-noite de Fortaleza (03:00 UTC)', () => {
    expect(gameDay(Date.UTC(2026, 11, 8, 2, 59))).toBe('2026-12-07');
    expect(gameDay(Date.UTC(2026, 11, 8, 3, 0))).toBe('2026-12-08');
    expect(msToNextDay(Date.UTC(2026, 11, 8, 2, 0))).toBe(3_600_000);
    expect(msToNextDay(Date.UTC(2026, 11, 8, 3, 0))).toBe(86_400_000);
  });
  it('sorteio fixo por dia e usuário, 3 desafios de tipos diferentes', () => {
    const a = dailyChallenges('2026-12-08', 'u1');
    expect(dailyChallenges('2026-12-08', 'u1')).toEqual(a);
    expect(a).toHaveLength(3);
    expect(new Set(a.map((d) => d.stat)).size).toBe(3);
    const days = new Set(Array.from({ length: 20 }, (_, i) => dailyChallenges(`2026-12-${10 + i}`, 'u1').map((d) => d.id).join()));
    expect(days.size).toBeGreaterThan(5);
  });
  it('soma, completa uma vez só e não passa da meta', () => {
    const defs = [
      { id: 'k3', texto: '', stat: 'kos', meta: 3, xp: 100 },
      { id: 'w1', texto: '', stat: 'wins', meta: 1, xp: 150 },
    ] as const;
    const r1 = applyDaily(defs, [0, 0], { kos: 2, assists: 0, won: false, mvp: false }, false);
    expect(r1).toMatchObject({ progress: [2, 0], completed: [], xp: 0, firstWin: false });
    const r2 = applyDaily(defs, r1.progress, { kos: 5, assists: 0, won: true, mvp: false }, false);
    expect(r2).toMatchObject({ progress: [3, 1], completed: [0, 1], xp: 100 + 150 + FIRST_WIN_XP, firstWin: true });
    const r3 = applyDaily(defs, r2.progress, { kos: 5, assists: 0, won: true, mvp: false }, true);
    expect(r3).toMatchObject({ progress: [3, 1], completed: [], xp: 0, firstWin: false });
  });
});
