import { pickBotName } from './botNames';
import {
  addPlayer,
  type BotBrain,
  botInput,
  createBrain,
  computeResult,
  createMatch,
  InputQueue,
  leader,
  MATCH,
  MORRO,
  type DevCmd,
  matchBuy,
  matchDev,
  cleanChat,
  matchEmote,
  matchGarage,
  matchEquip,
  type MatchResult,
  type MatchState,
  mapSizeFor,
  scoreToWinFor,
  perTeam,
  type PlayerInput,
  removePlayer,
  type RosterEntry,
  type ServerMessage,
  stepMatch,
  type StepHooks,
  type TeamSide,
  ticksLeft,
  type VehicleKind,
  toMatchInfo,
  toSnapshot,
  type CharacterVisual,
  type Vec2,
} from '@torcidas/shared';

const SNAPSHOT_EVERY = 2; // 60 Hz de simulação, 30 Hz de snapshot
/** Interesse: cada cliente recebe aliados, o alvo travado e quem está a até 80 m (sai só a 95 m). */
const SEE_ENTER = 80;
const SEE_LEAVE = 95;
/** Partida grande (sala com mais de 30 lutadores): 20 Hz, o snapshot de 50 passa de 24 KB. */
const SNAPSHOT_EVERY_BIG = 3;
const BIG_MATCH = 30;

export interface MatchClient {
  userId: string;
  nick: string;
  team: TeamSide;
  visual?: CharacterVisual;
  level?: number;
  send(msg: ServerMessage): void;
  /** Fecha a conexão (expulso da sala). */
  close(code: number, reason: string): void;
}

/** Fim de sessão na cidade sem fim: números da diferença entre a entrada e a saída. */
export interface SessionReport {
  /** Único por sessão (a API não conta duas vezes o mesmo). */
  sessionId: string;
  userId: string;
  team: TeamSide;
  kos: number;
  deaths: number;
  assists: number;
  captures: number;
  won: boolean;
  mvp: boolean;
  ticks: number;
}

/** Sessão curta (entrou e saiu) não vale partida; vitória e MVP pedem 3 min de jogo. */
export const SESSION_MIN_TICKS = 60 * 60;
export const SESSION_WIN_TICKS = 3 * 60 * 60;

export interface MatchOptions {
  /** null = sem fim (padrão da fila rápida). */
  durationTicks?: number | null;
  /** Cidade sem fim: cada humano que sai de vez gera um relatório. */
  onSession?: (m: GameMatch, report: SessionReport) => void;
  /** Bots iniciais por time presente (na ordem de `state.teams`). Padrão: completa cada time da fila (10). */
  bots?: number[];
  /** Máximo de lutadores por time (humanos + bots). Também escolhe o tamanho do mapa. */
  maxPerTeam?: number;
  /** Fila rápida: quem sai vira bot e quem entra tira um bot. Sala: o líder decide os bots. */
  autoBots?: boolean;
  /** Partida de sala: a fila rápida nunca põe ninguém nela. */
  roomId?: string;
  /** Fila do morro: as duas torcidas rivais, no mapa pequeno. */
  morro?: [TeamSide, TeamSide];
}

/**
 * Compensação de lag do tiro: até 15 ticks (250 ms) para trás. Mais que isso, quem tem ping alto
 * mira um pouco à frente. O cliente diz o que via (`view`); mentir só rende até esse teto.
 */
const MAX_REWIND = 15;

/** Quem cai da conexão fica com a vaga (um bot joga no lugar) por 60 s; voltou, retoma o mesmo lutador. */
export const RECONNECT_TICKS = 60 * 60;

