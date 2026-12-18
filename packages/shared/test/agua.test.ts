import { describe, expect, it } from 'vitest';
import { addPlayer, botInput, Buttons, createBrain, createCombatData, createMatch, createSim, generateMap, type MatchState, navClear, type PlayerInput, step, stepMatch, waterAt } from '../src';
import { fighter, inp, ofType, run } from './helpers';

// Lago de teste: z de 10 a 30; dá pé até 3 m da borda (raso 10..13 e 27..30), fundo no meio.
const LAGO = { x: 0, z: 20, hw: 50, hd: 10, raso: 3 };
const collision = { boxes: [], circles: [], halfW: 60, halfD: 60, water: [LAGO] };

function sim(fighters: { id: string; z: number; weapon?: string }[]) {
  const data = createCombatData();
  const s = createSim(
    fighters.map((f, i) => ({ id: f.id, team: (i % 2) as 0 | 1, pos: { x: 0, z: f.z }, ...(f.weapon ? { weapon: f.weapon } : {}) })),
    { collision },
    data,
  );
  return { s, data, c: data.constants };
}

describe('água: raso, fundo, ar e afogamento', () => {
  it('a profundidade sai do retângulo: terra, raso na beira, fundo no meio', () => {
    expect(waterAt([LAGO], { x: 0, z: 5 })).toBeNull();
    expect(waterAt([LAGO], { x: 0, z: 11 })).toBe('raso');
    expect(waterAt([LAGO], { x: 0, z: 20 })).toBe('fundo');
    expect(waterAt([LAGO], { x: 48, z: 20 })).toBe('raso');
  });

  it('no raso anda mais devagar e não corre', () => {
    const { s, data, c } = sim([
      { id: 'terra', z: 0 },
      { id: 'raso', z: 11.5 },
    ]);
    run(s, data, 60, () => ({ terra: inp(Buttons.RUN, 0, 1, 0), raso: inp(Buttons.RUN, 0, 1, 0) }));
    const raso = fighter(s, 'raso');
    expect(raso.water).toBe('raso');
    expect(raso.running).toBe(false);
    expect(fighter(s, 'terra').pos.x).toBeGreaterThan(6.5);
    // 1 tick a pé (a água só é vista no fim do primeiro tick) + 59 no raso.
    expect(raso.pos.x).toBeCloseTo((c.walkSpeed + 59 * c.walkSpeed * c.agua.rasoSpeedMultiplier) / 60, 1);
  });

  it('no fundo nada devagar, sem golpe, sem pulo e sem item; a arma continua com ele', () => {
    const { s, data, c } = sim([{ id: 'n', z: 20, weapon: 'faca' }]);
    const n = fighter(s, 'n');
    n.bombas = 1;
    run(s, data, 2);
    expect(n.water).toBe('fundo');
    let attacked = false;
    for (let i = 0; i < 40; i++) {
      const b = i % 2 ? 0 : [Buttons.LIGHT, Buttons.HEAVY, Buttons.KICK, Buttons.JUMP, Buttons.DODGE, Buttons.THROW_BOMB, Buttons.BLOCK][(i / 2) % 7]!;
      step(s, { n: inp(b) }, data);
      attacked ||= n.state !== 'idle' || n.y > 0;
    }
    expect(attacked).toBe(false);
    expect(n.bombas).toBe(1);
    expect(n.weapon).toBe('faca');
    const x0 = n.pos.x;
    run(s, data, 60, () => ({ n: inp(0, 0, 1, 0) }));
    expect(n.pos.x - x0).toBeCloseTo(c.agua.swimSpeed, 1);
    expect(n.stamina).toBe(c.maxStamina);
  });

  it('o ar acaba nadando (braçada forte gasta o dobro) e volta fora do fundo', () => {
    const { s, data, c } = sim([
      { id: 'calmo', z: 18 },
      { id: 'forte', z: 22 },
    ]);
    // Nadam para os lados (x), sem sair do fundo.
    run(s, data, 120, () => ({ calmo: inp(0, 0, 1, 0), forte: inp(Buttons.RUN, 0, -1, 0) }));
    const calmo = fighter(s, 'calmo');
    const forte = fighter(s, 'forte');
    const gastoCalmo = c.agua.ar - calmo.ar;
    expect(gastoCalmo).toBeGreaterThan(0);
    expect(c.agua.ar - forte.ar).toBeCloseTo(gastoCalmo * c.agua.strokeArMultiplier, 0);
    expect(Math.abs(forte.pos.x)).toBeGreaterThan(Math.abs(calmo.pos.x));
    calmo.pos = { x: 0, z: 0 };
    run(s, data, 4 * 60);
    expect(calmo.water).toBeNull();
    expect(calmo.ar).toBe(c.agua.ar);
  });

  it('sem ar perde vida de tempos em tempos (o fôlego não cura) e acaba nocauteado', () => {
    const { s, data, c } = sim([{ id: 'n', z: 20 }]);
    const n = fighter(s, 'n');
    run(s, data, 1);
    n.ar = 0;
    n.lastCombatTick = -10_000; // fora de combate: o fôlego curaria se o afogamento não travasse
    const hp = n.hp;
    run(s, data, 60);
    expect(hp - n.hp).toBeCloseTo((60 / c.agua.drownEvery) * c.agua.drownDamage, 5);
    expect(ofType(run(s, data, 20 * 60), 'ko')[0]).toMatchObject({ target: 'n', killer: null });
  });
});

