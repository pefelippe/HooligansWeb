import { describe, expect, it } from 'vitest';
import { newCarMotion, stepCarMotion } from './carMotion';

/** Anda `secs` s com giro e aceleração constantes. */
const drive = (duas: boolean, o: { speed: number; accel?: number; rate?: number; secs?: number }) => {
  const m = newCarMotion();
  const dt = 1 / 60;
  for (let i = 0, yaw = 0, v = o.speed; i < (o.secs ?? 1) * 60; i++, yaw += (o.rate ?? 0) * dt, v += (o.accel ?? 0) * dt) stepCarMotion(m, yaw, v, dt, duas, 0.33, 2.6);
  return m;
};

describe('movimento dos veículos', () => {
  it('na mesma curva a moto deita para dentro e o carro balança para fora', () => {
    const [moto, carro] = [drive(true, { speed: 10, rate: 0.6 }), drive(false, { speed: 10, rate: 0.6 })];
    expect(moto.roll).toBeLessThan(-0.3);
    expect(carro.roll).toBeGreaterThan(0.01);
    expect(moto.steer).toBeGreaterThan(0);
  });
  it('arrancando o nariz sobe, freando desce, e a velocidade constante assenta', () => {
    expect(drive(true, { speed: 0, accel: 9 }).pitch).toBeLessThan(-0.1);
    expect(drive(false, { speed: 20, accel: -12 }).pitch).toBeGreaterThan(0.02);
    expect(Math.abs(drive(false, { speed: 12, secs: 2 }).pitch)).toBeLessThan(0.002);
  });
  it('a roda gira no sentido e na conta da velocidade; passar de 180° não dá tranco', () => {
    expect(drive(false, { speed: 0.33, secs: 1 }).spin).toBeCloseTo(1, 1);
    const m = newCarMotion();
    stepCarMotion(m, Math.PI - 0.01, 10, 1 / 60, true, 0.33, 2.6);
    stepCarMotion(m, -Math.PI + 0.01, 10, 1 / 60, true, 0.33, 2.6);
    expect(Math.abs(m.lateral)).toBeLessThan(5);
  });
});
