import { describe, expect, it } from 'vitest';
import type { SimState } from '../src';
import { Buttons, duel, FACE_MINUS_Z, FACE_PLUS_Z, fighter, inp, run, tap } from './helpers';

const { LIGHT, HEAVY, KICK, DODGE } = Buttons;

/** Ids de golpe pelos quais `a` passou, em ordem (sem repetir o mesmo seguido). */
function movesOf(s: SimState, data: Parameters<typeof run>[1], ticks: number, script: (t: number) => number): string[] {
  const seen: string[] = [];
  for (let i = 0; i < ticks; i++) {
    run(s, data, 1, (t) => ({ a: inp(script(t), FACE_PLUS_Z) }));
    const id = fighter(s, 'a').move?.def.id;
    if (id && seen[seen.length - 1] !== id) seen.push(id);
  }
  return seen;
}

// Boneco longe: sem acerto, sem hitstop, só a máquina de estados de quem bate.
const solo = () => duel({ b: { pos: { x: 20, z: 20 } } });

describe('buffer de golpes (nada é engolido)', () => {
  it('pesado apertado no começo do leve sai no cancel window', () => {
    const { s, data } = solo();
    expect(movesOf(s, data, 40, (t) => tap(LIGHT, 1, t) | tap(HEAVY, 3, t))).toEqual(['punhos.l1', 'punhos.h']);
    // Saiu do leve antes do fim (cancel), não depois do recovery inteiro.
  });

  it('chute apertado no começo do leve fica na fila e sai quando o leve acaba', () => {
    const { s, data } = solo();
    const l1 = data.weapons.punhos!.moves.light[0]!;
    let kickAt = -1;
    for (let i = 0; i < 40 && kickAt < 0; i++) {
      run(s, data, 1, (t) => ({ a: inp(tap(LIGHT, 1, t) | tap(KICK, 3, t), FACE_PLUS_Z) }));
      if (fighter(s, 'a').move?.def.id === 'chute') kickAt = s.tick;
    }
    expect(kickAt).toBe(l1.startup + l1.active + l1.recovery + 1);
  });

  it('leve → pesado é armadilha de frame, não combo: o alvo já saiu do hitstun', () => {
    const { s, data } = duel();
    for (let i = 0; i < 60; i++) {
      const before = fighter(s, 'b').state;
      const ev = run(s, data, 1, (t) => ({ a: inp(tap(LIGHT, 1, t) | tap(HEAVY, 3, t), FACE_PLUS_Z), b: inp(0, FACE_MINUS_Z) }));
      if (ev.some((e) => e.type === 'hit' && e.move === 'punhos.h')) expect(before).not.toBe('hitstun');
    }
  });

  it('chute na fila depois do leve não acerta quem ainda está em hitstun', () => {
    const { s, data } = duel();
    for (let i = 0; i < 60; i++) {
      const before = fighter(s, 'b').state;
      const ev = run(s, data, 1, (t) => ({ a: inp(tap(LIGHT, 1, t) | tap(KICK, 3, t), FACE_PLUS_Z), b: inp(0, FACE_MINUS_Z) }));
      if (ev.some((e) => e.type === 'hit' && e.move === 'chute')) expect(before).not.toBe('hitstun');
    }
  });

  it('cancelar o leve em pesado acontece no cancel window, não no fim do golpe', () => {
    const { s, data } = solo();
    const l1 = data.weapons.punhos!.moves.light[0]!;
    let switchedAt = -1;
    for (let i = 0; i < 40 && switchedAt < 0; i++) {
      run(s, data, 1, (t) => ({ a: inp(tap(LIGHT, 1, t) | tap(HEAVY, 3, t), FACE_PLUS_Z) }));
      if (fighter(s, 'a').state === 'charging') switchedAt = s.tick;
    }
    expect(switchedAt).toBe(l1.cancelWindow![0]); // leve começa no tick 1 com stateTick 1
  });

  it('leve apertado cedo no recovery do 3º golpe recomeça o combo em vez de sumir', () => {
    const { s, data } = solo();
    const [l1, l2] = data.weapons.punhos!.moves.light;
    // l1 no tick 1; l2 e l3 entram assim que abre cada cancel window; o 4º leve vem no 2º tick do l3.
    const t2 = 1 + l1!.cancelWindow![0];
    const t3 = t2 + l2!.cancelWindow![0];
    const ids = movesOf(s, data, 80, (t) => (t === 1 || t === t2 || t === t3 || t === t3 + 2 ? LIGHT : 0));
    expect(ids).toEqual(['punhos.l1', 'punhos.l2', 'punhos.l3', 'punhos.l1']);
  });

  it('esquiva continua fresca: apertada cedo demais no pesado, expira', () => {
    const { s, data } = solo();
    const h = data.weapons.punhos!.moves.heavy;
    // Pesado de toque (carga mínima) e esquiva no 2º tick: o recovery começa bem depois do buffer.
    run(s, data, 60, (t) => ({ a: inp(tap(HEAVY, 1, t) | tap(DODGE, 3, t), FACE_PLUS_Z) }));
    expect(h.startup + h.active).toBeGreaterThan(data.constants.inputBufferTicks + 2);
    expect(fighter(s, 'a').stamina).toBeGreaterThan(0);
    expect(fighter(s, 'a').dodgeReadyTick).toBe(0); // nunca esquivou
  });
});
