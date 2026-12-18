import { attackPhase, type Fighter, isAlive, isInvulnerable } from './combat/fsm';
import { dirFromYaw, dist } from './combat/geometry';
import { Buttons, type PlayerInput } from './combat/input';
import { knockAway, type SimEvent } from './combat/sim';
import { TICK_RATE, type Vec2 } from './combat/types';
import { DEFAULT_COMBAT_DATA } from './combat/weapons';
import { type ControlPointDef, type GameMap, groundHeight, type Mover, resolveCircleCollision, segmentBoxHit, type Solids, waterAt } from './map';
import { TORCIDAS } from './torcidas';

// Carros dirigíveis (cidade). Ficam na partida, fora do mapa estático (a grade de colisão é das caixas
// paradas). Quem está dentro sai da briga (`Fighter.vehicle`): não bate, não apanha, não domina.
// v1: só o servidor simula (sem predição do motorista); a lataria é sólida para quem está a pé e dá para
// pular por cima (SimState.movers), mas não dá para ficar em pé no teto; carro não bate em carro; bots não dirigem.

/** Escala de todos os veículos (lataria, colisão, assentos): os lutadores são estilizados e grandes. */
export const VEHICLE_SCALE = 1.35;
/** Medidas da ficha (m) na escala do jogo; velocidade e o resto não mudam. Cada ficha redefine as seis medidas antes de passar aqui. */
function big<T extends { hw: number; hd: number; h: number; bodyOffset: number; bodyRadius: number; exitSide: number }>(s: T): T {
  const k = VEHICLE_SCALE;
  return { ...s, hw: s.hw * k, hd: s.hd * k, h: s.h * k, bodyOffset: s.bodyOffset * k, bodyRadius: s.bodyRadius * k, exitSide: s.exitSide * k };
}

export const CAR = big({
  hw: 0.95,
  hd: 2.2,
  /** Altura da lataria (pular por cima). */
  h: 1.45,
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
  /** Círculos de colisão com o mapa: frente e traseira a esta distância do centro, com este raio. */
  bodyOffset: 1.2,
  bodyRadius: 1,
  /** Onde quem sai aparece, para o lado. */
  exitSide: 2,
});

export type VehicleKind = 'carro' | 'moto' | 'bicicleta' | 'van' | 'tanque' | 'helicoptero';

/** Ficha de um veículo: a do carro mais o que só alguns têm. */
export type VehicleSpec = typeof CAR & {
  /** Vira parado (tanque de esteira, helicóptero). */
  pivot?: true;
  /** Qualquer golpe a pé derruba quem está em cima (bicicleta). */
  knockOff?: true;
  /** Amassa por tick o carro em que encosta andando (tanque). */
  crush?: number;
  /** Canhão na torre: o motorista atira no botão de ataque, na direção da mira. */
  cannon?: { reloadTicks: number; range: number; radius: number; knockback: number; carDamage: number };
  /** Voa: sobe/desce (m/s), teto (m, acima do prédio mais alto) e a queda quando quebra no ar. */
  flight?: { climb: number; maxY: number; fall: number };
};

/** Moto: estreita, rápida, vira mais, aguenta menos; piloto e garupa. */
export const MOTO: VehicleSpec = big({
  ...CAR,
  hw: 0.4,
  hd: 1.05,
  h: 1.1,
  seats: 2,
  maxSpeed: 22,
  reverseSpeed: 3,
  accel: 13,
  brake: 24,
  drag: 4,
  turnRate: 2.9,
  hp: 110,
  enterRange: 1.8,
  runOverForce: 7,
  bodyOffset: 0.55,
  bodyRadius: 0.45,
  exitSide: 1.3,
});

/** Bicicleta: arranca rápido, pouco mais que a corrida, quase não aguenta nada; um golpe derruba o ciclista. */
export const BICICLETA: VehicleSpec = big({
  ...CAR,
  hw: 0.3,
  hd: 0.85,
  h: 1.0,
  seats: 1,
  maxSpeed: 10,
  reverseSpeed: 2,
  accel: 16,
  brake: 20,
  drag: 5,
  turnRate: 3.2,
  hp: 40,
  enterRange: 1.6,
  runOverSpeed: 6,
  runOverForce: 3,
  runOverDamage: 5,
  hitDamage: 10,
  bodyOffset: 0.45,
  bodyRadius: 0.35,
  exitSide: 1.1,
  knockOff: true,
});

/** Kombi da torcida: 8 lugares, lenta, aguenta muita pancada. */
export const VAN: VehicleSpec = big({
  ...CAR,
  hw: 1.05,
  hd: 2.5,
  h: 2.1,
  seats: 8,
  maxSpeed: 13,
  reverseSpeed: 5,
  accel: 5.5,
  brake: 18,
  turnRate: 1.7,
  hp: 450,
  enterRange: 2.4,
  runOverForce: 10,
  bodyOffset: 1.45,
  bodyRadius: 1.05,
  exitSide: 2.1,
});