/** Uma partida. Na fila rápida, 10×10 com bots nas vagas sem humano; numa sala, o líder define os bots. */
export class GameMatch {
  readonly state: MatchState;
  private readonly clients = new Map<string, MatchClient>();
  private readonly chatTimes = new Map<string, number[]>();
  /** Quem cada cliente está vendo (para a histerese do interesse). */
  private readonly visible = new Map<string, Set<string>>();
  private readonly inputs = new Map<string, InputQueue>();
  private readonly brains = new Map<string, BotBrain>();
  /** Humanos que caíram: tick até quando a vaga fica reservada. */
  private readonly away = new Map<string, number>();
  /** Posições dos lutadores nos últimos MAX_REWIND ticks (por tick). */
  private readonly history = new Map<number, Map<string, Vec2>>();
  /** Atraso de cada cliente em ticks: o tick atual menos o tick que ele estava vendo. */
  private readonly lag = new Map<string, number>();
  private readonly hooks: StepHooks = {
    shotView: (id) => {
      const l = this.lag.get(id);
      return l ? this.history.get(this.state.sim.tick - l) : undefined;
    },
  };
  private botSeq = 0;
  /** Vaga de bot por time: o bot N tem a mesma "personalidade" nos dois times (partida justa). */
  private readonly botSlot = perTeam();
  endedAt: number | null = null;
  private readonly maxPerTeam: number;
  private readonly autoBots: boolean;
  readonly roomId: string | null;
  /** Expulsos: o ticket de partida ainda vale por 2 min, então a partida também recusa. */
  private readonly kicked = new Set<string>();
  /** Sessões da cidade sem fim: contadores na entrada (o relatório vale a diferença). */
  private readonly sessions = new Map<string, { joinTick: number; kos: number; deaths: number; assists: number; captures: number }>();
  private readonly onSession: MatchOptions['onSession'];
  /** Desde quando a cidade está sem humanos (ms), para apagar. */
  emptySince: number | null = null;

  constructor(
    readonly id: string,
    readonly seed: number,
    private readonly onEnd: (m: GameMatch, result: MatchResult) => void,
    opts: MatchOptions = {},
  ) {
    this.maxPerTeam = opts.maxPerTeam ?? (opts.morro ? MORRO.perTeam : MATCH.teamSize);
    // Fila: a cidade. Sala: o mapa do tamanho da sala.
    this.onSession = opts.onSession;
    // Sala: briga com tempo e meta de placar (objetivo curto). Fila: cidade sem fim, sem meta.
    // Morro: mapa pequeno, 8 min, placar por KO + tempo no ponto.
    this.state = opts.morro
      ? createMatch(id, seed, opts.durationTicks ?? MORRO.durationTicks, 'morro', 'morro', null, opts.morro)
      : createMatch(
      id,
      seed,
      opts.durationTicks === undefined ? (opts.roomId ? MATCH.durationTicks : null) : opts.durationTicks,
      'briga',
      opts.roomId ? mapSizeFor(this.maxPerTeam) : 'cidade',
      opts.roomId ? scoreToWinFor(this.maxPerTeam) : null,
    );
    this.autoBots = opts.autoBots ?? true;
    this.roomId = opts.roomId ?? null;
    this.state.teams.forEach((team, k) => {
      const n = opts.bots?.[k] ?? MATCH.teamSize;
      for (let i = 0; i < Math.min(n, this.maxPerTeam); i++) this.addBot(team);
    });
  }

  get playing(): boolean {
    return this.state.phase === 'playing';
  }

  get clientCount(): number {
    return this.clients.size;
  }

  get endless(): boolean {
    return this.state.endsAtTick === null;
  }

  /** Humanos no roster (conectados ou com a vaga reservada). */
  get humanCount(): number {
    return Object.values(this.state.roster).filter((r) => !r.bot).length;
  }

  humans(team: TeamSide): number {
    return Object.values(this.state.roster).filter((r) => r.team === team && !r.bot).length;
  }

  ticksLeft(): number | null {
    return ticksLeft(this.state);
  }

  bots(team: TeamSide): number {
    return Object.values(this.state.roster).filter((r) => r.team === team && r.bot).length;
  }

  private addBot(team: TeamSide): void {
    const id = `bot-${team}-${this.botSeq++}`;
    const taken = new Set(Object.values(this.state.roster).map((r) => r.nick));
    addPlayer(this.state, { id, nick: pickBotName(taken), team, bot: true });
    const slot = this.botSlot[team]++ % this.maxPerTeam;
    this.brains.set(id, createBrain(id, this.seed * 1000 + slot));
  }

  private removeOneBot(team: TeamSide): void {
    const bot = Object.values(this.state.roster).find((r) => r.team === team && r.bot);
    if (!bot) return;
    removePlayer(this.state, bot.id);
    this.brains.delete(bot.id);
  }

