import { describe, expect, it } from 'vitest';
import { addPlayer, Buttons, CAR, carDistance, MOTO, createMatch, type MatchState, type PlayerInput, stepMatch } from '../src';

const idle = (buttons = 0, moveX = 0, moveZ = 0): PlayerInput => ({ moveX, moveZ, aim: 0, buttons });

function city() {
  const m = createMatch('t', 42, 60 * 600, 'briga', 'cidade');
  const car = m.cars[0]!;
  const driver = addPlayer(m, { id: 'd', nick: 'd', team: 0, bot: false });
  // Ao lado da porta do motorista.
  driver.pos = { x: car.pos.x, z: car.pos.z + 1.8 };
  // Para onde o carro aponta em x (a vaga olha para a rua, do lado da sede).
  const rumo = Math.sign(Math.sin(car.yaw));
  return { m, car, driver, rumo };
}

/** Aperta e solta o botão do carro (entra/sai na borda). */
function toggle(m: MatchState, id: string) {
  stepMatch(m, { [id]: idle(Buttons.CAR) });
  stepMatch(m, { [id]: idle() });
}

describe('carros', () => {
  it('a cidade tem carros; os outros mapas não', () => {
    expect(city().m.cars.length).toBeGreaterThanOrEqual(10);
    expect(createMatch('t', 1).cars).toEqual([]);
  });

  it('entra, dirige (o passageiro vai junto) e sai do lado do carro', () => {
    const { m, car, driver, rumo } = city();
    expect(carDistance(car, driver.pos)).toBeLessThan(CAR.enterRange);
    toggle(m, 'd');
    expect(driver.vehicle).toBe(car.id);
    expect(car.seats[0]).toBe('d');
    const x0 = car.pos.x;
    // Empurrar para a frente do carro acelera.
    for (let i = 0; i < 90; i++) stepMatch(m, { d: idle(0, rumo, 0) });
    expect((car.pos.x - x0) * rumo).toBeGreaterThan(8);
    expect(Math.hypot(driver.pos.x - car.pos.x, driver.pos.z - car.pos.z)).toBeLessThan(1.5);
    // Sem acelerar, o carro para sozinho (o pátio da sede é aberto: não bate em nada).
    for (let i = 0; i < 240; i++) stepMatch(m, { d: idle() });
    expect(Math.abs(car.speed)).toBeLessThan(0.01);
    toggle(m, 'd');
    expect(driver.vehicle).toBeNull();
    expect(car.seats).toEqual([null, null, null, null]);
    expect(carDistance(car, driver.pos)).toBeGreaterThan(0.3);
    expect(carDistance(car, driver.pos)).toBeLessThan(3);
  });

  it('atropelar derruba o rival sem nocautear e amassa o carro', () => {
    const { m, car, rumo } = city();
    toggle(m, 'd');
    const rival = addPlayer(m, { id: 'r', nick: 'r', team: 1, bot: false });
    rival.pos = { x: car.pos.x + rumo * 12, z: car.pos.z };
    const hp = rival.hp;
    let hit = false;
    for (let i = 0; i < 120 && !hit; i++) hit = stepMatch(m, { d: idle(0, rumo, 0), r: idle() }).some((e) => e.type === 'runOver' && e.target === 'r');
    expect(hit).toBe(true);
    expect(rival.state).toBe('knockdown');
    expect(rival.hp).toBe(hp);
    expect(car.hp).toBe(CAR.hp - CAR.runOverDamage);
  });

  it('quem está no carro não domina', () => {
    const { m, car, driver } = city();
    toggle(m, 'd');
    const d = m.map.controlPoints[0]!;
    car.pos = { ...d.label };
    for (let i = 0; i < 900; i++) stepMatch(m, { d: idle() });
    expect(driver.vehicle).toBe(car.id);
    expect(m.points[0]!.owner).toBeNull();
  });

  it('destruído: joga os passageiros para fora, deixa a sucata e um novo volta para a vaga depois', () => {
    const { m, car, driver, rumo } = city();
    toggle(m, 'd');
    for (let i = 0; i < 60; i++) stepMatch(m, { d: idle(0, rumo, 0) });
    car.hp = 0;
    const ev = stepMatch(m, { d: idle() });
    expect(ev.some((e) => e.type === 'carDestroyed')).toBe(true);
    expect(driver.vehicle).toBeNull();
    expect(car.deadUntil).toBeGreaterThan(0);
    const wreck = m.cars.find((c) => c.wreck);
    expect(wreck?.pos).toEqual(car.pos);
    driver.pos = { x: car.pos.x + rumo * 30, z: car.pos.z }; // longe da vaga
    for (let i = 0; i < CAR.respawnTicks + 2; i++) stepMatch(m, { d: idle() });
    expect(car.deadUntil).toBe(0);
    expect(car.hp).toBe(CAR.hp);
    expect(car.pos).toEqual({ x: car.home!.x, z: car.home!.z });
    expect(m.cars).toContain(wreck); // a sucata não some sozinha
  });

  it('andando para frente, apontar para trás freia e engata a ré', () => {
    const { m, car, driver } = city();
    toggle(m, 'd');
    const f = { x: Math.sin(car.yaw), z: Math.cos(car.yaw) };
    for (let i = 0; i < 60; i++) stepMatch(m, { d: idle(0, f.x, f.z) });
    expect(car.speed).toBeGreaterThan(5);
    for (let i = 0; i < 120; i++) stepMatch(m, { d: idle(0, -f.x, -f.z) });
    expect(car.speed).toBeLessThan(-1);
    expect(driver.vehicle).toBe(car.id);
  });

  it('tem motos: dois lugares e mais rápidas que o carro', () => {
    const { m } = city();
    const motos = m.cars.filter((c) => c.kind === 'moto');
    expect(motos.length).toBeGreaterThanOrEqual(4);
    expect(motos.every((c) => c.seats.length === 2)).toBe(true);
    expect(MOTO.maxSpeed).toBeGreaterThan(CAR.maxSpeed);
  });
});
