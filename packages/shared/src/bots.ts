import { attackPhase, type Fighter, isAirborne, isAlive } from './combat/fsm';
import { dist, yawTo } from './combat/geometry';
import { Buttons, type PlayerInput } from './combat/input';
import { BANDAGEM, BOMBA, canBuy, CURATIVO, GAS } from './combat/shop';
import { inSede, reserveOf, temArmaDoMapa } from './combat/sim';
import type { TeamSide, Vec2 } from './combat/types';
import { DEFAULT_COMBAT_DATA } from './combat/weapons';
import { type ControlPointDef, findTraverse, inDominacao, inRect, type Rect, shoreFrom, waterAt } from './map';
import { type ControlPointState, type MatchState, matchBuy } from './match';
import { navWaypoint } from './city';
import { nextRandom } from './rng';

// IA simples com máquina de estados: perseguir, atacar, bloquear ao ver um startup,
// recuar com HP baixo e comprar arma na sede. Serve para completar vagas e para teste de carga.

export type BotMode = 'perseguir' | 'atacar' | 'recuar';
/** Bot só atira até aqui (m): a arma alcança mais, mas tiro certeiro de quem você nem vê não tem graça. */
const BOT_SHOT_RANGE = 20;

/** Papel no bandeirão: atacante busca o bandeirão rival, defensor guarda o próprio, caçador briga no meio. */
export type BotRole = 'atacante' | 'defensor' | 'cacador';

export interface BotBrain {
  id: string;
  mode: BotMode;
  rng: { seed: number };
  targetId: string | null;
  /** Reação humana: decide bloquear/esquivar com atraso de alguns ticks. */
  reactAt: number;
  reaction: 'block' | 'dodge' | null;
  lastPos: Vec2;
  stuckTicks: number;
  strafe: number;
  /** Cada bot tem um "estilo": agressividade em [0,1]. */
  aggression: number;
  /** Ordem de preferência de armas para comprar. */
  wishlist: string[];
  /** Habilidade de defesa em [0,1]: chance de reagir a um golpe vindo. */
  defense: number;
  /** Último golpe inimigo já avaliado (decide reagir uma vez por golpe). */
  seenAttack: string;
  heldBlock: boolean;
  role: BotRole;
  /** Índice do corredor (map.lanes) da rota do atacante. */
  lane: number;
  /** Ponto de controle preferido (0 = A, 1 = B, 2 = C): espalha o time pelos três. */
  pointPref: number;
  /** Cidade: rota cacheada (destino, próximo ponto e quando foi calculada). */
  nav?: { to: Vec2; wp: Vec2; tick: number };
}

const WISHLISTS = [
  ['taco', 'cassetete', 'soqueira'],
  ['faca', 'soqueira', 'garrafa'],
  ['barra', 'cassetete', 'soqueira'],
  ['punhal', 'faca', 'garrafa'],
  ['cassetete', 'soqueira', 'garrafa'],
];

export function createBrain(id: string, seed: number): BotBrain {
  const rng = { seed };
  return {
    id,
    mode: 'perseguir',
    rng,
    targetId: null,
    reactAt: -1,
    reaction: null,
    lastPos: { x: 0, z: 0 },
    stuckTicks: 0,
    strafe: 0,
    aggression: 0.35 + nextRandom(rng) * 0.6,
    wishlist: WISHLISTS[Math.floor(nextRandom(rng) * WISHLISTS.length)] ?? ['soqueira'],
    heldBlock: false,
    defense: 0.4 + nextRandom(rng) * 0.45,
    seenAttack: '',
    // Papel pela vaga (seed % 10): 5 atacantes, 2 defensores, 3 caçadores, igual nos dois times.
    role: seed % 10 < 5 ? 'atacante' : seed % 10 < 7 ? 'defensor' : 'cacador',
    lane: seed % 3,
    pointPref: Math.floor(seed / 3) % 5,
  };
}