/** Tanque: lento, vida enorme, soco quase não faz nada, esmaga carro e tem canhão (recarga de 3 s). */
export const TANQUE: VehicleSpec = big({
  ...CAR,
  hw: 1.7,
  hd: 3.1,
  h: 2.3,
  seats: 2,
  maxSpeed: 8,
  reverseSpeed: 4,
  accel: 4,
  brake: 16,
  drag: 6,
  turnRate: 1.3,
  hp: 2000,
  enterRange: 2.4,
  runOverSpeed: 2,
  runOverForce: 12,
  runOverDamage: 0,
  crashDamagePerMs: 0,
  hitDamage: 1,
  bodyOffset: 1.5,
  bodyRadius: 1.7,
  exitSide: 2.6,
  pivot: true,
  crush: 8,
  cannon: { reloadTicks: 3 * TICK_RATE, range: 45, radius: 4, knockback: 12, carDamage: 260 },
});

/** Helicóptero: 4 lugares, voa por cima de tudo (a torre mais alta da cidade tem 96 m), pousa no chão ou na laje. */
export const HELICOPTERO: VehicleSpec = big({
  ...CAR,
  hw: 1.3,
  hd: 3.6,
  h: 2.8,
  seats: 4,
  maxSpeed: 22,
  reverseSpeed: 8,
  accel: 8,
  brake: 14,
  drag: 6,
  turnRate: 1.8,
  hp: 350,
  enterRange: 2.4,
  bodyOffset: 1.8,
  bodyRadius: 1.3,
  exitSide: 2.2,
  pivot: true,
  flight: { climb: 6, maxY: 110, fall: 14 },
});

const SPECS: Record<VehicleKind, VehicleSpec> = { carro: CAR, moto: MOTO, bicicleta: BICICLETA, van: VAN, tanque: TANQUE, helicoptero: HELICOPTERO };
export const vehicleSpec = (kind: VehicleKind | undefined): VehicleSpec => SPECS[kind ?? 'carro'] ?? CAR;

/** Limites de uso (preço para dirigir e/ou dominação exigida). Com a chave desligada, tudo é livre. */
// shortcut: limites desligados por enquanto, ligar quando o balanceamento estiver pronto
export const VEHICLE_LIMITS_ON = false;
export const VEHICLE_RULES: Record<VehicleKind, { preco?: number; exigeDominacao?: ControlPointDef['id'] }> = {
  carro: {},
  moto: {},
  bicicleta: {},
  van: { preco: 300 },
  tanque: { preco: 1500, exigeDominacao: 'castelao' },
  helicoptero: { preco: 1000, exigeDominacao: 'estacao' },
};

export type VehicleAllowed = { ok: true; preco: number } | { ok: false; reason: 'sem_dinheiro' | 'sem_dominacao' };

/** Pode assumir o volante? `owned` = dominações que a torcida tem agora. O preço é cobrado de quem assume. */
export function vehicleAllowed(kind: VehicleKind, money: number, owned: readonly string[], on = VEHICLE_LIMITS_ON, rules = VEHICLE_RULES): VehicleAllowed {
  if (!on) return { ok: true, preco: 0 };
  const r = rules[kind];
  if (r.exigeDominacao && !owned.includes(r.exigeDominacao)) return { ok: false, reason: 'sem_dominacao' };
  if ((r.preco ?? 0) > money) return { ok: false, reason: 'sem_dinheiro' };
  return { ok: true, preco: r.preco ?? 0 };
}

/** Assentos (x para a direita, z para a frente, no referencial do carro). O 0 é o do motorista. */
const SEATS_BASE: Record<VehicleKind, Vec2[]> = {
  carro: [
    { x: -0.45, z: 0.3 },
    { x: 0.45, z: 0.3 },
    { x: -0.45, z: -0.8 },
    { x: 0.45, z: -0.8 },
  ],
  moto: [
    { x: 0, z: 0.05 },
    { x: 0, z: -0.5 },
  ],
  bicicleta: [{ x: 0, z: -0.1 }],
  van: [-0.45, 0.45].flatMap((x) => [0.9, -0.1, -1.0, -1.9].map((z) => ({ x, z }))).sort((a, b) => b.z - a.z || a.x - b.x),
  tanque: [
    { x: -0.5, z: 0.6 },
    { x: 0.5, z: -0.6 },
  ],
  helicoptero: [
    { x: -0.4, z: 1.2 },
    { x: 0.4, z: 1.2 },
    { x: -0.4, z: 0 },
    { x: 0.4, z: 0 },
  ],
};
const SEATS = Object.fromEntries(Object.entries(SEATS_BASE).map(([k, v]) => [k, v.map((p) => ({ x: p.x * VEHICLE_SCALE, z: p.z * VEHICLE_SCALE }))])) as Record<VehicleKind, Vec2[]>;

