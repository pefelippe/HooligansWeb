import { isAirborne, isAlive, type Fighter } from './combat/fsm';
import { type Car, type CarEvent, createCars, carDistance, carMovers, GARAGE, garageCar, removeCar, stepCars, vehicleAllowed, type VehicleKind } from './cars';
import { TORCIDAS } from './torcidas';
import { dist } from './combat/geometry';
import type { PlayerInput } from './combat/input';
import { buy, type BuyResult } from './combat/shop';
import { ARMAS_MORRO } from './morroMapa';
import { createFighter, giveLoadout, pegarArma, temArmaDoMapa, createSim, equipItem, type SimEvent, type SimState, spawnPoint, step, type StepHooks } from './combat/sim';
import { addMoney, ECONOMY } from './combat/economy';
import { type PerTeam, perTeam, TEAMS, type TeamSide, TICK_RATE, type Vec2 } from './combat/types';
import { DEFAULT_COMBAT_DATA } from './combat/weapons';
import { type ControlPointDef, type GameMap, generateMap, groundHeight, inDominacao, inRect, mapCollision, type MapSize } from './map';
import type { CharacterVisual } from './visual';

// Regras da partida 10×10.
//   briga:     placar por nocautes + dominações; ganha quem tiver mais no fim do tempo.
//   bandeirão: leve o bandeirão rival para a sua sede (com o seu em casa). Melhor de 3.

//   morro:     mapa pequeno, 2 torcidas rivais e uma dominação só, que muda de lugar de tempos em tempos.
//              Com 3 dominações, a base rival abre: tomar a base vence a partida.
export type MatchMode = 'bandeirao' | 'briga' | 'morro';

/** Rei do morro: um ponto ativo por vez, que muda de lugar; captura e placar mais rápidos que na cidade. */
export const MORRO = {
  /** O ponto muda de lugar a cada 90 s (e volta neutro). */
  moveEveryTicks: 90 * TICK_RATE,
  captureTicks: 5 * TICK_RATE,
  /** Quanto a base rival fica aberta. */
  invasaoTicks: 90 * TICK_RATE,
  /** Tomar a sede (é o fim da partida) demora mais que dominar um lugar. */
  tomarSedeTicks: 20 * TICK_RATE,
  /** Quem domina ganha +1 a cada 3 s. */
  scoreEveryTicks: 3 * TICK_RATE,
  durationTicks: 8 * 60 * TICK_RATE,
  perTeam: 15,
  /** Dominações (uma por lugar sorteado) para o portão da sede rival cair. */
  dominacoesParaInvadir: 3,
  /** Arma do mapa: volta (outra) este tempo depois de alguém pegar, e a que distância se pega. */
  armaVolta: 25 * TICK_RATE,
  armaAlcance: 1.4,
} as const;

/**
 * Dominações (somam ao placar da briga): lugares do mapa com nome. O time domina ficando dentro
 * sem inimigo de pé; com os dois times dentro, a barra congela.
 */
export const CONTROL = {
  /** Ticks para capturar sozinho (8 s); mais gente acelera até 2×. */
  captureTicks: 480,
  maxSpeedup: 2,
  /** Cada dominação vale +1 no placar a cada 10 s. */
  scoreEveryTicks: 600,
  /** Recompensa de quem estava na praça na captura. */
  captureMoney: 100,
  /** Renda: a cada 10 s, cada dominação do time paga isto a todo mundo do time. */
  incomePerPoint: 30,
  captureRaca: 10,
} as const;

export interface ControlPointState {
  id: ControlPointDef['id'];
  /** Time dono (ganha pontos), ou null se neutro. */
  owner: TeamSide | null;
  /** Para qual time a barra está enchendo/cheia. */
  capTeam: TeamSide | null;
  /** 0..1 da barra de captura de `capTeam`. */
  progress: number;
  /** Os dois times dentro: congela. */
  contested: boolean;
}

export const MATCH = {
  teamSize: 20,
  durationTicks: 10 * 60 * TICK_RATE,
} as const;

export interface RosterEntry {
  id: string;
  nick: string;
  team: TeamSide;
  bot: boolean;
  /** Visual do jogador. Bots não mandam: o cliente sorteia pelo id. */
  visual?: CharacterVisual;
  /** Nível da conta (vem do ticket assinado pela API). */
  level?: number;
}

export interface PlayerResult extends Omit<RosterEntry, 'visual' | 'level'> {
  kos: number;
  deaths: number;
  assists: number;
  captures: number;
}