export function botInput(m: MatchState, brain: BotBrain): PlayerInput {
  const input = decide(m, brain);
  const self = m.sim.fighters.find((f) => f.id === brain.id);
  // Não entra na água funda andando: o passo seguinte cairia nela, para (a perseguição recomeça quando o alvo sai).
  if (self && self.water !== 'fundo' && (input.moveX || input.moveZ) && waterAt(m.map.water, { x: self.pos.x + input.moveX * 0.8, z: self.pos.z + input.moveZ * 0.8 }) === 'fundo') {
    input.moveX = 0;
    input.moveZ = 0;
    input.buttons &= ~Buttons.RUN;
  }
  // Bandagem no meio da briga: aperta seguido quando a vida cai (soma ao que o resto da IA decidiu).
  if (self && self.hp < 70 && self.bandagens > 0 && m.sim.tick >= self.bandagemReadyTick) input.buttons |= Buttons.QUICK_HEAL;
  // Encostado numa grade ou carro no caminho: pula por cima / desliza no capô (subir no teto, não).
  if (self && brain.stuckTicks >= 4 && self.state === 'idle' && !isAirborne(self) && (input.moveX || input.moveZ)) {
    const len = Math.hypot(input.moveX, input.moveZ);
    const c = DEFAULT_COMBAT_DATA.constants;
    const plan = findTraverse(m.sim.collision ?? m.map, self.pos, self.y, { x: input.moveX / len, z: input.moveZ / len }, c.hurtRadius, !!(input.buttons & Buttons.RUN), c.traverse);
    if (plan && plan.kind !== 'subir') input.buttons |= Buttons.JUMP;
  }
  // Procura bolinho a cada 10 ticks (a busca é quadrática no número de lutadores).
  if (self && m.sim.tick % 10 === 0 && (self.bombas > 0 || self.gases > 0) && isAlive(self) && m.sim.tick >= self.throwReadyTick + 600) throwAtCrowd(m, self, input); // bot espera 10 s entre arremessos
  return input;
}

/** Bolinho rival (3+) caindo no alcance do arremesso: joga bomba (ou gás) nele. */
function throwAtCrowd(m: MatchState, self: Fighter, input: PlayerInput): void {
  const t = DEFAULT_COMBAT_DATA.constants.throwables;
  const enemies = m.sim.fighters.filter((f) => f.team !== self.team && isAlive(f));
  const center = enemies.find(
    (e) => Math.abs(dist(e.pos, self.pos) - t.range) < 1.5 && enemies.filter((o) => dist(o.pos, e.pos) <= t.bomba.radius).length >= 4,
  );
  if (!center) return;
  input.aim = yawTo(self.pos, center.pos);
  input.buttons |= self.bombas > 0 ? Buttons.THROW_BOMB : Buttons.THROW_GAS;
}

