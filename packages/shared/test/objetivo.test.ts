import { describe, expect, it } from 'vitest';
import { createMatch, MATCH, stepMatch, toMatchInfo } from '../src';

describe('objetivo curto (meta de placar da briga de sala)', () => {
  it('quem chega na meta vence antes do tempo, com evento de fim', () => {
    const m = createMatch('r', 1, MATCH.durationTicks, 'briga', 'pequeno', 20);
    m.score[0] = 20;
    const ev = stepMatch(m, {});
    expect(m.phase).toBe('ended');
    expect(m.result?.winner).toBe(0);
    expect(ev.some((e) => e.type === 'matchEnd')).toBe(true);
    expect(m.sim.tick).toBeLessThan(MATCH.durationTicks);
  });
  it('abaixo da meta segue jogando; a meta vai no snapshot', () => {
    const m = createMatch('r', 1, MATCH.durationTicks, 'briga', 'pequeno', 20);
    m.score[0] = 19;
    stepMatch(m, {});
    expect(m.phase).toBe('playing');
    expect(toMatchInfo(m, 100).scoreToWin).toBe(20);
  });
  it('sem meta (cidade sem fim, bandeirão) o snapshot não manda e o placar não encerra', () => {
    const city = createMatch('c', 1, null, 'briga', 'cidade');
    city.score[0] = 999;
    stepMatch(city, {});
    expect(city.phase).toBe('playing');
    expect(toMatchInfo(city, null).scoreToWin).toBeUndefined();
    const flag = createMatch('b', 1, MATCH.durationTicks, 'bandeirao', 'pequeno', 20);
    expect(flag.scoreToWin).toBeNull();
  });
});