  /** Ajusta os bots de um time ao vivo (líder da sala). Respeita o máximo por time. */
  setBots(team: TeamSide, count: number): void {
    const target = Math.max(0, Math.min(count, this.maxPerTeam - this.humans(team)));
    while (this.bots(team) > target) this.removeOneBot(team);
    while (this.bots(team) < target) this.addBot(team);
    this.broadcastRoster();
  }

  /** Expulso da sala: sai da partida sem bot no lugar e a conexão fecha. */
  kick(userId: string): void {
    this.kicked.add(userId);
    this.away.delete(userId);
    this.brains.delete(userId);
    const c = this.clients.get(userId);
    this.clients.delete(userId);
    this.visible.delete(userId);
    this.inputs.delete(userId);
    if (this.state.roster[userId]) removePlayer(this.state, userId);
    c?.close(4009, 'expulso');
    this.broadcastRoster();
  }

  /** Vaga reservada para quem caiu e ainda pode voltar. */
  isAway(userId: string): boolean {
    return this.away.has(userId);
  }

  join(c: MatchClient): boolean {
    if (this.kicked.has(c.userId)) return false;
    if (this.away.delete(c.userId)) this.brains.delete(c.userId); // voltou: devolve o controle
    if (!this.state.roster[c.userId]) {
      if (!this.state.teams.includes(c.team)) return false; // torcida sem sede neste mapa
      if (this.humans(c.team) >= this.maxPerTeam) return false;
      // Fila rápida: o humano sempre tira um bot. Sala: só se o time estiver cheio.
      if (this.autoBots || this.humans(c.team) + this.bots(c.team) >= this.maxPerTeam) this.removeOneBot(c.team);
      addPlayer(this.state, { id: c.userId, nick: c.nick, team: c.team, bot: false, ...(c.level ? { level: c.level } : {}), ...(c.visual ? { visual: c.visual } : {}) });
    } else {
      // Voltou para a mesma partida: vale o nick e o visual do ticket novo (pode ter salvo o personagem fora).
      const { visual: _old, ...entry } = this.state.roster[c.userId]!;
      this.state.roster[c.userId] = { ...entry, nick: c.nick, ...(c.visual ? { visual: c.visual } : {}) };
    }
    if (this.endless && !this.sessions.has(c.userId)) {
      const f = this.state.sim.fighters.find((x) => x.id === c.userId);
      if (f) this.sessions.set(c.userId, { joinTick: this.state.sim.tick, kos: f.kos, deaths: f.deaths, assists: f.assists, captures: this.state.playerCaptures[c.userId] ?? 0 });
    }
    // Mesma conta conectando de novo (outra aba, ou voltou antes do servidor notar a queda): a nova vale.
    const prev = this.clients.get(c.userId);
    if (prev && prev !== c) prev.close(4010, 'conectado em outro lugar');
    this.clients.set(c.userId, c);
    c.send({ t: 'welcome', you: c.userId, matchId: this.id, team: c.team, tick: this.state.sim.tick, seed: this.seed, mapSize: this.state.map.size, mode: this.state.mode, ...(this.state.map.size === 'cidade' ? {} : { teams: [this.state.teams[0]!, this.state.teams[1]!] }) });
    this.broadcastRoster();
    if (this.state.result) c.send({ t: 'matchEnd', result: this.state.result });
    return true;
  }

  /** `client`: a conexão que fechou. Se o jogador já está numa conexão mais nova, não faz nada. */
  leave(userId: string, client?: MatchClient): void {
    if (client && this.clients.get(userId) !== client) return;
    this.clients.delete(userId);
    this.visible.delete(userId);
    this.inputs.delete(userId);
    const r = this.state.roster[userId];
    if (r && !r.bot && this.playing) {
      // Segura a vaga: um bot controla o lutador até ele voltar ou o prazo acabar.
      this.away.set(userId, this.state.sim.tick + RECONNECT_TICKS);
      this.brains.set(userId, createBrain(userId, this.seed ^ this.botSeq++));
    }
  }

  /** Diferença da sessão até agora (null se não há sessão). */
  private sessionStats(userId: string) {
    const s = this.sessions.get(userId);
    const f = this.state.sim.fighters.find((x) => x.id === userId);
    if (!s || !f) return null;
    return {
      kos: f.kos - s.kos,
      deaths: f.deaths - s.deaths,
      assists: f.assists - s.assists,
      captures: (this.state.playerCaptures[userId] ?? 0) - s.captures,
      ticks: this.state.sim.tick - s.joinTick,
      joinTick: s.joinTick,
    };
  }

