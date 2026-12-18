import { describe, expect, it } from 'vitest';
import {
  addPlayer,
  DEFAULT_COMBAT_DATA,
  type Box,
  Buttons,
  type Car,
  carDistance,
  createFighter,
  createMatch,
  decodeSnapshot,
  encodeSnapshot,
  type Fighter,
  garageCar,
  HELICOPTERO,
  type PlayerInput,
  resolveCircleCollision,
  type Solids,
  stepCars,
  stepMatch,
  TANQUE,
  toMatchInfo,
  type VehicleKind,
  vehicleAllowed,
  VEHICLE_RULES,
  vehicleSpec,
} from '../src';

const idle = (buttons = 0, moveX = 0, moveZ = 0, aim = 0): PlayerInput => ({ moveX, moveZ, aim, buttons });
const KINDS: VehicleKind[] = ['carro', 'moto', 'bicicleta', 'van', 'tanque', 'helicoptero'];

/** Mundo de teste: só as caixas dadas, sem água. */
function world(boxes: Box[] = []) {
  const collision: Solids = { boxes, circles: [], halfW: 300, halfD: 300 };
  return { tick: 0, fighters: [] as Fighter[], collision };
}

/** Veículo com `driver` (time 0) ao volante, virado para +z. */
function drive(w: ReturnType<typeof world>, kind: VehicleKind, pos = { x: 0, z: 0 }) {
  const car = garageCar(kind, kind, pos, 0, '#fff', 'x', 0);
  const d = createFighter({ id: 'd', team: 0, pos: { ...pos } });
  d.vehicle = car.id;
  car.seats[0] = 'd';
  w.fighters.push(d);
  return { car, d };
}

function tick(w: ReturnType<typeof world>, cars: Car[], inputs: Record<string, PlayerInput>, held: Record<string, boolean> = {}) {
  w.tick++;
  return stepCars(w, cars, inputs, held);
}