export interface MatchResult {
  mode: MatchMode;
  winner: TeamSide | null;
  /** Placar por time: nocautes + pontos de controle. */
  score: PerTeam;
  /** Quanto do placar veio dos pontos de controle. */
  pointScore: PerTeam;
  /** Capturas de bandeirão por time (bandeirão). */
  captures: PerTeam;
  mvp: string | null;
  /** Morro: acabou com a sede tomada (ausente = decidido no placar). */
  tomouSede?: true;
  players: PlayerResult[];
  /** Saída da cidade sem fim: `players` só tem quem saiu, com os números da sessão; `winner` é quem liderava. */
  session?: boolean;
  /** Sessão: contou como partida (≥ 1 min) e valeu vitória (time na frente e ≥ 3 min). */
  counted?: boolean;
  won?: boolean;
}

/** Bandeirão de um time. */
export interface FlagState {
  team: TeamSide;
  state: 'home' | 'carried' | 'dropped';
  pos: Vec2;
  home: Vec2;
  carrier: string | null;
  droppedAt: number;
}

export interface MatchState {
  id: string;
  seed: number;
  mode: MatchMode;
  map: GameMap;
  sim: SimState;
  /** Placar por time: nocautes + pontos de controle (briga). */
  score: PerTeam;
  /** Parte do placar que veio dos pontos de controle. */
  pointScore: PerTeam;
  captures: PerTeam;
  /** shortcut: bandeirão é só entre as 2 torcidas (times 0 e 1); polícia fica fora do modo. */
  flags: [FlagState, FlagState];
  /** Dominações, na ordem de `map.controlPoints` (só valem na briga). */
  points: ControlPointState[];
  /** Capturas por jogador. */
  playerCaptures: Record<string, number>;
  /** O local que cada time está dominando agora (um por vez); null = livre. */
  capturing: PerTeam<ControlPointDef['id'] | null>;
  /** Morro: índice do único ponto que vale agora, e o tick em que ele muda de lugar. */
  morro: { active: number; movesAt: number; /** Dominações de cada time rumo à sede rival. */ conquistas: PerTeam; /** Quem já contou no lugar atual (perder e retomar não soma de novo). */ contou: TeamSide[] } | null;
  /** Morro: armas no chão, uma por lugar; `volta` = tick em que aparece. */
  armas: { arma: string; pos: Vec2; volta: number }[];
  /** Morro: time que tomou a sede rival (venceu na hora). */
  tomouSede: TeamSide | null;
  /** null = sem fim (cidade da fila rápida: gente entra e sai, o placar segue). */
  endsAtTick: number | null;
  /** Briga de sala: quem chega neste placar primeiro vence antes do tempo. null = só o tempo (ou sem fim). */
  scoreToWin: number | null;
  phase: 'playing' | 'ended';
  roster: Record<string, RosterEntry>;
  result: MatchResult | null;
  /** Times nesta partida (um por sede do mapa): sala = 2, cidade = 4. */
  teams: TeamSide[];
  /** Carros dirigíveis (só na cidade). */
  cars: Car[];
  /** Botão do carro no tick anterior, por lutador (entra/sai na borda). */
  carHeld: Record<string, boolean>;
  /** Garagem: tick em que cada jogador pode tirar o próximo veículo. */
  garageReady: Record<string, number>;
}

export type PointEvent =
  | { type: 'pointCaptured'; tick: number; point: ControlPointDef['id']; team: TeamSide; by: string[] }
  | { type: 'pointLost'; tick: number; point: ControlPointDef['id']; team: TeamSide }
  /** Morro: o ponto ativo mudou de lugar. */
  | { type: 'pointMoved'; tick: number; point: ControlPointDef['id'] }
  /** Renda das dominações: `amount` por pessoa do time. */
  | { type: 'income'; tick: number; team: TeamSide; amount: number; points: number };

export type FlagEvent =
  | { type: 'armaPega'; tick: number; fighter: string; arma: string }
  | { type: 'flagTaken'; tick: number; team: TeamSide; by: string }
  | { type: 'flagDropped'; tick: number; team: TeamSide; pos: Vec2 }
  | { type: 'flagReturned'; tick: number; team: TeamSide; by: string | null }
  | { type: 'flagCaptured'; tick: number; team: TeamSide; by: string; captures: PerTeam };

export type MatchEvent = SimEvent | FlagEvent | PointEvent | CarEvent | { type: 'matchEnd'; tick: number; result: MatchResult };

/** Sedes da simulação a partir do mapa (spawn, zona do galpão). */
export function simSedes(map: GameMap): SimState['sedes'] {
  return map.sedes.map((sd) => ({ team: sd.team, pos: sd.spawn, area: sd.area, ...(sd.patio && { patio: true }) }));
}