export interface Car {
  id: string;
  kind: VehicleKind;
  pos: Vec2;
  yaw: number;
  /** m/s ao longo da frente (negativo = ré). */
  speed: number;
  /** Helicóptero: m/s para a direita (deslize lateral, inclinando de lado). */
  side?: number;
  hp: number;
  color: string;
  /** Quem está em cada assento (0 = motorista). */
  seats: (string | null)[];
  /** Vaga do veículo fixo do mapa (quebrou: vira sucata e um novo aparece aqui). Sem vaga = tirado na garagem. */
  home?: { x: number; z: number; yaw: number };
  /** Fixo quebrado: escondido até este tick, quando um novo aparece na vaga (0 = inteiro). */
  deadUntil: number;
  /** Golpes a pé que já amassaram (lutador → tick em que o golpe começou). */
  hits: Record<string, number>;
  /** Tirado na garagem por este jogador (e da torcida dele). */
  owner?: string;
  team?: number;
  /** Sucata: parada onde quebrou, sólida, ninguém entra. Some quando o dono tira outro ou passa do teto. */
  wreck?: true;
  wreckAt?: number;
  /** Sai da lista no fim do tick. */
  gone?: true;
  /** Helicóptero: altura (m) do esqui acima do chão do mundo. */
  y?: number;
  /** Helicóptero: velocidade vertical (m/s) e de giro (rad/s), com inércia. */
  vy?: number;
  spin?: number;
  /** Helicóptero quebrado no ar: cai sem controle e explode no chão. */
  falling?: true;
  /** Tanque: yaw da torre (segue a mira do motorista) e o tick em que o canhão recarrega. */
  turret?: number;
  reloadAt?: number;
}

/** Garagem da sede: veículo grátis com espera, 1 por jogador, teto por torcida e de sucatas no mapa. */
export const GARAGE = { cooldownTicks: 30 * TICK_RATE, perTeam: 6, maxWrecks: 12 };

export type CarEvent =
  | { type: 'carEnter'; tick: number; car: string; by: string; seat: number }
  | { type: 'carExit'; tick: number; car: string; by: string }
  | { type: 'runOver'; tick: number; car: string; driver: string | null; target: string }
  | { type: 'carDestroyed'; tick: number; car: string }
  /** Tiro do canhão do tanque e a queda do helicóptero: o mesmo estouro da bomba. */
  | Extract<SimEvent, { type: 'explosion' }>;

const COLORS = ['#c0c4cc', '#8b1e2d', '#1f3f7a', '#f2f2f2', '#2e5e3e', '#a8742a'];

export function createCars(map: GameMap): Car[] {
  return (map.carSpawns ?? []).map((h, i) => ({
    id: `car${i}`,
    kind: h.kind ?? 'carro',
    pos: { x: h.x, z: h.z },
    yaw: h.yaw,
    speed: 0,
    hp: vehicleSpec(h.kind).hp,
    color: h.team !== undefined ? TORCIDAS[h.team].cores[0] : COLORS[i % COLORS.length]!,
    ...(h.team !== undefined ? { team: h.team } : {}),
    seats: new Array<string | null>(vehicleSpec(h.kind).seats).fill(null),
    home: { x: h.x, z: h.z, yaw: h.yaw },
    deadUntil: 0,
    hits: {},
    ...(vehicleSpec(h.kind).flight ? { y: groundHeight(map.boxes, h, 1e3) } : {}),
  }));
}