function decide(m: MatchState, brain: BotBrain): PlayerInput {
  const s = m.sim;
  const self = s.fighters.find((f) => f.id === brain.id);
  const idle: PlayerInput = { moveX: 0, moveZ: 0, aim: self?.facing ?? 0, buttons: 0 };
  if (!self || !isAlive(self)) return idle;
  const rand = () => nextRandom(brain.rng);
  const c = DEFAULT_COMBAT_DATA.constants;
  const mySede = s.sedes.find((sd) => sd.team === self.team)?.pos ?? { x: 0, z: 0 };
  const inMySede = inSede(s, self)?.team === self.team;

  // Caiu na água funda (empurrado, carro afundou): nada até a margem mais perto, sem braçada forte (gasta o ar).
  const shore = self.water === 'fundo' ? shoreFrom(m.map.water, self.pos) : null;
  if (shore) {
    const dx = shore.x - self.pos.x;
    const dz = shore.z - self.pos.z;
    const len = Math.hypot(dx, dz) || 1;
    return { moveX: dx / len, moveZ: dz / len, aim: yawTo(self.pos, shore), buttons: 0 };
  }

  // Compra na sede: arma quando está de punhos, depois um curativo se sobrar dinheiro.
  if (inMySede && self.weapon === 'punhos') {
    for (const w of brain.wishlist) {
      if (canBuy(self, w).ok) {
        matchBuy(m, self.id, w);
        break;
      }
    }
  }
  if (inMySede && self.curativos === 0 && self.money >= CURATIVO.preco + 100) matchBuy(m, self.id, CURATIVO.id);
  if (inMySede && self.bandagens < BANDAGEM.pacote && self.money >= BANDAGEM.preco + 100) matchBuy(m, self.id, BANDAGEM.id);
  if (inMySede && self.bombas < 1 && self.money >= BOMBA.preco + 400) matchBuy(m, self.id, BOMBA.id);
  if (inMySede && self.gases < 1 && self.money >= GAS.preco + 600) matchBuy(m, self.id, GAS.id);

  const standingEnemies = s.fighters.filter((f) => f.team !== self.team && isAlive(f));
  const nearestEnemyD = Math.min(Infinity, ...standingEnemies.map((f) => dist(f.pos, self.pos)));

  // Curativo com vida baixa e ninguém em cima.
  if (self.hp < 40 && self.curativos > 0 && nearestEnemyD > 3 && self.state === 'idle') {
    return { ...idle, buttons: s.tick % 2 === 0 ? Buttons.HEAL : 0 };
  }

  // Modo.
  // Na invasão ninguém recua: a sede de quem ataca fica do outro lado do mapa, e a de quem defende não cura.
  if (s.collision?.sedeAberta !== undefined) brain.mode = brain.mode === 'recuar' ? 'perseguir' : brain.mode;
  else if (self.hp < 30 && self.curativos === 0) brain.mode = 'recuar';
  else if (brain.mode === 'recuar' && self.hp >= 85) brain.mode = 'perseguir';

  // Alvo: inimigo vivo mais próximo, fora da sede dele.
  // Quem está nadando no fundo fica de fora (bot não entra na água funda).
  const enemies = s.fighters.filter((f) => f.team !== self.team && isAlive(f) && s.tick >= f.protectedUntil && f.water !== 'fundo');
  let target = enemies.find((f) => f.id === brain.targetId);
  if (!target || s.tick % 30 === 0) {
    target = enemies
      // Na briga, não fica caçando quem está na própria sede; no bandeirão e na invasão, a sede rival é o objetivo.
      .filter((f) => m.mode === 'bandeirao' || f.team === s.collision?.sedeAberta || inSede(s, f)?.team !== f.team)
      .sort((a, b) => dist(a.pos, self.pos) - dist(b.pos, self.pos))[0];
    brain.targetId = target?.id ?? null;
  }

  // Detecta quando está preso num carro e sai de lado.
  const moved = dist(self.pos, brain.lastPos);
  brain.lastPos = { ...self.pos };
  brain.stuckTicks = moved < 0.01 && self.state === 'idle' ? brain.stuckTicks + 1 : 0;
  if (brain.stuckTicks > 20) {
    brain.strafe = rand() < 0.5 ? -1 : 1;
    brain.stuckTicks = 0;
  }
  if (brain.strafe !== 0 && rand() < 0.02) brain.strafe = 0;

  const moveTo = (goal: Vec2, away = false): Pick<PlayerInput, 'moveX' | 'moveZ'> => {
    const p = away ? goal : route(m, brain, self.pos, goal);
    let dx = p.x - self.pos.x;
    let dz = p.z - self.pos.z;
    if (away) {
      dx = -dx;
      dz = -dz;
    }
    const len = Math.hypot(dx, dz) || 1;
    let mx = dx / len;
    let mz = dz / len;
    if (brain.strafe !== 0) {
      // Perpendicular, para contornar o obstáculo.
      const t = mx;
      mx = -mz * brain.strafe * 0.9 + mx * 0.3;
      mz = t * brain.strafe * 0.9 + mz * 0.3;
    }
    return { moveX: mx, moveZ: mz };
  };

  // ------------------------------------------------------------ bandeirão
  if (m.mode === 'bandeirao') {
    const myTeam = self.team as 0 | 1; // bandeirão: só as torcidas 0 e 1
    const enemyTeam = myTeam === 0 ? 1 : 0;
    const ownFlag = m.flags[myTeam];
    const enemyFlag = m.flags[enemyTeam];
    const go = (p: Vec2, run = true): PlayerInput => {
      const wp = waypoint(m, self.pos, p);
      return { ...moveTo(wp), aim: yawTo(self.pos, wp), buttons: run && self.stamina > c.maxStamina * 0.15 ? Buttons.RUN : 0 };
    };
    // Só para para brigar se alguém encostou ou se acabou de apanhar (senão segue o objetivo).
    const justHit = s.tick - self.lastCombatTick < 45;
    const adjacentEnemy = standingEnemies.find((f) => dist(f.pos, self.pos) < (self.carrying ? 1.4 : justHit ? 3.5 : 1.8));
    // Carregando: volta para casa sem parar (só briga se alguém encostar).
    if (self.carrying) {
      // Volta pela rua mais próxima (sem cruzar fileiras de carros) até perto do galpão, e entra.
      const homeX = (myTeam === 0 ? -1 : 1) * (m.map.halfW - 30);
      const towardHome = myTeam === 0 ? -1 : 1;
      if (towardHome * self.pos.x < towardHome * homeX - 1) {
        const lane = m.map.lanes.reduce<number>((b, l) => (Math.abs(l - self.pos.z) < Math.abs(b - self.pos.z) ? l : b), 0);
        if (Math.abs(self.pos.z - lane) > 2.5) return go({ x: self.pos.x + towardHome * 2, z: lane });
        return go({ x: homeX, z: lane });
      }
      return go(m.map.sedes[myTeam]!.flag);
    }
    // Bandeirão rival ao alcance: agarra mesmo com gente em cima.
    if (!self.carrying && enemyFlag.state !== 'carried' && dist(enemyFlag.pos, self.pos) < 5) return go(enemyFlag.pos);
    if (!self.carrying) {
      // Bandeirão próprio roubado: caça o carregador.
      const thief = ownFlag.carrier ? s.fighters.find((f) => f.id === ownFlag.carrier) : undefined;
      // Os dois roubados: ninguém pontua até um cair, então quem não guarda a sede vai atrás dele onde estiver.
      const impasse = enemyFlag.state === 'carried' && brain.role !== 'defensor';
      if (thief && (impasse || dist(thief.pos, self.pos) < 22)) {
        brain.targetId = thief.id;
        target = thief;
        if (dist(thief.pos, self.pos) > 2) return go(thief.pos);
      } else if (ownFlag.state === 'dropped' && dist(ownFlag.pos, self.pos) < 30) {
        // Bandeirão próprio no chão: devolve.
        if (!adjacentEnemy) return go(ownFlag.pos);
      } else if (enemyFlag.state === 'dropped' && dist(enemyFlag.pos, self.pos) < 30 && !adjacentEnemy) {
        return go(enemyFlag.pos);
      } else if (enemyFlag.state === 'home' && brain.role === 'atacante' && !adjacentEnemy && brain.mode !== 'recuar') {
        // Segue uma rota (avenida central ou uma das ruas laterais) até a porta do galpão rival.
        const lane = m.map.lanes[brain.lane] ?? 0;
        const sideX = myTeam === 0 ? 1 : -1;
        const approachX = sideX * (m.map.halfW - 30);
        const progress = sideX * self.pos.x;
        if (progress < sideX * approachX - 1) {
          // Ainda no caminho: entra na rota e anda por ela.
          if (Math.abs(self.pos.z - lane) > 2.5) return go({ x: self.pos.x + sideX * 3, z: lane });
          return go({ x: approachX, z: lane });
        }
        return go(enemyFlag.pos);
      } else if (enemyFlag.state === 'carried' && enemyFlag.carrier !== self.id && brain.role !== 'defensor') {
        // Escolta o aliado que está com o bandeirão.
        const mate = s.fighters.find((f) => f.id === enemyFlag.carrier);
        const threat = mate && standingEnemies.find((f) => dist(f.pos, mate.pos) < 6);
        if (threat) {
          brain.targetId = threat.id;
          target = threat;
        } else if (mate && dist(mate.pos, self.pos) > 4) return go(mate.pos);
      } else if (brain.role === 'defensor') {
        // Guarda o próprio bandeirão: briga com quem chegar perto, senão fica de olho.
        const intruder = standingEnemies.find((f) => dist(f.pos, ownFlag.home) < 14);
        if (intruder) {
          brain.targetId = intruder.id;
          target = intruder;
        } else {
          // Posição de guarda na entrada do galpão (não em cima do bandeirão, para não bloquear a passagem).
          const door = m.map.sedes[myTeam]!.doors[0]?.inside ?? ownFlag.home;
          const post = { x: door.x, z: door.z + (brain.aggression > 0.6 ? 2 : -2) + Math.sin(roamAngle(s.tick, brain)) * 2 };
          if (dist(self.pos, post) > 1.5) return go(post, false);
          return { ...idle, aim: yawTo(self.pos, { x: 0, z: 0 }) };
        }
      }
    }
  }

  // Arma melhor no chão, perto e sem rival em cima: desvia para pegar (na invasão, não).
  if (m.armas.length && s.collision?.sedeAberta === undefined && nearestEnemyD > 4 && !temArmaDoMapa(self)) {
    const arma = m.armas.find((a) => s.tick >= a.volta && dist(a.pos, self.pos) < 12);
    if (arma) return { ...moveTo(arma.pos), aim: yawTo(self.pos, arma.pos), buttons: Buttons.RUN };
  }

  // ------------------------------------------------------------ pontos de controle (briga)
  // Caçadores seguem caçando; o resto disputa as dominações: só para para brigar com quem encostar
  // ou com inimigo dentro do lugar (que impede a captura). No morro, com um ponto só, todos vão para ele.
  if (m.mode !== 'bandeirao' && m.points.length && (m.morro || brain.role !== 'cacador') && brain.mode !== 'recuar') {
    const goal = pointGoal(m, self.team, mySede, brain.pointPref);
    if (goal) {
      const justHit = s.tick - self.lastCombatTick < 45;
      const adjacent = standingEnemies.find((f) => dist(f.pos, self.pos) < (justHit ? 3.5 : 2));
      const intruder = standingEnemies.filter((f) => inDominacao(f.pos, goal)).sort((a, b) => dist(a.pos, self.pos) - dist(b.pos, self.pos))[0];
      // Segurando o lugar, parte para cima de quem chega perto (até 2 por rival; o resto continua na ronda).
      const raider = standingEnemies
        .filter((f) => dist(f.pos, self.pos) < 16 && rectsDist(goal.area, f.pos) < 10 && slotsTaken(s.fighters, self, f) < BOT_ATTACKERS)
        .sort((a, b) => dist(a.pos, self.pos) - dist(b.pos, self.pos))[0];
      const foe = adjacent ?? (rectsDist(goal.area, self.pos) < 6 ? (intruder ?? raider) : undefined);
      if (foe) {
        brain.targetId = foe.id;
        target = foe;
      } else {
        // Vai direto para uma vaga no lugar; lá dentro faz ronda, trocando de canto a cada 2 a 4 s.
        const r = goal.area[brain.pointPref % goal.area.length]!;
        const a = inDominacao(self.pos, goal) ? roamAngle(s.tick, brain) : brain.aggression * 20;
        const spot = { x: r.x + Math.cos(a) * r.hw * 0.7, z: r.z + Math.sin(a) * r.hd * 0.7 };
        if (!inDominacao(self.pos, goal)) {
          const wp = waypoint(m, self.pos, spot);
          const far = dist(self.pos, spot) > 8;
          return { ...moveTo(wp), aim: yawTo(self.pos, wp), buttons: far && self.stamina > c.maxStamina * 0.15 ? Buttons.RUN : 0 };
        }
        const aim = yawTo(self.pos, nearestEnemyPos(standingEnemies, self.pos) ?? goal.pos);
        return dist(self.pos, spot) > 0.8 ? { ...moveTo(spot), aim, buttons: 0 } : { ...idle, aim };
      }
    }
  }

  if (brain.mode === 'recuar') {
    if (dist(self.pos, mySede) < 2) return { ...idle, aim: self.facing };
    return { ...moveTo(mySede), aim: yawTo(self.pos, mySede), buttons: 0 };
  }
  if (!target) {
    // Sem alvo à vista: avança pelo estacionamento até um ponto de encontro (varia por bot).
    const a = roamAngle(s.tick, brain);
    const rally = { x: -(Math.sign(mySede.x) || -1) * (brain.aggression - 0.5) * 16 + Math.cos(a) * 4, z: ((brain.aggression * 37) % 1 > 0.5 ? 2 : -2) + Math.sin(a) * 4 };
    if (dist(self.pos, rally) < 1.5) return { ...idle, aim: self.facing };
    return { ...moveTo(rally), aim: yawTo(self.pos, rally), buttons: 0 };
  }

  // Fila de ataque: no máximo BOT_ATTACKERS aliados em cima do mesmo alvo. Sobrou: troca de alvo ou espera em volta.
  if (slotsTaken(s.fighters, self, target) >= BOT_ATTACKERS) {
    const free = standingEnemies
      .filter((f) => f.id !== target!.id && dist(f.pos, self.pos) < 14 && slotsTaken(s.fighters, self, f) < BOT_ATTACKERS)
      .sort((a, b) => dist(a.pos, self.pos) - dist(b.pos, self.pos))[0];
    if (free) {
      target = free;
      brain.targetId = free.id;
    } else {
      // Cerca a uns 4 m, de lado, pronto para entrar quando abrir vaga.
      const away = { x: self.pos.x - target.pos.x, z: self.pos.z - target.pos.z };
      const len = Math.hypot(away.x, away.z) || 1;
      const side = brain.aggression > 0.5 ? 1 : -1;
      const ring = { x: target.pos.x + (away.x / len) * 4 - (away.z / len) * side, z: target.pos.z + (away.z / len) * 4 + (away.x / len) * side };
      return { ...moveTo(ring), aim: yawTo(self.pos, target.pos), buttons: 0 };
    }
  }

  const d = dist(self.pos, target.pos);
  const aim = yawTo(self.pos, target.pos);
  const weapon = DEFAULT_COMBAT_DATA.weapons[self.weapon];
  const first = weapon?.moves.light[0];
  const reach = first?.hitbox.shape === 'arc' ? first.hitbox.range : first?.hitbox.shape === 'capsule' && !(weapon?.municao && !self.durability && !reserveOf(self, weapon)) ? Math.min(first.hitbox.to, BOT_SHOT_RANGE) : 1.1;

  // Reação a um golpe vindo: bloquear (ou esquivar) depois de um atraso.
  const incoming = target.state === 'attack' && target.move && attackPhase(target.move.def, target.stateTick) === 'startup' && d < reach + 1.8;
  const attackKey = incoming && target.move ? `${target.id}:${target.move.def.id}:${s.tick - target.stateTick}` : '';
  if (incoming && target.move && attackKey !== brain.seenAttack) {
    brain.seenAttack = attackKey;
    const skill = Math.min(0.95, brain.defense + (self.hp < 50 ? 0.15 : 0));
    if (brain.reaction === null && rand() < skill) {
      brain.reaction = rand() < 0.7 ? 'block' : 'dodge';
      // Reage alguns ticks antes do impacto: perto do impacto o bloqueio vira parry.
      const toActive = target.move.def.startup + 1 - target.stateTick;
      const lead = brain.reaction === 'block' ? 1 + Math.floor(rand() * 7) : 2 + Math.floor(rand() * 3);
      brain.reactAt = s.tick + Math.max(0, toActive - lead);
    }
  }
  // Fúria cheia: solta quando está cercado ou com pouca vida e o alvo colado.
  if (self.fury >= c.fury.max && (self.state === 'idle' || self.state === 'hitstun' || self.state === 'staggered' || self.state === 'block')) {
    let near = 0;
    for (const f of s.fighters) if (f.team !== self.team && isAlive(f) && dist(f.pos, self.pos) < 2.5) near++;
    if (near >= 2 || (self.hp < c.maxHp * 0.35 && d < 2.5)) return { moveX: 0, moveZ: 0, aim, buttons: Buttons.FURY };
  }
  // Preso num combo: rola para fora (quem defende melhor reage mais vezes).
  if (self.state === 'hitstun' && self.comboHits >= c.escape.afterHits && s.tick >= self.dodgeReadyTick && self.stamina >= c.escape.staminaCost && rand() < brain.defense * 0.15) {
    return { ...moveTo(target.pos, true), aim, buttons: Buttons.DODGE };
  }
  let buttons = 0;
  if (brain.reaction && s.tick >= brain.reactAt) {
    if (brain.reaction === 'block') {
      buttons |= Buttons.BLOCK;
      if (!incoming && target.state !== 'attack') brain.reaction = null;
    } else {
      // Esquiva é um toque: segura um tick só.
      buttons |= Buttons.DODGE;
      brain.reaction = null;
    }
  }
  if (buttons) {
    brain.heldBlock = (buttons & Buttons.BLOCK) !== 0;
    // Esquiva: passo para o lado (perpendicular ao alvo).
    const side = rand() < 0.5 ? 1 : -1;
    const toT = { x: target.pos.x - self.pos.x, z: target.pos.z - self.pos.z };
    const len = Math.hypot(toT.x, toT.z) || 1;
    const sideways = { moveX: (-toT.z / len) * side, moveZ: (toT.x / len) * side };
    return { ...(buttons & Buttons.DODGE ? sideways : { moveX: 0, moveZ: 0 }), aim, buttons };
  }
  brain.heldBlock = false;

  if (d > reach + 0.25) {
    brain.mode = 'perseguir';
    // Corre quando o alvo está longe e sobra estamina para brigar.
    return { ...moveTo(target.pos), aim, buttons: d > 7 && self.stamina > c.maxStamina * 0.4 ? Buttons.RUN : 0 };
  }
  brain.mode = 'atacar';
  // Ataca com cadência: alterna apertar/soltar para gerar bordas. Às vezes pesado ou chute.
  if (self.state === 'idle' || self.state === 'attack') {
    const r = rand();
    const allies = s.fighters.filter((f) => f.team === self.team && isAlive(f) && dist(f.pos, self.pos) < 8).length;
    if (self.raca >= c.raca.shoutCost && allies >= 3 && r < 0.05) buttons = Buttons.SHOUT;
    else if (self.raca >= c.raca.specialCost && r < 0.04) buttons = Buttons.SPECIAL;
    else if (r < 0.12 * brain.aggression) buttons = Buttons.LIGHT;
    else if (r < 0.14 * brain.aggression) buttons = Buttons.KICK;
    else if (r < 0.155 * brain.aggression) buttons = Buttons.HEAVY;
    else if (target.state === 'block' && r < 0.2) buttons = Buttons.SHOVE;
  }
  if (self.stamina < c.maxStamina * 0.1) {
    // Sem fôlego: dá uns passos para trás para recuperar.
    return { ...moveTo(target.pos, true), aim, buttons: 0 };
  }
  // Entre um golpe e outro, gira em volta do alvo em vez de ficar plantado na frente dele.
  if (!buttons && self.state === 'idle') {
    const side = Math.sin(roamAngle(s.tick, brain)) > 0 ? 1 : -1;
    return { moveX: Math.cos(aim) * side, moveZ: -Math.sin(aim) * side, aim, buttons };
  }
  return { moveX: 0, moveZ: 0, aim, buttons };
}