/** Meta de placar da briga de sala: cresce com o tamanho (mais gente, mais KOs por minuto). */
export function scoreToWinFor(perTeam: number): number {
  return 50 + 5 * perTeam;
}

export function createMatch(
  id: string,
  seed: number,
  durationTicks: number | null = MATCH.durationTicks,
  mode: MatchMode = 'briga',
  mapSize: MapSize = 'medio',
  scoreToWin: number | null = null,
  teams: readonly [TeamSide, TeamSide] = [0, 1],
): MatchState {
  const map = generateMap(seed, mapSize, teams);
  const sim = createSim([], {
    sedes: simSedes(map),
    arenaHalfSize: Math.max(map.halfW, map.halfD, map.northZ ?? 0), // o mar (northZ) passa da borda
    collision: mapCollision(map),
    // Na partida, HP 0 deixa caído: dá para ser levantado por um aliado.
    rules: mode === 'morro' ? { kit: true } : { allWeapons: true },
  });
  // Bandeirão: só entre as torcidas 0 e 1 (todo mapa tem as duas sedes).
  const flag = (team: 0 | 1): FlagState => {
    const home = map.sedes[team]!.flag;
    return { team, state: 'home', pos: { ...home }, home: { ...home }, carrier: null, droppedAt: 0 };
  };
  return {
    id,
    seed,
    mode,
    map,
    sim,
    score: perTeam(),
    pointScore: perTeam(),
    captures: perTeam(),
    flags: [flag(0), flag(1)],
    capturing: perTeam<ControlPointDef['id'] | null>(() => null),
    morro: mode === 'morro' ? { active: seed % map.controlPoints.filter((c) => c.sede === undefined).length, movesAt: MORRO.moveEveryTicks, conquistas: perTeam(), contou: [] } : null,
    tomouSede: null,
    armas: mode === 'morro' ? ARMAS_MORRO.lugares.map((pos, i) => ({ arma: ARMAS_MORRO.ids[(seed + i) % ARMAS_MORRO.ids.length]!, pos: { ...pos }, volta: 0 })) : [],
    points: map.controlPoints.map((cp) => ({ id: cp.id, owner: null, capTeam: null, progress: 0, contested: false })),
    playerCaptures: {},
    endsAtTick: durationTicks,
    scoreToWin: mode === 'briga' ? scoreToWin : null,
    phase: 'playing',
    roster: {},
    result: null,
    teams: map.sedes.map((sd) => sd.team),
    cars: createCars(map),
    carHeld: {},
    garageReady: {},
  };
}

/** Para onde se olha ao nascer: do fundo do galpão para o portão grande. */
export function sedeFacing(map: GameMap, team: TeamSide): number {
  return (-(map.sedes.find((sd) => sd.team === team)?.side ?? (team === 0 ? -1 : 1)) * Math.PI) / 2;
}

export function addPlayer(m: MatchState, entry: RosterEntry): Fighter {
  const existing = m.sim.fighters.find((f) => f.id === entry.id);
  if (existing) return existing;
  m.roster[entry.id] = entry;
  const index = m.sim.fighters.length;
  const f = createFighter({ id: entry.id, team: entry.team, level: entry.level ?? 1, pos: spawnPoint(m.sim, entry.team, index), facing: sedeFacing(m.map, entry.team) });
  giveLoadout(m.sim, f);
  // Entrar já com a proteção de spawn.
  f.protectedUntil = m.sim.tick + 180;
  m.sim.fighters.push(f);
  return f;
}

export function removePlayer(m: MatchState, id: string): void {
  // Quem sai com o bandeirão larga ele onde está.
  for (const fl of m.flags) if (fl.carrier === id) dropFlag(m, fl, []);
  delete m.roster[id];
  m.sim.fighters = m.sim.fighters.filter((f) => f.id !== id);
  for (const f of m.sim.fighters) if (f.lockTarget === id) f.lockTarget = null;
}

export function matchBuy(m: MatchState, id: string, itemId: string): BuyResult | { ok: false; reason: 'partida_encerrada' | 'jogador_inexistente' } {
  if (m.phase !== 'playing') return { ok: false, reason: 'partida_encerrada' };
  const f = m.sim.fighters.find((x) => x.id === id);
  if (!f) return { ok: false, reason: 'jogador_inexistente' };
  // Com a loja grátis, comprar daria a volta no kit e na disputa pelas armas do mapa.
  if (m.morro) return { ok: false, reason: 'loja_fechada' };
  return buy(m.sim, f, itemId);
}

/**
 * Roda de itens: equipa o que você tem; o que não tem é pego na loja (compra rápida) e já vai para a mão.
 * Devolve a compra quando houve uma (para o aviso), ou null quando só trocou.
 */
