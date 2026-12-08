import { attackPhase, type Fighter, isStanding } from './combat/fsm';
import { dirFromYaw } from './combat/geometry';
import { Buttons, type PlayerInput } from './combat/input';
import { knockAway } from './combat/sim';
import { TICK_RATE, type Vec2 } from './combat/types';
import { DEFAULT_COMBAT_DATA } from './combat/weapons';
import { type GameMap, resolveCircleCollision } from './map';

// Carros dirigíveis (cidade). Ficam na partida, fora do mapa estático (a grade de colisão é das caixas
// paradas). Quem está dentro sai da briga (`Fighter.vehicle`): não bate, não apanha, não domina.
// v1: só o servidor simula (sem predição do motorista); carro parado ou de aliado não bloqueia quem
// está a pé; carro não bate em carro; bots não dirigem.

export const CAR = {
  hw: 0.95,
  hd: 2.2,
  seats: 4,
  /** m/s: ~2,5× a corrida. */
  maxSpeed: 18,
  reverseSpeed: 6,
  accel: 9,
  brake: 22,
  drag: 5,
  /** rad/s com o carro andando (parado não vira). */
  turnRate: 2.2,
  hp: 200,
  /** Distância (m) da lataria até onde dá para entrar. */
  enterRange: 2.2,
  /** Acima disso, encostar num rival derruba. */
  runOverSpeed: 5,
  runOverForce: 9,
  /** Cada atropelamento amassa o carro; batida forte também; golpe a pé também. */
  runOverDamage: 15,
  crashDamagePerMs: 4,
  hitDamage: 20,
  respawnTicks: 20 * TICK_RATE,
} as const;

/** Assentos (x para a direita, z para a frente, no referencial do carro). O 0 é o do motorista. */
const SEATS: Vec2[] = [
  { x: -0.45, z: 0.3 },
  { x: 0.45, z: 0.3 },
  { x: -0.45, z: -0.8 },
  { x: 0.45, z: -0.8 },
];

export interface Car {
  id: string;
  pos: Vec2;
  yaw: number;
  /** m/s ao longo da frente (negativo = ré). */
  speed: number;
  hp: number;
  color: string;
  /** Quem está em cada assento (0 = motorista). */
  seats: (string | null)[];
  home: { x: number; z: number; yaw: number };
  /** Destruído até este tick (0 = inteiro). */
  deadUntil: number;
  /** Golpes a pé que já amassaram (lutador → tick em que o golpe começou). */
  hits: Record<string, number>;
}

export type CarEvent =
  | { type: 'carEnter'; tick: number; car: string; by: string; seat: number }
  | { type: 'carExit'; tick: number; car: string; by: string }
  | { type: 'runOver'; tick: number; car: string; driver: string | null; target: string }
  | { type: 'carDestroyed'; tick: number; car: string };

const COLORS = ['#c0c4cc', '#8b1e2d', '#1f3f7a', '#f2f2f2', '#2e5e3e', '#a8742a'];

export function createCars(map: GameMap): Car[] {
  return (map.carSpawns ?? []).map((h, i) => ({
    id: `car${i}`,
    pos: { x: h.x, z: h.z },
    yaw: h.yaw,
    speed: 0,
    hp: CAR.hp,
    color: COLORS[i % COLORS.length]!,
    seats: new Array<string | null>(CAR.seats).fill(null),
    home: { ...h },
    deadUntil: 0,
    hits: {},
  }));
}

