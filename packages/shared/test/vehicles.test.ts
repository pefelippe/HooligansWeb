import { describe, expect, it } from 'vitest';
import { addPlayer, Buttons, carDistance, createMatch, DEFAULT_CONSTANTS, dirFromYaw, stepMatch, type Box, type Car, createFighter, MOTO, CAR, type PlayerInput, stepCars, type VehicleKind, WALL_ALIGN } from '../src';

// Física do carro contra parede, sem cidade: uma muralha comprida em z = 6 (face em z = 5).
const WALL: Box = { x: 0, z: 6, hw: 400, hd: 1, h: 3, kind: 'muro', color: '#888' };
const world = (fighters: ReturnType<typeof createFighter>[]) => ({ tick: 0, fighters, collision: { boxes: [WALL], circles: [], halfW: 500, halfD: 500 } });

function rig(yaw: number, speed: number, kind: VehicleKind = 'carro', z = 0) {
  const spec = kind === 'moto' ? MOTO : CAR;
  const car: Car = { id: 'c', kind, pos: { x: 0, z }, yaw, speed, hp: spec.hp, color: '#fff', seats: new Array(spec.seats).fill(null), home: { x: 0, z, yaw }, deadUntil: 0, hits: {} };
  const d = createFighter({ id: 'd', team: 0, pos: { x: 0, z }, facing: yaw });
  d.vehicle = 'c';
  car.seats[0] = 'd';
  const w = world([d]);
  const run = (ticks: number, input: (car: Car) => PlayerInput) => {
    for (let i = 0; i < ticks; i++) {
      w.tick++;
      stepCars(w, [car], { d: input(car) }, { d: false });
    }
  };
  return { car, run };
}

/** Empurra o WASD na direção `yaw` (o carro vira para onde o motorista aponta). */
const toward = (yaw: number) => (): PlayerInput => ({ moveX: Math.sin(yaw), moveZ: Math.cos(yaw), aim: 0, buttons: 0 });

describe('veículos contra parede', () => {
  for (const kind of ['carro', 'moto'] as const) {
    it(`${kind}: raspando a parede em ângulo raso, desliza ao longo dela em vez de parar`, () => {
      const yaw = Math.atan2(Math.cos(0.26), Math.sin(0.26)); // ~15° para dentro da parede
      const { car, run } = rig(yaw, 15, kind, 3);
      run(120, toward(yaw));
      expect(car.pos.z).toBeLessThan(5); // não atravessou
      expect(car.pos.x).toBeGreaterThan(18); // seguiu raspando
      expect(Math.abs(car.speed)).toBeGreaterThan(6);
    });
  }

  it('batendo a 45°, a lataria se alinha com a parede sem giro seco (a câmera segue o carro)', () => {
    const a = Math.PI / 4;
    const yaw = Math.atan2(Math.cos(a), Math.sin(a));
    const { car, run } = rig(yaw, 15, 'carro', 2);
    let prev = car.yaw;
    let max = 0;
    run(90, (c) => {
      max = Math.max(max, Math.abs(Math.atan2(Math.sin(c.yaw - prev), Math.cos(c.yaw - prev))));
      prev = c.yaw;
      return toward(yaw)();
    });
    expect(max).toBeLessThanOrEqual(WALL_ALIGN + CAR.turnRate / 60 + 1e-9);
    expect(car.pos.z).toBeLessThan(5);
    expect(car.pos.x).toBeGreaterThan(3); // seguiu ao longo da parede
  });

  it('de frente na parede: para e amassa', () => {
    const { car, run } = rig(0, 15, 'carro', 0);
    run(30, toward(0));
    expect(Math.abs(car.speed)).toBeLessThan(3);
    expect(car.hp).toBeLessThan(CAR.hp);
    expect(car.pos.z).toBeLessThan(5);
  });

  it('com o bico na parede, apontar para trás sai de ré', () => {
    const { car, run } = rig(0, 0, 'carro', 5 - CAR.bodyOffset - CAR.bodyRadius);
    run(60, toward(0)); // insiste na parede
    const z0 = car.pos.z;
    run(60, toward(Math.PI));
    expect(z0 - car.pos.z).toBeGreaterThan(1);
  });
});

describe('lataria sólida para quem está a pé', () => {
  it('andar contra um carro parado não atravessa', () => {
    const m = createMatch('t', 42, null, 'briga', 'cidade');
    const car = m.cars.find((c) => c.kind === 'carro')!;
    const f = addPlayer(m, { id: 'p', nick: 'p', team: 0, bot: false });
    const side = dirFromYaw(car.yaw - Math.PI / 2); // lado do carro
    f.pos = { x: car.pos.x + side.x * 3, z: car.pos.z + side.z * 3 };
    const walk = { moveX: -side.x, moveZ: -side.z, aim: 0, buttons: 0 };
    let closest = Infinity;
    for (let i = 0; i < 120; i++) {
      stepMatch(m, { p: walk });
      closest = Math.min(closest, carDistance(car, f.pos));
    }
    expect(closest).toBeGreaterThan(DEFAULT_CONSTANTS.hurtRadius - 0.05);
    expect(f.vehicle).toBeNull();
  });
});

describe('pular por cima de carro dirigível', () => {
  function sideOf() {
    const m = createMatch('t', 42, null, 'briga', 'cidade');
    const car = m.cars.find((c) => c.kind === 'carro')!;
    const f = addPlayer(m, { id: 'p', nick: 'p', team: 0, bot: false });
    const side = dirFromYaw(car.yaw - Math.PI / 2);
    f.pos = { x: car.pos.x + side.x * 1.5, z: car.pos.z + side.z * 1.5 };
    return { m, car, f, toward: { x: -side.x, z: -side.z } };
  }
  for (const run of [false, true]) {
    it(run ? 'correndo: desliza no capô e sai do outro lado' : 'andando: passa por cima e sai do outro lado', () => {
      const { m, car, f, toward } = sideOf();
      const before = (f.pos.x - car.pos.x) * toward.x + (f.pos.z - car.pos.z) * toward.z;
      const btn = run ? Buttons.RUN : 0;
      for (let i = 0; i < 20; i++) stepMatch(m, { p: { moveX: toward.x, moveZ: toward.z, aim: 0, buttons: btn } });
      stepMatch(m, { p: { moveX: toward.x, moveZ: toward.z, aim: 0, buttons: btn | Buttons.JUMP } });
      expect(f.state).toBe('traverse');
      expect(f.traverse?.kind).toBe(run ? 'capo' : 'pular');
      for (let i = 0; i < 60; i++) stepMatch(m, { p: idle0 });
      const after = (f.pos.x - car.pos.x) * toward.x + (f.pos.z - car.pos.z) * toward.z;
      expect(before).toBeLessThan(0);
      expect(after).toBeGreaterThan(CAR.hw);
    });
  }
  it('pela frente (o carro de comprido) não passa', () => {
    const m = createMatch('t', 42, null, 'briga', 'cidade');
    const car = m.cars.find((c) => c.kind === 'carro')!;
    const f = addPlayer(m, { id: 'p', nick: 'p', team: 0, bot: false });
    const fwd = dirFromYaw(car.yaw);
    f.pos = { x: car.pos.x + fwd.x * (CAR.hd + 0.6), z: car.pos.z + fwd.z * (CAR.hd + 0.6) };
    stepMatch(m, { p: { moveX: -fwd.x, moveZ: -fwd.z, aim: 0, buttons: Buttons.JUMP } });
    expect(f.state).not.toBe('traverse');
  });
});
const idle0 = { moveX: 0, moveZ: 0, aim: 0, buttons: 0 };