/** Direção da ronda do bot: muda a cada 2 a 4 s, numa hora diferente para cada um. */
function roamAngle(tick: number, brain: BotBrain): number {
  const period = 120 + Math.floor(brain.aggression * 120);
  return Math.floor(tick / period + brain.defense * 10) * 2.4 + brain.aggression * 20;
}

/** Navegação simples pelos portões: entrar ou sair de um galpão passa pelo portão mais conveniente. */
/**
 * Ponto a disputar: o preferido se não for nosso; senão o não-nosso mais perto da preferência; tudo nosso = defende o preferido.
 * A ordem é a partir da própria sede (preferência 0 = o ponto do nosso lado), igual nos dois times.
 */
/** Quantos bots/aliados podem bater no mesmo alvo ao mesmo tempo. */
export const BOT_ATTACKERS = 2;
const ENGAGE_RANGE = 3;

/** Aliados (fora `self`) já engajados em `target`: de pé, a até ENGAGE_RANGE dele e mais perto que `self`. */
export function slotsTaken(fighters: readonly Fighter[], self: Fighter, target: Fighter): number {
  const mine = dist(self.pos, target.pos);
  let n = 0;
  for (const f of fighters) {
    if (f === self || f.team !== self.team || !isAlive(f)) continue;
    const d = dist(f.pos, target.pos);
    if (d <= ENGAGE_RANGE && d < mine) n++;
  }
  return n;
}

