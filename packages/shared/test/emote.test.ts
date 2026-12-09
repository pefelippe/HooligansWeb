import { describe, expect, it } from 'vitest';
import { addPlayer, createMatch, matchEmote, type PlayerInput, stepMatch, TICK_RATE, toSnapshot } from '../src';

const idle: PlayerInput = { moveX: 0, moveZ: 0, aim: 0, buttons: 0 };

describe('provocação', () => {
  it('parado começa, aparece no snapshot e acaba sozinha', () => {
    const m = createMatch('t', 1, 60 * 600, 'briga', 'pequeno');
    const f = addPlayer(m, { id: 'a', nick: 'ana', team: 0, bot: false });
    expect(matchEmote(m, 'a', 'danca')).toBe(true);
    stepMatch(m, { a: idle });
    expect(toSnapshot(m.sim, f).emote).toBe('danca');
    for (let i = 0; i < 6 * TICK_RATE; i++) stepMatch(m, { a: idle });
    expect(f.emote).toBeUndefined();
  });
  it('mexer cancela; id desconhecido é recusado', () => {
    const m = createMatch('t', 1, 60 * 600, 'briga', 'pequeno');
    const f = addPlayer(m, { id: 'a', nick: 'ana', team: 0, bot: false });
    expect(matchEmote(m, 'a', 'hack')).toBe(false);
    matchEmote(m, 'a', 'sim');
    stepMatch(m, { a: { ...idle, moveX: 1 } });
    expect(f.emote).toBeUndefined();
  });
});
