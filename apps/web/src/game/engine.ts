import {
  angleDiff,
  Buttons,
  carDistance,
  DEFAULT_COMBAT_DATA,
  DEFAULT_CONSTANTS,
  inDominacao,
  findTraverse,
  dirFromYaw,
  type Fighter,
  type FighterSnapshot,
  generateMap,
  inRect,
  type GameMap,
  type MatchEvent,
  type MatchResult,
  type MatchSnapshotInfo,
  Predictor,
  sedeFacing,
  segmentBoxHit,
  simSedes,
  type RosterEntry,
  type TeamSide,
  TICK_MS,
  toSnapshot,
  TORCIDAS,
  type Vec2,
  vehicleSpec,
  yawTo,
} from '@torcidas/shared';
import * as THREE from 'three';
import { CharacterView } from './character';
import { fighterAsset } from './fighterModel';
import { loadVrmModel, vrmAsset } from './vrmFighter';
import { CombatFx, type ComicStyle } from './fx';
import { shotLength, ThrowFx } from './throwFx';
import { ScreenMarkers } from './markers';
import { CONTEST_COLOR, ControlPoints, POINT_COLORS } from './points';
import { GameConnection, type Welcome } from './net';
import { QUALITY_LEVELS, type QualityState, stepQuality } from './quality';
import { buildScene } from './scene';
import { CarViews } from './carViews';
import { setMusicIntensity, startMusic, stopMusic, toggleMusic, isMusicOn } from './music';
import { type HitMaterial, isMuted, playSound, type SoundName, setMuted } from './sfx';

/** Golpes que são tiro (pelo id do golpe: o tiro em curso continua mesmo se a última bala tirou a arma da mão). */
const SHOT_MOVES = new Map(Object.values(DEFAULT_COMBAT_DATA.weapons).flatMap((w) => w.moves.light.filter((m) => m.shot).map((m) => [m.id, m] as const)));

export interface HudState {
  connected: boolean;
  you: string | null;
  team: TeamSide | null;
  me: FighterSnapshot | null;
  match: MatchSnapshotInfo | null;
  fighters: FighterSnapshot[];
  roster: Record<string, RosterEntry>;
  inOwnSede: boolean;
  inEnemySede: boolean;
  respawnIn: number | null;
  pointerLocked: boolean;
  /** Mirando com arma de fogo (botão direito): a mira da tela fecha. */
  aiming: boolean;
  lockTargetNick: string | null;
  rtt: number;
  /** Desempenho (só em dev): FPS, tempo de frame, draw calls, triângulos e nível de qualidade. */
  perf: { fps: number; ms: number; calls: number; tris: number; quality: number } | null;
  /** Dicas de contexto (X: levantar, R: especial...). */
  prompts: string[];
  warnings: string[];
  muted: boolean;
  musicOn: boolean;
}

export interface EngineCallbacks {
  onHud(h: HudState): void;
  onFeed(e: { id: number; text: string; mine: boolean }): void;
  onHitFrom(angleRad: number, damage: number): void;
  onBuyResult(ok: boolean, item: string, reason?: string): void;
  onMatchEnd(r: MatchResult): void;
  onToggleShop(): void;
  onScoreboard(show: boolean): void;
  /** B segurado: mapa inteiro no meio da tela. */
  onBigMap?(show: boolean): void;
  /** Roda de itens (Z segurado): direção do mouse acumulada; null = fechou (commit = soltou a tecla). */
  onWheel(v: { x: number; y: number } | null, commit: boolean): void;
  /** O jogador soltou o mouse (Esc com pointer lock): abre o menu. */
  onMenu(): void;
  onClose(reason: string, code: number): void;
  /** Aviso grande no alto da tela (dominação, renda). */
  onNotice?(text: string, kind: 'ally' | 'enemy' | 'cash'): void;
}

const SENS_KEY = 'torcidas.sens';
function readSens(): number {
  try {
    const v = Number(localStorage.getItem(SENS_KEY));
    return v > 0 ? v : 1;
  } catch {
    return 1;
  }
}

const CAM_DIST = 4.4;
/** Raio, em metros, que o minimapa mostra em volta do jogador. */
const MINIMAP_VIEW = 38;
const SHOULDER = 0.7;
/** Assistência de mira (sem lock-on): alcance e meia-abertura do cone. */
const ASSIST_RANGE = 3;
const ASSIST_HALF_ANGLE = (35 * Math.PI) / 180;
/** Números de golpes entre outros jogadores só aparecem perto de você. */
const OTHERS_FX_RANGE = 20;