function pointGoal(m: MatchState, team: TeamSide, home: Vec2, pref: number): { pos: Vec2; area: Rect[] } | undefined {
  // Da dominação mais perto da própria sede para a mais longe; cada bot prefere uma, e vai para outra
  // se a dele já é do time. Morro: só o ponto ativo existe.
  const all = m.map.controlPoints
    .map((d, i) => ({ d, st: m.points[i], i }))
    .filter((x): x is { d: ControlPointDef; st: ControlPointState; i: number } => !!x.st && (!m.morro || x.i === m.morro.active));
  const pts = all.sort((a, b) => dist(a.d.label, home) - dist(b.d.label, home));
  const notOurs = (x: (typeof pts)[number]) => x.st.owner !== team || x.st.contested || x.st.progress < 1;
  // O time só domina um local por vez: quem está livre vai ajudar no que já começou.
  const busy = m.capturing[team];
  const current = busy === null ? undefined : pts.find((x) => x.d.id === busy);
  if (current) return { pos: current.d.label, area: current.d.area };
  const preferred = pts[pref % Math.max(1, pts.length)];
  const pick = preferred && notOurs(preferred) ? preferred : (pts.filter(notOurs).sort((a, b) => Math.abs(pts.indexOf(a) - pref) - Math.abs(pts.indexOf(b) - pref))[0] ?? preferred);
  return pick && { pos: pick.d.label, area: pick.d.area };
}

