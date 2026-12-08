import { describe, expect, it } from 'vitest';
import { getTorcida, isClassico, torcidaOfTeam, TORCIDAS } from '../src';

describe('torcidas', () => {
  it('são quatro, uma por time (e sede) e na ordem do time', () => {
    expect(TORCIDAS.map((t) => t.id)).toEqual(['cearalove', 'lions-do-pici', 'bonde-da-jacarecanga', 'galera-de-messejana']);
    TORCIDAS.forEach((t, i) => {
      expect(t.team).toBe(i);
      expect(torcidaOfTeam(t.team).id).toBe(t.id);
    });
  });

  it('rivalidade é simétrica', () => {
    for (const t of TORCIDAS) {
      for (const r of t.rivais) {
        expect(getTorcida(r)).toBeDefined();
        expect(isClassico(r, t.id)).toBe(true);
      }
    }
  });

  it('cores são hex válidos', () => {
    for (const t of TORCIDAS) for (const c of t.cores) expect(c).toMatch(/^#[0-9a-f]{6}$/i);
  });
});