/** Distância do ponto até a lataria (0 dentro). */
export function carDistance(car: Pick<Car, 'pos' | 'yaw'> & { kind?: VehicleKind }, p: Vec2): number {
  const S = vehicleSpec(car.kind);
  const f = dirFromYaw(car.yaw);
  const dx = p.x - car.pos.x;
  const dz = p.z - car.pos.z;
  const along = dx * f.x + dz * f.z;
  const side = dx * f.z - dz * f.x;
  return Math.hypot(Math.max(0, Math.abs(side) - S.hw), Math.max(0, Math.abs(along) - S.hd));
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** Raspando na parede, a lataria gira até isto por tick (rad) para se alinhar com ela. */
export const WALL_ALIGN = 0.1;

/** Ponto do carro no mundo a partir do referencial dele (x direita, z frente). */
function local(car: Car, p: Vec2): Vec2 {
  const f = dirFromYaw(car.yaw);
  // Direita = frente girada -90° em torno de Y.
  return { x: car.pos.x + f.x * p.z - f.z * p.x, z: car.pos.z + f.z * p.z + f.x * p.x };
}

interface CarWorld {
  tick: number;
  fighters: Fighter[];
  collision: Solids;
  /** Quem vai assumir o volante pode? (limites de uso; cobra o preço). Sem isto, pode. */
  canDrive?: (f: Fighter, car: Car) => boolean;
}

/** Chão debaixo do helicóptero (rua ou laje). */
const floorOf = (w: Pick<CarWorld, 'collision'>, car: Car) => groundHeight(w.collision.boxes, car.pos, car.y ?? 0);
/** Helicóptero no ar (fora do chão/laje): não atropela, não entra nem sai, ninguém amassa. */
export function airborne(w: Pick<CarWorld, 'collision'>, car: Car): boolean {
  return (car.y ?? 0) - floorOf(w, car) > 0.5;
}

/**
 * Predição do motorista no cliente: só dirigir e bater na parede, igual ao servidor (stepCars faz o mesmo
 * nesta ordem). Atropelar, amassar e explodir ficam com o servidor; a reconciliação corrige.
 */
export function predictCar(collision: CarWorld['collision'], car: Car, input: PlayerInput | undefined): void {
  const dt = 1 / TICK_RATE;
  if (car.falling) input = undefined; // caindo: sem controle, como no servidor
  (vehicleSpec(car.kind).flight ? heliDrive : drive)(car, input, dt);
  fly({ collision }, car, input, dt);
  move({ tick: 0, fighters: [], collision }, car, dt);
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
    if (car.deadUntil && w.tick >= car.deadUntil) respawnCar(car, w, cars);
  }

  // Entrar e sair: só na borda do botão.
  for (const f of w.fighters) {
    const down = !!((inputs[f.id]?.buttons ?? 0) & Buttons.CAR);
    const pressed = down && !held[f.id];
    held[f.id] = down;
    if (!pressed) continue;
    if (f.vehicle) {
      const car = cars.find((c) => c.id === f.vehicle);
      // Do helicóptero só se desce pousado.
      if (car && !airborne(w, car)) exitCar(w, car, f, events);
      else if (!car) f.vehicle = null;
      continue;
    }
    if (!isAlive(f) || f.carrying || f.water === 'fundo') continue;
    const car = cars
      .filter((c) => !c.deadUntil && !c.wreck && !c.falling && Math.abs(f.y - (c.y ?? 0)) <= 0.3 && c.seats.includes(null) && carDistance(c, f.pos) <= vehicleSpec(c.kind).enterRange)
      .sort((a, b) => carDistance(a, f.pos) - carDistance(b, f.pos))[0];
    if (!car) continue;
    const seat = car.seats.indexOf(null);
    if (seat === 0 && w.canDrive && !w.canDrive(f, car)) continue;
    car.seats[seat] = f.id;
    f.vehicle = car.id;
    f.running = false;
    f.vel = { x: 0, z: 0 };
    f.lockTarget = null;
    events.push({ type: 'carEnter', tick: w.tick, car: car.id, by: f.id, seat });
  }

  for (const car of cars) {
    if (car.deadUntil || car.wreck) continue;
    const S = vehicleSpec(car.kind);
    // Quebrado no ar: ninguém pilota mais.
    const input = car.seats[0] && !car.falling ? inputs[car.seats[0]] : undefined;
    (S.flight ? heliDrive : drive)(car, input, dt);
    fly(w, car, input, dt);
    move(w, car, dt);
    const up = !!S.flight && airborne(w, car);
    if (!up && Math.abs(car.speed) > S.runOverSpeed) runOver(w, car, events);
    dentByHits(w, car, events, up); // no ar só o tiro alcança
    if (S.crush && Math.abs(car.speed) > 1) crush(w, car, cars, S.crush);
    if (S.cannon && input) {
      car.turret = input.aim;
      if (input.buttons & Buttons.LIGHT && w.tick >= (car.reloadAt ?? 0)) fire(w, car, cars, S.cannon, events);
    }
    // Entrou na água funda: o motor morre e afunda (some sem deixar sucata); quem estava dentro sai nadando.
    const sank = !up && (car.y ?? 0) < 0.1 && waterAt(w.collision.water, car.pos) === 'fundo';
    if (car.hp <= 0 && up) car.falling = true; // cai e explode quando bater no chão
    else if (car.hp <= 0 || sank) {
      if (car.falling) car.y = floorOf(w, car);
      if (car.falling) explode(w, cars, car.pos, 5, 10, 0, car.seats[0] ?? car.id, -1, events, car, 'queda');
      destroy(w, car, cars, events, sank);
    }
    // Passageiros acompanham o carro.
    car.seats.forEach((id, i) => {
      const f = id ? byId.get(id) : undefined;
      if (!f) return;
      f.pos = local(car, SEATS[car.kind][i]!);
      f.facing = car.yaw;
      f.y = car.y ?? 0;
      f.vy = 0;
    });
  }
  prune(cars);
  return events;
}