describe('veículos novos', () => {
  it('cada tipo tem a ficha e os assentos certos', () => {
    const seats: Record<VehicleKind, number> = { carro: 4, moto: 2, bicicleta: 1, van: 8, tanque: 2, helicoptero: 4 };
    for (const k of KINDS) {
      expect(vehicleSpec(k).seats).toBe(seats[k]);
      expect(garageCar('c', k, { x: 0, z: 0 }, 0, '#fff', 'o', 0).seats).toHaveLength(seats[k]);
    }
    expect(vehicleSpec('bicicleta').maxSpeed).toBeLessThan(vehicleSpec('carro').maxSpeed);
    expect(vehicleSpec('tanque').hp).toBeGreaterThan(4 * vehicleSpec('van').hp);
    expect(vehicleSpec('van').hp).toBeGreaterThan(vehicleSpec('carro').hp);
  });

  it('cada sede tem um de cada tipo novo, da torcida, sem encostar em caixa nem em outro veículo', () => {
    const m = createMatch('t', 42, 60 * 600, 'briga', 'cidade');
    const solids = m.sim.collision!;
    for (const sd of m.map.sedes) {
      for (const k of ['bicicleta', 'van', 'tanque', 'helicoptero'] as const) {
        expect(m.cars.filter((c) => c.kind === k && c.team === sd.team), `${k} da torcida ${sd.team}`).toHaveLength(1);
      }
    }
    for (const c of m.cars) {
      const S = vehicleSpec(c.kind);
      for (const s of [-1, 1]) {
        const p = { x: c.pos.x + Math.sin(c.yaw) * S.bodyOffset * s, z: c.pos.z + Math.cos(c.yaw) * S.bodyOffset * s };
        expect(resolveCircleCollision(p, S.bodyRadius, solids, c.y ?? 0, c.team), `${c.id} ${c.kind}`).toBe(0);
      }
      for (const o of m.cars) if (o !== c) expect(carDistance(c, o.pos), `${c.id} × ${o.id}`).toBeGreaterThan(vehicleSpec(o.kind).hw);
    }
    // O teto do helicóptero passa da torre mais alta.
    expect(Math.max(...m.map.boxes.map((b) => b.h))).toBeLessThan(HELICOPTERO.flight!.maxY - 5);
  });

  it('tanque: o canhão estoura no carro da frente, derruba o rival e vira sucata; recarrega em 3 s', () => {
    const w = world();
    const { car: tank } = drive(w, 'tanque');
    const target = garageCar('alvo', 'carro', { x: 0, z: 15 }, Math.PI / 2, '#fff', 'y', 1);
    const rival = createFighter({ id: 'r', team: 1, pos: { x: 1.5, z: 12.5 } });
    w.fighters.push(rival);
    const cars = [tank, target];
    const ev = [...tick(w, cars, { d: idle(Buttons.LIGHT) })];
    const boom = ev.find((e) => e.type === 'explosion');
    expect(boom).toBeDefined();
    expect(boom!.type === 'explosion' && boom!.pos.z).toBeGreaterThan(12);
    expect(boom!.type === 'explosion' && boom!.hit).toEqual(['r']);
    expect(rival.state).toBe('knockdown');
    // Recarregando: segurar o botão não atira de novo.
    const again = tick(w, cars, { d: idle(Buttons.LIGHT) });
    expect(again.some((e) => e.type === 'explosion')).toBe(false);
    expect([...ev, ...again].some((e) => e.type === 'carDestroyed' && e.car === 'alvo')).toBe(true);
    expect(cars.some((c) => c.wreck)).toBe(true);
    expect(tank.hp).toBe(TANQUE.hp);
    for (let i = 0; i < TANQUE.cannon!.reloadTicks; i++) tick(w, cars, { d: idle() });
    expect(tick(w, cars, { d: idle(Buttons.LIGHT) }).some((e) => e.type === 'explosion')).toBe(true);
  });

  it('tanque: passa por cima do carro e esmaga', () => {
    const w = world();
    const { car: tank } = drive(w, 'tanque');
    const parked = garageCar('p', 'carro', { x: 0, z: 8 }, Math.PI / 2, '#fff', 'y', 1);
    const cars = [tank, parked];
    let destroyed = false;
    for (let i = 0; i < 240 && !destroyed; i++) destroyed = tick(w, cars, { d: idle(0, 0, 1) }).some((e) => e.type === 'carDestroyed' && e.car === 'p');
    expect(destroyed).toBe(true);
    expect(tank.hp).toBe(TANQUE.hp);
  });

  it('helicóptero: sobe, bate na lateral do prédio, passa por cima, pousa na laje e desce lá em cima', () => {
    const roof: Box = { x: 0, z: 25, hw: 8, hd: 8, h: 20, kind: 'predio', color: '#fff' };
    const w = world([roof]);
    // Coqueiro no caminho, antes do prédio: lá no alto passa por cima.
    w.collision.circles.push({ x: 0, z: 12, r: 0.4, kind: 'coqueiro' });
    const { car: heli, d } = drive(w, 'helicoptero');
    const cars = [heli];
    // Pousado não anda.
    for (let i = 0; i < 30; i++) tick(w, cars, { d: idle(0, 0, 1) });
    expect(heli.pos.z).toBeCloseTo(0);
    // Sobe 1 s (pega embalo: ~5 m) e vai para a frente: para na parede do prédio.
    for (let i = 0; i < 60; i++) tick(w, cars, { d: idle(Buttons.JUMP) });
    expect(heli.y).toBeGreaterThan(4.5);
    expect(heli.y).toBeLessThan(roof.h);
    for (let i = 0; i < 180; i++) tick(w, cars, { d: idle(0, 0, 1) });
    expect(heli.pos.z).toBeLessThan(roof.z - roof.hd);
    // No ar não desce do helicóptero.
    tick(w, cars, { d: idle(Buttons.CAR) }, {});
    expect(d.vehicle).toBe(heli.id);
    // Sobe acima do prédio e passa por cima.
    for (let i = 0; i < 180; i++) tick(w, cars, { d: idle(Buttons.JUMP) });
    expect(heli.y).toBeGreaterThan(roof.h);
    for (let i = 0; i < 600 && heli.pos.z < roof.z - 10; i++) tick(w, cars, { d: idle(0, 0, 1) });
    for (let i = 0; i < 240; i++) tick(w, cars, { d: idle() }); // solta: para no ar, em cima da laje
    expect(Math.abs(heli.pos.z - roof.z)).toBeLessThan(roof.hd - 2);
    // Desce até a laje e para nela.
    for (let i = 0; i < 600; i++) tick(w, cars, { d: idle(Buttons.DODGE) });
    expect(heli.y).toBeCloseTo(roof.h);
    expect(d.y).toBeCloseTo(roof.h);
    // Pousado: desce, em cima da laje.
    tick(w, cars, { d: idle(Buttons.CAR) }, {});
    expect(d.vehicle).toBeNull();
    expect(d.y).toBeCloseTo(roof.h);
  });

  it('helicóptero com controles do GTA: gira para o aim, sobe com pulo e anda de lado inclinando', () => {
    const w = world();
    const { car: heli } = drive(w, 'helicoptero');
    for (let i = 0; i < 120; i++) tick(w, [heli], { d: idle(Buttons.JUMP) }); // sobe parado
    expect(heli.y ?? 0).toBeGreaterThan(5);
    const z0 = heli.pos.z;
    for (let i = 0; i < 60; i++) tick(w, [heli], { d: idle(0, 1, 0, 0) }); // inclina para +x (de lado, nariz em +z)
    expect(heli.pos.x).toBeGreaterThan(3);
    expect(Math.abs(heli.pos.z - z0)).toBeLessThan(0.5);
    for (let i = 0; i < 120; i++) tick(w, [heli], { d: idle(0, 0, 0, Math.PI / 2) }); // A/D: nariz para +x
    expect(Math.abs(heli.yaw - Math.PI / 2)).toBeLessThan(0.05);
  });

  it('tiro acerta helicóptero no ar (soco não alcança)', () => {
    const w = world();
    const { car: heli } = drive(w, 'helicoptero');
    heli.y = 30;
    const atirador = createFighter({ id: 'a', team: 1, pos: { x: 0, z: -12 } });
    atirador.facing = 0; // +z, olhando para o helicóptero
    const def = DEFAULT_COMBAT_DATA.weapons.pistola!.moves.light[0]!;
    atirador.state = 'attack';
    atirador.move = { def, chainIndex: 0, charge: 0, hitIds: [], dodgedIds: [], segment: 0 } as unknown as NonNullable<Fighter['move']>;
    w.fighters.push(atirador);
    const hp = heli.hp;
    for (let i = 0; i < def.startup + def.active + 2; i++) {
      atirador.stateTick = i;
      tick(w, [heli], { d: idle(Buttons.JUMP) });
    }
    expect(heli.hp).toBe(hp - def.damage); // uma vez por tiro
    const soco = createFighter({ id: 's', team: 1, pos: { x: 0, z: -1 } });
    soco.state = 'attack';
    soco.move = { def: DEFAULT_COMBAT_DATA.weapons.punhos!.moves.light[0]!, chainIndex: 0, charge: 0, hitIds: [], dodgedIds: [], segment: 0 } as unknown as NonNullable<Fighter['move']>;
    soco.stateTick = soco.move!.def.startup + 1;
    w.fighters.splice(w.fighters.indexOf(atirador), 1, soco);
    tick(w, [heli], { d: idle(Buttons.JUMP) });
    expect(heli.hp).toBe(hp - def.damage);
  });

  it('helicóptero: quebrou no ar, cai e explode no chão', () => {
    const w = world();
    const { car: heli } = drive(w, 'helicoptero');
    const cars = [heli];
    for (let i = 0; i < 180; i++) tick(w, cars, { d: idle(Buttons.JUMP) });
    const y0 = heli.y!;
    expect(y0).toBeGreaterThan(15);
    heli.hp = 0;
    tick(w, cars, { d: idle(Buttons.JUMP) });
    tick(w, cars, { d: idle(Buttons.JUMP) });
    expect(heli.falling).toBe(true);
    expect(heli.y).toBeLessThan(y0);
    let ev: ReturnType<typeof tick> = [];
    for (let i = 0; i < 300 && !ev.some((e) => e.type === 'carDestroyed'); i++) ev = tick(w, cars, { d: idle(Buttons.JUMP) });
    expect(ev.some((e) => e.type === 'explosion')).toBe(true);
    expect(ev.some((e) => e.type === 'carDestroyed')).toBe(true);
    expect(cars.find((c) => c.wreck)?.y).toBe(0);
  });

  it('bicicleta: um golpe derruba o ciclista', () => {
    const m = createMatch('t', 42, 60 * 600, 'briga', 'cidade');
    const bike = m.cars.find((c) => c.kind === 'bicicleta' && c.team === 0)!;
    const rider = addPlayer(m, { id: 'r', nick: 'r', team: 0, bot: false });
    rider.pos = { x: bike.pos.x + 1, z: bike.pos.z };
    stepMatch(m, { r: idle(Buttons.CAR) });
    stepMatch(m, { r: idle() });
    expect(rider.vehicle).toBe(bike.id);
    const a = addPlayer(m, { id: 'a', nick: 'a', team: 1, bot: false });
    a.protectedUntil = 0;
    const toBike = Math.atan2(bike.pos.x - (bike.pos.x - 1.2), 0);
    a.pos = { x: bike.pos.x - 1.2, z: bike.pos.z };
    a.facing = toBike;
    for (let t = 0; t < 40 && rider.vehicle; t++) stepMatch(m, { r: idle(), a: idle(t === 0 ? Buttons.LIGHT : 0, 0, 0, toBike) });
    expect(rider.vehicle).toBeNull();
    expect(bike.seats).toEqual([null]);
    expect(rider.state).toBe('knockdown');
  });

  it('limites de uso: desligados, tudo livre; ligados, cobra e exige a dominação', () => {
    expect(vehicleAllowed('tanque', 0, [])).toEqual({ ok: true, preco: 0 });
    const rules = { ...VEHICLE_RULES, tanque: { preco: 1500, exigeDominacao: 'castelao' }, van: { preco: 300 } };
    expect(vehicleAllowed('tanque', 5000, [], true, rules)).toEqual({ ok: false, reason: 'sem_dominacao' });
    expect(vehicleAllowed('tanque', 100, ['castelao'], true, rules)).toEqual({ ok: false, reason: 'sem_dinheiro' });
    expect(vehicleAllowed('tanque', 1500, ['castelao'], true, rules)).toEqual({ ok: true, preco: 1500 });
    expect(vehicleAllowed('van', 300, [], true, rules)).toEqual({ ok: true, preco: 300 });
    expect(vehicleAllowed('carro', 0, [], true, rules)).toEqual({ ok: true, preco: 0 });
  });

  it('o snapshot leva o tipo, a altura do helicóptero e a torre do tanque', () => {
    const m = createMatch('t', 42, 60 * 600, 'briga', 'cidade');
    const heli = m.cars.find((c) => c.kind === 'helicoptero')!;
    const tank = m.cars.find((c) => c.kind === 'tanque')!;
    heli.y = 37.25;
    tank.turret = 1.5;
    const msg = { t: 'snapshot' as const, tick: 1, ackSeq: 0, match: toMatchInfo(m, null), fighters: [] };
    const back = decodeSnapshot(encodeSnapshot(msg))!;
    const cars = back.match.cars!;
    expect(cars.find((c) => c.id === heli.id)).toMatchObject({ kind: 'helicoptero', y: 37.25 });
    expect(cars.find((c) => c.id === tank.id)).toMatchObject({ kind: 'tanque', turret: 1.5 });
    expect(cars.find((c) => c.kind === undefined)).toBeDefined(); // carro não manda o tipo
  });
});