export function matchEquip(m: MatchState, id: string, itemId: string): ReturnType<typeof matchBuy> | null {
  const f = m.sim.fighters.find((x) => x.id === id);
  if (!f || m.phase !== 'playing' || !isAlive(f)) return null;
  if (equipItem(f, itemId)) return null;
  const r = matchBuy(m, id, itemId);
  if (r.ok) equipItem(f, itemId);
  return r;
}

export type GarageResult =
  | { ok: true; car: string }
  | { ok: false; reason: 'partida_encerrada' | 'jogador_inexistente' | 'fora_da_garagem' | 'espera' | 'limite_torcida' | 'sem_vaga' };

/**
 * Garagem da sede: tira uma moto ou um carro de graça, parado no pátio e virado para a rua.
 * 1 por jogador (o anterior some, inteiro ou sucata), teto por torcida e espera entre um e outro.
 */
/** Provocações (zoeira parada): o cliente escolhe o clipe pelo id. */
export const EMOTES = ['danca', 'bracos', 'nao', 'sim', 'papo', 'coceira'] as const;
const EMOTE_TICKS = 5 * TICK_RATE;
/** Nome de cada provocação na tela. */
export const EMOTE_NOMES: Record<string, string> = { danca: 'dancinha', bracos: 'braços cruzados', nao: '"nem vem"', sim: '"é isso aí"', papo: 'papo furado', coceira: 'coçando' };

/** Começa uma provocação: só parado, no chão e fora de veículo. Mexer, golpear ou apanhar cancela. */
export function matchEmote(m: MatchState, id: string, emote: string): boolean {
  const f = m.sim.fighters.find((x) => x.id === id);
  if (m.phase !== 'playing' || !f || f.state !== 'idle' || isAirborne(f) || !(EMOTES as readonly string[]).includes(emote)) return false;
  if (m.cars.some((c) => c.seats.includes(id))) return false;
  f.emote = emote;
  f.emoteUntil = m.sim.tick + EMOTE_TICKS;
  return true;
}

export function matchGarage(m: MatchState, id: string, kind: VehicleKind): GarageResult {
  if (m.phase !== 'playing') return { ok: false, reason: 'partida_encerrada' };
  const f = m.sim.fighters.find((x) => x.id === id);
  if (!f) return { ok: false, reason: 'jogador_inexistente' };
  const garage = m.map.sedes.find((sd) => sd.team === f.team)?.garage;
  if (!garage || f.vehicle || !isAlive(f) || !inRect(f.pos, garage)) return { ok: false, reason: 'fora_da_garagem' };
  if (m.sim.tick < (m.garageReady[id] ?? 0)) return { ok: false, reason: 'espera' };
  const mine = m.cars.filter((c) => c.owner === id);
  if (m.cars.filter((c) => c.owner && c.owner !== id && !c.wreck && c.team === f.team).length >= GARAGE.perTeam) return { ok: false, reason: 'limite_torcida' };
  // Vaga livre no pátio (o veículo antigo do próprio jogador vai sair, então não conta).
  const others = m.cars.filter((c) => !c.deadUntil && c.owner !== id);
  const spot = [0, -3, 3, -1.5, 1.5]
    .map((dz) => ({ x: garage.x, z: garage.z + dz }))
    .find((p) => others.every((c) => carDistance(c, p) > 1.6) && m.sim.fighters.every((o) => o.id === id || o.vehicle || dist(o.pos, p) > 1.2));
  if (!spot) return { ok: false, reason: 'sem_vaga' };
  const world = { tick: m.sim.tick, fighters: m.sim.fighters, collision: m.sim.collision ?? m.map };
  for (const c of mine) removeCar(world, m.cars, c);
  const car = garageCar(`g-${id}-${m.sim.tick}`, kind, spot, garage.yaw, TORCIDAS.find((t) => t.team === f.team)?.cores[0] ?? '#888888', id, f.team);
  m.cars.push(car);
  m.garageReady[id] = m.sim.tick + GARAGE.cooldownTicks;
  m.sim.movers = carMovers(m.cars);
  return { ok: true, car: car.id };
}