/** Distância do ponto até a área (0 dentro). */
function rectsDist(area: readonly Rect[], p: Vec2): number {
  return Math.min(...area.map((r) => Math.hypot(Math.max(0, Math.abs(p.x - r.x) - r.hw), Math.max(0, Math.abs(p.z - r.z) - r.hd))));
}

function nearestEnemyPos(enemies: { pos: Vec2 }[], from: Vec2): Vec2 | undefined {
  return [...enemies].sort((a, b) => dist(a.pos, from) - dist(b.pos, from))[0]?.pos;
}

/** Cidade: segue as ruas (grafo de navegação), recalculando a cada ~20 ticks ou quando o destino muda. */
function route(m: MatchState, brain: BotBrain, from: Vec2, to: Vec2): Vec2 {
  if (!m.map.nav) return to;
  const n = brain.nav;
  const tick = m.sim.tick;
  if (n && tick - n.tick < 20 && dist(n.to, to) < 3 && dist(from, n.wp) > 1.2) return n.to === n.wp ? to : n.wp;
  const wp = navWaypoint(m.map, from, to);
  brain.nav = { to, wp, tick };
  return wp;
}

function waypoint(m: MatchState, from: Vec2, to: Vec2): Vec2 {
  for (const sd of m.map.sedes) {
    const fIn = inRect(from, sd.area);
    const tIn = inRect(to, sd.area);
    if (fIn === tIn) continue;
    let best = sd.doors[0];
    let bestCost = Infinity;
    for (const d of sd.doors) {
      const a = fIn ? d.inside : d.outside;
      const b = fIn ? d.outside : d.inside;
      const cost = dist(from, a) + dist(a, b) + dist(b, to);
      if (cost < bestCost) {
        bestCost = cost;
        best = d;
      }
    }
    if (!best) return to;
    const first = fIn ? best.inside : best.outside;
    const second = fIn ? best.outside : best.inside;
    // Já passou do primeiro ponto (está mais perto do segundo do que ele): segue para o segundo. Evita oscilar no portão.
    return dist(from, second) <= dist(first, second) + 0.3 || dist(from, first) < 0.8 ? second : first;
  }
  return to;
}