/** Tira da lista o que saiu neste tick e as sucatas mais velhas acima do teto. */
function prune(cars: Car[]): void {
  const wrecks = cars.filter((c) => c.wreck && !c.gone).sort((a, b) => (a.wreckAt ?? 0) - (b.wreckAt ?? 0));
  for (const c of wrecks.slice(0, Math.max(0, wrecks.length - GARAGE.maxWrecks))) c.gone = true;
  for (let i = cars.length - 1; i >= 0; i--) if (cars[i]!.gone) cars.splice(i, 1);
}

/** Tira um veículo do mapa (dono trocou de veículo): quem estava dentro desce pelo lado. */
export function removeCar(w: CarWorld, cars: Car[], car: Car): void {
  for (const id of car.seats) {
    const f = id ? w.fighters.find((x) => x.id === id) : undefined;
    if (f) place(w, car, f);
  }
  car.seats = car.seats.map(() => null);
  const i = cars.indexOf(car);
  if (i >= 0) cars.splice(i, 1);
}

/** Veículo novo tirado na garagem, parado e virado para a rua. */
export function garageCar(id: string, kind: VehicleKind, pos: Vec2, yaw: number, color: string, owner: string, team: number): Car {
  const S = vehicleSpec(kind);
  return { id, kind, pos: { ...pos }, yaw, speed: 0, hp: S.hp, color, seats: new Array<string | null>(S.seats).fill(null), deadUntil: 0, hits: {}, owner, team, ...(S.flight ? { y: 0 } : {}) };
}

/** Carros inteiros como obstáculos da simulação (lataria sólida, pular por cima). Destruído e helicóptero fora do chão não contam. */
export function carMovers(cars: readonly { pos?: Vec2; x?: number; z?: number; y?: number; yaw: number; kind?: VehicleKind; deadUntil?: number; dead?: boolean }[]): Mover[] {
  const out: Mover[] = [];
  for (const c of cars) {
    // shortcut: o mover não tem altura de base; helicóptero pousado na laje também fica de fora.
    if (c.deadUntil || c.dead || (c.y ?? 0) > 0.5) continue;
    const S = vehicleSpec(c.kind);
    out.push({ x: c.pos?.x ?? c.x ?? 0, z: c.pos?.z ?? c.z ?? 0, yaw: c.yaw, hw: S.hw, hd: S.hd, h: S.h });
  }
  return out;
}

/** Vai para onde o motorista aponta: vira na direção do WASD e acelera; apontar para trás freia e dá ré. */
function drive(car: Car, input: PlayerInput | undefined, dt: number): void {
  const CAR = vehicleSpec(car.kind);
  const mx = input?.moveX ?? 0;
  const mz = input?.moveZ ?? 0;
  const push = Math.min(1, Math.hypot(mx, mz));
  let target = 0;
  if (push > 0.2) {
    const diff = wrap(Math.atan2(mx, mz) - car.yaw);
    const forward = Math.abs(diff) <= 2.2;
    // De ré, quem aponta para o desejo é a traseira.
    const steer = forward ? diff : wrap(diff - Math.PI);
    // Freando o embalo para trocar de sentido, não vira (senão a frente gira para o lado errado).
    const grip = CAR.pivot ? 1 : (forward ? car.speed >= -0.5 : car.speed <= 0.5) ? Math.min(1, Math.abs(car.speed) / 6) : 0;
    const turn = Math.max(-CAR.turnRate * dt, Math.min(CAR.turnRate * dt, steer)) * grip;
    car.yaw = wrap(car.yaw + turn);
    target = forward ? CAR.maxSpeed * push * Math.max(0.35, Math.cos(steer)) : -CAR.reverseSpeed * push;
  }
  const s = car.speed;
  const rate = target === 0 ? CAR.drag : Math.sign(target) !== Math.sign(s) && Math.abs(s) > 0.1 ? CAR.brake : CAR.accel;
  car.speed = s < target ? Math.min(target, s + rate * dt) : Math.max(target, s - rate * dt);
}

/**
 * Helicóptero: pulo segurado sobe, esquiva segurada desce, sem nada paira (sem piloto, desce devagar).
 * Pousado no chão ou na laje não anda (decola primeiro). Bateu na lateral do prédio: `move` empurra pela altura.
 * shortcut: sem teto (laje por cima) para o rotor; o heliponto fica em área aberta.
 */
function fly(w: Pick<CarWorld, 'collision'>, car: Car, input: PlayerInput | undefined, dt: number): void {
  const F = vehicleSpec(car.kind).flight;
  if (!F) return;
  const b = input?.buttons ?? 0;
  const want = b & Buttons.JUMP ? F.climb : b & Buttons.DODGE ? -F.climb : input ? 0 : -F.climb / 2;
  // Subida e descida pegam embalo e param aos poucos (caindo, despenca na hora).
  const vy = car.falling ? -F.fall : approach(car.vy ?? 0, want, F.climb * 2.5 * dt);
  const floor = floorOf(w, car);
  car.y = Math.max(floor, Math.min(F.maxY, (car.y ?? 0) + vy * dt));
  car.vy = (car.y <= floor && vy < 0) || (car.y >= F.maxY && vy > 0) ? 0 : vy;
  if (car.y - floor <= 0.5) car.speed = car.side = 0; // perto do chão é pousado (o mesmo limite de `airborne`): não anda nem atropela
}