describe('água na cidade', () => {
  const idle = (buttons = 0, moveX = 0, moveZ = 0): PlayerInput => ({ moveX, moveZ, aim: 0, buttons });
  const toggle = (m: MatchState, id: string) => {
    stepMatch(m, { [id]: idle(Buttons.CAR) });
    stepMatch(m, { [id]: idle() });
  };

  it('o mar começa na borda norte e o limite fica mais para fora', () => {
    const map = generateMap(42, 'cidade');
    expect(waterAt(map.water, { x: 0, z: map.halfD - 5 })).toBeNull();
    expect(waterAt(map.water, { x: 0, z: map.halfD + 2 })).toBe('raso');
    expect(waterAt(map.water, { x: 0, z: map.halfD + 15 })).toBe('fundo');
    expect(map.northZ).toBeGreaterThan(map.halfD + 20);
    // Lagoa da Parangaba e lago do Cocó deixaram de ser parede.
    expect(map.boxes.some((b) => b.kind === 'agua')).toBe(false);
    // Mar, lagoa (dois retângulos fazem a forma oval) e lago do Cocó são fundos; nas piscinas das outras regiões dá pé.
    expect(map.water!.filter((w) => w.raso < w.hw).length).toBe(4);
  });

  it('lagoa: a margem é a curva desenhada (a terra dos cantos é seca) e o deque segura quem anda nele', () => {
    const map = generateMap(42, 'cidade');
    const [a, b] = map.water!.filter((w) => w.redonda && w.raso === 3);
    expect(waterAt(map.water, { x: a!.x, z: a!.z })).toBe('fundo');
    // Cantos dos dois retângulos: eram água na regra, mas no desenho são terra.
    for (const w of [a!, b!]) for (const sx of [-1, 1]) for (const sz of [-1, 1]) expect(waterAt(map.water, { x: w.x + sx * (w.hw - 0.5), z: w.z + sz * (w.hd - 0.5) })).toBeNull();
    const cantoCoco = map.water!.find((w) => w.redonda && w.raso === 2)!;
    expect(waterAt(map.water, { x: cantoCoco.x + cantoCoco.hw - 0.5, z: cantoCoco.z + cantoCoco.hd - 0.5 })).toBeNull();

    const pier = map.decor!.find((d) => d.kind === 'pier' && Math.abs(d.x - a!.x) < a!.hw && Math.abs(d.z - a!.z) < 20)!;
    const m = createMatch('t', 42, null, 'briga', 'cidade');
    const p = addPlayer(m, { id: 'p', nick: 'p', team: 0, bot: false });
    p.pos = { x: pier.x, z: pier.z + pier.d / 2 + 1 };
    for (let i = 0; i < 150 && p.pos.z > pier.z - pier.d / 2 + 1; i++) stepMatch(m, { p: idle(0, 0, -1) });
    expect(waterAt(map.water, p.pos)).toBe('fundo'); // debaixo do deque é fundo…
    expect(p.water).toBeNull(); // …mas em cima dele não se nada
    expect(p.y).toBeCloseTo(pier.h, 2);
  });

  it('carro que entra no fundo afunda (sem sucata) e quem estava dentro sai nadando', () => {
    const m = createMatch('t', 42, 60 * 600, 'briga', 'cidade');
    const car = m.cars.find((c) => !c.team && c.kind === 'carro')!;
    car.pos = { x: -20, z: m.map.halfD - 10 };
    car.yaw = 0; // frente para +z (o mar)
    const d = addPlayer(m, { id: 'd', nick: 'd', team: 0, bot: false });
    d.pos = { x: -21.8, z: m.map.halfD - 10 };
    toggle(m, 'd');
    expect(d.vehicle).toBe(car.id);
    let sank = false;
    for (let i = 0; i < 240 && !sank; i++) sank = stepMatch(m, { d: idle(0, 0, 1) }).some((e) => e.type === 'carDestroyed' && e.car === car.id);
    expect(sank).toBe(true);
    expect(d.vehicle).toBeNull();
    expect(d.state).not.toBe('knockdown');
    expect(m.cars.some((c) => c.wreck && c.pos.z > m.map.halfD)).toBe(false);
    stepMatch(m, { d: idle() });
    expect(d.water).toBe('fundo');
  });

  it('a rota dos bots não atravessa a Lagoa da Parangaba', () => {
    const map = generateMap(42, 'cidade');
    const { x, z } = map.water!.find((w) => w.redonda && w.raso === 3)!;
    expect(navClear(map, { x: x - 27, z }, { x: x + 27, z })).toBe(false);
  });

  it('bot não entra no fundo atrás de quem está nadando, e quem cai nele nada até a margem', () => {
    const m = createMatch('t', 42, null, 'briga', 'cidade');
    const nadador = addPlayer(m, { id: 'n', nick: 'n', team: 1, bot: false });
    const bot = addPlayer(m, { id: 'b', nick: 'b', team: 0, bot: true });
    const brain = createBrain('b', 7); // seed 7 % 10 → caçador (vai atrás de gente, não de dominação)
    nadador.pos = { x: -30, z: m.map.halfD + 16 };
    nadador.protectedUntil = 0;
    bot.pos = { x: -30, z: m.map.halfD - 4 };
    bot.protectedUntil = 0;
    for (let i = 0; i < 300; i++) {
      stepMatch(m, { b: botInput(m, brain), n: idle() });
      expect(bot.water).not.toBe('fundo');
    }
    bot.pos = { x: -10, z: m.map.halfD + 15 };
    stepMatch(m, { b: botInput(m, brain), n: idle() });
    expect(bot.water).toBe('fundo');
    for (let i = 0; i < 20 * 60 && bot.water === 'fundo'; i++) stepMatch(m, { b: botInput(m, brain), n: idle() });
    expect(bot.water).not.toBe('fundo');
  });
});
