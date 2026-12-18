import { describe, expect, it } from 'vitest';
import { getTorcida, isClassico, torcidaOfTeam, TORCIDAS, TORCIDAS_ATIVAS } from '../src';

describe('torcidas', () => {
  it('duas no jogo, na ordem do time; aposentada não vale mais como escolha', () => {
    expect(TORCIDAS_ATIVAS.map((t) => t.id)).toEqual(['cearalove', 'lions-do-pici']);
    for (const id of ['bonde-da-jacarecanga', 'galera-de-messejana']) expect(getTorcida(id)).toBeUndefined();
    TORCIDAS.forEach((t, i) => {
      expect(t.team).toBe(i);
      expect(torcidaOfTeam(t.team).id).toBe(t.id);
    });
  });

  it('rivalidade é simétrica', () => {
    for (const t of TORCIDAS_ATIVAS) {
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