  /** Fecha a sessão de quem sai de vez: relata e devolve o resultado para a tela dele. */
  private endSession(userId: string): MatchResult | null {
    const st = this.sessionStats(userId);
    const r = this.state.roster[userId];
    this.sessions.delete(userId);
    if (!st || !r) return null;
    const lead = leader(this.state.score);
    const long = st.ticks >= SESSION_WIN_TICKS;
    const rank = (x: { kos: number; assists: number; captures: number }) => x.captures * 3 + x.kos * 2 + x.assists;
    // MVP: a melhor sessão entre os humanos que estão na cidade agora.
    const others = [...this.sessions.keys()].flatMap((id) => this.sessionStats(id) ?? []);
    const mvp = long && rank(st) > 0 && others.every((o) => rank(o) <= rank(st));
    const won = long && lead === r.team;
    if (st.ticks >= SESSION_MIN_TICKS) {
      this.onSession?.(this, { sessionId: `${this.id}:${userId}:${st.joinTick}`, userId, team: r.team, kos: st.kos, deaths: st.deaths, assists: st.assists, captures: st.captures, won, mvp, ticks: st.ticks });
    }
    const all = computeResult(this.state);
    return {
      ...all,
      winner: lead,
      mvp: mvp ? userId : null,
      players: [{ id: userId, nick: r.nick, team: r.team, bot: false, kos: st.kos, deaths: st.deaths, assists: st.assists, captures: st.captures }],
      session: true,
      counted: st.ticks >= SESSION_MIN_TICKS,
      won,
    };
  }

  /**
   * "Sair" na fila: libera a vaga para um bot na hora (na cidade sem fim, também manda o resultado da sessão).
   * Na sala a vaga continua reservada: o lobby tem "Voltar para a partida".
   */
  quit(userId: string): void {
    if (this.roomId !== null || !this.playing) return;
    const c = this.clients.get(userId);
    const result = this.endSession(userId);
    if (result) c?.send({ t: 'matchEnd', result });
    this.clients.delete(userId);
    this.visible.delete(userId);
    this.inputs.delete(userId);
    this.away.delete(userId);
    this.brains.delete(userId);
    const r = this.state.roster[userId];
    if (!r || r.bot) return;
    removePlayer(this.state, userId);
    if (this.autoBots) this.addBot(r.team);
    this.broadcastRoster();
  }

  /** Prazo de volta acabou: sai de vez (na fila rápida, entra um bot no lugar). */
  private expireAway(): void {
    for (const [userId, until] of this.away) {
      if (this.state.sim.tick < until) continue;
      this.away.delete(userId);
      this.brains.delete(userId);
      const r = this.state.roster[userId];
      if (!r) continue;
      if (this.endless) this.endSession(userId);
      removePlayer(this.state, userId);
      if (this.autoBots) this.addBot(r.team);
      this.broadcastRoster();
    }
  }

  setInput(userId: string, seq: number, input: PlayerInput, view?: unknown): void {
    if (typeof view === 'number' && Number.isFinite(view)) this.lag.set(userId, Math.max(0, Math.min(MAX_REWIND, Math.round(this.state.sim.tick - view))));
    let q = this.inputs.get(userId);
    if (!q) this.inputs.set(userId, (q = new InputQueue()));
    q.push(seq, input);
  }

  equip(userId: string, item: string): void {
    const r = matchEquip(this.state, userId, item);
    if (r) this.clients.get(userId)?.send({ t: 'buyResult', ok: r.ok, item, ...(r.ok ? {} : { reason: r.reason }) });
  }

  /** Chat: até 3 mensagens a cada 5 s por jogador; para a torcida, só quem é do time recebe. */
  chat(userId: string, raw: string, toTeam: boolean): void {
    const r = this.state.roster[userId];
    const text = cleanChat(raw);
    if (!r || r.bot || !text || this.kicked.has(userId)) return;
    const now = Date.now();
    const recent = (this.chatTimes.get(userId) ?? []).filter((t) => now - t < 5000);
    if (recent.length >= 3) return;
    recent.push(now);
    this.chatTimes.set(userId, recent);
    const msg: ServerMessage = { t: 'chat', from: userId, nick: r.nick, team: r.team, text, toTeam };
    for (const [id, c] of this.clients) if (!toTeam || this.state.roster[id]?.team === r.team) c.send(msg);
  }