export type DevCmd = 'voar' | 'vida' | 'grana' | 'veiculo';
/** Comandos do modo dev (quem chama confere que não é produção): voar, vida cheia, dinheiro e um veículo na frente. */
export function matchDev(m: MatchState, id: string, cmd: DevCmd, kind: VehicleKind = 'carro'): void {
  const f = m.sim.fighters.find((x) => x.id === id);
  if (!f || !isAlive(f)) return;
  if (cmd === 'voar') {
    f.voo = !f.voo;
    // Desligou: pousa direto no que estiver embaixo, sem dano de queda.
    if (!f.voo && !f.vehicle) f.y = f.ground = f.fallFrom = groundHeight(m.map.boxes, f.pos, f.y);
  } else if (cmd === 'vida') {
    const c = DEFAULT_COMBAT_DATA.constants;
    Object.assign(f, { hp: c.maxHp, stamina: c.maxStamina, ar: c.agua.ar });
  } else if (cmd === 'grana') f.money += 5000;
  else if (cmd === 'veiculo' && !f.vehicle) {
    const world = { tick: m.sim.tick, fighters: m.sim.fighters, collision: m.sim.collision ?? m.map };
    for (const c of m.cars.filter((c) => c.owner === id)) removeCar(world, m.cars, c);
    const pos = { x: f.pos.x + Math.sin(f.facing) * 7, z: f.pos.z + Math.cos(f.facing) * 7 };
    m.cars.push(garageCar(`dev-${id}-${m.sim.tick}`, kind, pos, f.facing, TORCIDAS.find((t) => t.team === f.team)?.cores[0] ?? '#888888', id, f.team));
    m.sim.movers = carMovers(m.cars);
  }
}

/** Limites de uso do veículo (preço e dominação exigida): quem assume o volante paga. Desligado, tudo livre. */
function canDrive(m: MatchState, f: Fighter, car: Car): boolean {
  const r = vehicleAllowed(car.kind, f.money, m.points.filter((p) => p.owner === f.team).map((p) => p.id));
  if (r.ok && r.preco) f.money -= r.preco;
  return r.ok;
}

/** null na partida sem fim. */
export function ticksLeft(m: MatchState): number | null {
  return m.endsAtTick === null ? null : Math.max(0, m.endsAtTick - m.sim.tick);
}

function fighter(m: MatchState, id: string | null): Fighter | undefined {
  return id ? m.sim.fighters.find((f) => f.id === id) : undefined;
}

function dropFlag(m: MatchState, fl: FlagState, events: MatchEvent[]): void {
  const carrier = fighter(m, fl.carrier);
  if (carrier) carrier.carrying = false;
  fl.state = 'dropped';
  fl.carrier = null;
  fl.droppedAt = m.sim.tick;
  fl.pos = carrier ? { ...carrier.pos } : fl.pos;
  events.push({ type: 'flagDropped', tick: m.sim.tick, team: fl.team, pos: { ...fl.pos } });
}

function returnFlag(m: MatchState, fl: FlagState, by: string | null, events: MatchEvent[]): void {
  const carrier = fighter(m, fl.carrier);
  if (carrier) carrier.carrying = false;
  fl.state = 'home';
  fl.carrier = null;
  fl.pos = { ...fl.home };
  events.push({ type: 'flagReturned', tick: m.sim.tick, team: fl.team, by });
}

/** Regras do bandeirão, depois de cada tick da simulação. */
function stepFlags(m: MatchState, events: MatchEvent[]): void {
  const c = DEFAULT_COMBAT_DATA.constants;
  const tick = m.sim.tick;
  for (const fl of m.flags) {
    const enemyTeam: 0 | 1 = fl.team === 0 ? 1 : 0;
    if (fl.state === 'carried') {
      const carrier = fighter(m, fl.carrier);
      // Carregador derrubado (caído/KO) ou sumiu: o bandeirão cai.
      if (!carrier || !isAlive(carrier)) {
        dropFlag(m, fl, events);
        continue;
      }
      fl.pos = { ...carrier.pos };
      // Captura: chegou na própria sede com o próprio bandeirão em casa.
      const ownFlag = m.flags[enemyTeam];
      if (inRect(carrier.pos, m.map.sedes[enemyTeam]!.area) && ownFlag.state === 'home') {
        m.captures[enemyTeam]++;
        m.playerCaptures[carrier.id] = (m.playerCaptures[carrier.id] ?? 0) + 1;
        carrier.money = addMoney(carrier.money, ECONOMY.ko * 2);
        for (const f of m.sim.fighters) if (f.team === enemyTeam && f !== carrier) f.money = addMoney(f.money, ECONOMY.assist);
        events.push({ type: 'flagCaptured', tick, team: enemyTeam, by: carrier.id, captures: [...m.captures] });
        returnFlag(m, fl, null, []);
      }
      continue;
    }
    if (fl.state === 'dropped' && tick - fl.droppedAt >= c.flag.returnTicks) {
      returnFlag(m, fl, null, events);
      continue;
    }
    for (const f of m.sim.fighters) {
      if (!isAlive(f) || dist(f.pos, fl.pos) > c.flag.pickupRange) continue;
      if (f.team === fl.team) {
        // Aliado encosta no próprio bandeirão caído: devolve para a sede.
        if (fl.state === 'dropped') {
          returnFlag(m, fl, f.id, events);
          break;
        }
      } else if (!f.carrying && tick >= f.protectedUntil) {
        fl.state = 'carried';
        fl.carrier = f.id;
        f.carrying = true;
        f.running = false;
        // Fôlego para sair do galpão rival com o bandeirão.
        f.protectedUntil = Math.max(f.protectedUntil, tick + c.flag.pickupProtection);
        events.push({ type: 'flagTaken', tick, team: fl.team, by: f.id });
        break;
      }
    }
  }
}

