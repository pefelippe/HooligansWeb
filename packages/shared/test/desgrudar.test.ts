import { describe, expect, it } from 'vitest';
import { createCombatData, createSim, step } from '../src';
import { Buttons, duel, FACE_MINUS_Z, FACE_PLUS_Z, fighter, inp, ofType, run } from './helpers';

/** A socando sem parar. */
const soca = (t: number) => inp(t % 6 === 1 ? Buttons.LIGHT : 0, FACE_PLUS_Z);
const combo3 = /\.l3$/;

describe('sair do combo', () => {
  it('sem reagir, os três socos entram; o terceiro joga longe e protege', () => {
    const { s, data } = duel();
    const ev = run(s, data, 45, (t) => ({ a: soca(t), b: inp(0, FACE_MINUS_Z) }));
    expect(ofType(ev, 'hit').map((h) => h.move)).toEqual(['punhos.l1', 'punhos.l2', 'punhos.l3']);
    expect(ofType(ev, 'stunbreak')).toHaveLength(1);
    expect(fighter(s, 'b').pos.z - fighter(s, 'a').pos.z).toBeGreaterThan(1.4);
  });

  it('C depois do 2º golpe rola para fora antes do 3º, gasta fôlego, tem recarga e não rende contra-golpe', () => {
    const { s, data } = duel();
    let hits = 0;
    const ev = [];
    for (let i = 0; i < 60; i++) {
      const e = step(s, { a: soca(s.tick + 1), b: inp(hits >= 2 && i % 2 ? Buttons.DODGE : 0, FACE_MINUS_Z) }, data);
      hits += ofType(e, 'hit').length;
      ev.push(...e);
      if (fighter(s, 'b').state === 'dodge') break;
    }
    const b = fighter(s, 'b');
    expect(b.state).toBe('dodge');
    expect(b.stamina).toBeLessThanOrEqual(data.constants.maxStamina - data.constants.escape.staminaCost + 1);
    expect(b.dodgeReadyTick).toBeGreaterThan(s.tick + 60);
    ev.push(...run(s, data, 24, (t) => ({ a: soca(t), b: inp(0, FACE_MINUS_Z) })));
    expect(ofType(ev, 'hit').some((h) => combo3.test(h.move))).toBe(false);
    expect(ofType(ev, 'perfectDodge')).toHaveLength(0);
  });

  it('não escapa do primeiro golpe', () => {
    const { s, data } = duel();
    run(s, data, 12, (t) => ({ a: inp(t === 1 ? Buttons.LIGHT : 0, FACE_PLUS_Z), b: inp(t >= 7 && t % 2 ? Buttons.DODGE : 0, FACE_MINUS_Z) }));
    expect(fighter(s, 'b').state).toBe('hitstun');
  });

  it('toda arma de três golpes solta antes do 3º: bloqueio segurado defende, e não vira parry de graça', () => {
    for (const weapon of ['punhos', 'soqueira', 'caco', 'faca', 'punhal', 'cassetete']) {
      const { s, data } = duel({ a: { weapon } });
      let hits = 0;
      const ev = [];
      for (let i = 0; i < 60; i++) {
        const e = step(s, { a: soca(s.tick + 1), b: inp(hits >= 1 ? Buttons.BLOCK : 0, FACE_MINUS_Z) }, data);
        hits += ofType(e, 'hit').length;
        ev.push(...e);
      }
      expect(ofType(ev, 'hit').slice(0, 2).map((h) => h.move), weapon).toEqual([`${weapon}.l1`, `${weapon}.l2`]);
      expect(ofType(ev, 'block')[0]?.move, weapon).toBe(`${weapon}.l3`);
      expect(ofType(ev, 'parry').length, weapon).toBe(0);
    }
  });

  it('quem leva o 3º volta a agir antes de quem bateu', () => {
    const { s, data } = duel();
    for (let i = 0; i < 90; i++) {
      step(s, { a: inp(s.tick < 25 && s.tick % 6 === 0 ? Buttons.LIGHT : 0, FACE_PLUS_Z), b: inp(0, FACE_MINUS_Z) }, data);
      if (s.tick > 30 && fighter(s, 'b').state === 'idle') break;
    }
    expect(fighter(s, 'a').state).toBe('attack');
  });
});

describe('quantos um golpe pega', () => {
  const roda = (weapon: string, buttons: number) => {
    const data = createCombatData();
    const s = createSim(
      [
        { id: 'a', team: 0, pos: { x: 0, z: 0 }, facing: FACE_PLUS_Z, weapon },
        ...[0.7, 0.9, 1.0, 1.1].map((z, i) => ({ id: `b${i}`, team: 1 as const, pos: { x: (i - 1.5) * 0.35, z }, facing: FACE_MINUS_Z })),
      ],
      { sedes: [] },
      data,
    );
    const hits = ofType(run(s, data, 40, (t) => ({ a: inp(t === 1 ? buttons : 0, FACE_PLUS_Z) })), 'hit');
    return { hits, data };
  };

  it('soco, chute, faca e garrafa pegam uma pessoa só', () => {
    for (const [w, b] of [['punhos', Buttons.LIGHT], ['punhos', Buttons.HEAVY], ['punhos', Buttons.KICK], ['faca', Buttons.LIGHT], ['garrafa', Buttons.LIGHT]] as const)
      expect(new Set(roda(w, b).hits.map((h) => h.target)).size, `${w} ${b}`).toBe(1);
  });

  it('taco, barra e cassetete pegam até três: dano cheio no primeiro, 60% nos outros', () => {
    for (const w of ['taco', 'barra', 'cassetete']) {
      const { hits, data } = roda(w, Buttons.LIGHT);
      const cheio = data.weapons[w]!.moves.light[0]!.damage;
      expect(hits.map((h) => h.damage / cheio), w).toEqual([1, expect.closeTo(0.6), expect.closeTo(0.6)]);
    }
  });
});
