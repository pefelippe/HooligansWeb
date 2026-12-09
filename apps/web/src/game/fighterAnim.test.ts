import { DEFAULT_COMBAT_DATA, findMove, type MoveDef } from '@torcidas/shared';
import { describe, expect, it } from 'vitest';
import { attackClip, attackTime, CHARGE_POSE, MAX_CLIP_SPEED, pickAnim, recoil, TICK_S } from './fighterAnim';

const clip = { duration: 1, impact: 0.4 };
const jab = findMove(DEFAULT_COMBAT_DATA, 'punhos.l1') as MoveDef;
const base = { state: 'attack' as const, stateTick: 0, stateDuration: 0, airborne: false, running: false, dodgeKind: 'step' as const, traverse: null };

const heavy = findMove(DEFAULT_COMBAT_DATA, 'punhos.h') as MoveDef;
const total = (m: MoveDef) => m.startup + m.active + m.recovery;

describe('attackTime', () => {
  it('chega ao impacto no último tick de startup', () => {
    expect(attackTime(jab, jab.startup, clip)).toBeCloseTo(0.4);
  });
  it('o clipe nunca toca mais rápido que MAX_CLIP_SPEED (fora o respiro do impacto)', () => {
    for (const m of [jab, heavy]) {
      for (let t = 1; t <= total(m); t++) {
        if (t > m.startup && t <= m.startup + m.active + 1) continue; // respiro do impacto
        const d = attackTime(m, t, clip) - attackTime(m, t - 1, clip);
        expect(d).toBeLessThanOrEqual(MAX_CLIP_SPEED * TICK_S + 1e-9);
      }
    }
  });
  it('golpe curto pula o começo do clipe (pose de guarda) e não toca o fim inteiro', () => {
    expect(attackTime(jab, 0, clip)).toBeGreaterThan(0);
    expect(attackTime(jab, total(jab), clip)).toBeLessThan(1);
  });
  it('pesado sai da pose de carga, sem voltar no tempo ao soltar', () => {
    const charged = pickAnim({ ...base, state: 'charging', stateTick: 30 }, heavy, 0, () => clip).time ?? -1;
    expect(charged).toBeCloseTo(0.4 * CHARGE_POSE);
    expect(attackTime(heavy, 0, clip)).toBeCloseTo(charged);
  });
  it('carga começa na guarda e vai puxando o braço (telegraph)', () => {
    const at = (t: number) => pickAnim({ ...base, state: 'charging', stateTick: t }, heavy, 0, () => clip).time ?? -1;
    expect(at(0)).toBe(0);
    expect(at(3)).toBeGreaterThan(at(1));
    expect(at(10)).toBeCloseTo(at(30));
  });
  it('nunca volta no tempo', () => {
    let last = -1;
    for (let t = 0; t <= jab.startup + jab.active + jab.recovery + 5; t++) {
      const v = attackTime(jab, t, clip);
      expect(v).toBeGreaterThanOrEqual(last);
      last = v;
    }
  });
});

describe('pickAnim', () => {
  it('usa o clipe do golpe e um mapeamento por arma', () => {
    expect(jab).toBeTruthy();
    expect(attackClip(jab)).toBe('Punch_Jab');
    expect(pickAnim({ ...base, stateTick: jab.startup }, jab, 0, () => clip)).toMatchObject({ clip: 'Punch_Jab', time: 0.4 });
  });
  it('escolhe a locomoção pela velocidade', () => {
    const idle = { ...base, state: 'idle' as const };
    expect(pickAnim(idle, undefined, 0, () => clip).clip).toBe('Idle_Loop');
    expect(pickAnim(idle, undefined, 1.4, () => clip).clip).toBe('Walk_Loop');
    expect(pickAnim({ ...idle, running: true }, undefined, 6.5, () => clip)).toMatchObject({ clip: 'Sprint_Loop', speed: 1 });
    expect(pickAnim({ ...idle, airborne: true }, undefined, 3, () => clip)).toMatchObject({ clip: 'Idle_Loop', tuck: 1 });
  });
  it('knockdown cai, fica no chão e levanta sem pular quadro no getup', () => {
    const lay = { duration: 1.53, impact: 0.4 };
    const kd = { ...base, state: 'knockdown' as const, stateDuration: 45 };
    expect(pickAnim({ ...kd, stateTick: 10 }, undefined, 0, () => lay).clip).toBe('Hit_Knockback');
    const end = pickAnim({ ...kd, stateTick: 45 }, undefined, 0, () => lay);
    const start = pickAnim({ ...base, state: 'getup' as const, stateTick: 0, stateDuration: 20 }, undefined, 0, () => lay);
    expect(end.clip).toBe('LayToIdle');
    expect(start.clip).toBe('LayToIdle');
    expect(start.time).toBeCloseTo(end.time ?? -1);
    expect(pickAnim({ ...base, state: 'getup' as const, stateTick: 20, stateDuration: 20 }, undefined, 0, () => lay).time).toBeCloseTo(1.53);
  });
  it('travessias: subir escala o ClimbUp pelo tempo; capô desliza; pular salta', () => {
    const tr = { ...base, state: 'traverse' as const, stateDuration: 20 };
    expect(pickAnim({ ...tr, stateTick: 10, traverse: 'subir' }, undefined, 0, () => clip)).toMatchObject({ clip: 'ClimbUp_1m', time: 0.5 });
    expect(pickAnim({ ...tr, stateTick: 10, traverse: 'capo' }, undefined, 0, () => clip).clip).toBe('Slide_Loop');
    expect(pickAnim({ ...tr, stateTick: 2, traverse: 'pular' }, undefined, 0, () => clip).clip).toBe('NinjaJump_Start');
    expect(pickAnim({ ...tr, stateTick: 20, traverse: 'pular' }, undefined, 0, () => clip)).toMatchObject({ clip: 'NinjaJump_Land', time: 1 });
  });
  it('reação ao golpe pelo peso: leve no peito, forte na cabeça', () => {
    const hs = (d: number) => pickAnim({ ...base, state: 'hitstun', stateTick: 1, stateDuration: d }, undefined, 0, () => clip).clip;
    expect(hs(jab.hitstun)).toBe('Hit_Chest');
    expect(hs(heavy.hitstun)).toBe('Hit_Head');
  });
  it('blockstun empurra o tronco e volta ao fim', () => {
    const bs = (t: number) => pickAnim({ ...base, state: 'blockstun', stateTick: t, stateDuration: 12 }, undefined, 0, () => clip).recoil ?? -1;
    expect(bs(3)).toBeCloseTo(1);
    expect(bs(12)).toBeCloseTo(0);
    expect(recoil(0, 12)).toBe(0);
    expect(pickAnim({ ...base, state: 'block' }, undefined, 0, () => clip).recoil).toBeUndefined();
  });
  it('todo golpe dos dados tem clipe', () => {
    const all = [...Object.values(DEFAULT_COMBAT_DATA.common), ...Object.values(DEFAULT_COMBAT_DATA.weapons).flatMap((w) => [...w.moves.light, w.moves.heavy, w.moves.special])];
    for (const m of all) expect(attackClip(m)).toMatch(/^[A-Z]/);
  });
});