/** Respawn atual: sobe linearmente do começo ao fim da partida. */
export function respawnTicksAt(m: MatchState): number {
  const c = DEFAULT_COMBAT_DATA.constants;
  // Sem fim: fica no meio da rampa.
  const t = m.endsAtTick === null ? 0.5 : Math.max(0, Math.min(1, m.sim.tick / Math.max(1, m.endsAtTick)));
  return Math.round(c.respawnTicks + (c.respawnTicksEnd - c.respawnTicks) * t);
}

export function stepMatch(m: MatchState, inputs: Readonly<Record<string, PlayerInput | undefined>>, hooks?: StepHooks): MatchEvent[] {
  if (m.phase !== 'playing') return [];
  m.sim.respawnTicks = respawnTicksAt(m);
  const carEvents = m.cars.length ? stepCars({ tick: m.sim.tick + 1, fighters: m.sim.fighters, collision: m.sim.collision ?? m.map, canDrive: (f, car) => canDrive(m, f, car) }, m.cars, inputs, m.carHeld) : [];
  if (m.cars.length) m.sim.movers = carMovers(m.cars);
  const events: MatchEvent[] = [...carEvents, ...step(m.sim, inputs, DEFAULT_COMBAT_DATA, hooks)];
  for (const e of events) {
    if (e.type !== 'ko') continue;
    const victim = m.sim.fighters.find((f) => f.id === e.target);
    if (!victim) continue;
    // Nocaute conta para o time de quem derrubou. Sem autor (sangramento, dano da sede) vai para o rival,
    // o que só tem dono certo com 2 facções.
    const killerTeam = m.sim.fighters.find((f) => f.id === e.killer)?.team;
    const scorer = killerTeam !== undefined && killerTeam !== victim.team ? killerTeam : m.teams.length === 2 ? m.teams.find((t) => t !== victim.team) ?? null : null;
    if (scorer === null) continue;
    m.score[scorer]++;
    // Virada: quem cai pelo time que está perdendo recebe um extra para se armar.
    const lead = m.mode === 'bandeirao' ? m.captures : m.score;
    const deficit = m.mode === 'bandeirao' ? (lead[scorer] - lead[victim.team]) * 5 : lead[scorer] - lead[victim.team];
    if (deficit > 0) victim.money = addMoney(victim.money, Math.min(ECONOMY.comebackMax, deficit * ECONOMY.comebackPerScore));
  }
  for (const f of m.sim.fighters) {
    if (!f.emote) continue;
    const i = inputs[f.id];
    if (m.sim.tick > (f.emoteUntil ?? 0) || f.state !== 'idle' || (i && (i.moveX || i.moveZ || i.buttons))) {
      delete f.emote;
      delete f.emoteUntil;
    }
  }
  if (m.mode === 'bandeirao') stepFlags(m, events);
  else stepPoints(m, events);
  stepArmas(m, events);
  const target = m.scoreToWin;
  const won =
    (m.mode === 'bandeirao' && m.captures.some((n) => n >= DEFAULT_COMBAT_DATA.constants.flag.capturesToWin)) ||
    (target !== null && m.score.some((n) => n >= target)) ||
    m.tomouSede !== null;
  // Invasão em andamento quando o tempo acaba: vai até o fim (o ponto muda de lugar ou a sede cai).
  const invadindo = m.morro !== null && m.map.controlPoints[m.morro.active]?.sede !== undefined;
  if (won || (m.endsAtTick !== null && m.sim.tick >= m.endsAtTick && !invadindo)) {
    m.phase = 'ended';
    for (const fl of m.flags) {
      const carrier = fighter(m, fl.carrier);
      if (carrier) carrier.carrying = false;
    }
    m.result = computeResult(m);
    events.push({ type: 'matchEnd', tick: m.sim.tick, result: m.result });
  }
  return events;
}

/**
 * Dominações: captura, disputa, neutralização, placar e renda a cada 10 s. Cada time domina um local
 * por vez (`capturing`): o primeiro em que começou a encher; solta quando captura ou sai de lá.
 */