const approach = (v: number, t: number, step: number) => (v < t ? Math.min(t, v + step) : Math.max(t, v - step));

/**
 * Helicóptero com inércia (como no GTA V): o cliente manda em `aim` para onde girar o nariz (Q/E; até 0,6 rad à
 * frente = giro máximo) e em moveX/moveZ para onde quer ir no mundo. O giro pega embalo, e o embalo do voo fica
 * no mundo: virar o nariz não vira a velocidade. Subir/descer fica no `fly`.
 */
function heliDrive(car: Car, input: PlayerInput | undefined, dt: number): void {
  const S = vehicleSpec(car.kind);
  const want = input ? Math.max(-1, Math.min(1, wrap(input.aim - car.yaw) / 0.6)) * S.turnRate : 0;
  car.spin = approach(car.spin ?? 0, want, S.turnRate * 3 * dt);
  const f0 = dirFromYaw(car.yaw);
  const r0 = dirFromYaw(car.yaw - Math.PI / 2);
  const sd = car.side ?? 0;
  let vx = f0.x * car.speed + r0.x * sd;
  let vz = f0.z * car.speed + r0.z * sd;
  car.yaw = wrap(car.yaw + car.spin * dt);
  const mx = input?.moveX ?? 0;
  const mz = input?.moveZ ?? 0;
  const dx = mx * S.maxSpeed - vx;
  const dz = mz * S.maxSpeed - vz;
  const d = Math.hypot(dx, dz);
  const step = (mx || mz ? S.accel : S.drag) * dt;
  const k = d > step ? step / d : 1;
  vx += dx * k;
  vz += dz * k;
  const f = dirFromYaw(car.yaw);
  const r = dirFromYaw(car.yaw - Math.PI / 2);
  car.speed = vx * f.x + vz * f.z;
  car.side = vx * r.x + vz * r.z;
}

/** Anda e bate: dois círculos (frente e traseira) contra o mapa; batida forte amassa. */
function move(w: CarWorld, car: Car, dt: number): void {
  const sd = car.side ?? 0;
  if (Math.abs(car.speed) < 1e-3 && Math.abs(sd) < 1e-3) return;
  const S = vehicleSpec(car.kind);
  const f = dirFromYaw(car.yaw);
  const rt = dirFromYaw(car.yaw - Math.PI / 2);
  const from = car.pos;
  car.pos = { x: car.pos.x + (f.x * car.speed + rt.x * sd) * dt, z: car.pos.z + (f.z * car.speed + rt.z * sd) * dt };
  const front = { x: car.pos.x + f.x * S.bodyOffset, z: car.pos.z + f.z * S.bodyOffset };
  const back = { x: car.pos.x - f.x * S.bodyOffset, z: car.pos.z - f.z * S.bodyOffset };
  // Portão de membros: abre para a torcida de quem dirige (na predição, a do carro).
  const team = w.fighters.find((x) => x.id === car.seats[0])?.team ?? car.team;
  const y = car.y ?? 0;
  // Poste, lixeira e coqueiro não têm altura na colisão: acima deles (helicóptero) não contam.
  const solids = y > 10 ? { ...w.collision, circles: [] } : w.collision;
  const pushed = Math.max(resolveCircleCollision(front, S.bodyRadius, solids, y, team), resolveCircleCollision(back, S.bodyRadius, solids, y, team));
  car.pos = { x: (front.x + back.x) / 2, z: (front.z + back.z) / 2 };
  if (pushed > 0.02) {
    // Fica a parte do movimento que a parede deixou: de frente ~0 (para), raspando ~cos do ângulo.
    const dx = car.pos.x - from.x;
    const dz = car.pos.z - from.z;
    if (sd) car.side = sd * 0.5; // de lado na parede: perde o embalo lateral
    const keep = Math.abs(car.speed) < 1e-3 ? 1 : Math.max(0, Math.min(1, (dx * f.x + dz * f.z) / (car.speed * dt)));
    const lost = Math.abs(car.speed) * (1 - keep);
    if (lost > 6) car.hp -= (lost - 6) * S.crashDamagePerMs;
    car.speed *= keep;
    // Raspando (até ~60°): a lataria se alinha com a parede, senão o nariz entra nela de novo a cada tick.
    // No máximo WALL_ALIGN por tick: a câmera de quem dirige segue a lataria, giro seco dá tranco.
    if (keep > 0.5 && Math.hypot(dx, dz) > 1e-4) {
      const d = wrap(Math.atan2(dx, dz) + (car.speed < 0 ? Math.PI : 0) - car.yaw);
      car.yaw = wrap(car.yaw + Math.max(-WALL_ALIGN, Math.min(WALL_ALIGN, d)));
    }
  }
}