/** Distância do ponto até a lataria (0 dentro). */
export function carDistance(car: Pick<Car, 'pos' | 'yaw'>, p: Vec2): number {
  const f = dirFromYaw(car.yaw);
  const dx = p.x - car.pos.x;
  const dz = p.z - car.pos.z;
  const along = dx * f.x + dz * f.z;
  const side = dx * f.z - dz * f.x;
  return Math.hypot(Math.max(0, Math.abs(side) - CAR.hw), Math.max(0, Math.abs(along) - CAR.hd));
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Ponto do carro no mundo a partir do referencial dele (x direita, z frente). */
function local(car: Car, p: Vec2): Vec2 {
  const f = dirFromYaw(car.yaw);
  // Direita = frente girada -90° em torno de Y.
  return { x: car.pos.x + f.x * p.z - f.z * p.x, z: car.pos.z + f.z * p.z + f.x * p.x };
}

interface CarWorld {
  tick: number;
  fighters: Fighter[];
  collision: Pick<GameMap, 'boxes' | 'circles' | 'halfW' | 'halfD'>;
}

/**
 * Um tick dos carros, antes do passo da briga: entrar/sair (botão CAR, na borda), dirigir, bater,
 * atropelar, amassar e explodir. `held` guarda o botão do tick anterior de cada lutador.
 */
export function stepCars(w: CarWorld, cars: Car[], inputs: Readonly<Record<string, PlayerInput | undefined>>, held: Record<string, boolean>): CarEvent[] {
  const events: CarEvent[] = [];
  const byId = new Map(w.fighters.map((f) => [f.id, f]));
  const dt = 1 / TICK_RATE;

  for (const car of cars) {
    // Assento de quem saiu da partida ou foi tirado do carro por fora.
    car.seats = car.seats.map((id) => (id && byId.get(id)?.vehicle === car.id ? id : null));
    if (car.deadUntil && w.tick >= car.deadUntil) respawnCar(car, w);
  }

  // Entrar e sair: só na borda do botão.
  for (const f of w.fighters) {
    const down = !!((inputs[f.id]?.buttons ?? 0) & Buttons.CAR);
    const pressed = down && !held[f.id];
    held[f.id] = down;
    if (!pressed) continue;
    if (f.vehicle) {
      const car = cars.find((c) => c.id === f.vehicle);
      if (car) exitCar(w, car, f, events);
      else f.vehicle = null;
      continue;
    }
    if (!isStanding(f) || f.carrying || f.y > 0.3) continue;
    const car = cars
      .filter((c) => !c.deadUntil && c.seats.includes(null) && carDistance(c, f.pos) <= CAR.enterRange)
      .sort((a, b) => carDistance(a, f.pos) - carDistance(b, f.pos))[0];
    if (!car) continue;
    const seat = car.seats.indexOf(null);
    car.seats[seat] = f.id;
    f.vehicle = car.id;
    f.running = false;
    f.vel = { x: 0, z: 0 };
    f.lockTarget = null;
    events.push({ type: 'carEnter', tick: w.tick, car: car.id, by: f.id, seat });
  }

  for (const car of cars) {
    if (car.deadUntil) continue;
    drive(car, car.seats[0] ? inputs[car.seats[0]] : undefined, dt);
    move(w, car, dt);
    if (Math.abs(car.speed) > CAR.runOverSpeed) runOver(w, car, events);
    dentByHits(w, car);
    if (car.hp <= 0) destroy(w, car, events);
    // Passageiros acompanham o carro.
    car.seats.forEach((id, i) => {
      const f = id ? byId.get(id) : undefined;
      if (!f) return;
      f.pos = local(car, SEATS[i]!);
      f.facing = car.yaw;
      f.y = 0;
      f.vy = 0;
    });
  }
  return events;
}

/** Vai para onde o motorista aponta: vira na direção do WASD e acelera; apontar para trás dá ré. */
function drive(car: Car, input: PlayerInput | undefined, dt: number): void {
  const mx = input?.moveX ?? 0;
  const mz = input?.moveZ ?? 0;
  const push = Math.min(1, Math.hypot(mx, mz));
  let target = 0;
  if (push > 0.2) {
    const diff = wrap(Math.atan2(mx, mz) - car.yaw);
    const forward = Math.abs(diff) <= 2.2 || car.speed > 3;
    // De ré, quem aponta para o desejo é a traseira.
    const steer = forward ? diff : wrap(diff - Math.PI);
    const grip = Math.min(1, Math.abs(car.speed) / 6);
    const turn = Math.max(-CAR.turnRate * dt, Math.min(CAR.turnRate * dt, steer)) * grip;
    car.yaw = wrap(car.yaw + turn);
    target = forward ? CAR.maxSpeed * push * Math.max(0.35, Math.cos(steer)) : -CAR.reverseSpeed * push;
  }
  const s = car.speed;
  const rate = target === 0 ? CAR.drag : Math.sign(target) !== Math.sign(s) && Math.abs(s) > 0.1 ? CAR.brake : CAR.accel;
  car.speed = s < target ? Math.min(target, s + rate * dt) : Math.max(target, s - rate * dt);
}

/** Anda e bate: dois círculos (frente e traseira) contra o mapa; batida forte amassa. */
function move(w: CarWorld, car: Car, dt: number): void {
  if (Math.abs(car.speed) < 1e-3) return;
  const f = dirFromYaw(car.yaw);
  car.pos = { x: car.pos.x + f.x * car.speed * dt, z: car.pos.z + f.z * car.speed * dt };
  const front = { x: car.pos.x + f.x * 1.2, z: car.pos.z + f.z * 1.2 };
  const back = { x: car.pos.x - f.x * 1.2, z: car.pos.z - f.z * 1.2 };
  const pushed = Math.max(resolveCircleCollision(front, 1, w.collision), resolveCircleCollision(back, 1, w.collision));
  car.pos = { x: (front.x + back.x) / 2, z: (front.z + back.z) / 2 };
  if (pushed > 0.02) {
    const impact = Math.abs(car.speed);
    if (impact > 6) car.hp -= (impact - 6) * CAR.crashDamagePerMs;
    car.speed *= 0.2;
  }
}

/** Rival de pé encostado na lataria com o carro andando: cai (nunca nocauteia). */
function runOver(w: CarWorld, car: Car, events: CarEvent[]): void {
  const driver = car.seats[0] ?? null;
  const team = w.fighters.find((f) => f.id === driver)?.team;
  for (const f of w.fighters) {
    if (f.vehicle || !isStanding(f) || f.y > 1 || f.state === 'knockdown') continue;
    if (team !== undefined && f.team === team) continue;
    if (carDistance(car, f.pos) > DEFAULT_COMBAT_DATA.constants.hurtRadius) continue;
    knockAway(f, car.pos, CAR.runOverForce);
    car.hp -= CAR.runOverDamage;
    events.push({ type: 'runOver', tick: w.tick, car: car.id, driver, target: f.id });
  }
}

/** Golpe a pé na fase ativa, com a lataria ao alcance e à frente: amassa uma vez por golpe. */
function dentByHits(w: CarWorld, car: Car): void {
  for (const f of w.fighters) {
    if (f.vehicle || f.state !== 'attack' || !f.move) continue;
    if (attackPhase(f.move.def, f.stateTick) !== 'active') continue;
    const started = w.tick - f.stateTick;
    if (car.hits[f.id] === started) continue;
    if (carDistance(car, f.pos) > 1.4) continue;
    const d = dirFromYaw(f.facing);
    const toCar = { x: car.pos.x - f.pos.x, z: car.pos.z - f.pos.z };
    if (d.x * toCar.x + d.z * toCar.z < 0) continue; // de costas para o carro
    car.hits[f.id] = started;
    car.hp -= CAR.hitDamage;
  }
}

function destroy(w: CarWorld, car: Car, events: CarEvent[]): void {
  for (const id of car.seats) {
    const f = id ? w.fighters.find((x) => x.id === id) : undefined;
    if (!f) continue;
    place(w, car, f);
    knockAway(f, car.pos, 4);
  }
  car.seats = car.seats.map(() => null);
  car.speed = 0;
  car.deadUntil = w.tick + CAR.respawnTicks;
  events.push({ type: 'carDestroyed', tick: w.tick, car: car.id });
}

function respawnCar(car: Car, w: CarWorld): void {
  // Volta para a vaga quando ninguém está em cima dela.
  if (w.fighters.some((f) => !f.vehicle && carDistance({ pos: car.home, yaw: car.home.yaw }, f.pos) < 1)) return;
  car.pos = { x: car.home.x, z: car.home.z };
  car.yaw = car.home.yaw;
  car.hp = CAR.hp;
  car.speed = 0;
  car.deadUntil = 0;
  car.hits = {};
}

function exitCar(w: CarWorld, car: Car, f: Fighter, events: CarEvent[]): void {
  place(w, car, f);
  car.seats = car.seats.map((id) => (id === f.id ? null : id));
  events.push({ type: 'carExit', tick: w.tick, car: car.id, by: f.id });
}

/** Tira o lutador do carro pelo lado do assento (ou o outro, ou por trás), fora de parede. */
function place(w: CarWorld, car: Car, f: Fighter): void {
  const seat = Math.max(0, car.seats.indexOf(f.id));
  const side = (SEATS[seat]?.x ?? -1) < 0 ? -1 : 1;
  const r = DEFAULT_COMBAT_DATA.constants.hurtRadius;
  const spots = [{ x: side * 2, z: 0 }, { x: -side * 2, z: 0 }, { x: 0, z: -3.6 }, { x: 0, z: 3.6 }].map((p) => local(car, p));
  const pick = spots.find((p) => {
    const q = { ...p };
    return resolveCircleCollision(q, r, w.collision) < 0.05;
  }) ?? spots[0]!;
  const q = { ...pick };
  resolveCircleCollision(q, r, w.collision);
  f.pos = q;
  f.vehicle = null;
}