function stepPoints(m: MatchState, events: MatchEvent[]): void {
  const s = m.sim;
  const raca = DEFAULT_COMBAT_DATA.constants.raca.max;
  const presentAt = perTeam<Set<string>>(() => new Set());
  const morro = m.morro;
  if (morro && s.tick >= morro.movesAt) movePoint(m, morro, events);
  const captureTicks = !morro ? CONTROL.captureTicks : m.map.controlPoints[morro.active]?.sede !== undefined ? MORRO.tomarSedeTicks : MORRO.captureTicks;
  let invadir: TeamSide | null = null;
  m.points.forEach((p, i) => {
    const def = m.map.controlPoints[i];
    if (!def || (morro && i !== morro.active)) return;
    const inside = perTeam<Fighter[]>(() => []);
    for (const f of s.fighters) if (!f.vehicle && isAlive(f) && inDominacao(f.pos, def)) inside[f.team].push(f);
    const present = TEAMS.filter((t) => inside[t].length > 0);
    for (const t of present) presentAt[t].add(p.id);
    // Morro: quem tem mais gente de pé no lugar avança (empate congela). Na cidade, um rival basta para travar.
    present.sort((a, b) => inside[b].length - inside[a].length);
    const vantagem = present.length ? inside[present[0]!].length - (present[1] === undefined ? 0 : inside[present[1]].length) : 0;
    p.contested = present.length > 1 && (!morro || vantagem === 0);
    if (!present.length || p.contested) return;
    const team = present[0] as TeamSide;
    // Tomar (ou neutralizar) local que não é seu: só um por vez.
    if (p.owner !== team) {
      const lock = m.capturing[team];
      if (lock !== null && lock !== p.id) return;
      m.capturing[team] = p.id;
    }
    const rate = Math.min(CONTROL.maxSpeedup, 1 + 0.5 * (vantagem - 1)) / captureTicks;
    if (p.owner === team) {
      // Recupera a própria barra.
      p.capTeam = team;
      p.progress = Math.min(1, p.progress + rate);
    } else if (p.capTeam !== null && p.capTeam !== team && p.progress > 0) {
      // Barra do outro time: primeiro esvazia (neutraliza).
      p.progress = Math.max(0, p.progress - rate);
      if (p.progress === 0 && def.sede !== undefined) {
        // Sede: zerou a barra dos donos, caiu (encher de novo com eles renascendo ali do lado seria impossível).
        m.tomouSede = p.owner = p.capTeam = team;
        events.push({ type: 'pointCaptured', tick: s.tick, point: p.id, team, by: inside[team].map((f) => f.id) });
      } else if (p.progress === 0) {
        if (p.owner !== null) events.push({ type: 'pointLost', tick: s.tick, point: p.id, team: p.owner });
        p.owner = null;
        p.capTeam = team;
      }
    } else {
      p.capTeam = team;
      p.progress = Math.min(1, p.progress + rate);
      if (p.progress >= 1) {
        p.owner = team;
        m.capturing[team] = null;
        for (const f of inside[team]) {
          f.money = addMoney(f.money, CONTROL.captureMoney);
          f.raca = Math.min(raca, f.raca + CONTROL.captureRaca);
        }
        events.push({ type: 'pointCaptured', tick: s.tick, point: p.id, team, by: inside[team].map((f) => f.id) });
        if (morro && !morro.contou.includes(team)) {
          morro.contou.push(team);
          if (++morro.conquistas[team] >= MORRO.dominacoesParaInvadir) invadir = team;
        }
      }
    }
  });
  if (morro && invadir !== null) {
    const sede = m.map.controlPoints.findIndex((c) => c.sede !== undefined && c.sede !== invadir);
    if (sede >= 0) movePoint(m, morro, events, sede);
  }
  // Saiu do local (ou perdeu todo mundo lá dentro): o time fica livre para dominar outro.
  for (const t of TEAMS) {
    const lock = m.capturing[t];
    if (lock !== null && !presentAt[t].has(lock)) m.capturing[t] = null;
  }
  // Morro: o dono pontua mais vezes (o ponto muda de lugar, então segurar vale mais rápido).
  if (morro && s.tick % MORRO.scoreEveryTicks === 0) {
    for (const [i, p] of m.points.entries()) {
      if (p.owner === null || m.map.controlPoints[i]?.sede !== undefined) continue; // defender a própria sede não pontua
      m.score[p.owner]++;
      m.pointScore[p.owner]++;
    }
  }
  if (s.tick % CONTROL.scoreEveryTicks === 0) {
    const owned = perTeam();
    for (const [i, p] of m.points.entries()) {
      if (p.owner === null || m.map.controlPoints[i]?.sede !== undefined) continue;
      if (!morro) {
        m.score[p.owner]++;
        m.pointScore[p.owner]++;
      }
      owned[p.owner]++;
    }
    for (const t of TEAMS) {
      if (!owned[t]) continue;
      const amount = owned[t] * CONTROL.incomePerPoint;
      for (const f of s.fighters) if (f.team === t) f.money = addMoney(f.money, amount);
      events.push({ type: 'income', tick: s.tick, team: t, amount, points: owned[t] });
    }
  }
}