  emote(userId: string, emote: string): void {
    matchEmote(this.state, userId, emote);
  }

  garage(userId: string, kind: 'moto' | 'carro'): void {
    const r = matchGarage(this.state, userId, kind);
    this.clients.get(userId)?.send({ t: 'buyResult', ok: r.ok, item: kind, ...(r.ok ? {} : { reason: r.reason }) });
  }

  /** Modo dev (o index só chama fora de produção). */
  dev(userId: string, cmd: DevCmd, kind?: VehicleKind): void {
    matchDev(this.state, userId, cmd, kind);
  }

  buy(userId: string, item: string): void {
    const r = matchBuy(this.state, userId, item);
    this.clients.get(userId)?.send({ t: 'buyResult', ok: r.ok, item, ...(r.ok ? {} : { reason: r.reason }) });
  }

  /** Lutadores que interessam a este cliente: aliados, o alvo travado e quem está perto (com histerese). */
  private interest(userId: string, self: { team: number; pos: { x: number; z: number }; lockTarget: string | null }, all: ReturnType<typeof toSnapshot>[]): ReturnType<typeof toSnapshot>[] {
    let seen = this.visible.get(userId);
    if (!seen) this.visible.set(userId, (seen = new Set()));
    const out: ReturnType<typeof toSnapshot>[] = [];
    for (const f of all) {
      const d = Math.hypot(f.pos.x - self.pos.x, f.pos.z - self.pos.z);
      const keep = f.team === self.team || f.id === self.lockTarget || d <= SEE_ENTER || (seen.has(f.id) && d <= SEE_LEAVE);
      if (keep) {
        seen.add(f.id);
        out.push(f);
      } else seen.delete(f.id);
    }
    return out;
  }

  private recordHistory(): void {
    const sim = this.state.sim;
    this.history.set(sim.tick, new Map(sim.fighters.map((f) => [f.id, { x: f.pos.x, z: f.pos.z }])));
    this.history.delete(sim.tick - MAX_REWIND - 1);
  }

  /** Um tick de simulação. Devolve a duração em ms (para /metrics). */
  tick(): number {
    if (!this.playing) return 0;
    const t0 = performance.now();
    const inputs: Record<string, PlayerInput> = {};
    // Um input por tick, na ordem em que o cliente mandou (a predição do cliente conta com isso).
    // Se faltar, repete o último: seguro, porque ações só disparam na borda do botão.
    for (const [id, q] of this.inputs) inputs[id] = q.next();
    for (const [id, brain] of this.brains) inputs[id] = botInput(this.state, brain);
    const events = stepMatch(this.state, inputs, this.hooks);
    this.recordHistory();
    if (this.away.size) this.expireAway();
    if (events.length) this.broadcast({ t: 'events', events });
    const sim = this.state.sim;
    const every = sim.fighters.length > BIG_MATCH ? SNAPSHOT_EVERY_BIG : SNAPSHOT_EVERY;
    if (sim.tick % every === 0 || !this.playing) {
      const all = sim.fighters.map((f) => toSnapshot(sim, f));
      const match = toMatchInfo(this.state, ticksLeft(this.state));
      for (const c of this.clients.values()) {
        const self = sim.fighters.find((f) => f.id === c.userId);
        const fighters = self ? this.interest(c.userId, self, all) : all;
        c.send({ t: 'snapshot', tick: sim.tick, ackSeq: this.inputs.get(c.userId)?.ack ?? 0, match, fighters, throws: sim.throwables ?? [], clouds: sim.clouds ?? [], ...(self ? { self } : {}) });
      }
    }
    if (!this.playing && this.state.result) {
      this.endedAt = performance.now();
      this.broadcast({ t: 'matchEnd', result: this.state.result });
      this.onEnd(this, this.state.result);
    }
    return performance.now() - t0;
  }

  private broadcastRoster(): void {
    const players: RosterEntry[] = Object.values(this.state.roster);
    this.broadcast({ t: 'roster', players });
  }

  private broadcast(msg: ServerMessage): void {
    for (const c of this.clients.values()) c.send(msg);
  }
}
