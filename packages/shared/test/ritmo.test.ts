import { describe, expect, it } from 'vitest';
import { Buttons, duel, FACE_MINUS_Z, FACE_PLUS_Z, fighter, inp, run } from './helpers';

// Ritmo da troca de golpes: vantagem de frame medida na simulação (quem fica livre primeiro, e por quanto).
// Positivo: quem bateu age antes. Trava os números que fazem o combate fluir sem travar nem virar spam.

const free = (st: string) => st === 'idle' || st === 'block';

/** Golpe de `a` (apertado no tick 20, com `b` já em guarda se `block`). Devolve o evento e a vantagem. */
function advantage(bit: number, block: boolean) {
  const { s, data } = duel();
  let aFree = -1;
  let bFree = -1;
  let kind = '';
  for (let i = 0; i < 200 && (aFree < 0 || bFree < 0); i++) {
    const t = s.tick + 1;
    const ev = run(s, data, 1, () => ({ a: inp(t === 20 ? bit : 0, FACE_PLUS_Z), b: inp(block ? Buttons.BLOCK : 0, FACE_MINUS_Z) }));
    for (const e of ev) if (!kind && (e.type === 'hit' || e.type === 'block' || e.type === 'parry')) kind = e.type;
    if (kind && aFree < 0 && free(fighter(s, 'a').state)) aFree = s.tick;
    if (kind && bFree < 0 && free(fighter(s, 'b').state)) bFree = s.tick;
  }
  return { kind, adv: bFree - aFree, data };
}

describe('ritmo (vantagem de frame)', () => {
  const lightStartup = () => duel().data.weapons.punhos!.moves.light[0]!.startup;

  it('leve: quem para no 1º soco perde a vez, mas não dá para punir com outro leve, nem na defesa', () => {
    const hit = advantage(Buttons.LIGHT, false);
    const blk = advantage(Buttons.LIGHT, true);
    expect(hit.kind).toBe('hit');
    expect(blk.kind).toBe('block');
    expect(hit.adv).toBeLessThan(0); // não vira combo infinito de leve reiniciado
    expect(-hit.adv).toBeLessThan(lightStartup());
    expect(-blk.adv).toBeLessThan(lightStartup());
  });

  it('pesado: recompensa no acerto e punível na defesa', () => {
    const hit = advantage(Buttons.HEAVY, false);
    const blk = advantage(Buttons.HEAVY, true);
    expect(hit.kind).toBe('hit');
    expect(hit.adv).toBeGreaterThan(0);
    expect(blk.kind).toBe('block');
    expect(-blk.adv).toBeGreaterThanOrEqual(lightStartup());
  });

  it('chute: derruba no acerto e é punível na defesa', () => {
    const hit = advantage(Buttons.KICK, false);
    const blk = advantage(Buttons.KICK, true);
    expect(hit.adv).toBeGreaterThan(20);
    expect(blk.kind).toBe('block');
    expect(-blk.adv).toBeGreaterThanOrEqual(lightStartup());
  });
});