/** Rival de pé encostado na lataria com o carro andando: cai (nunca nocauteia). */
function runOver(w: CarWorld, car: Car, events: CarEvent[]): void {
  const driver = car.seats[0] ?? null;
  const team = w.fighters.find((f) => f.id === driver)?.team;
  for (const f of w.fighters) {
    if (f.vehicle || !isAlive(f) || Math.abs(f.y - (car.y ?? 0)) > 1 || f.state === 'knockdown') continue;
    if (team !== undefined && f.team === team) continue;
    if (carDistance(car, f.pos) > DEFAULT_COMBAT_DATA.constants.hurtRadius) continue;
    knockAway(f, car.pos, vehicleSpec(car.kind).runOverForce);
    car.hp -= vehicleSpec(car.kind).runOverDamage;
    events.push({ type: 'runOver', tick: w.tick, car: car.id, driver, target: f.id });
  }
}

/** Golpe a pé na fase ativa, com a lataria ao alcance e à frente: amassa uma vez por golpe (bicicleta: derruba o ciclista). */
function dentByHits(w: CarWorld, car: Car, events: CarEvent[], up = false): void {
  const S = vehicleSpec(car.kind);
  for (const f of w.fighters) {
    if (f.vehicle || f.state !== 'attack' || !f.move) continue;
    const shot = f.move.def.shot;
    if (!shot && (up || Math.abs(f.y - (car.y ?? 0)) > 1.5)) continue;
    if (attackPhase(f.move.def, f.stateTick) !== 'active') continue;
    const started = w.tick - f.stateTick;
    if (car.hits[f.id] === started) continue;
    const d = dirFromYaw(f.facing);
    const toCar = { x: car.pos.x - f.pos.x, z: car.pos.z - f.pos.z };
    const along = d.x * toCar.x + d.z * toCar.z;
    if (along < 0) continue; // de costas para o veículo
    if (shot) {
      // Tiro acerta veículo na linha da mira em qualquer altura (é assim que se derruba helicóptero no ar).
      // shortcut: sem checar parede no meio do caminho nem a altura; trocar por raio 3D se virar abuso.
      if (along > (f.move.def.hitbox.shape === 'capsule' ? f.move.def.hitbox.to : 0) || Math.abs(d.x * toCar.z - d.z * toCar.x) > S.hw + 0.5) continue;
      car.hits[f.id] = started;
      car.hp -= f.move.def.damage;
      continue;
    }
    if (carDistance(car, f.pos) > 1.4) continue;
    car.hits[f.id] = started;
    car.hp -= S.hitDamage;
    if (!S.knockOff) continue;
    for (const id of car.seats) {
      const r = id ? w.fighters.find((x) => x.id === id) : undefined;
      if (!r) continue;
      exitCar(w, car, r, events);
      knockAway(r, f.pos, 5);
    }
  }
}

/** Tanque andando por cima de outro veículo (no chão): amassa até virar sucata. */
function crush(w: CarWorld, tank: Car, cars: readonly Car[], damage: number): void {
  for (const c of cars) {
    if (c === tank || c.deadUntil || c.wreck || c.gone || (vehicleSpec(c.kind).flight && airborne(w, c))) continue;
    if (carDistance(tank, c.pos) < vehicleSpec(c.kind).hw + 0.3) c.hp -= damage;
  }
}

/** Canhão: tiro reto na direção da mira, estoura na parede, no primeiro veículo ou no primeiro rival do caminho. */
function fire(w: CarWorld, tank: Car, cars: readonly Car[], C: NonNullable<VehicleSpec['cannon']>, events: CarEvent[]): void {
  tank.reloadAt = w.tick + C.reloadTicks;
  const driver = tank.seats[0] ?? tank.id;
  const team = w.fighters.find((f) => f.id === driver)?.team ?? tank.team ?? -1;
  const d = dirFromYaw(tank.turret ?? tank.yaw);
  const y = (tank.y ?? 0) + 2;
  const from = { x: tank.pos.x + d.x * 2, z: tank.pos.z + d.z * 2 };
  const free = segmentBoxHit(w.collision.boxes, { ...from, y }, { x: from.x + d.x * C.range, y, z: from.z + d.z * C.range });
  let reach = Math.max(0, free * C.range - (free < 1 ? 0.3 : 0));
  const r = DEFAULT_COMBAT_DATA.constants.hurtRadius;
  for (let t = 0; t < reach; t += 0.5) {
    const p = { x: from.x + d.x * t, z: from.z + d.z * t };
    const car = cars.some((c) => c !== tank && !c.deadUntil && !c.gone && !(vehicleSpec(c.kind).flight && airborne(w, c)) && carDistance(c, p) < 0.2);
    if (car || w.fighters.some((f) => !f.vehicle && f.team !== team && isAlive(f) && f.y < 2 && dist(f.pos, p) < r)) {
      reach = t;
      break;
    }
  }
  explode(w, cars, { x: from.x + d.x * reach, z: from.z + d.z * reach }, C.radius, C.knockback, C.carDamage, driver, team, events, tank, 'canhao');
}

