import { DEFAULT_COMBAT_DATA, findMove, type MoveDef } from '@torcidas/shared';
import { describe, expect, it } from 'vitest';
import { isUpperTrack } from './animDriver';
import { attackClip, attackTime, CHARGE_POSE, kickPose, locoMix, MAX_CLIP_SPEED, pickAnim, recoil, TICK_S } from './fighterAnim';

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

describe('mistura da locomoção', () => {
  const sum = (w: Record<string, number>) => Object.values(w).reduce((a, b) => a + b, 0);
  it('os pesos somam 1 e mudam sem salto com a velocidade', () => {
    let prev = locoMix(0, true).w;
    for (let v = 0.01; v <= 8; v += 0.01) {
      const { w, rate } = locoMix(v, true);
      expect(sum(w)).toBeCloseTo(1);
      for (const k of Object.keys(w)) expect(Math.abs(w[k]! - prev[k]!)).toBeLessThan(0.05);
      expect(rate).toBeGreaterThanOrEqual(0);
      prev = w;
    }
  });
  it('parado é idle; sem o sprint ligado não corre', () => {
    expect(locoMix(0, false).w.Idle_Loop).toBe(1);
    expect(locoMix(7, false).w.Sprint_Loop).toBe(0);
    expect(locoMix(7, true).w.Sprint_Loop).toBe(1);
  });
  it('soco andando fica no tronco; chute e parado são do corpo todo', () => {
    const walk = pickAnim({ ...base, stateTick: jab.startup }, jab, 2, () => clip);
    expect(walk).toMatchObject({ clip: 'Punch_Jab', upper: true, loco: { speed: 2 } });
    expect(pickAnim({ ...base, stateTick: jab.startup }, jab, 0, () => clip).upper).toBeUndefined();
    const kick = findMove(DEFAULT_COMBAT_DATA, 'chute') as MoveDef;
    expect(kick.kind).toBe('kick');
    expect(pickAnim({ ...base, stateTick: 1 }, kick, 2, () => clip).upper).toBeUndefined();
  });
  it('tronco = coluna, braços e cabeça; pernas = pelve e pernas', () => {
    for (const t of ['spine_01.quaternion', 'Head.quaternion', 'upperarm_r.quaternion', 'index_02_l.quaternion']) expect(isUpperTrack(t)).toBe(true);
    for (const t of ['pelvis.position', 'pelvis.quaternion', 'thigh_l.quaternion', 'ball_r.quaternion']) expect(isUpperTrack(t)).toBe(false);
  });
});

describe('chute', () => {
  const kick = findMove(DEFAULT_COMBAT_DATA, 'chute') as MoveDef;
  it('recolhe, estica no ativo e volta ao chão sem salto', () => {
    expect(kickPose(kick, 0)).toEqual({ kick: 0, knee: 0 });
    expect(kickPose(kick, Math.round(kick.startup * 0.6))).toMatchObject({ knee: expect.closeTo(1, 1) });
    expect(kickPose(kick, kick.startup + 1)).toEqual({ kick: 1, knee: 0 });
    const end = kickPose(kick, kick.startup + kick.active + kick.recovery);
    expect(end.kick).toBeCloseTo(0);
    expect(end.knee).toBeCloseTo(0);
    let prev = kickPose(kick, 0);
    for (let t = 1; t <= kick.startup + kick.active + kick.recovery; t++) {
      const p = kickPose(kick, t);
      expect(Math.abs(p.kick - prev.kick)).toBeLessThan(0.35);
      prev = p;
    }
  });
});

describe('clipes feitos para o torcedor', () => {
  const own = { ...clip, own: true };
  const kick = findMove(DEFAULT_COMBAT_DATA, 'chute') as MoveDef;
  const idle = { ...base, state: 'idle' as const };
  it('chute toca o próprio clipe, com o impacto no fim do startup, sem perna em código', () => {
    const p = pickAnim({ ...base, stateTick: kick.startup }, kick, 0, () => own);
    expect(p.clip).toBe('Kick');
    expect(p.time).toBeCloseTo(own.impact);
    expect(p.kick).toBeUndefined();
  });
  it('cura enfaixa o braço no tempo da canalização e deixa as pernas andarem', () => {
    const heal = (stateTick: number, speed = 0) => pickAnim({ ...base, state: 'healing', stateTick, stateDuration: 120 }, undefined, speed, () => own);
    expect(heal(60)).toMatchObject({ clip: 'Heal', time: own.duration / 2 });
    expect(heal(60, 2)).toMatchObject({ clip: 'Heal', upper: true, loco: { speed: 2 } });
  });
  it('golpe leve alterna a reação; forte é na cabeça e empurrado de lado é lateral', () => {
    const hit = (stateDuration: number, ctx: object) => pickAnim({ ...base, state: 'hitstun', stateDuration }, undefined, 0, () => own, ctx).clip;
    expect(hit(12, { hits: 0 })).not.toBe(hit(12, { hits: 1 }));
    expect(hit(30, { hits: 0 })).toBe('Hit_Head');
    expect(hit(12, { side: true })).toBe('Hit_Side');
  });
  it('pulo segue a velocidade: sai do começo, passa do meio no alto e termina na chegada', () => {
    const at = (vy: number) => pickAnim({ ...idle, airborne: true }, undefined, 0, () => own, { vy }).time!;
    expect(at(6.5)).toBeCloseTo(0);
    expect(at(0)).toBeCloseTo(0.5);
    expect(at(-6.5)).toBeCloseTo(1);
    expect(at(-20)).toBeCloseTo(1);
  });
  it('passo mais curto, cadência maior (o pé não patina)', () => {
    expect(locoMix(4, false, () => 1.5).rate).toBeGreaterThan(locoMix(4, false, () => 3).rate);
  });
});