export class GameEngine {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly camera = new THREE.PerspectiveCamera(65, 1, 0.1, 300);
  private scene: THREE.Scene | null = null;
  private map: GameMap | null = null;
  private readonly conn: GameConnection;
  private readonly views = new Map<string, CharacterView>();
  /** Nick+visual com que cada boneco foi montado: muda no roster = monta de novo. */
  private readonly viewKeys = new Map<string, string>();
  private modelsReady = false;
  private roster: Record<string, RosterEntry> = {};
  private welcome: Welcome | null = null;
  private raf = 0;
  private last = performance.now();
  private inputAcc = 0;
  private hudAcc = 0;
  private yaw = Math.PI / 2;
  private pitch = 0.25;
  private shake = 0;
  private feedId = 0;
  // Input.
  private readonly keys = new Set<string>();
  private mouse = 0;
  private latch = 0;
  private tabDownAt = 0;
  private sens = readSens();
  /** 0..1: transição da câmera para a mira (aproxima e fecha o campo de visão). */
  private aimT = 0;
  /** Roda de itens aberta: vetor do mouse (a câmera não gira enquanto isso). */
  private wheel: { x: number; y: number } | null = null;
  private scoreboardShown = false;
  inputEnabled = true;
  private readonly cleanup: (() => void)[] = [];
  /** Estado anterior de cada lutador, para disparar sons de assobio, passos, pulo e aterrissagem. */
  private camY = 0;
  private readonly prev = new Map<string, { move: string | null; stateTick: number; y: number; air: boolean; step: number; state: string }>();
  private meNow: FighterSnapshot | null = null;
  // Predição do próprio lutador.
  private predictor: Predictor | null = null;
  private predPrev: Vec2 | null = null;
  /** Correção visual: erro de reconciliação que decai em vez de "teleportar". */
  private predOffset = { x: 0, z: 0 };
  private minimap: HTMLCanvasElement | null = null;
  private minimapBase: HTMLCanvasElement | null = null;
  private readonly lastPos = new Map<string, Vec2>();
  private fx: CombatFx | null = null;
  private cars: CarViews | null = null;
  private throwFx: ThrowFx | null = null;
  private points: ControlPoints | null = null;
  private markers: ScreenMarkers | null = null;
  /** Camada de DOM dos marcadores (o Game entrega). */
  private markerLayer: HTMLElement | null = null;
  /** Para os avisos: o que o seu time dominava e quais locais seus estavam sob ataque no snapshot anterior. */
  private lastCapturing: string | null = null;
  private lastAttacked = new Set<string>();
  private lastFighters: FighterSnapshot[] = [];
  /** Quadro atual (para o traço do tiro): lutadores interpolados e quem está sentado num carro. */
  private frameFighters: FighterSnapshot[] = [];
  private frameSeated = new Set<string>();
  /** Assistência de mira: segura a mira no inimigo enquanto o golpe sai. */
  private assist: { id: string; until: number } | null = null;
  /** Lock-on: um puxão forte do mouse troca de alvo. */
  private flick = { acc: 0, at: 0 };
  private sun: THREE.DirectionalLight | null = null;
  /** B segurado: minimapa vira o mapa inteiro. */
  private bigMap = false;
  private quality: QualityState = { level: 0, lowFor: 0 };
  /** Tempo de frame suavizado (ms). */
  private frameMs = 16.7;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    url: string,
    ticket: string,
    private readonly cb: EngineCallbacks,
  ) {
    // Carrega o fighter.glb também (os clipes vêm dele). Bonecos só depois: sem trocar de modelo na frente do jogador.
    void loadVrmModel().then(() => (this.modelsReady = true));
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(QUALITY_LEVELS[0].pixelRatio);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.conn = new GameConnection(url, ticket, {
      onWelcome: (w) => this.onWelcome(w),
      onRoster: (players) => {
        this.roster = Object.fromEntries(players.map((p) => [p.id, p]));
      },
      onEvents: (ev) => this.onEvents(ev),
      onBuyResult: (ok, item, reason) => {
        playSound(ok ? 'buy' : 'deny', { volume: 0.7 });
        cb.onBuyResult(ok, item, reason);
      },
      onMatchEnd: (r) => {
        this.fireworks(8);
        cb.onMatchEnd(r);
      },
      onSnapshot: (tick, ackSeq, self, fighters) => this.reconcile(tick, ackSeq, self, fighters),
      onClose: (reason, code) => cb.onClose(reason, code),
    });
    this.bindInput();
    this.resize();
    this.raf = requestAnimationFrame(this.frame);
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    this.conn.close();
    for (const f of this.cleanup) f();
    for (const v of this.views.values()) v.dispose();
    this.fx?.dispose();
    this.throwFx?.dispose();
    this.points?.dispose();
    this.markers?.dispose();
    this.cars?.dispose();
    this.renderer.dispose();
    stopMusic();
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
  }

  /** Onde desenhar os marcadores de dominação (chamar antes do welcome). */
  setMarkerLayer(el: HTMLElement | null): void {
    this.markerLayer = el;
  }

  /** Avisos grandes: começou a dominar, local seu sob ataque. */
  private dominationNotices(match: MatchSnapshotInfo): void {
    if (!this.welcome || !this.map) return;
    const team = this.welcome.team;
    const cap = match.capturing?.[team] ?? null;
    if (cap !== null && cap !== this.lastCapturing) this.cb.onNotice?.(`Dominando ${this.dominacao(cap)}`, 'ally');
    this.lastCapturing = cap;
    const attacked = new Set(ScreenMarkers.pick(match, team).filter((x) => x.kind === 'attack').map((x) => x.id));
    for (const id of attacked) if (!this.lastAttacked.has(id)) this.cb.onNotice?.(`${this.dominacao(id)} sob ataque`, 'enemy');
    this.lastAttacked = attacked;
  }

  leave(): void {
    this.conn.leave();
  }

  buy(item: string): void {
    this.conn.buy(item);
  }

  equip(item: string): void {
    this.conn.equip(item);
  }

  toggleMute(): void {
    setMuted(!isMuted());
  }

  switchMusic(): void {
    toggleMusic();
  }

  /** Multiplicador da sensibilidade do mouse (guardado neste navegador). */
  get sensitivity(): number {
    return this.sens;
  }

  set sensitivity(v: number) {
    this.sens = v;
    try {
      localStorage.setItem(SENS_KEY, String(v));
    } catch {
      // Sem storage (aba privada): vale só nesta sessão.
    }
  }

  requestPointerLock(): void {
    // O Chrome recusa um novo lock logo depois de um Esc: ignora a falha e segue no modo sem lock.
    try {
      const r = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
      r?.catch?.(() => undefined);
    } catch {
      /* sem pointer lock: a câmera segue o mouse sobre o canvas */
    }
  }

  private onWelcome(w: Welcome): void {
    this.welcome = w;
    this.map = generateMap(w.seed, w.mapSize);
    const { scene, sun } = buildScene(this.map);
    this.scene = scene;
    this.sun = sun;
    sun.castShadow = QUALITY_LEVELS[this.quality.level]!.shadows;
    this.fx?.dispose();
    this.fx = new CombatFx(scene);
    this.cars?.dispose();
    this.cars = new CarViews(scene);
    this.throwFx = new ThrowFx(scene);
    this.points?.dispose();
    this.points = new ControlPoints(scene, this.map, w.team);
    this.markers?.dispose();
    this.markers = this.markerLayer ? new ScreenMarkers(this.markerLayer, this.map, w.team) : null;
    this.yaw = sedeFacing(this.map, w.team);
    this.predictor = new Predictor(w.you, {
      sedes: simSedes(this.map),
      arenaHalfSize: Math.max(this.map.halfW, this.map.halfD),
      collision: { boxes: this.map.boxes, circles: this.map.circles, halfW: this.map.halfW, halfD: this.map.halfD },
      rules: { downed: true },
    });
    this.minimapBase = null;
    startMusic();
  }

  setMinimapCanvas(c: HTMLCanvasElement | null): void {
    this.minimap = c;
  }

  private reconcile(tick: number, ackSeq: number, self: Fighter | undefined, fighters: FighterSnapshot[]): void {
    const p = this.predictor;
    if (!p || !self) return;
    const respawn = this.conn.latest?.match.respawnTicks;
    if (respawn) p.respawnTicks = respawn;
    const before = p.self ? { ...p.self.pos } : null;
    p.reconcile(tick, ackSeq, self, fighters);
    const after = p.self?.pos;
    if (before && after) {
      const ex = before.x - after.x;
      const ez = before.z - after.z;
      // Erro pequeno: suaviza. Erro grande (respawn, knockback forte): corrige na hora.
      if (Math.hypot(ex, ez) < 1.5) {
        this.predOffset.x += ex;
        this.predOffset.z += ez;
      } else {
        this.predOffset = { x: 0, z: 0 };
      }
    }
  }

  /** Lutador previsto (posição suavizada entre ticks + correção decaindo). */
  private predictedSelf(alpha: number): FighterSnapshot | null {
    const p = this.predictor;
    const f = p?.self;
    if (!p?.state || !f) return null;
    const snap = toSnapshot(p.state, f);
    const prev = this.predPrev ?? f.pos;
    const jump = Math.hypot(f.pos.x - prev.x, f.pos.z - prev.z) > 2;
    const x = jump ? f.pos.x : prev.x + (f.pos.x - prev.x) * alpha;
    const z = jump ? f.pos.z : prev.z + (f.pos.z - prev.z) * alpha;
    snap.pos = { x: x + this.predOffset.x, z: z + this.predOffset.z };
    return snap;
  }

  /** Volume pela distância até o jogador e pan pela posição relativa à câmera. */
  private spatial(pos: Vec2 | undefined): { volume: number; pan: number } {
    const me = this.meNow;
    if (!pos || !me) return { volume: 1, pan: 0 };
    const d = Math.hypot(pos.x - me.pos.x, pos.z - me.pos.z);
    const volume = 1 / (1 + (d / 6) ** 2);
    // Direita da câmera = dirFromYaw(yaw - PI/2).
    const r = dirFromYaw(this.yaw - Math.PI / 2);
    const dx = pos.x - me.pos.x;
    const dz = pos.z - me.pos.z;
    const pan = d > 0.5 ? (dx * r.x + dz * r.z) / d : 0;
    return { volume, pan };
  }

  private sfxAt(name: SoundName, pos: Vec2 | undefined, material?: HitMaterial, gain = 1): void {
    const sp = this.spatial(pos);
    playSound(name, { volume: sp.volume * gain, pan: sp.pan, ...(material ? { material } : {}) });
  }

  private materialOf(id: string): HitMaterial {
    const f = this.conn.latest?.fighters.get(id);
    const w = f ? DEFAULT_COMBAT_DATA.weapons[f.weapon] : undefined;
    if (!w || w.id === 'punhos') return 'carne';
    if (w.tipo === 'cortante' || w.tipo === 'perfurante') return w.material === 'vidro' ? 'vidro' : 'lamina';
    return w.material;
  }

  /** Dominações do mapa (nome e forma), para o HUD. */
  get dominacoes(): GameMap['controlPoints'] {
    return this.map?.controlPoints ?? [];
  }

  /** Times desta partida (um por sede do mapa). */
  get teams(): TeamSide[] {
    return this.map?.sedes.map((s) => s.team) ?? [0, 1];
  }

  /** Nome da dominação para o feed. */
  private dominacao(id: string): string {
    return this.map?.controlPoints.find((d) => d.id === id)?.nome ?? id;
  }

  private name(id: string | null): string {
    if (!id) return 'a sede';
    return this.roster[id]?.nick ?? id;
  }

  private onEvents(events: MatchEvent[]): void {
    const you = this.welcome?.you ?? '';
    const snap = this.conn.latest;
    const posOf = (id: string) => snap?.fighters.get(id)?.pos;
    const feed = (text: string, mine: boolean) => this.cb.onFeed({ id: ++this.feedId, text, mine });
    // Som só do que envolve você: os golpes dos outros entre si ficam em silêncio (sobra o ambiente).
    for (const e of events) {
      switch (e.type) {
        case 'hit': {
          const crit = e.backstab || e.counter || e.knockdown;
          const mine = e.attacker === you || e.target === you;
          this.damageFx(e.target, e.damage, e.target === you ? 'taken' : e.attacker === you ? (crit ? 'crit' : 'dealt') : 'other', mine);
          this.sparkFx(e.target, crit ? '#ffb020' : '#ffd27a', crit ? 24 : 14, mine);
          if (!mine) break;
          const heavy = e.knockdown || e.damage >= 15;
          this.comicFx(e.target, crit ? 'heavy' : heavy ? 'heavy' : 'hit', e.knockdown ? 'BAM!' : heavy ? 'POW!' : e.counter ? 'CRACK!' : ['PÁ!', 'TUM!', 'SOC!'][Math.floor(Math.random() * 3)]!, heavy ? 1.3 : 1);
          this.sfxAt(heavy ? 'heavyHit' : 'hit', posOf(e.target), this.materialOf(e.attacker));
          this.shake = Math.max(this.shake, e.knockdown ? 0.35 : heavy ? 0.25 : 0.15);
          if (e.counter && e.attacker === you) feed('CONTRA-GOLPE!', true);
          if (e.target === you && snap) {
            const a = snap.fighters.get(e.attacker);
            const me = snap.fighters.get(e.target);
            if (a && me) this.cb.onHitFrom(yawTo(me.pos, a.pos) - this.yaw, e.damage);
          }
          break;
        }
        case 'block':
          if (e.chip > 0) this.damageFx(e.target, e.chip, 'chip', e.attacker === you || e.target === you);
          this.sparkFx(e.target, '#bcd8ff', 8, e.attacker === you || e.target === you);
          if (e.attacker !== you && e.target !== you) break;
          this.sfxAt('block', posOf(e.target));
          this.comicFx(e.target, 'block', 'TOC!', 0.8);
          if (e.target === you) this.shake = Math.max(this.shake, 0.08);
          break;
        case 'parry':
          if (e.attacker !== you && e.target !== you) break;
          this.sfxAt('parry', posOf(e.target));
          if (e.target === you) feed('PARRY! Contra-golpe liberado', true);
          break;
        case 'perfectDodge':
          if (e.target !== you) break;
          playSound('perfectDodge');
          feed('ESQUIVA PERFEITA! Contra-golpe liberado', true);
          break;
        case 'guardbreak':
          if (e.attacker !== you && e.target !== you) break;
          this.sfxAt('guardbreak', posOf(e.target));
          if (e.target === you) feed('Sua guarda quebrou!', true);
          break;
        case 'special':
          if (e.fighter === you) playSound('special');
          break;
        case 'shout':
          if (e.fighter === you || e.buffed.includes(you)) playSound('shout', { volume: 1.2 });
          feed(`${this.name(e.fighter)} puxou o grito da torcida! (${e.buffed.length} na energia)`, e.buffed.includes(you));
          break;
        case 'bleed':
          this.damageFx(e.target, e.damage, 'bleed', e.target === you || e.source === you);
          break;
        case 'heal':
          if (e.fighter === you) playSound('heal', { volume: 0.6 });
          break;
        case 'downed':
          if (e.target === you || e.by === you) playSound('downed');
          feed(`${this.name(e.target)} caiu${e.by ? ` (${this.name(e.by)})` : ''}`, e.target === you || e.by === you);
          break;
        case 'revive':
          if (e.target === you || e.by === you) playSound('revive');
          feed(`${this.name(e.by)} levantou ${this.name(e.target)}`, e.target === you || e.by === you);
          break;
        case 'pointCaptured': {
          const mine = e.team === this.welcome?.team;
          feed(`${mine ? 'Seu time' : 'O rival'} dominou ${this.dominacao(e.point)}`, e.by.includes(you));
          if (mine) this.cb.onNotice?.(`${this.dominacao(e.point)} é nosso!`, 'ally');
          if (e.by.includes(you)) playSound('buy', { volume: 0.8 });
          if (mine) this.fireworks(3);
          break;
        }
        case 'income':
          if (e.team === this.welcome?.team) {
            this.cb.onNotice?.(`+$${e.amount} de renda · ${e.points} ${e.points === 1 ? 'dominação' : 'dominações'}`, 'cash');
            playSound('buy', { volume: 0.35 });
          }
          break;
        case 'pointLost':
          feed(`${e.team === this.welcome?.team ? 'Seu time perdeu' : 'O rival perdeu'} ${this.dominacao(e.point)}`, e.team === this.welcome?.team);
          break;
        case 'ko': {
          const mine = e.target === you || e.killer === you || e.assists.includes(you);
          feed(`${e.killer ? this.name(e.killer) : 'a sede'} nocauteou ${this.name(e.target)}`, mine);
          if (mine) {
            playSound('ko', { volume: 1.1 });
            this.comicFx(e.target, 'ko', 'K.O.!', 1.6);
          }
          break;
        }
        case 'fury': {
          const mine = e.fighter === you || e.hit.includes(you);
          if (mine) playSound('special', { volume: 1.2 });
          this.sfxAt('guardbreak', posOf(e.fighter));
          feed(`${this.name(e.fighter)} explodiu em FÚRIA${e.hit.length ? ` e derrubou ${e.hit.length}` : ''}!`, mine);
          break;
        }
        case 'throw':
          this.sfxAt('whoosh', posOf(e.fighter), undefined, 0.9);
          this.views.get(e.fighter)?.playThrow();
          break;
        case 'explosion': {
          const mine = e.fighter === you || e.hit.includes(you);
          this.throwFx?.explode(e.pos);
          this.sfxAt('explosion', e.pos, undefined, 1.4);
          this.fx?.comic(new THREE.Vector3(e.pos.x, 2.2, e.pos.z), 'KABUM!', 'boom', 1.8);
          if (mine) playSound('special', { volume: 1.1 });
          feed(`Bomba de ${this.name(e.fighter)}${e.hit.length ? ` derrubou ${e.hit.length}` : ''}`, mine);
          break;
        }
        case 'gas':
          this.throwFx?.puff(e.pos);
          feed(`${this.name(e.fighter)} soltou gás lacrimogêneo`, e.fighter === you);
          break;
        case 'stunbreak':
          if (e.fighter === you) feed('Escapou da trava: intocável por um instante', true);
          break;
        case 'splat': {
          // Esmagado contra o carro: lata amassando.
          const mine = e.fighter === you || e.attacker === you;
          this.damageFx(e.fighter, DEFAULT_COMBAT_DATA.constants.splat.damage, e.fighter === you ? 'taken' : mine ? 'crit' : 'other', mine);
          this.sparkFx(e.fighter, '#ffb020', 20, mine);
          if (!mine) break;
          this.sfxAt('heavyHit', posOf(e.fighter), 'metal');
          this.shake = Math.max(this.shake, 0.35);
          if (e.attacker === you) feed('ESMAGOU NO CARRO!', true);
          break;
        }
        case 'fall':
          this.damageFx(e.fighter, e.damage, e.fighter === you ? 'taken' : 'other', e.fighter === you);
          if (e.fighter === you) this.sfxAt('land', posOf(e.fighter), undefined, 1.2);
          break;
        case 'weaponBreak':
          if (e.fighter !== you) break;
          playSound('weaponBreak');
          feed(`Sua arma quebrou (${e.weapon} → ${e.into})`, true);
          break;
        default:
          break;
      }
    }
  }

  private nearMe(id: string): boolean {
    const me = this.meNow;
    const f = this.conn.latest?.fighters.get(id);
    return !!(me && f && Math.hypot(f.pos.x - me.pos.x, f.pos.z - me.pos.z) <= OTHERS_FX_RANGE);
  }

  /** Número de dano sobre o alvo. Golpes entre outros: pequeno e apagado, e só perto de você. */
  private damageFx(target: string, amount: number, kind: 'dealt' | 'crit' | 'taken' | 'chip' | 'bleed' | 'other', mine: boolean): void {
    const v = this.views.get(target);
    if (!this.fx || !v || (!mine && !this.nearMe(target))) return;
    const n = Math.max(1, Math.round(amount));
    const styles = {
      dealt: { color: '#ffffff', size: 1, opacity: 1 },
      crit: { color: '#ffb020', size: 1.4, opacity: 1 },
      taken: { color: '#ff4d5e', size: 1.1, opacity: 1 },
      chip: { color: '#9aa3ad', size: 0.8, opacity: mine ? 1 : 0.55 },
      bleed: { color: '#c0263f', size: 0.65, opacity: mine ? 1 : 0.55 },
      other: { color: '#d6dbe2', size: 0.7, opacity: 0.55 },
    } as const;
    this.fx.number(v.root, kind === 'crit' ? `${n}!` : String(n), styles[kind]);
  }

  private comicFx(target: string, style: ComicStyle, word: string, size: number): void {
    const v = this.views.get(target);
    if (!this.fx || !v) return;
    this.fx.comic(v.root.position.clone().setY(v.root.position.y + 2.3), word, style, size);
  }

  /** Festa da torcida: rojões saem da borda do estádio e estouram no céu. Só visual + som. */
  private fireworks(n: number): void {
    const st = this.map?.stadium;
    if (!this.fx || !st) return;
    const colors = ['#ffd23f', '#ff4d5e', '#4dd2ff', '#7dff6a', '#ffffff', '#ff8af0'];
    for (let i = 0; i < n; i++) {
      const a = Math.PI + (i / Math.max(1, n - 1)) * Math.PI + (Math.random() - 0.5) * 0.3;
      const from = new THREE.Vector3(st.x + Math.cos(a) * st.rx, st.h, st.z + Math.sin(a) * st.rz);
      const to = from.clone().add(new THREE.Vector3((Math.random() - 0.5) * 8, 22 + Math.random() * 12, (Math.random() - 0.5) * 8));
      this.fx.firework(from, to, colors[i % colors.length]!, i * 0.35 + Math.random() * 0.2, () => playSound('firework', { volume: 0.45 + Math.random() * 0.2, pan: (Math.random() - 0.5) * 0.8 }));
    }
  }

  private sparkFx(target: string, color: string, count: number, mine: boolean): void {
    const v = this.views.get(target);
    if (!this.fx || !v || (!mine && !this.nearMe(target))) return;
    this.fx.spark(v.root, color, mine ? count : Math.ceil(count / 2));
  }

  /** Sons que saem do estado (sem evento): assobio do golpe, passos, pulo, aterrissagem. */
  private stateSounds(f: FighterSnapshot, walked: number): void {
    const mine = f.id === this.welcome?.you; // passos, assobios e pulos só os seus; tiros de todos
    const p = this.prev.get(f.id) ?? { move: null, stateTick: 0, y: f.y, air: false, step: 0, state: f.state };
    if (mine && f.state === 'attack' && f.move && (f.move !== p.move || f.stateTick < p.stateTick)) {
      const def = DEFAULT_COMBAT_DATA.weapons[f.weapon];
      const big = f.move.endsWith('.h') || f.move.endsWith('.esp') || def?.id === 'taco' || def?.id === 'barra';
      this.sfxAt(big ? 'bigWhoosh' : 'whoosh', f.pos, undefined, 0.8);
    }
    // Tiro: traço (até a primeira parede) e estampido no primeiro frame ativo.
    const shot = f.state === 'attack' && f.move ? SHOT_MOVES.get(f.move) : undefined;
    if (shot && f.stateTick > shot.startup && p.stateTick <= shot.startup) {
      const range = shot.hitbox.shape === 'capsule' ? shot.hitbox.to : 20;
      const dir = dirFromYaw(f.facing);
      const free = this.map ? segmentBoxHit(this.map.boxes, { x: f.pos.x, y: f.y + 1.35, z: f.pos.z }, { x: f.pos.x + dir.x * range, y: f.y + 1.35, z: f.pos.z + dir.z * range }) : 1;
      const hb = shot.hitbox;
      // Mesmos lutadores desenhados neste quadro; quem está no carro não leva bala (a sim tira da briga).
      const enemies = this.frameFighters.filter((o) => o.team !== f.team && !this.frameSeated.has(o.id) && o.state !== 'ko' && o.state !== 'dead').map((o) => o.pos);
      this.throwFx?.shot(f.pos, f.facing, shotLength(f.pos, f.facing, range * free, enemies, (hb.shape === 'capsule' ? hb.radius : 0) + DEFAULT_COMBAT_DATA.constants.hurtRadius));
      this.sfxAt('gunshot', f.pos, undefined, 1.2);
    }
    if (!mine) {
      this.prev.set(f.id, { ...p, stateTick: f.stateTick });
      return;
    }
    if (f.airborne && !p.air && f.y > p.y) this.sfxAt('jump', f.pos, undefined, 0.7);
    if (!f.airborne && p.air) this.sfxAt('land', f.pos, undefined, 0.8);
    if (f.state === 'traverse' && p.state !== 'traverse') this.sfxAt('jump', f.pos, undefined, 0.6);
    // Um passo a cada 0,8 m andando (passada maior correndo).
    let step = p.step + walked;
    const stride = f.running ? 1.2 : 0.8;
    if (!f.airborne && step >= stride) {
      step = 0;
      this.sfxAt('step', f.pos, undefined, f.running ? 0.6 : 0.35);
    }
    this.prev.set(f.id, { move: f.state === 'attack' ? f.move : null, stateTick: f.stateTick, y: f.y, air: f.airborne, step, state: f.state });
  }

  private contextHints(me: FighterSnapshot | null, fighters: FighterSnapshot[], points: MatchSnapshotInfo['points'] = [], capturing?: MatchSnapshotInfo['capturing']): { prompts: string[]; warnings: string[] } {
    const prompts: string[] = [];
    const warnings: string[] = [];
    const c = DEFAULT_CONSTANTS;
    if (!me || me.state === 'ko' || me.state === 'dead') return { prompts, warnings };
    if (me.state === 'downed') return { prompts, warnings };
    // Carro: dentro, sair; a pé e perto de um com lugar, entrar.
    const cars = this.conn.latest?.match.cars ?? [];
    const inside = cars.find((c) => c.seats.includes(me.id));
    if (inside) return { prompts: [inside.moto ? 'T: descer da moto' : 'T: sair do carro'], warnings };
    const near = cars.find((c) => !c.dead && c.seats.includes(null) && carDistance({ pos: c, yaw: c.yaw, kind: c.moto ? 'moto' : 'carro' }, me.pos) <= vehicleSpec(c.moto ? 'moto' : 'carro').enterRange);
    if (near) prompts.push(near.moto ? (near.seats[0] ? 'T: ir na garupa' : 'T: pilotar a moto') : near.seats[0] ? 'T: pegar carona' : 'T: dirigir o carro');
    // Dentro de uma dominação: o que está acontecendo com a captura.
    const cp = this.map?.controlPoints.find((p) => inDominacao(me.pos, p));
    const st = cp && points.find((p) => p.id === cp.id);
    if (cp && st) {
      const busy = capturing?.[me.team] ?? null;
      if (st.contested) warnings.push(`${cp.nome} em disputa: tire o rival daí`);
      else if (st.owner === me.team && st.progress >= 1) prompts.push(`${cp.nome} é do seu time`);
      else if (st.owner !== me.team && busy !== null && busy !== cp.id) warnings.push(`Seu time já está dominando ${this.dominacao(busy)}: um local por vez`);
      else if (st.capTeam === me.team) prompts.push(`Dominando ${cp.nome}: ${Math.round(st.progress * 100)}%`);
      else prompts.push(`Neutralizando ${cp.nome}: ${Math.round((1 - st.progress) * 100)}%`);
    }
    const ally = fighters.find(
      (f) => f.team === me.team && f.id !== me.id && f.state === 'downed' && Math.hypot(f.pos.x - me.pos.x, f.pos.z - me.pos.z) <= c.downed.reviveRange,
    );
    if (me.state === 'reviving') prompts.push('X: segure para levantar');
    else if (ally && this.inCombat(me, ally, fighters)) warnings.push('Em combate: não dá para levantar');
    else if (ally) prompts.push(`X (segure): levantar ${this.name(ally.id)}`);
    if (me.curativos > 0 && me.hp < c.maxHp * 0.5) prompts.push(`4: usar curativo (${me.curativos})`);
    else if (me.bandagens > 0 && me.hp < c.maxHp * 0.6) prompts.push(`5: bandagem (${me.bandagens})`);
    const parkour = this.parkourHint(me, fighters);
    if (parkour) prompts.push(parkour);
    if (me.inHand) prompts.push(`Clique: arremessar ${me.inHand === 'bomba' ? 'bomba' : 'gás'} · roda volta para a arma`);
    if (me.state === 'block' && me.stamina < c.maxStamina * 0.15) warnings.push('Guarda fraca: pouco fôlego');
    if (me.bleeding > 0 && me.curativos > 0) warnings.push('Sangrando: o curativo (4) estanca');
    return { prompts, warnings };
  }

  /** Travessia ao alcance (mesma busca do servidor) ou, em cima do carro com rival embaixo, o pisão. */
  private parkourHint(me: FighterSnapshot, fighters: FighterSnapshot[]): string | null {
    const self = this.predictor?.self;
    if (!this.map || !self || me.state !== 'idle' || me.airborne) return null;
    const c = DEFAULT_CONSTANTS;
    if (me.y > 1) {
      const below = fighters.some((f) => f.team !== me.team && f.state !== 'ko' && f.state !== 'dead' && me.y - f.y > 1 && Math.hypot(f.pos.x - me.pos.x, f.pos.z - me.pos.z) < 5);
      return below ? 'Pule em cima deles e aperte Q: pisão' : null;
    }
    const len = Math.hypot(self.moveDir.x, self.moveDir.z);
    if (len < 0.1) return null;
    const plan = findTraverse(this.map, me.pos, me.y, { x: self.moveDir.x / len, z: self.moveDir.z / len }, c.hurtRadius, me.running, c.traverse);
    if (!plan) return null;
    return plan.kind === 'pular' ? 'Espaço: pular por cima' : plan.kind === 'capo' ? 'Espaço: deslizar no capô' : 'Espaço: subir';
  }

  /** Mesma regra do servidor (canRevive): dano recente ou inimigo perto impedem levantar. */
  private inCombat(me: FighterSnapshot, ally: FighterSnapshot, fighters: FighterSnapshot[]): boolean {
    const d = DEFAULT_CONSTANTS.downed;
    const self = this.predictor?.self;
    const tick = this.conn.serverTick(performance.now());
    const fought = !!self && self.lastCombatTick > 0 && tick - self.lastCombatTick < d.combatLockTicks;
    const standing = (f: FighterSnapshot) => f.state !== 'ko' && f.state !== 'dead' && f.state !== 'downed';
    const near = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.z - b.z) <= d.enemyBlockRange;
    return fought || fighters.some((f) => f.team !== me.team && standing(f) && (near(f.pos, me.pos) || near(f.pos, ally.pos)));
  }


  /** Minimapa redondo centrado em você (norte = estádio). Aliados sempre; inimigos só perto de você ou de um aliado. */
  private drawMinimap(me: FighterSnapshot | null, fighters: FighterSnapshot[], points: MatchSnapshotInfo['points']): void {
    const c = this.minimap;
    const map = this.map;
    if (!c || !map || !this.welcome) return;
    // Mostra MINIMAP_VIEW metros em volta de você; com B, o mapa inteiro. O mapa todo é pré-desenhado na escala.
    const size = this.bigMap ? 640 : 200;
    if (c.width !== size) c.width = c.height = size;
    const view = this.bigMap ? Math.max(map.halfW, map.halfD) + 4 : MINIMAP_VIEW;
    const W = c.width;
    const H = c.height;
    const sx = c.width / (view * 2);
    const sz = sx;
    const BW = Math.ceil(map.halfW * 2 * sx);
    const BH = Math.ceil(map.halfD * 2 * sz);
    const bx = (x: number) => (x + map.halfW) * sx;
    const bz = (z: number) => (map.halfD - z) * sz;
    const ox = W / 2 - bx(this.bigMap ? 0 : (me?.pos.x ?? 0));
    const oz = H / 2 - bz(this.bigMap ? 0 : (me?.pos.z ?? 0));
    const px = (x: number) => bx(x) + ox;
    const pz = (z: number) => bz(z) + oz;
    if (!this.minimapBase || this.minimapBase.width !== BW) {
      const b = document.createElement('canvas');
      b.width = BW;
      b.height = BH;
      const g = b.getContext('2d');
      if (g) {
        g.fillStyle = '#1b1f26';
        g.fillRect(0, 0, BW, BH);
        const GROUND: Record<string, string> = { asfalto: '#23272e', calcada: '#33363b', areia: '#5a5038', grama: '#2b3d2a', agua: '#1d3a52', praca: '#3c3a36', terra: '#3d3226', concreto: '#2a2d32' };
        for (const r of map.ground ?? []) {
          g.fillStyle = GROUND[r.kind] ?? '#222';
          g.fillRect(bx(r.x - r.hw), bz(r.z + r.hd), r.hw * 2 * sx, r.hd * 2 * sz);
        }
        for (const box of map.boxes) {
          if (box.kind === 'estadio' || box.kind === 'muro' || box.kind === 'grade' || box.kind === 'agua') continue;
          g.fillStyle = box.kind === 'carro' ? '#3a404b' : box.kind === 'onibus' ? '#59606c' : box.kind === 'predio' || box.kind === 'casa' ? '#4d5260' : box.kind === 'marco' ? '#8a7a5a' : '#6b5536';
          g.fillRect(bx(box.x - box.hw), bz(box.z + box.hd), box.hw * 2 * sx, box.hd * 2 * sz);
        }
        g.fillStyle = '#2a2f38';
        g.fillRect(0, 0, BW, 4);
        // Castelão (oval).
        g.beginPath();
        g.ellipse(bx(map.stadium.x), bz(map.stadium.z), map.stadium.rx * sx, map.stadium.rz * sz, 0, 0, Math.PI * 2);
        g.fillStyle = '#4b525d';
        g.fill();
        g.strokeStyle = '#c9d0da';
        g.lineWidth = 2;
        g.stroke();
        map.sedes.forEach((sd, team) => {
          const t = TORCIDAS[team];
          if (!t) return;
          const a = sd.area;
          g.beginPath();
          g.rect(bx(a.x - a.hw), bz(a.z + a.hd), a.hw * 2 * sx, a.hd * 2 * sz);
          g.fillStyle = team === this.welcome?.team ? 'rgba(80,170,255,0.18)' : 'rgba(255,80,80,0.18)';
          g.fill();
          g.strokeStyle = team === this.welcome?.team ? 'rgba(80,170,255,0.7)' : 'rgba(255,80,80,0.7)';
          g.lineWidth = 1.5;
          g.stroke();
        });
      }
      this.minimapBase = b;
    }
    const g = c.getContext('2d');
    if (!g) return;
    g.fillStyle = '#0e1116';
    g.fillRect(0, 0, W, H);
    g.drawImage(this.minimapBase, ox, oz);
    // Dominações: a forma do lugar na cor do dono e o nome curto. Fora da vista, um ponto na borda.
    for (const p of points) {
      const cp = map.controlPoints.find((x) => x.id === p.id);
      if (!cp) continue;
      const color = p.owner === null ? POINT_COLORS.neutral : p.owner === this.welcome.team ? POINT_COLORS.ally : POINT_COLORS.enemy;
      g.fillStyle = color + '44';
      g.strokeStyle = color;
      g.lineWidth = p.contested ? 2.5 : 1.2;
      for (const r of cp.area) {
        const x0 = px(r.x - r.hw);
        const y0 = pz(r.z + r.hd);
        const x1 = px(r.x + r.hw);
        const y1 = pz(r.z - r.hd);
        const rx = Math.min(x0, x1);
        const ry = Math.min(y0, y1);
        g.fillRect(rx, ry, Math.abs(x1 - x0), Math.abs(y1 - y0));
        g.strokeRect(rx, ry, Math.abs(x1 - x0), Math.abs(y1 - y0));
      }
      let cx = px(cp.label.x);
      let cy = pz(cp.label.z);
      const dx = cx - W / 2;
      const dy = cy - H / 2;
      const edge = W / 2 - 10;
      const off = Math.hypot(dx, dy) > edge;
      if (off) {
        const k = edge / Math.hypot(dx, dy);
        cx = W / 2 + dx * k;
        cy = H / 2 + dy * k;
      }
      // Dominação rolando (enchendo ou em disputa): anel pulsando, dentro ou na borda.
      const active = p.contested || (p.capTeam !== null && p.progress > 0 && !(p.owner === p.capTeam && p.progress >= 1));
      if (active) {
        const ring = p.contested ? CONTEST_COLOR : p.capTeam === this.welcome.team ? POINT_COLORS.ally : POINT_COLORS.enemy;
        const t = (performance.now() % 900) / 900;
        g.beginPath();
        g.arc(cx, cy, 6 + t * 10, 0, Math.PI * 2);
        g.strokeStyle = ring;
        g.globalAlpha = 1 - t;
        g.lineWidth = 2.5;
        g.stroke();
        g.globalAlpha = 1;
      }
      if (off) {
        g.beginPath();
        g.arc(cx, cy, active ? 6 : 5, 0, Math.PI * 2);
        g.fillStyle = color;
        g.fill();
        continue;
      }
      g.fillStyle = '#fff';
      g.font = "700 10px 'Space Grotesk', sans-serif";
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(cp.curto, cx, cy);
    }
    const myTeam = this.welcome.team;
    const allies = fighters.filter((f) => f.team === myTeam && f.state !== 'dead');
    const seen = (f: FighterSnapshot) => allies.some((a) => Math.hypot(a.pos.x - f.pos.x, a.pos.z - f.pos.z) < 16);
    const blink = Math.floor(performance.now() / 300) % 2 === 0;
    for (const f of fighters) {
      if (f.id === me?.id || f.state === 'dead') continue;
      const ally = f.team === myTeam;
      if (!ally && !seen(f)) continue;
      const x = px(f.pos.x);
      const y = pz(f.pos.z);
      if (f.state === 'downed' || f.state === 'ko') {
        if (ally && !blink) continue;
        g.strokeStyle = ally ? '#7ee787' : '#ff6b6b';
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(x - 3, y);
        g.lineTo(x + 3, y);
        g.moveTo(x, y - 3);
        g.lineTo(x, y + 3);
        g.stroke();
        continue;
      }
      g.beginPath();
      g.arc(x, y, 3, 0, Math.PI * 2);
      g.fillStyle = ally ? '#4dabf7' : '#ff5c5c';
      g.fill();
    }
    if (me) {
      // Você: seta na direção da câmera. Mundo (x, z) -> mapa (x, -z).
      const d = dirFromYaw(this.yaw);
      const ang = Math.atan2(-d.z, d.x);
      const x = px(me.pos.x);
      const y = pz(me.pos.z);
      g.save();
      g.translate(x, y);
      g.rotate(ang);
      g.beginPath();
      g.moveTo(7, 0);
      g.lineTo(-4, -4.5);
      g.lineTo(-2, 0);
      g.lineTo(-4, 4.5);
      g.closePath();
      g.fillStyle = '#ffd166';
      g.fill();
      g.strokeStyle = '#000';
      g.lineWidth = 1;
      g.stroke();
      g.restore();
    }
  }

  // ------------------------------------------------------------------ input

  private bindInput(): void {
    const on = <K extends keyof WindowEventMap>(t: K, fn: (e: WindowEventMap[K]) => void, target: Window | HTMLElement = window) => {
      target.addEventListener(t, fn as EventListener);
      this.cleanup.push(() => target.removeEventListener(t, fn as EventListener));
    };
    const LATCH: Record<string, number> = {
      Space: Buttons.JUMP,
      KeyC: Buttons.DODGE,
      KeyE: Buttons.SHOVE,
      KeyQ: Buttons.KICK,
      KeyR: Buttons.SPECIAL,
      KeyG: Buttons.SHOUT,
      Digit4: Buttons.HEAL,
      Digit5: Buttons.QUICK_HEAL,
    };
    on('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.code === 'Tab' || e.code === 'Space') e.preventDefault();
      if (e.repeat) return;
      if (e.code === 'KeyJ') {
        this.cb.onToggleShop();
        return;
      }
      if (e.code === 'KeyM') {
        this.toggleMute();
        return;
      }
      if (e.code === 'KeyN') {
        toggleMusic();
        return;
      }
      if (e.code === 'Tab') {
        this.tabDownAt = performance.now();
        return;
      }
      if (e.code === 'KeyB') {
        this.bigMap = true;
        this.cb.onBigMap?.(true);
        return;
      }
      if (e.code === 'KeyZ' && this.inputEnabled) {
        this.wheel = { x: 0, y: 0 };
        this.cb.onWheel(this.wheel, false);
        return;
      }
      this.keys.add(e.code);
      const bit = LATCH[e.code];
      if (bit) this.latch |= bit;
    });
    on('keyup', (e) => {
      this.keys.delete(e.code);
      if (e.code === 'KeyB' && this.bigMap) {
        this.bigMap = false;
        this.cb.onBigMap?.(false);
      }
      if (e.code === 'KeyZ' && this.wheel) {
        this.wheel = null;
        this.cb.onWheel(null, true);
      }
      if (e.code === 'Tab') {
        // Tab tocado = lock-on; segurado = placar.
        if (performance.now() - this.tabDownAt < 220) this.latch |= Buttons.LOCK;
        this.tabDownAt = 0;
        if (this.scoreboardShown) {
          this.scoreboardShown = false;
          this.cb.onScoreboard(false);
        }
      }
    });
    // Aba em segundo plano para o rAF e o servidor repete o último input: solta tudo na hora.
    const releaseAll = () => {
      this.keys.clear();
      this.mouse = 0;
      if (this.wheel) {
        this.wheel = null;
        this.cb.onWheel(null, false);
      }
      this.latch = 0;
      this.conn.sendInput({ moveX: 0, moveZ: 0, aim: this.yaw, buttons: 0 });
    };
    on('blur', releaseAll);
    // Esc com o mouse preso: o navegador solta o lock sem mandar a tecla. Soltou sem a gente pedir = menu.
    const onLock = () => {
      if (document.pointerLockElement !== this.canvas && this.inputEnabled) this.cb.onMenu();
    };
    document.addEventListener('pointerlockchange', onLock);
    this.cleanup.push(() => document.removeEventListener('pointerlockchange', onLock));
    const onVis = () => {
      if (document.hidden) releaseAll();
    };
    document.addEventListener('visibilitychange', onVis);
    this.cleanup.push(() => document.removeEventListener('visibilitychange', onVis));
    on('mousedown', (e) => {
      // Com ou sem pointer lock: só não ataca ao clicar em botões do HUD.
      if (document.pointerLockElement !== this.canvas && e.target !== this.canvas) return;
      if (!this.inputEnabled || this.wheel) return;
      this.mouse = e.buttons;
      if (e.button === 0) this.latch |= Buttons.LIGHT;
      if (e.button === 1) {
        e.preventDefault();
        this.latch |= Buttons.LOCK;
      }
    });
    on('mouseup', (e) => (this.mouse = e.buttons));
    on('mousemove', (e) => {
      // Sem lock (fallback), a câmera gira enquanto o mouse está sobre o canvas.
      const locked = document.pointerLockElement === this.canvas;
      if (!locked && (e.target !== this.canvas || !this.inputEnabled)) return;
      if (this.wheel) {
        const x = this.wheel.x + e.movementX;
        const y = this.wheel.y + e.movementY;
        const k = Math.min(1, 120 / Math.max(1, Math.hypot(x, y)));
        this.wheel = { x: x * k, y: y * k };
        this.cb.onWheel(this.wheel, false);
        return;
      }
      const sens = this.sens * (1 - 0.45 * this.aimT);
      this.pitch = Math.max(-0.35, Math.min(1.1, this.pitch + e.movementY * 0.0022 * sens));
      if (this.meNow?.lockTarget) {
        // Mira grudada: o mouse não gira a câmera; um puxão forte para o lado troca de alvo.
        const now = performance.now();
        if (now - this.flick.at > 250) this.flick.acc = 0;
        this.flick.acc += e.movementX;
        this.flick.at = now;
        if (Math.abs(this.flick.acc) > 160) {
          this.latch |= Buttons.LOCK_NEXT;
          this.flick.acc = 0;
        }
        return;
      }
      this.yaw -= e.movementX * 0.0028 * sens;
    });
    on(
      'wheel',
      (e) => {
        if (document.pointerLockElement !== this.canvas && e.target !== this.canvas) return;
        if (this.inputEnabled && Math.abs(e.deltaY) > 0) this.latch |= e.deltaY > 0 ? Buttons.WEAPON_NEXT : Buttons.WEAPON_PREV;
      },
      this.canvas,
    );
    on('contextmenu', (e) => e.preventDefault(), this.canvas);
    on('resize', () => this.resize());
  }

  private buildInput() {
    const k = (c: string) => (this.keys.has(c) ? 1 : 0);
    const fwd = k('KeyW') - k('KeyS');
    const side = k('KeyD') - k('KeyA');
    // Movimento relativo à câmera. Direita da câmera = dirFromYaw(yaw - PI/2).
    const f = dirFromYaw(this.yaw);
    const r = dirFromYaw(this.yaw - Math.PI / 2);
    let mx = f.x * fwd + r.x * side;
    let mz = f.z * fwd + r.z * side;
    const len = Math.hypot(mx, mz);
    if (len > 1) {
      mx /= len;
      mz /= len;
    }
    let buttons = this.latch;
    this.latch = 0;
    if (this.mouse & 1) buttons |= Buttons.LIGHT;
    if (this.mouse & 2) buttons |= this.hasGun() ? Buttons.AIM : Buttons.HEAVY;
    if (this.keys.has('KeyF')) buttons |= Buttons.BLOCK;
    if (this.keys.has('KeyX')) buttons |= Buttons.USE;
    if (this.keys.has('KeyT')) buttons |= Buttons.CAR;
    if (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) buttons |= Buttons.RUN;
    if (!this.inputEnabled) return { moveX: 0, moveZ: 0, aim: this.yaw, buttons: 0 };
    return { moveX: mx, moveZ: mz, aim: this.assistAim(buttons), buttons };
  }

  /**
   * Assistência leve de mira (sem lock-on): ao bater, puxa a mira para o inimigo mais perto
   * dentro de um cone curto e segura enquanto o golpe sai. Só muda o input: a predição bate.
   */
  /** Arma de fogo na mão (não arremessável): o botão direito mira em vez de bater. */
  private hasGun(): boolean {
    const me = this.meNow;
    return !!me && !me.inHand && !!DEFAULT_COMBAT_DATA.weapons[me.weapon]?.municao;
  }

  private assistAim(buttons: number): number {
    const me = this.meNow;
    const now = performance.now();
    if (!me || me.lockTarget) return this.yaw;
    // Pistola e arremesso: sem assistência de soco. A mira do centro da tela passa pelo ombro (SHOULDER),
    // então o tiro sai do boneco em direção ao ponto que a mira aponta a D metros.
    if (DEFAULT_COMBAT_DATA.weapons[me.weapon]?.municao || me.inHand) {
      const D = me.inHand ? DEFAULT_CONSTANTS.throwables.range : 15;
      const fwd = dirFromYaw(this.yaw);
      const right = dirFromYaw(this.yaw - Math.PI / 2);
      return yawTo(me.pos, { x: me.pos.x + right.x * SHOULDER + fwd.x * D, z: me.pos.z + right.z * SHOULDER + fwd.z * D });
    }
    if (buttons & (Buttons.LIGHT | Buttons.HEAVY | Buttons.KICK) && (!this.assist || now > this.assist.until)) {
      let best: FighterSnapshot | null = null;
      let bestScore = Infinity;
      for (const f of this.lastFighters) {
        if (f.team === me.team || f.state === 'ko' || f.state === 'dead' || f.state === 'downed') continue;
        const d = Math.hypot(f.pos.x - me.pos.x, f.pos.z - me.pos.z);
        const off = Math.abs(angleDiff(yawTo(me.pos, f.pos), this.yaw));
        if (d > ASSIST_RANGE || off > ASSIST_HALF_ANGLE) continue;
        const score = off * 2 + d;
        if (score < bestScore) {
          best = f;
          bestScore = score;
        }
      }
      this.assist = best ? { id: best.id, until: now + 450 } : null;
    }
    if (!this.assist || now > this.assist.until) return this.yaw;
    const t = this.lastFighters.find((f) => f.id === this.assist?.id);
    return t ? yawTo(me.pos, t.pos) : this.yaw;
  }

  // ------------------------------------------------------------------ loop

  private resize(): void {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private adaptQuality(fps: number, dt: number): void {
    const next = stepQuality(this.quality, fps, dt);
    const changed = next.level !== this.quality.level;
    this.quality = next;
    if (!changed) return;
    const q = QUALITY_LEVELS[next.level]!;
    this.renderer.setPixelRatio(q.pixelRatio);
    this.resize();
    if (this.sun) this.sun.castShadow = q.shadows;
  }

  private readonly frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.frameMs += (dt * 1000 - this.frameMs) * 0.1;
    if (this.scene && !document.hidden) this.adaptQuality(1000 / this.frameMs, dt);

    // Um input por tick de simulação.
    this.inputAcc += dt * 1000;
    let sends = 0;
    while (this.inputAcc >= TICK_MS && sends < 6) {
      const input = this.buildInput();
      const self = this.predictor?.self;
      this.predPrev = self ? { ...self.pos } : null;
      const seq = this.conn.sendInput(input);
      this.predictor?.applyLocal(seq, input);
      this.inputAcc -= TICK_MS;
      sends++;
    }
    // A correção da predição some em ~150 ms.
    const decay = Math.exp(-dt * 14);
    this.predOffset.x *= decay;
    this.predOffset.z *= decay;
    if (this.inputAcc > TICK_MS * 6) this.inputAcc = 0;

    if (this.tabDownAt && !this.scoreboardShown && now - this.tabDownAt >= 220) {
      this.scoreboardShown = true;
      this.cb.onScoreboard(true);
    }

    const sample = this.conn.sample(now);
    if (!this.scene || !sample || !this.welcome) return;
    const you = this.welcome.you;
    // Você: estado previsto localmente (responde na hora). Os outros: interpolados.
    // No carro não há predição (o servidor dirige): vale a posição do snapshot.
    const predicted = this.predictor?.self?.vehicle ? null : this.predictedSelf(Math.min(1, this.inputAcc / TICK_MS));
    if (predicted) {
      const i = sample.fighters.findIndex((f) => f.id === you);
      if (i >= 0) sample.fighters[i] = predicted;
    }

    this.frameFighters = sample.fighters;
    this.frameSeated = new Set((sample.match.cars ?? []).flatMap((c) => c.seats).filter((id): id is string => !!id));
    // Cria/atualiza/remove bonecos.
    const seen = new Set<string>();
    let me: FighterSnapshot | null = null;
    for (const f of sample.fighters) {
      seen.add(f.id);
      let v = this.views.get(f.id);
      // O primeiro snapshot pode chegar antes do roster: quando o roster chega, remonta com nick e visual.
      const r = this.roster[f.id];
      // O modelo glTF chega depois do primeiro snapshot: quando chega, remonta com ele.
      const key = `${r?.nick ?? ''}|${r?.visual ? JSON.stringify(r.visual) : ''}|${vrmAsset() ? 'vrm' : fighterAsset() ? 'glb' : ''}`;
      if (v && this.viewKeys.get(f.id) !== key) {
        this.scene.remove(v.root);
        v.dispose();
        v = undefined;
      }
      // Sem modelo final ou sem roster (nick e visual), ainda não monta: evita o boneco trocar de cara na hora.
      if (!v && (!this.modelsReady || !r)) {
        if (f.id === you) me = f;
        continue;
      }
      if (!v) {
        v = new CharacterView(f.id, f.team, r?.nick ?? '…', f.id === you, f.team === this.welcome.team, r?.visual);
        this.views.set(f.id, v);
        this.viewKeys.set(f.id, key);
        this.scene.add(v.root);
      }
      const lastPos = this.lastPos.get(f.id);
      const walked = lastPos ? Math.min(2, Math.hypot(f.pos.x - lastPos.x, f.pos.z - lastPos.z)) : 0;
      this.lastPos.set(f.id, { ...f.pos });
      this.stateSounds(f, walked);
      v.update(f, this.camera, dt);
      if (f.id === you) me = f;
    }
    this.lastFighters = sample.fighters;
    // Carros: quem está dentro some (o carro aparece); você, dentro, acompanha o carro desenhado.
    this.cars?.update(sample.match.cars, dt);
    const seated = this.frameSeated;
    const myCar = me && sample.match.cars?.find((c) => c.seats.includes(me!.id));
    const drawn = myCar && this.cars?.drawn(myCar.id);
    if (me && drawn) me.pos = { x: drawn.x, z: drawn.z };
    for (const [id, v] of this.views) v.setLocked(!!me && me.lockTarget === id);
    this.fx?.update(dt);
    this.throwFx?.update(dt, this.conn.latest, this.conn.serverTick(now));
    for (const [id, v] of this.views) {
      // Fora do snapshot: longe (o servidor só manda quem está perto) ou saiu da partida. Longe só
      // esconde (remontar um boneco VRM a cada vez que alguém cruza a borda pesa); saiu, descarta.
      v.root.visible = seen.has(id) && !seated.has(id);
      if (!seen.has(id) && !this.roster[id]) {
        this.scene.remove(v.root);
        v.dispose();
        this.views.delete(id);
        this.viewKeys.delete(id);
      }
    }

    this.meNow = me;

    // Lock-on: a câmera gruda no alvo (o mouse não gira enquanto travado).
    const target = me?.lockTarget ? sample.fighters.find((f) => f.id === me?.lockTarget) : undefined;
    if (me && target) {
      const want = yawTo(me.pos, target.pos);
      let d = (want - this.yaw) % (2 * Math.PI);
      if (d > Math.PI) d -= 2 * Math.PI;
      if (d < -Math.PI) d += 2 * Math.PI;
      this.yaw += d * Math.min(1, dt * 14);
    }

    // Câmera em 3ª pessoa por cima do ombro. V segurado: olha para trás (só a câmera; o boneco segue para a frente).
    if (me && this.map) {
      const viewYaw = this.yaw + (this.keys.has('KeyV') ? Math.PI : 0);
      const fwd = dirFromYaw(viewYaw);
      const right = dirFromYaw(viewYaw - Math.PI / 2);
      // A altura acompanha o pé (teto do carro, pulo), suavizada para não trepidar.
      this.camY += (me.y - this.camY) * Math.min(1, dt * 7);
      // Mirando: câmera chega perto do ombro e o campo de visão fecha (zoom de FPS).
      const aiming = !!(this.mouse & 2) && this.hasGun() && this.inputEnabled;
      this.aimT += ((aiming ? 1 : 0) - this.aimT) * Math.min(1, dt * 12);
      const fov = 65 - 22 * this.aimT;
      if (Math.abs(this.camera.fov - fov) > 0.01) {
        this.camera.fov = fov;
        this.camera.updateProjectionMatrix();
      }
      const dist = CAM_DIST * (1 - 0.5 * this.aimT);
      const pivot = new THREE.Vector3(me.pos.x + right.x * SHOULDER, 1.65 + this.camY, me.pos.z + right.z * SHOULDER);
      const horiz = Math.cos(this.pitch) * dist;
      const cam = new THREE.Vector3(pivot.x - fwd.x * horiz, pivot.y + Math.sin(this.pitch) * dist, pivot.z - fwd.z * horiz);
      cam.x = Math.max(-this.map.halfW + 0.3, Math.min(this.map.halfW - 0.3, cam.x));
      cam.z = Math.max(-this.map.halfD + 0.3, Math.min(this.map.halfD - 0.3, cam.z));
      cam.y = Math.max(0.4 + this.camY, cam.y);
      // Não atravessa paredes: puxa a câmera para antes do primeiro obstáculo entre ela e o jogador.
      const hit = segmentBoxHit(this.map.boxes, pivot, cam);
      if (hit < 1) {
        const t = Math.max(0.12, hit - 0.3 / CAM_DIST);
        cam.lerpVectors(pivot, cam, t);
      }
      this.shake *= Math.pow(0.02, dt);
      cam.x += Math.sin(now * 0.09) * this.shake;
      cam.y += Math.cos(now * 0.11) * this.shake;
      this.camera.position.copy(cam);
      // Sombra: a câmera de sombra (±50 m) acompanha o jogador; o mapa é grande demais para cobrir inteiro.
      if (this.sun) {
        // Preso à grade de texels da sombra: andando, a borda das sombras não tremula.
        const texel = (this.sun.shadow.camera.right - this.sun.shadow.camera.left) / this.sun.shadow.mapSize.x;
        const sx = Math.round(me.pos.x / texel) * texel;
        const sz = Math.round(me.pos.z / texel) * texel;
        this.sun.position.set(sx - 25, 40, sz - 20);
        this.sun.target.position.set(sx, 0, sz);
        this.sun.target.updateMatrixWorld();
      }
      this.camera.lookAt(pivot.x + fwd.x * 3, pivot.y - 0.2, pivot.z + fwd.z * 3);
    }
    this.renderer.render(this.scene, this.camera);
    this.points?.update(sample.match.points, now);
    this.markers?.update(this.camera, me?.pos ?? null, sample.match);
    this.dominationNotices(sample.match);
    this.drawMinimap(me, sample.fighters, sample.match.points);

    // HUD a ~10 Hz (React não precisa de 60 fps).
    this.hudAcc += dt;
    if (this.hudAcc >= 0.1) {
      this.hudAcc = 0;
      const sedes = this.map?.sedes;
      const myTeam = this.welcome.team;
      const inSede = (team: number) => !!(me && sedes?.[team] && inRect(me.pos, sedes[team].area));
      const tick = this.conn.serverTick(now);
      this.cb.onHud({
        connected: true,
        you,
        team: this.welcome.team,
        me,
        match: sample.match,
        fighters: sample.fighters,
        roster: this.roster,
        inOwnSede: inSede(this.welcome.team),
        inEnemySede: !!sedes?.some((sd) => sd.team !== myTeam && inSede(sd.team)),
        respawnIn: me && (me.state === 'ko' || me.state === 'dead') ? Math.max(0, (me.koTick + sample.match.respawnTicks - tick) / 60) : null,
        pointerLocked: document.pointerLockElement === this.canvas,
        aiming: this.aimT > 0.5,
        lockTargetNick: target ? this.name(target.id) : null,
        rtt: this.conn.rtt,
        perf: import.meta.env.DEV
          ? {
              fps: Math.round(1000 / this.frameMs),
              ms: this.frameMs,
              calls: this.renderer.info.render.calls,
              tris: this.renderer.info.render.triangles,
              quality: this.quality.level,
            }
          : null,
        ...this.contextHints(me, sample.fighters, sample.match.points, sample.match.capturing),
        muted: isMuted(),
        musicOn: isMusicOn(),
      });
      // Música: mais intensa com briga perto e no último minuto.
      const near = me ? sample.fighters.filter((f) => f.team !== me.team && Math.hypot(f.pos.x - me.pos.x, f.pos.z - me.pos.z) < 8).length : 0;
      const lastMinute = sample.match.ticksLeft !== null && sample.match.ticksLeft < 60 * 60;
      setMusicIntensity(Math.min(1, near * 0.25 + (lastMinute ? 0.5 : 0)));
    }
  };
}