/**
 * Morro: o ponto vai para outro lugar (sorteado pela seed, nunca o mesmo) e todos voltam neutros.
 * `sede`: vai para esta sede. Ela já começa dominada pelo dono, com o portão no chão. Se a invasão não
 * der certo até o ponto mudar de novo, o portão volta e quem invadia fica a uma dominação de tentar de novo.
 */
function movePoint(m: MatchState, morro: NonNullable<MatchState['morro']>, events: MatchEvent[], sede?: number): void {
  const n = m.map.controlPoints.filter((c) => c.sede === undefined).length;
  const defendida = m.map.controlPoints[morro.active]?.sede;
  if (defendida !== undefined) for (const t of m.teams) if (t !== defendida) morro.conquistas[t] = MORRO.dominacoesParaInvadir - 1;
  morro.active = sede ?? (n > 1 ? ((morro.active % n) + 1 + ((m.seed + m.sim.tick) % (n - 1))) % n : 0);
  morro.contou = [];
  morro.movesAt = m.sim.tick + (sede === undefined ? MORRO.moveEveryTicks : MORRO.invasaoTicks);
  for (const p of m.points) Object.assign(p, { owner: null, capTeam: null, progress: 0, contested: false });
  for (const t of TEAMS) m.capturing[t] = null;
  const dona = m.map.controlPoints[morro.active]!.sede;
  if (dona !== undefined) Object.assign(m.points[morro.active]!, { owner: dona, capTeam: dona, progress: 1 });
  if (m.sim.collision) m.sim.collision.sedeAberta = dona;
  events.push({ type: 'pointMoved', tick: m.sim.tick, point: m.points[morro.active]!.id });
}

/** Quem passa por cima pega (o mais perto, se chegarem juntos). */
function stepArmas(m: MatchState, events: MatchEvent[]): void {
  const s = m.sim;
  for (const a of m.armas) {
    if (s.tick < a.volta) continue;
    let quem: Fighter | null = null;
    for (const f of s.fighters) {
      if (!isAlive(f) || f.vehicle || f.y > 1 || temArmaDoMapa(f)) continue;
      const d = dist(f.pos, a.pos);
      if (d <= MORRO.armaAlcance && (!quem || d < dist(quem.pos, a.pos))) quem = f;
    }
    if (!quem) continue;
    pegarArma(quem, a.arma);
    events.push({ type: 'armaPega', tick: s.tick, fighter: quem.id, arma: a.arma });
    const ids: readonly string[] = ARMAS_MORRO.ids;
    a.arma = ids[(ids.indexOf(a.arma) + 1) % ids.length]!;
    a.volta = s.tick + MORRO.armaVolta;
  }
}

export function computeResult(m: MatchState): MatchResult {
  const players: PlayerResult[] = m.sim.fighters.map((f) => {
    // O visual fica fora do resultado (não precisa ir de novo no fim da partida).
    const r = m.roster[f.id];
    return {
      ...(r ? { id: r.id, nick: r.nick, team: r.team, bot: r.bot } : { id: f.id, nick: f.id, team: f.team, bot: true }),
      kos: f.kos,
      deaths: f.deaths,
      assists: f.assists,
      captures: m.playerCaptures[f.id] ?? 0,
    };
  });
  // Bandeirão: mais capturas; briga (ou empate): placar.
  const winner = m.tomouSede ?? (m.mode === 'bandeirao' ? leader(m.captures) : null) ?? leader(m.score);
  const ranked = [...players].sort((p, q) => q.captures - p.captures || q.kos - p.kos || q.assists - p.assists || p.deaths - q.deaths);
  return { mode: m.mode, winner, score: [...m.score], pointScore: [...m.pointScore], captures: [...m.captures], mvp: ranked[0]?.id ?? null, ...(m.tomouSede !== null ? { tomouSede: true as const } : {}), players };
}

/** Time com o maior valor, ou null se houver empate no topo. */
export function leader(values: Readonly<PerTeam>): TeamSide | null {
  const top = Math.max(...values);
  const at = TEAMS.filter((t) => values[t] === top);
  return at.length === 1 ? (at[0] as TeamSide) : null;
}
