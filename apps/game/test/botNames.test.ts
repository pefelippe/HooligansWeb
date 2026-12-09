import { NICK_MAX, validateNick } from '@torcidas/shared';
import { describe, expect, it } from 'vitest';
import { BOT_NAMES, pickBotName } from '../src/botNames';
import { GameMatch } from '../src/match';

describe('nomes dos bots', () => {
  it('a lista não repete e cabe no limite do nick', () => {
    expect(new Set(BOT_NAMES).size).toBe(BOT_NAMES.length);
    for (const n of BOT_NAMES) {
      expect([...n].length).toBeLessThanOrEqual(NICK_MAX);
      expect(validateNick(n)).toBeNull();
    }
    expect(BOT_NAMES.length).toBeGreaterThanOrEqual(80);
  });

  it('acabou a lista: continua sem repetir', () => {
    const taken = new Set(BOT_NAMES);
    for (let i = 0; i < 50; i++) {
      const n = pickBotName(taken);
      expect(taken.has(n)).toBe(false);
      expect(validateNick(n)).toBeNull();
      taken.add(n);
    }
  });

  it('a cidade enche com 20 por torcida, todos com nome diferente e nenhum "Bot N"', () => {
    const m = new GameMatch('t', 1, () => {});
    const nicks = Object.values(m.state.roster).map((r) => r.nick);
    expect(nicks.length).toBe(m.state.teams.length * 20);
    expect(new Set(nicks).size).toBe(nicks.length);
    expect(nicks.some((n) => /^Bot \d+$/.test(n))).toBe(false);
  });
});