describe('helicóptero com inércia', () => {
  it('girar o nariz não gira o embalo; soltar tudo, vai parando aos poucos', () => {
    const w = world([]);
    const { car: heli } = drive(w, 'helicoptero');
    const cars = [heli];
    for (let i = 0; i < 120; i++) tick(w, cars, { d: idle(Buttons.JUMP) });
    for (let i = 0; i < 240; i++) tick(w, cars, { d: idle(0, 0, 1) });
    const z0 = heli.pos.z;
    // Gira 90° (Q/E) sem pedir direção: segue indo para +z.
    for (let i = 0; i < 60; i++) tick(w, cars, { d: { ...idle(), aim: heli.yaw + 0.6 } });
    expect(Math.abs(heli.spin ?? 0)).toBeGreaterThan(0.5);
    expect(heli.pos.z - z0).toBeGreaterThan(10);
    // Solto: o giro e o embalo morrem aos poucos, não na hora.
    const zSolto = heli.pos.z;
    tick(w, cars, { d: { ...idle(), aim: heli.yaw } });
    expect(Math.abs(heli.spin ?? 0)).toBeGreaterThan(0.3);
    for (let i = 0; i < 30; i++) tick(w, cars, { d: { ...idle(), aim: heli.yaw } });
    expect(heli.pos.z - zSolto).toBeGreaterThan(5);
  });
});