/** Estouro (como a bomba): derruba e empurra quem está de pé perto (menos a torcida de quem causou) e amassa veículos no chão. */
function explode(w: CarWorld, cars: readonly Car[], at: Vec2, radius: number, knockback: number, carDamage: number, by: string, team: number, events: CarEvent[], skip: Car, fonte: 'canhao' | 'queda'): void {
  const c = DEFAULT_COMBAT_DATA.constants;
  const hit: string[] = [];
  for (const f of w.fighters) {
    if (f.vehicle || f.team === team || !isAlive(f) || isInvulnerable(f, w.tick, c) || w.tick < f.furyArmorUntil) continue;
    if (dist(f.pos, at) > radius) continue;
    knockAway(f, at, knockback);
    f.lastCombatTick = w.tick;
    if (by !== f.id) f.damagedBy[by] = w.tick;
    hit.push(f.id);
  }
  if (carDamage) {
    for (const car of cars) {
      if (car === skip || car.deadUntil || car.wreck || car.gone || (car.y ?? 0) > radius) continue;
      if (carDistance(car, at) <= radius) car.hp -= carDamage;
    }
  }
  events.push({ type: 'explosion', tick: w.tick, fighter: by, pos: { ...at }, hit, fonte });
}

/** Quebrou: todo mundo cai fora e fica a sucata no lugar. Fixo do mapa volta novo na vaga depois; o da garagem vira só sucata. */
function destroy(w: CarWorld, car: Car, cars: Car[], events: CarEvent[], sank = false): void {
  for (const id of car.seats) {
    const f = id ? w.fighters.find((x) => x.id === id) : undefined;
    if (!f) continue;
    place(w, car, f);
    if (!sank) knockAway(f, car.pos, 4);
  }
  car.seats = car.seats.map(() => null);
  car.speed = 0;
  car.hp = 0;
  const { home: _home, gone: _gone, falling: _falling, ...rest } = car;
  if (!sank) cars.push({ ...rest, id: `${car.id}~${w.tick}`, pos: { ...car.pos }, hp: 0, deadUntil: 0, hits: {}, wreck: true, wreckAt: w.tick });
  if (car.home) car.deadUntil = w.tick + CAR.respawnTicks;
  else car.gone = true;
  events.push({ type: 'carDestroyed', tick: w.tick, car: car.id });
}

function respawnCar(car: Car, w: CarWorld, cars: readonly Car[]): void {
  const home = car.home;
  if (!home) return;
  // Volta para a vaga quando ninguém (nem sucata) está em cima dela.
  if (w.fighters.some((f) => !f.vehicle && carDistance({ pos: home, yaw: home.yaw }, f.pos) < 1)) return;
  if (cars.some((c) => c !== car && !c.deadUntil && carDistance({ pos: home, yaw: home.yaw, kind: car.kind }, c.pos) < 1.5)) return;
  car.pos = { x: home.x, z: home.z };
  car.yaw = home.yaw;
  if (car.y !== undefined) car.y = groundHeight(w.collision.boxes, home, 1e3);
  delete car.falling;
  delete car.reloadAt;
  car.hp = vehicleSpec(car.kind).hp;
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
  const S = vehicleSpec(car.kind);
  const seat = Math.max(0, car.seats.indexOf(f.id));
  const side = (SEATS[car.kind][seat]?.x ?? -1) <= 0 ? -1 : 1;
  const r = DEFAULT_COMBAT_DATA.constants.hurtRadius;
  const back = S.hd + 1.4;
  const spots = [{ x: side * S.exitSide, z: 0 }, { x: -side * S.exitSide, z: 0 }, { x: 0, z: -back }, { x: 0, z: back }].map((p) => local(car, p));
  const y = car.y ?? 0;
  const pick = spots.find((p) => {
    const q = { ...p };
    return resolveCircleCollision(q, r, w.collision, y, f.team) < 0.05;
  }) ?? spots[0]!;
  const q = { ...pick };
  resolveCircleCollision(q, r, w.collision, y, f.team);
  f.pos = q;
  // Desce na altura em que o veículo está (laje): dali a gravidade cuida.
  f.y = f.ground = f.fallFrom = y;
  f.vy = 0;
  f.vehicle = null;
  f.water = waterAt(w.collision.water, q);
}
