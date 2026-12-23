import {
  angleDiff,
  AVENIDAS,
  CALCADA,
  CITY_SEDES,
  cityBlocks,
  ORLA,
  REGIOES,
  RUAS_NS,
  type Torcida,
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
  groundHeight,
  inRect,
  mapCollision,
  type GameMap,
  type MatchEvent,
  type MatchResult,
  type MatchSnapshotInfo,
  Predictor,
  sedeFacing,
  segmentBoxHit,
  throwLanding,
  SHOT_FROM_Y,
  SHOT_TO_Y,
  simSedes,
  type RosterEntry,
  type TeamSide,
  TICK_MS,
  TICK_RATE,
  toSnapshot,
  TORCIDAS,
  type Vec2,
  vehicleSpec,
  yawTo,
  EMOTE_NOMES,
  EMOTES,
  type VehicleKind,
} from '@torcidas/shared';
import * as THREE from 'three';
import { CharacterView } from './character';
import { fighterAsset } from './fighterModel';
import { loadVrmModel, vrmAsset } from './vrmFighter';
import { CombatFx, type ComicStyle, pointScale } from './fx';
import { ArmasChao } from './armasChao';
import { aimDistance, shotLength, ThrowFx } from './throwFx';
import { ScreenMarkers } from './markers';
import { CONTEST_COLOR, ControlPoints, POINT_COLORS } from './points';
import { GameConnection, type Welcome } from './net';
import { pixelRatioFor, QUALITY_LEVELS, type QualityState, stepQuality } from './quality';
import { waterTime } from './water';
import { aplicarHora, bakeEnvironment, CICLO_S, followSun, horaFixa, SHADOW_FOOT, SHADOW_HELI, setShadowArea, type SkyRig } from './sky';
import { cadeirasVisiveis } from './arquibancada';
import { buildScene } from './scene';
import { CarViews } from './carViews';
import { initialsOf, inkOn, SHIELD } from '../ui/kit';
import { cantoDe, cenaDaPartida, fimDaMusica, setMusica, startMusic, stopMusic, toggleMusic, isMusicOn } from './music';
import { type HitMaterial, isMuted, playSound, setLoopParam, type SoundName, setMuted, startLoop, stopAllLoops, stopLoop } from './sfx';
import { pesadoVindo, comboPitch, heartBpm, type Perigo, perigo, reduceFlashes } from './feedback';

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
  /** Dentro de veículo (não domina). */
  inVehicle: boolean;
  pointerLocked: boolean;
  /** Mirando com arma de fogo (botão direito): a mira da tela fecha. */
  aiming: boolean;
  lockTargetNick: string | null;
  rtt: number;
  /** Desempenho (só em dev): FPS, tempo de frame, draw calls, triângulos e nível de qualidade. */
  perf: { fps: number; ms: number; calls: number; tris: number; quality: number } | null;
  /** Dicas de contexto (E: entrar no carro, 1: curativo...). */
  prompts: string[];
  warnings: string[];
  muted: boolean;
  musicOn: boolean;
  /** "Você está morrendo" (com histerese) e o ritmo do coração, para a borda vermelha. */
  danger: Perigo;
  bpm: number;
}

export interface FeedEntry {
  id: number;
  text: string;
  mine: boolean;
  from?: { nick: string; team: TeamSide; toTeam: boolean };
}

export type WheelKind = 'arma' | 'emote';

export type HitMark = 'normal' | 'forte' | 'ko';

export interface EngineCallbacks {
  onHud(h: HudState): void;
  /** Feed do topo: sistema (nocautes, dominações) ou chat de jogador (`from`). */
  onFeed(e: FeedEntry): void;
  onHitFrom(angleRad: number, damage: number): void;
  /** Você acertou alguém: marca na mira. */
  onHitMark(kind: HitMark): void;
  onBuyResult(ok: boolean, item: string, reason?: string): void;
  onMatchEnd(r: MatchResult): void;
  onToggleShop(): void;
  /** E na garagem da sede: abre o menu de veículos. */
  onGarage?(): void;
  /** B segurado: mapa inteiro no meio da tela. */
  onBigMap?(show: boolean): void;
  /** Apertou 1–5 ou girou a roda do mouse: a barra de itens aparece por uns segundos. */
  onHotbar?(): void;
  /** Z segurado: roda de armas. Direção do mouse acumulada; null = fechou (commit = soltou a tecla). */
  /** Roda segurada (Z = armas, T = provocações): posição do mouse; soltar manda `commit`. */
  onWheel(v: { x: number; y: number } | null, commit: boolean, kind: WheelKind): void;
  /** Tab segurado: placar. */
  onScoreboard(show: boolean): void;
  /** O jogador soltou o mouse (Esc com pointer lock): abre o menu. */
  onMenu(): void;
  onClose(reason: string, code: number): void;
  /** Aviso grande no alto da tela (dominação, renda). */
  onNotice?(text: string, kind: 'ally' | 'enemy' | 'cash'): void;
  /** Momento de tela: cura (flash verde na borda) e fúria pronta (faixa "FÚRIA PRONTA · B"). */
  onPulse?(kind: 'heal' | 'furyReady'): void;
  /** Letreiro grande no meio da tela (sequência de nocautes, captura). */
  onBanner?(text: string, kind: 'streak' | 'capture'): void;
}

/** Letreiro da sequência de nocautes sem morrer (índice = nocautes). */
const STREAK = [null, null, 'DUPLO!', 'TRIPLO!', 'IMPARÁVEL!'] as const;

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
/** Distância da câmera em cada veículo (m): tem que caber ele inteiro e a rua em volta. */
const RIDE_CAM: Record<VehicleKind, number> = { bicicleta: 6.5, moto: 7.5, carro: 10.5, van: 12.5, tanque: 12.5, helicoptero: 15 };

/** Textos do E perto/dentro de cada veículo. */
const VEICULO: Record<VehicleKind, { dirigir: string; carona: string; sair: string }> = {
  carro: { dirigir: 'E: dirigir o carro', carona: 'E: pegar carona', sair: 'E: sair do carro' },
  moto: { dirigir: 'E: pilotar a moto', carona: 'E: ir na garupa', sair: 'E: descer da moto' },
  bicicleta: { dirigir: 'E: pedalar a bicicleta', carona: 'E: pedalar a bicicleta', sair: 'E: descer da bicicleta' },
  van: { dirigir: 'E: dirigir a Kombi', carona: 'E: entrar na Kombi', sair: 'E: sair da Kombi' },
  tanque: { dirigir: 'E: pilotar o tanque', carona: 'E: subir no tanque', sair: 'E: sair do tanque' },
  helicoptero: { dirigir: 'E: pilotar o helicóptero', carona: 'E: embarcar no helicóptero', sair: 'E: descer do helicóptero' },
};
/** Raio, em metros, que o minimapa mostra em volta do jogador. */
const MINIMAP_VIEW = 38;

/** Minimapa no canto (px) e largura do mapa inteiro (px). */
const MINI_W = 300;
const MINI_H = 210;
const BIG_W = 1400;
/** Faixa de mar acima da areia e margem nas outras bordas do mapa inteiro (m). */
const BIG_SEA = 16;
const MAP_PAD = 4;
/** Moldura dos quarteirões no mapa inteiro, por região. */
const REGIAO_COR: Record<string, string> = { 'Beira-Mar': '#4cc3e0', Paracuru: '#f2c230', Caucaia: '#ef6f5a', Aquiraz: '#4fc27a', Pacajus: '#f08c2e' };
/** Mundo -> pixels do chão pré-desenhado. */
interface MapProj {
  sx: number;
  x(x: number): number;
  z(z: number): number;
}

/** Etiqueta arredondada centrada em (x, y). */
function pill(g: CanvasRenderingContext2D, text: string, x: number, y: number, bg: string, ink: string, size: number): void {
  g.font = `800 ${size}px 'Archivo', sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const w = g.measureText(text).width + 16;
  const h = size + 10;
  g.beginPath();
  g.roundRect(x - w / 2, y - h / 2, w, h, h / 2);
  g.fillStyle = bg;
  g.fill();
  g.fillStyle = ink;
  g.fillText(text, x, y + 0.5);
}

/** Pino de dominação: círculo branco com a bandeira na cor do dono. */
function flagPin(g: CanvasRenderingContext2D, x: number, y: number, flag: string): void {
  g.beginPath();
  g.arc(x, y, 12, 0, Math.PI * 2);
  g.fillStyle = '#fff';
  g.fill();
  g.strokeStyle = '#141821';
  g.lineWidth = 2.5;
  g.stroke();
  g.beginPath();
  g.moveTo(x - 4, y + 6);
  g.lineTo(x - 4, y - 6);
  g.lineTo(x + 4, y - 3);
  g.lineTo(x - 4, y);
  g.fillStyle = flag;
  g.strokeStyle = flag;
  g.lineWidth = 1.8;
  g.lineJoin = 'round';
  g.fill();
  g.stroke();
}

/** Escudo da torcida no canvas (mesmo desenho do Badge do kit), canto superior esquerdo em (x, y). */
function crest(g: CanvasRenderingContext2D, t: Torcida, x: number, y: number, w: number): void {
  const [a, b] = t.cores;
  const shield = new Path2D(SHIELD);
  g.save();
  g.translate(x, y);
  g.scale(w / 100, w / 100);
  g.fillStyle = a;
  g.fill(shield);
  g.fillStyle = b;
  g.fillRect(4, 4, 92, 24);
  g.beginPath();
  [50, 9, 52, 14, 57.5, 14.3, 53.2, 17.6, 54.6, 23, 50, 20, 45.4, 23, 46.8, 17.6, 42.5, 14.3, 48, 14].forEach((v, i, s) => i % 2 === 0 && g.lineTo(v, s[i + 1]!));
  g.fillStyle = a;
  g.fill();
  g.strokeStyle = b;
  g.lineWidth = 5;
  g.stroke(shield);
  g.font = "400 42px 'Anton', sans-serif";
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.fillStyle = inkOn(a);
  g.fillText(initialsOf(t), 50, 82);
  g.restore();
}
const SHOULDER = 0.7;
/** Giro vertical da câmera (rad): de quase reto para cima a quase reto para baixo. */
const PITCH_MIN = -0.9;
const PITCH_MAX = 1.4;
const FP_KEY = 'torcidas.primeiraPessoa';
/** Estados em que a 1ª pessoa sai (o corpo cai ou voa e a câmera nos olhos enjoa). */
const FP_OFF_STATES = new Set(['knockdown', 'getup', 'ko', 'dead', 'traverse']);
/** Assistência de mira (sem lock-on): alcance e meia-abertura do cone. */
const ASSIST_RANGE = 3;
const ASSIST_HALF_ANGLE = (35 * Math.PI) / 180;
/** Números de golpes entre outros jogadores só aparecem perto de você. */
const OTHERS_FX_RANGE = 20;

/** Renderizador do jogo (o modo `?shot` usa o mesmo, para os prints medirem o que o jogador vê). */
/** Plano próximo da câmera (m): com a câmera nunca a menos de ~0,4 m de nada, 0,2 dá folga de precisão ao chão. */
export const NEAR = 0.2;

export function createRenderer(canvas: HTMLCanvasElement): THREE.WebGLRenderer {
  // Profundidade normal: o chão tem camadas com folga de 2 cm (scene.ts, LAYER) e o near é 0,2 m.
  const r = new THREE.WebGLRenderer({ canvas, antialias: true });
  r.shadowMap.enabled = true;
  r.shadowMap.type = THREE.PCFShadowMap; // o PCFSoft saiu do three (0.186 já trocava por este, com aviso)
  // Cor de cinema (ACES) e saída sRGB: mais contraste e cor sem custo por frame.
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.outputColorSpace = THREE.SRGBColorSpace;
  return r;
}

export class GameEngine {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly camera = new THREE.PerspectiveCamera(65, 1, NEAR, 300);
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
  private rig: SkyRig | null = null;
  /** Hora travada por `?hora=` ou pelo painel de dev; null = ciclo. */
  private hora: number | null = null;
  private welcomeTick = 0;
  /** Tecla P: câmera nos olhos (a pé). Carro, caído e KO voltam sozinhos para a 3ª pessoa. */
  private firstPerson = localStorage.getItem(FP_KEY) === '1';
  /** 1ª pessoa valendo neste frame. */
  private fpNow = false;
  private shake = 0;
  /** Dona da sede sob invasão, para avisar quando a defesa segura. */
  private sedeInvadida: TeamSide | undefined;
  /** Pulso de zoom da câmera (acerto na fúria), decai até 0. */
  private furyPulse = 0;
  /** Estado do feedback de vida: perigo atual, vida do frame anterior e a marca do próximo "tick" de cura. */
  private danger: Perigo = 0;
  private lastHp = -1;
  private healMark = 0;
  private healTicks = 0;
  private feedId = 0;
  // Input.
  private readonly keys = new Set<string>();
  private mouse = 0;
  private latch = 0;
  private tabDownAt = 0;
  private scoreboardShown = false;
  private sens = readSens();
  /** 0..1: transição da câmera para a mira (aproxima e fecha o campo de visão). */
  private aimT = 0;
  /** Distância da câmera, suavizada (entrar e sair de veículo). */
  private camFar = CAM_DIST;
  /** Roda de itens aberta: vetor do mouse (a câmera não gira enquanto isso). */
  private wheel: { x: number; y: number } | null = null;
  private wheelKind: WheelKind = 'arma';
  inputEnabled = true;
  private readonly cleanup: (() => void)[] = [];
  /** Estado anterior de cada lutador, para disparar sons de assobio, passos, pulo e aterrissagem. */
  private camY = 0;
  private readonly prev = new Map<string, { move: string | null; stateTick: number; y: number; air: boolean; step: number; state: string; water?: FighterSnapshot['water'] }>();
  private meNow: FighterSnapshot | null = null;
  // Predição do próprio lutador.
  private predictor: Predictor | null = null;
  /** Colisão que a predição usa (a sede invadida muda nela). */
  private solids: ReturnType<typeof mapCollision> | null = null;
  private predPrev: Vec2 | null = null;
  /** Correção visual: erro de reconciliação que decai em vez de "teleportar". */
  private predOffset = { x: 0, z: 0 };
  private minimap: HTMLCanvasElement | null = null;
  /** Chão pré-desenhado do minimapa e do mapa inteiro (o do mapa inteiro só na primeira vez que abre). */
  private miniBase: HTMLCanvasElement | null = null;
  private bigBase: HTMLCanvasElement | null = null;
  private readonly lastPos = new Map<string, Vec2>();
  private fx: CombatFx | null = null;
  private cars: CarViews | null = null;
  private throwFx: ThrowFx | null = null;
  private armasChao: ArmasChao | null = null;
  /** Rivais com pesado vindo em você, já avisados neste golpe. */
  private readonly pesados = new Set<string>();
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
  private shadowFrame = 0;
  /** Soco de zoom do hitstop (decai), câmera lenta do seu nocaute (s restantes), sequência de nocautes. */
  private hitPunch = 0;
  private slowmo = 0;
  private streak = 0;
  /** Nocauteados voando: rastro até o instante (ms). */
  private readonly flying = new Map<string, number>();
  private closeDev: (() => void) | null = null;
  /** F2 soltou o mouse: não é o Esc, não abre o menu. */
  private devSolta = false;
  /** B segurado: minimapa vira o mapa inteiro. */
  private bigMap = false;

  /** Fecha o mapa inteiro (Esc). Devolve se estava aberto. */
  closeBigMap(): boolean {
    if (!this.bigMap) return false;
    this.bigMap = false;
    this.cb.onBigMap?.(false);
    return true;
  }
  /** Seu veículo desenhado (predição suavizada), quando você dirige. */
  private carVis: { id: string; x: number; z: number; y: number; yaw: number } | null = null;
  /** Último movimento do mouse: dentro do veículo, a câmera volta para trás dele quando o mouse para. */
  private mouseAt = 0;
  /** E segurado valendo como entrar/sair do veículo (decidido no keydown). */
  private carKey = false;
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
    this.renderer = createRenderer(canvas);
    this.conn = new GameConnection(url, ticket, {
      onWelcome: (w) => this.onWelcome(w),
      onRoster: (players) => {
        this.roster = Object.fromEntries(players.map((p) => [p.id, p]));
      },
      onEvents: (ev) => this.onEvents(ev),
      onChat: (m) => {
        if (!this.welcome) return;
        this.cb.onFeed({ id: ++this.feedId, text: m.text, mine: m.team === this.welcome.team, from: { nick: m.nick, team: m.team, toTeam: m.toTeam } });
      },
      onBuyResult: (ok, item, reason) => {
        playSound(ok ? 'buy' : 'deny', { volume: 0.7 });
        cb.onBuyResult(ok, item, reason);
      },
      onMatchEnd: (r) => {
        this.fireworks(8);
        fimDaMusica(r.winner === null ? null : r.winner === this.welcome?.team, r.winner);
        cb.onMatchEnd(r);
      },
      onSnapshot: (tick, ackSeq, self, fighters) => this.reconcile(tick, ackSeq, self, fighters),
      onClose: (reason, code) => cb.onClose(reason, code),
    });
    this.bindInput();
    this.resize();
    // Nomes do mapa inteiro saem na fonte certa: redesenha depois que as fontes carregarem.
    void document.fonts?.ready.then(() => (this.bigBase = null));
    this.raf = requestAnimationFrame(this.frame);
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    this.conn.close();
    for (const f of this.cleanup) f();
    for (const v of this.views.values()) v.dispose();
    this.fx?.dispose();
    this.throwFx?.dispose();
    this.armasChao?.dispose();
    this.points?.dispose();
    this.markers?.dispose();
    this.cars?.dispose();
    this.closeDev?.();
    this.renderer.dispose();
    stopMusic();
    stopAllLoops();
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
  }

  /** Onde desenhar os marcadores de dominação (chamar antes do welcome). */
  setMarkerLayer(el: HTMLElement | null): void {
    this.markerLayer = el;
  }

  /** Avisos grandes: começou a dominar, local seu sob ataque. */
  /** Provocação começando: a sua vira aviso; a de inimigo perto, um alerta com o nome dele. */
  private emoteNotice(f: FighterSnapshot, nick: string | undefined): void {
    if (!f.emote) {
      this.emoting.delete(f.id);
      return;
    }
    if (this.emoting.has(f.id)) return;
    this.emoting.add(f.id);
    const name = EMOTE_NOMES[f.emote] ?? 'provocação';
    if (f.id === this.welcome?.you) this.cb.onNotice?.(`Provocando: ${name}`, 'ally');
    else if (this.meNow && f.team !== this.welcome?.team && Math.hypot(f.pos.x - this.meNow.pos.x, f.pos.z - this.meNow.pos.z) < 20) {
      this.cb.onNotice?.(`${nick ?? 'Inimigo'} está te provocando (${name})`, 'enemy');
    }
  }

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

  private lastEmote: string = '';
  /** Quem já estava provocando (para avisar só quando começa). */
  private emoting = new Set<string>();

  /** Manda uma mensagem no chat (todos ou só a sua torcida). */
  say(text: string, toTeam: boolean): void {
    this.conn.chat(text, toTeam);
  }

  garage(kind: 'moto' | 'carro'): void {
    this.conn.garage(kind);
  }

  buy(item: string): void {
    this.conn.buy(item);
  }

  equip(item: string): void {
    this.conn.equip(item);
  }

  /** Provocação escolhida na roda; sem escolha, sorteia (nunca a mesma duas vezes seguidas). O servidor só aceita parado. */
  emote(id?: string): void {
    const pool = EMOTES.filter((x) => x !== this.lastEmote);
    this.lastEmote = id && (EMOTES as readonly string[]).includes(id) ? id : (pool[Math.floor(Math.random() * pool.length)] ?? EMOTES[0]);
    this.conn.emote(this.lastEmote);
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

  /** Dia e noite pelo relógio do servidor: todos na partida veem a mesma hora. */
  private passarHora(now: number): void {
    if (!this.rig || !this.scene) return;
    // Antes do primeiro snapshot o relógio é 0: vale o tick das boas-vindas.
    const tick = Math.max(this.welcomeTick, this.conn.serverTick(now));
    aplicarHora(this.rig, this.scene, this.renderer, this.hora ?? tick / TICK_RATE / CICLO_S);
  }

  /** Painel de dev (F2 no `pnpm dev`, ou `?dev`): comandos da partida, cor e luz ao vivo. */
  private openDev(): void {
    const { scene, rig } = this;
    if (!scene || !rig) return;
    void import('./devPanel').then((m) => {
      if (this.scene === scene && !this.closeDev) this.closeDev = m.openDevPanel(this.renderer, scene, rig, (cmd, kind) => this.conn.dev(cmd, kind));
    });
  }

  private onWelcome(w: Welcome): void {
    this.welcome = w;
    this.map = generateMap(w.seed, w.mapSize, w.teams);
    const { scene, sun, rig } = buildScene(this.map, w.team);
    bakeEnvironment(this.renderer, scene);
    this.rig = rig;
    this.hora = horaFixa();
    this.welcomeTick = w.tick;
    this.passarHora(performance.now());
    // ?dev: painel de cor e luz ao vivo (import dinâmico, fora do bundle de produção).
    const devAberto = !!this.closeDev || new URLSearchParams(location.search).has('dev');
    this.closeDev?.();
    this.closeDev = null;
    this.scene = scene;
    this.sun = sun;
    if (devAberto) this.openDev();
    sun.castShadow = QUALITY_LEVELS[this.quality.level]!.shadows;
    this.fx?.dispose();
    this.fx = new CombatFx(scene);
    this.cars?.dispose();
    this.cars = new CarViews(scene, this.map?.boxes ?? [], this.fx);
    this.throwFx = new ThrowFx(scene);
    this.armasChao = new ArmasChao(scene);
    this.points?.dispose();
    this.points = new ControlPoints(scene, this.map, w.team);
    this.markers?.dispose();
    this.markers = this.markerLayer ? new ScreenMarkers(this.markerLayer, this.map, w.team) : null;
    this.yaw = sedeFacing(this.map, w.team);
    this.predictor = new Predictor(w.you, {
      sedes: simSedes(this.map),
      arenaHalfSize: Math.max(this.map.halfW, this.map.halfD, this.map.northZ ?? 0),
      collision: (this.solids = mapCollision(this.map)),
    });
    this.miniBase = null;
    this.bigBase = null;
    startMusic();
  }

  setMinimapCanvas(c: HTMLCanvasElement | null): void {
    this.minimap = c;
  }

  private reconcile(tick: number, ackSeq: number, self: Fighter | undefined, fighters: FighterSnapshot[]): void {
    const p = this.predictor;
    if (!p || !self) return;
    const ativo = this.conn.latest?.match.points[0]?.id;
    if (this.solids) this.solids.sedeAberta = this.map?.controlPoints.find((c) => c.id === ativo)?.sede;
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
    // Provocação só existe no servidor: vem do último snapshot dele.
    snap.emote = this.conn.latest?.fighters.get(f.id)?.emote ?? null;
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

  /** Última coisa que você tinha na mão (som de sacar). */
  private heldId: string | null = null;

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

  /** Mapa da cidade (tem bairros e avenidas para o cartão de local). */
  get isCity(): boolean {
    return this.map?.size === 'cidade';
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
          const fury = !!snap?.fighters.get(e.attacker)?.furyMode;
          this.damageFx(e.target, e.damage, e.target === you ? 'taken' : e.attacker === you ? (fury ? 'fury' : crit ? 'crit' : 'dealt') : 'other', mine);
          this.sparkFx(e.target, fury ? '#ff4d3a' : crit ? '#ffb020' : '#ffd27a', crit ? 24 : 14, mine);
          const heavy = e.knockdown || e.damage >= 15;
          // Golpe pesado: rastro de brasa do atacante até o alvo.
          if (heavy && (mine || this.nearMe(e.target))) {
            const a = this.views.get(e.attacker)?.root.position;
            const b = this.views.get(e.target)?.root.position;
            if (a && b) this.fx?.trail(a, b, fury ? '#ff3b2f' : '#ffb84a');
          }
          if (!mine) break;
          this.comicFx(e.target, crit ? 'heavy' : heavy ? 'heavy' : 'hit', e.knockdown ? 'BAM!' : heavy ? 'POW!' : e.counter ? 'CRACK!' : ['PÁ!', 'TUM!', 'SOC!'][Math.floor(Math.random() * 3)]!, heavy ? 1.3 : 1);
          this.sfxAt(heavy ? 'heavyHit' : 'hit', posOf(e.target), this.materialOf(e.attacker));
          if (e.attacker === you) this.cb.onHitMark(crit ? 'forte' : 'normal');
          if (e.furyCombo && e.attacker === you) this.furyHitFx(e.target, e.furyCombo);
          // Tremida proporcional ao golpe (dano e derrubada); "reduzir flashes" deixa bem mais leve.
          this.shake = Math.max(this.shake, Math.min(0.5, 0.08 + e.damage * 0.012 + (e.knockdown ? 0.15 : 0)) * (reduceFlashes() ? 0.3 : 1));
          // Hitstop também na câmera: um soco de zoom curtinho.
          if (!reduceFlashes()) this.hitPunch = Math.min(1, 0.4 + e.damage / 30);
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
          if (e.fighter !== you) break;
          playSound('heal', { volume: 0.7 });
          this.healFx(e.amount);
          break;
        case 'pointCaptured': {
          const mine = e.team === this.welcome?.team;
          feed(`${mine ? 'Seu time' : 'O rival'} dominou ${this.dominacao(e.point)}`, e.by.includes(you));
          if (e.by.includes(you)) playSound('buy', { volume: 0.8 });
          if (mine) {
            // Captura vira festa: confete e fogos na cor do time, letreiro grande.
            const cores = TORCIDAS[e.team]?.cores ?? ['#ffffff', '#ffd23f'];
            const cp = this.map?.controlPoints.find((d) => d.id === e.point)?.label;
            if (cp) this.fx?.confetti(new THREE.Vector3(cp.x, 1.5, cp.z), [cores[0], cores[1], '#ffffff']);
            this.fireworks(4, [cores[0], cores[1]]);
            this.cb.onBanner?.(`${this.dominacao(e.point).toUpperCase()} É NOSSA!`, 'capture');
          }
          break;
        }
        case 'income':
          // Rei do Morro: sem loja, o dinheiro não serve para nada e não aparece.
          if (e.team === this.welcome?.team && this.map?.size !== 'morro') {
            this.cb.onNotice?.(`+$${e.amount} de renda · ${e.points} ${e.points === 1 ? 'dominação' : 'dominações'}`, 'cash');
            playSound('buy', { volume: 0.35 });
          }
          break;
        case 'pointMoved': {
          const sede = this.map?.controlPoints.find((d) => d.id === e.point)?.sede;
          const defendida = this.sedeInvadida;
          this.sedeInvadida = sede;
          if (sede === undefined && defendida !== undefined) this.cb.onBanner?.(defendida === this.welcome?.team ? 'BASE DEFENDIDA!' : 'ELES SEGURARAM: FALTA 1 PARA VOLTAR', 'capture');
          else this.cb.onBanner?.(sede === undefined ? `DOMINAÇÃO MUDOU: ${this.dominacao(e.point).toUpperCase()}` : sede === this.welcome?.team ? 'INVASÃO: DEFENDA A BASE!' : 'INVASÃO: TOME A BASE DELES!', 'capture');
          playSound(sede === undefined ? 'uiOk' : 'shout', { volume: 1.2 });
          break;
        }
        case 'pointLost':
          feed(`${e.team === this.welcome?.team ? 'Seu time perdeu' : 'O rival perdeu'} ${this.dominacao(e.point)}`, e.team === this.welcome?.team);
          break;
        case 'ko': {
          const mine = e.target === you || e.killer === you || e.assists.includes(you);
          feed(`${e.killer ? this.name(e.killer) : 'a sede'} nocauteou ${this.name(e.target)}`, mine);
          if (mine) this.flying.set(e.target, performance.now() + 700);
          if (e.target === you) this.streak = 0;
          if (e.killer === you) {
            this.cb.onHitMark('ko');
            // Nocaute seu: câmera lenta curtinha (só aqui), "KABUM!" e a sequência de nocautes.
            if (!reduceFlashes()) this.slowmo = 0.3;
            this.comicFx(e.target, 'boom', 'KABUM!', 2.2);
            const word = STREAK[Math.min(++this.streak, STREAK.length - 1)];
            if (word) {
              this.cb.onBanner?.(word, 'streak');
              playSound('shout', { volume: 1.1 });
            }
          }
          if (e.killer === you && this.meNow?.furyMode) this.furyFinisher(e.target);
          else if (mine) {
            playSound('ko', { volume: 1.1 });
            this.comicFx(e.target, 'ko', 'K.O.!', 1.6);
          }
          break;
        }
        case 'furyReady':
          if (e.fighter !== you) break;
          playSound('furyReady');
          this.cb.onPulse?.('furyReady');
          break;
        case 'furyStart': {
          const mine = e.fighter === you || e.hit.includes(you);
          if (mine) playSound('special', { volume: 1.2 });
          this.sfxAt('guardbreak', posOf(e.fighter));
          if (e.fighter === you) this.shake = Math.max(this.shake, 0.4);
          if (mine) feed(`${this.name(e.fighter)} soltou a FÚRIA${e.hit.length ? ` e derrubou ${e.hit.length}` : ''}!`, mine);
          break;
        }
        case 'furyEnd':
          if (e.fighter === you) playSound('comboBreak');
          break;
        case 'throw':
          this.sfxAt('whoosh', posOf(e.fighter), undefined, 0.9);
          this.views.get(e.fighter)?.playThrow();
          break;
        case 'carDestroyed': {
          // Carro/moto que quebrou ou afogou: estoura onde estava no último snapshot.
          const car = this.conn.latest?.match.cars?.find((c) => c.id === e.car);
          if (!car) break;
          this.throwFx?.explode(car);
          this.cars?.debris(car);
          this.sfxAt('explosion', car, undefined, 1.4);
          break;
        }
        case 'explosion': {
          const mine = e.fighter === you || e.hit.includes(you);
          this.throwFx?.explode(e.pos);
          // Canhão: coice da torre e fumaça na boca do tanque de quem atirou.
          if (e.fonte === 'canhao') {
            const tank = this.conn.latest?.match.cars?.find((c) => c.kind === 'tanque' && c.seats.includes(e.fighter));
            if (tank) this.cars?.recoil(tank.id);
          }
          this.sfxAt('explosion', e.pos, undefined, 1.4);
          this.fx?.comic(new THREE.Vector3(e.pos.x, 2.2, e.pos.z), 'KABUM!', 'boom', 1.8);
          if (mine) playSound('special', { volume: 1.1 });
          const what = e.fonte === 'canhao' ? 'Canhão do tanque de' : e.fonte === 'queda' ? 'Helicóptero de' : 'Bomba de';
          feed(`${what} ${this.name(e.fighter)}${e.fonte === 'queda' ? ' caiu' : ''}${e.hit.length ? ` derrubou ${e.hit.length}` : ''}`, mine);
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
        case 'armaPega': {
          const nome = DEFAULT_COMBAT_DATA.weapons[e.arma]?.nome ?? e.arma;
          if (e.fighter === you) {
            playSound('sacar', { volume: 1.2 });
            this.cb.onBuyResult(true, e.arma);
          } else feed(`${this.name(e.fighter)} pegou: ${nome}`, false);
          break;
        }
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
  private damageFx(target: string, amount: number, kind: 'dealt' | 'crit' | 'fury' | 'taken' | 'chip' | 'bleed' | 'other', mine: boolean): void {
    const v = this.views.get(target);
    if (!this.fx || !v || (!mine && !this.nearMe(target))) return;
    const n = Math.max(1, Math.round(amount));
    const styles = {
      dealt: { color: '#ffe14d', size: 1, opacity: 1 },
      crit: { color: '#ffb020', size: 1.4, opacity: 1 },
      fury: { color: '#ff3b3b', size: 1.5, opacity: 1 },
      taken: { color: '#ff4d5e', size: 1.1, opacity: 1 },
      chip: { color: '#9aa3ad', size: 0.8, opacity: mine ? 1 : 0.55 },
      bleed: { color: '#c0263f', size: 0.65, opacity: mine ? 1 : 0.55 },
      other: { color: '#d6dbe2', size: 0.7, opacity: 0.55 },
    } as const;
    this.fx.number(v.root, kind === 'crit' || kind === 'fury' ? `${n}!` : String(n), styles[kind]);
  }

  private comicFx(target: string, style: ComicStyle, word: string, size: number): void {
    const v = this.views.get(target);
    if (!this.fx || !v) return;
    this.fx.comic(v.root.position.clone().setY(v.root.position.y + 2.3), word, style, size);
  }

  /** Acerto seu na fúria: tom sobe meio tom por acerto, coro no 3º/5º/8º, rajada com "TOMA!" do 4º em diante. */
  private furyHitFx(target: string, n: number): void {
    playSound('furyHit', { pitch: comboPitch(n) });
    if (n === 3) playSound('furyStinger1');
    else if (n === 5) playSound('furyStinger2');
    else if (n === 8) playSound('furyStinger3');
    if (n >= 4) {
      playSound('furyRush', { pitch: comboPitch(n) });
      playSound('toma', { volume: 0.9, pitch: 1 + Math.min(n - 4, 8) * 0.05 });
      this.comicFx(target, 'boom', n % 2 ? 'POW POW!' : 'POW POW POW!', 1.1 + Math.min(n, 12) * 0.05);
    }
    if (!reduceFlashes()) this.furyPulse = 1;
  }

  /** Nocaute (ou derrubada) que você deu na fúria: silêncio de 150 ms, "TOMAAA!" e explosão de grave. */
  private furyFinisher(target: string): void {
    playSound('furyKo', { volume: 1.1 });
    this.comicFx(target, 'ko', 'K.O.!', 1.9);
    this.shake = Math.max(this.shake, 0.5);
  }

  /** Cura sua: número verde subindo e flash verde na borda (no HUD). */
  private healFx(amount: number): void {
    const v = this.welcome ? this.views.get(this.welcome.you) : undefined;
    if (this.fx && v) this.fx.number(v.root, `+${Math.round(amount)}`, { color: '#5dff7a', size: 1.2, opacity: 1 });
    this.cb.onPulse?.('heal');
  }

  /**
   * Feedback de vida a cada frame: alarme + coração com histerese, "tick" da regeneração
   * na sede (+10 de vida), alívio ao sair do perigo e o zumbido da fúria pronta. Sem alocar.
   */
  private lifeFeedback(me: FighterSnapshot | null, inOwnSede: boolean): void {
    const max = DEFAULT_COMBAT_DATA.constants.maxHp;
    const alive = !!me && me.state !== 'ko' && me.state !== 'dead';
    if (!me || !alive) {
      if (this.danger) stopLoop('alarm');
      stopLoop('heartbeat');
      stopLoop('furyHum');
      this.danger = 0;
      this.lastHp = -1;
      return;
    }
    {
      const prev = this.danger;
      this.danger = perigo(me.hp, max, prev);
      if (this.danger) {
        startLoop('alarm');
        startLoop('heartbeat');
        setLoopParam('alarm', this.danger === 2 ? 1.6 : 1);
        setLoopParam('heartbeat', heartBpm(me.hp, max));
      } else if (prev) {
        stopLoop('alarm', 0.4);
        stopLoop('heartbeat', 0.4);
        if (me.hp > this.lastHp && this.lastHp >= 0) playSound('relief');
      }
    }
    // Regeneração na sede: um "tick" a cada +10 de vida (a vida prevista oscila na reconciliação: a marca desce junto).
    // Pulo grande (curativo, bandagem) não conta: já tem o som próprio.
    if (this.lastHp < 0 || me.hp < this.healMark || me.hp - this.lastHp > 3 || !inOwnSede || me.hp >= max) {
      this.healMark = me.hp;
      this.healTicks = 0;
    } else if (me.hp >= this.healMark + 10) {
      this.healMark = me.hp;
      playSound('healTick', { pitch: 1 + Math.min(this.healTicks++, 8) * 0.04 });
    }
    this.lastHp = me.hp;
    if (me.fury >= DEFAULT_COMBAT_DATA.constants.fury.max && !me.furyMode) startLoop('furyHum');
    else stopLoop('furyHum', 0.5);
  }

  /** Festa da torcida: rojões saem da borda do estádio e estouram no céu. Só visual + som. */
  private fireworks(n: number, colors: readonly string[] = ['#ffd23f', '#ff4d5e', '#4dd2ff', '#7dff6a', '#ffffff', '#ff8af0']): void {
    const st = this.map?.stadium;
    if (!this.fx || !st) return;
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
    const p = this.prev.get(f.id) ?? { move: null, stateTick: 0, y: f.y, air: false, step: 0, state: f.state, water: f.water };
    // Respingo ao entrar na água e ao passar do raso para o fundo.
    if (f.water && f.water !== p.water && (f.water === 'fundo' || !p.water)) {
      this.sparkFx(f.id, '#d6f0ff', f.water === 'fundo' ? 18 : 10, mine);
      if (mine) this.sfxAt('land', f.pos, undefined, 0.5);
    }
    // Trocou de arma: o som dela saindo (punho não faz barulho).
    const held = f.inHand ?? f.weapon;
    if (mine && this.heldId && held !== this.heldId && held !== 'punhos') {
      const fogo = !!DEFAULT_COMBAT_DATA.weapons[held]?.municao;
      this.sfxAt('sacar', f.pos, fogo ? undefined : held === f.weapon ? this.materialOf(f.id) : 'metal', 0.7);
    }
    if (mine) this.heldId = held;
    // Recarga: pente saindo no começo, ferrolho no fim.
    if (f.state === 'reloading' && p.state !== 'reloading') this.sfxAt('sacar', f.pos, 'metal', 0.8);
    if (p.state === 'reloading' && f.state === 'idle') this.sfxAt('sacar', f.pos, undefined, 0.9);
    if (mine && f.state === 'attack' && f.move && !SHOT_MOVES.has(f.move) && (f.move !== p.move || f.stateTick < p.stateTick)) {
      const def = DEFAULT_COMBAT_DATA.weapons[f.weapon];
      const big = f.move.endsWith('.h') || f.move.endsWith('.esp') || def?.id === 'taco' || def?.id === 'barra';
      this.sfxAt(big ? 'bigWhoosh' : 'whoosh', f.pos, this.materialOf(f.id), 0.8);
    }
    // Tiro: traço (até a primeira parede) e estampido no primeiro frame ativo.
    const shot = f.state === 'attack' && f.move ? SHOT_MOVES.get(f.move) : undefined;
    if (shot && f.stateTick > shot.startup && p.stateTick <= shot.startup) {
      const range = shot.hitbox.shape === 'capsule' ? shot.hitbox.to : 20;
      const radius = (shot.hitbox.shape === 'capsule' ? shot.hitbox.radius : 0) + DEFAULT_COMBAT_DATA.constants.hurtRadius;
      const dir = dirFromYaw(f.facing);
      const boxes = this.map?.boxes ?? [];
      const from = new THREE.Vector3(f.pos.x, f.y + SHOT_FROM_Y, f.pos.z);
      // Mesmo alvo da simulação: o mais perto na linha, sem parede nem laje no meio. Quem está no carro não leva bala.
      let len = range;
      let slope = mine ? -Math.tan(this.lookPitch()) : 0;
      for (const o of this.frameFighters) {
        if (o.team === f.team || this.frameSeated.has(o.id) || o.state === 'ko' || o.state === 'dead') continue;
        const d = shotLength(f.pos, f.facing, len, [o.pos], radius);
        if (d >= len || segmentBoxHit(boxes, from, { x: o.pos.x, y: o.y + SHOT_TO_Y, z: o.pos.z }) < 1) continue;
        len = d;
        slope = (o.y + SHOT_TO_Y - from.y) / Math.max(0.5, d);
      }
      // Para baixo, a bala acaba no chão.
      if (slope < 0) len = Math.min(len, -from.y / slope);
      const to = new THREE.Vector3(from.x + dir.x * len, from.y + slope * len, from.z + dir.z * len);
      this.throwFx?.shot(from, to.lerpVectors(from, to, segmentBoxHit(boxes, from, to)));
      this.sfxAt(f.weapon === 'revolver' ? 'gunshotRevolver' : 'gunshot', f.pos, undefined, 1.2);
    }
    if (!mine) {
      this.prev.set(f.id, { ...p, stateTick: f.stateTick, water: f.water });
      return;
    }
    if (f.airborne && !p.air && f.y > p.y) this.sfxAt('jump', f.pos, undefined, 0.7);
    if (!f.airborne && p.air) this.sfxAt('land', f.pos, undefined, 0.8);
    if (f.state === 'traverse' && p.state !== 'traverse') this.sfxAt('jump', f.pos, undefined, 0.6);
    // Um passo a cada 0,8 m andando (passada maior correndo).
    let step = p.step + walked;
    const stride = f.running ? 1.2 : 0.8;
    if (!f.airborne && step >= stride && f.water !== 'fundo') {
      step = 0;
      this.sfxAt('step', f.pos, undefined, f.running ? 0.6 : 0.35);
    }
    this.prev.set(f.id, { move: f.state === 'attack' ? f.move : null, stateTick: f.stateTick, y: f.y, air: f.airborne, step, state: f.state, water: f.water });
  }

  /** Veículo que o E usa agora: aquele em que estou, ou um com lugar livre ao alcance. */
  private reachableCar(me: { id: string; pos: { x: number; z: number }; y: number }) {
    const cars = this.conn.latest?.match.cars ?? [];
    return (
      cars.find((c) => c.seats.includes(me.id)) ??
      cars.find((c) => !c.dead && !c.wreck && c.seats.includes(null) && Math.abs(me.y - (c.y ?? 0)) <= 0.3 && carDistance({ pos: c, yaw: c.yaw, kind: c.kind }, me.pos) <= vehicleSpec(c.kind).enterRange)
    );
  }

  /** Pilotando o helicóptero fora do chão: E gira (só se desce pousado). */
  private heliNoAr(): boolean {
    const c = this.predictor?.car;
    return c?.kind === 'helicoptero' && !!this.map && (c.y ?? 0) - groundHeight(this.map.boxes, c.pos, c.y ?? 0) > 0.5;
  }

  private carInReach(): boolean {
    const you = this.welcome?.you;
    const me = you ? this.conn.latest?.fighters.get(you) : undefined;
    return !!me && me.state !== 'ko' && me.state !== 'dead' && !!this.reachableCar(me);
  }

  /** Nocauteado ou esperando renascer: sem roda de provocações, de armas nem arremessável. */
  private get caido(): boolean {
    return this.meNow?.state === 'ko' || this.meNow?.state === 'dead';
  }

  /** Em pé na garagem da própria sede (fora de veículo). */
  private inGarage(): boolean {
    const you = this.welcome?.you;
    const me = you ? this.conn.latest?.fighters.get(you) : undefined;
    const g = this.map?.sedes.find((sd) => sd.team === this.welcome?.team)?.garage;
    return !!me && !!g && !this.frameSeated.has(me.id) && me.state !== 'ko' && me.state !== 'dead' && inRect(me.pos, g);
  }

  private contextHints(me: FighterSnapshot | null, fighters: FighterSnapshot[], points: MatchSnapshotInfo['points'] = [], capturing?: MatchSnapshotInfo['capturing']): { prompts: string[]; warnings: string[] } {
    const prompts: string[] = [];
    const warnings: string[] = [];
    const c = DEFAULT_CONSTANTS;
    if (!me || me.state === 'ko' || me.state === 'dead') return { prompts, warnings };
    if (me.water === 'fundo') {
      warnings.push(me.ar < c.agua.ar * 0.3 ? 'Fôlego acabando: volte para a margem' : 'Água funda: nadando, sem golpes');
      return { prompts: ['Shift: braçada forte (gasta mais ar)'], warnings };
    }
    // Carro: dentro, sair; a pé e perto de um com lugar, entrar.
    const car = this.reachableCar(me);
    if (car?.seats.includes(me.id)) {
      const heli = car.kind === 'helicoptero';
      // Helicóptero no ar: só se desce pousado. Tanque: o clique atira.
      const ctl = heli ? ['W/S: subir e descer · A/D: girar · setas ou numpad: inclinar', (car.y ?? 0) > 0.6 ? 'Pouse para descer' : VEICULO[car.kind ?? 'carro'].sair] : car.kind === 'tanque' && car.seats[0] === me.id ? ['Clique: canhão', VEICULO.tanque.sair] : [VEICULO[car.kind ?? 'carro'].sair];
      if (this.map?.controlPoints.some((p) => inDominacao(me.pos, p))) warnings.push('De veículo não domina: desça para tomar');
      return { prompts: ctl, warnings };
    }
    if (car) prompts.push(car.seats[0] ? VEICULO[car.kind ?? 'carro'].carona : VEICULO[car.kind ?? 'carro'].dirigir);
    else if (this.inGarage()) prompts.push('E: garagem (moto ou carro)');
    // Dentro de uma dominação: só os alertas (o progresso fica na barra do topo do HUD).
    const cp = this.map?.controlPoints.find((p) => inDominacao(me.pos, p));
    const st = cp && points.find((p) => p.id === cp.id);
    if (cp && st) {
      const busy = capturing?.[me.team] ?? null;
      if (st.contested) warnings.push(`${cp.nome} em disputa: tire o rival daí`);
      else if (st.owner !== me.team && busy !== null && busy !== cp.id) warnings.push(`Seu time já está dominando ${this.dominacao(busy)}: um local por vez`);
    }
    if (me.curativos > 0 && me.hp < c.maxHp * 0.5) prompts.push(`1: usar curativo (${me.curativos})`);
    else if (me.bandagens > 0 && me.hp < c.maxHp * 0.6) prompts.push(`2: bandagem (${me.bandagens})`);
    const parkour = this.parkourHint(me, fighters);
    if (parkour) prompts.push(parkour);
    if (me.inHand) prompts.push(`Clique: arremessar ${me.inHand === 'bomba' ? 'bomba' : 'gás'} · roda volta para a arma`);
    if (me.state === 'block' && me.stamina < c.maxStamina * 0.15) warnings.push('Guarda fraca: pouco fôlego');
    if (me.bleeding > 0 && me.curativos > 0) warnings.push('Sangrando: o curativo (1) estanca');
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

  /**
   * Minimapa (300 × 210 px) centrado em você, norte = mar. Aliados sempre; inimigos só perto de você ou de um aliado.
   * Com M, o mapa inteiro no estilo "visto de cima" (quarteirões, praças, orla, sedes com escudo).
   * O chão de cada modo é pré-desenhado uma vez (cache); a cada quadro só entram dominações e lutadores.
   */
  private drawMinimap(me: FighterSnapshot | null, fighters: FighterSnapshot[], points: MatchSnapshotInfo['points'], cars: MatchSnapshotInfo['cars'] = []): void {
    const c = this.minimap;
    const map = this.map;
    if (!c || !map || !this.welcome) return;
    const big = this.bigMap;
    const city = map.size === 'cidade';
    // Mapa inteiro: largo como a cidade, com uma faixa de mar em cima. Pequeno: MINIMAP_VIEW m de raio na largura de 200 px.
    const sx = big ? BIG_W / ((map.halfW + MAP_PAD) * 2) : 200 / (MINIMAP_VIEW * 2);
    const top = big ? (city ? BIG_SEA : MAP_PAD) : 0;
    const W = big ? BIG_W : MINI_W;
    const H = big ? Math.round((map.halfD * 2 + top + MAP_PAD) * sx) : MINI_H;
    if (c.width !== W || c.height !== H) {
      c.width = W;
      c.height = H;
      // O CSS do mapa inteiro cabe na tela pela proporção real (a cidade é mais alta que larga).
      c.parentElement?.style.setProperty('--map-aspect', (W / H).toFixed(4));
    }
    // Projeção do chão pré-desenhado: norte (+z) para cima. De frente para +z, o +x fica à esquerda: x0 é a borda +x.
    const x0 = map.halfW + (big ? MAP_PAD : 0);
    const z1 = map.halfD + top;
    const proj: MapProj = { sx, x: (x: number) => (x0 - x) * sx, z: (z: number) => (z1 - z) * sx };
    const base = big ? (this.bigBase ??= this.paintBigBase(map, proj, W, H)) : (this.miniBase ??= this.paintMiniBase(map, proj));
    const ox = big ? 0 : W / 2 - proj.x(me?.pos.x ?? 0);
    const oz = big ? 0 : H / 2 - proj.z(me?.pos.z ?? 0);
    const px = (x: number) => proj.x(x) + ox;
    const pz = (z: number) => proj.z(z) + oz;
    const g = c.getContext('2d');
    if (!g) return;
    g.fillStyle = big ? '#4a505c' : '#0e1116';
    g.fillRect(0, 0, W, H);
    g.drawImage(base, ox, oz);
    // Dominações: a forma do lugar na cor do dono. Pequeno: nome curto (fora da vista, um ponto na borda). Grande: pino com bandeira e nome.
    for (const p of points) {
      const cp = map.controlPoints.find((x) => x.id === p.id);
      if (!cp) continue;
      const color = p.owner === null ? POINT_COLORS.neutral : p.owner === this.welcome.team ? POINT_COLORS.ally : POINT_COLORS.enemy;
      g.fillStyle = color + '44';
      g.strokeStyle = color;
      g.lineWidth = p.contested ? 2.5 : 1.2;
      for (const r of cp.area) {
        const rx = px(r.x + r.hw);
        const ry = pz(r.z + r.hd);
        g.fillRect(rx, ry, r.hw * 2 * sx, r.hd * 2 * sx);
        if (!big) g.strokeRect(rx, ry, r.hw * 2 * sx, r.hd * 2 * sx);
      }
      let cx = px(cp.label.x);
      let cy = pz(cp.label.z);
      // Fora da vista: preso na borda do retângulo.
      const k = Math.max(Math.abs(cx - W / 2) / (W / 2 - 10), Math.abs(cy - H / 2) / (H / 2 - 10));
      const off = k > 1;
      if (off) {
        cx = W / 2 + (cx - W / 2) / k;
        cy = H / 2 + (cy - H / 2) / k;
      }
      // Dominação rolando (enchendo ou em disputa): anel pulsando.
      const active = p.contested || (p.capTeam !== null && p.progress > 0 && !(p.owner === p.capTeam && p.progress >= 1));
      if (active) {
        const ring = p.contested ? CONTEST_COLOR : p.capTeam === this.welcome.team ? POINT_COLORS.ally : POINT_COLORS.enemy;
        const t = (performance.now() % 900) / 900;
        g.beginPath();
        g.arc(cx, cy, (big ? 12 : 6) + t * 10, 0, Math.PI * 2);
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
      if (big) {
        flagPin(g, cx, cy, p.owner === null ? '#141821' : color);
        pill(g, cp.nome, cx, cy + 25, 'rgba(255,255,255,0.92)', '#141821', 10);
        continue;
      }
      g.fillStyle = '#fff';
      g.font = "700 10px 'Archivo', sans-serif";
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(cp.curto, cx, cy);
    }
    const myTeam = this.welcome.team;
    // Veículos: retângulo na direção em que aponta; os da sua torcida na cor de aliado, os outros cinza. Helicóptero: losango.
    for (const v of cars ?? []) {
      if (v.dead || v.wreck) continue;
      const S = vehicleSpec(v.kind);
      g.save();
      g.translate(px(v.x), pz(v.z));
      g.rotate(-v.yaw); // frente (sin, cos) no mundo; yaw 0 = norte = para cima
      g.fillStyle = v.team === myTeam ? POINT_COLORS.ally : '#c9ced8';
      g.strokeStyle = '#0e1116';
      g.lineWidth = 1;
      const w = Math.max(3, S.hw * 2 * sx);
      const l = Math.max(5, S.hd * 2 * sx);
      if (v.kind === 'helicoptero') g.rotate(Math.PI / 4);
      g.fillRect(-w / 2, -l / 2, w, v.kind === 'helicoptero' ? w : l);
      g.strokeRect(-w / 2, -l / 2, w, v.kind === 'helicoptero' ? w : l);
      g.restore();
    }
    // Armas no chão (morro): losango amarelo.
    for (const a of this.conn.latest?.match.armas ?? []) {
      g.save();
      g.translate(px(a.x), pz(a.z));
      g.rotate(Math.PI / 4);
      g.fillStyle = '#ffd23f';
      g.strokeStyle = '#0e1116';
      g.lineWidth = 1;
      g.fillRect(-3.5, -3.5, 7, 7);
      g.strokeRect(-3.5, -3.5, 7, 7);
      g.restore();
    }
    const allies = fighters.filter((f) => f.team === myTeam && f.state !== 'dead');
    const seen = (f: FighterSnapshot) => allies.some((a) => Math.hypot(a.pos.x - f.pos.x, a.pos.z - f.pos.z) < 16);
    const blink = Math.floor(performance.now() / 300) % 2 === 0;
    for (const f of fighters) {
      if (f.id === me?.id || f.state === 'dead') continue;
      const ally = f.team === myTeam;
      if (!ally && !seen(f)) continue;
      const x = px(f.pos.x);
      const y = pz(f.pos.z);
      if (f.state === 'ko') {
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
      g.arc(x, y, big ? 5 : 3.5, 0, Math.PI * 2);
      g.fillStyle = ally ? '#4dabf7' : '#ff5c5c';
      g.fill();
      if (big) {
        g.strokeStyle = '#0b0f16';
        g.lineWidth = 1.5;
        g.stroke();
      }
    }
    if (me) {
      // Você: seta na direção da câmera. Mundo (x, z) -> mapa (-x, -z).
      const d = dirFromYaw(this.yaw);
      const ang = Math.atan2(-d.z, -d.x);
      g.save();
      g.translate(px(me.pos.x), pz(me.pos.z));
      g.rotate(ang);
      if (big) g.scale(1.8, 1.8);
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
    if (!big) {
      // Norte no canto (o mar fica para cima).
      g.beginPath();
      g.arc(20, 20, 10, 0, Math.PI * 2);
      g.fillStyle = '#0b0f16';
      g.fill();
      g.fillStyle = '#fff';
      g.font = "800 11px 'Archivo', sans-serif";
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('N', 20, 21);
    }
  }

  /** Chão do minimapa: tons escuros, prédios em blocos. */
  private paintMiniBase(map: GameMap, p: MapProj, w = Math.ceil(map.halfW * 2 * p.sx), h = Math.ceil(map.halfD * 2 * p.sx)): HTMLCanvasElement {
    const b = document.createElement('canvas');
    b.width = w;
    b.height = h;
    const g = b.getContext('2d');
    if (!g) return b;
    const rect = (r: { x: number; z: number; hw: number; hd: number }) => g.fillRect(p.x(r.x + r.hw), p.z(r.z + r.hd), r.hw * 2 * p.sx, r.hd * 2 * p.sx);
    g.fillStyle = '#1b1f26';
    g.fillRect(0, 0, b.width, b.height);
    const GROUND: Record<string, string> = { asfalto: '#23272e', patio: '#2d3138', calcada: '#4a4e55', areia: '#5a5038', grama: '#2b3d2a', agua: '#1d3a52', praca: '#3c3a36', terra: '#3d3226', concreto: '#2a2d32' };
    for (const r of map.ground ?? []) {
      g.fillStyle = GROUND[r.kind] ?? '#222';
      rect(r);
    }
    for (const box of map.boxes) {
      if (box.kind === 'estadio' || box.kind === 'muro' || box.kind === 'grade' || box.kind === 'agua') continue;
      g.fillStyle = box.kind === 'carro' ? '#3a404b' : box.kind === 'onibus' ? '#59606c' : box.kind === 'predio' || box.kind === 'casa' ? '#4d5260' : box.kind === 'marco' ? '#8a7a5a' : '#6b5536';
      rect(box);
    }
    map.sedes.forEach((sd) => {
      const team = sd.team;
      const a = sd.area;
      const mine = team === this.welcome?.team;
      g.fillStyle = mine ? 'rgba(80,170,255,0.18)' : 'rgba(255,80,80,0.18)';
      rect(a);
      g.strokeStyle = mine ? 'rgba(80,170,255,0.7)' : 'rgba(255,80,80,0.7)';
      g.lineWidth = 1.5;
      g.strokeRect(p.x(a.x + a.hw), p.z(a.z + a.hd), a.hw * 2 * p.sx, a.hd * 2 * p.sx);
    });
    return b;
  }

  /** Mapa inteiro (M): mar, areia, quarteirões em anel claro, parques com árvores, avenidas com nome e as sedes com o escudo. */
  private paintBigBase(map: GameMap, p: MapProj, W: number, H: number): HTMLCanvasElement {
    // Mapas sem cidade (arena): o chão como no minimapa, só maior.
    if (map.size !== 'cidade') return this.paintMiniBase(map, p, W, H);
    const b = document.createElement('canvas');
    b.width = W;
    b.height = H;
    const g = b.getContext('2d');
    if (!g) return b;
    const s = p.sx;
    const box = (r: { x: number; z: number; hw: number; hd: number }, inset = 0) => [p.x(r.x + r.hw) + inset, p.z(r.z + r.hd) + inset, r.hw * 2 * s - inset * 2, r.hd * 2 * s - inset * 2] as const;
    const fillRound = (r: { x: number; z: number; hw: number; hd: number }, color: string, inset = 0, radius = 3 * s) => {
      g.beginPath();
      g.roundRect(...box(r, inset), radius);
      g.fillStyle = color;
      g.fill();
    };
    // Ruas: o fundo. Os quarteirões são desenhados por cima.
    g.fillStyle = '#4a505c';
    g.fillRect(0, 0, W, H);
    // Mar com ondas, calçadão e areia.
    const seaY = p.z(map.halfD);
    g.fillStyle = '#3a7fb5';
    g.fillRect(0, 0, W, seaY);
    g.strokeStyle = 'rgba(127,182,219,0.55)';
    g.lineWidth = 2;
    for (let y = 8, k = 0; y < seaY - 4; y += 9, k++) {
      g.beginPath();
      for (let x = -20 + (k % 3) * 9; x < W; x += 26) {
        g.moveTo(x, y);
        g.quadraticCurveTo(x + 6.5, y - 4, x + 13, y);
      }
      g.stroke();
    }
    g.fillStyle = '#ecd9a8';
    g.fillRect(0, seaY, W, p.z(ORLA.areia) - seaY);
    g.fillStyle = '#d6cfc0';
    g.fillRect(0, p.z(ORLA.areia), W, (ORLA.areia - ORLA.calcadao) * s);
    // Quarteirões: a calçada em volta e o miolo claro (sem os prédios um a um).
    for (const q of cityBlocks()) {
      fillRound({ ...q, hw: q.hw + CALCADA, hd: q.hd + CALCADA }, REGIAO_COR[q.regiao] ?? '#a9a89f', 0, 5 * s);
      fillRound(q, '#e4ddcf');
    }
    // Lugares por cima dos quarteirões: praças, parques, terra, pátios, a lagoa.
    const trees = map.decor?.filter((d) => d.kind === 'arvore') ?? [];
    for (const r of map.ground ?? []) {
      const [, , rw, rh] = box(r);
      const cx = p.x(r.x);
      const cy = p.z(r.z);
      if (r.kind === 'praca' || r.kind === 'grama') {
        fillRound(r, r.kind === 'praca' ? '#a9cf8a' : '#7fb069');
        g.fillStyle = '#5a8f48';
        for (const t of trees) {
          if (Math.abs(t.x - r.x) > r.hw || Math.abs(t.z - r.z) > r.hd) continue;
          g.beginPath();
          g.arc(p.x(t.x), p.z(t.z), 2.6 * s, 0, Math.PI * 2);
          g.fill();
        }
      } else if (r.kind === 'agua' && r.z < ORLA.calcadao) {
        g.beginPath();
        g.ellipse(cx, cy, rw / 2, rh / 2, 0, 0, Math.PI * 2);
        g.fillStyle = '#4f9bd1';
        g.fill();
      } else if (r.kind === 'terra') fillRound(r, '#c49a6c');
      // Calçada da cidade inteira (o chão por baixo de tudo) não pinta: senão cobre a grade.
      else if (r.kind === 'calcada' && Math.min(r.hw, r.hd) > 5 && r.hw < 100) fillRound(r, '#d9e6c9');
      // Lotes de asfalto (estacionamentos); as ruas são desenhadas depois.
      else if ((r.kind === 'concreto' && r.hw < 100) || r.kind === 'patio') fillRound(r, '#cbc6bb');
    }
    // Campo de futebol só onde tem um (o das sedes fica no 3º andar, debaixo do escudo).
    g.strokeStyle = '#f3efe4';
    g.lineWidth = 1.5;
    for (const c of map.decor ?? []) {
      if (c.kind !== 'campinho' || c.h) continue;
      const [x, y, w, h] = box({ x: c.x, z: c.z, hw: c.w / 2, hd: c.d / 2 });
      g.fillStyle = '#5a9f48';
      g.fillRect(x, y, w, h);
      g.strokeRect(x, y, w, h);
      g.beginPath();
      g.moveTo(x + w / 2, y);
      g.lineTo(x + w / 2, y + h);
      g.stroke();
    }
    // Marcos (catedral, estação, teatro...): um bloco mais escuro.
    g.fillStyle = '#a8a296';
    for (const m of map.boxes) if (m.kind === 'marco' && m.hw > 3) g.fillRect(...box(m));
    // Ruas nos dois sentidos, com faixa amarela tracejada.
    const ruas = map.ground?.filter((r) => r.kind === 'asfalto') ?? [];
    g.fillStyle = '#3b404b';
    for (const r of ruas) g.fillRect(...box(r));
    g.strokeStyle = 'rgba(242,201,76,0.75)';
    g.lineWidth = 1.5;
    g.setLineDash([10, 8]);
    g.beginPath();
    for (const r of ruas) {
      const [rx, ry, rw, rh] = box(r);
      g.moveTo(rw > rh ? rx : rx + rw / 2, rw > rh ? ry + rh / 2 : ry);
      g.lineTo(rw > rh ? rx + rw : rx + rw / 2, rw > rh ? ry + rh / 2 : ry + rh);
    }
    g.stroke();
    g.setLineDash([]);
    // Semáforos: um ponto em cada cruzamento que tem.
    g.fillStyle = '#ffc21a';
    for (const a of AVENIDAS)
      for (const r of RUAS_NS) {
        if (!map.circles.some((c) => c.kind === 'semaforo' && Math.hypot(c.x - r.x, c.z - a.z) < 12)) continue;
        g.beginPath();
        g.arc(p.x(r.x), p.z(a.z), 3, 0, Math.PI * 2);
        g.fill();
      }
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    // Nome das avenidas: em cima do asfalto, alternando o lado.
    g.font = "700 11px 'Archivo', sans-serif";
    g.textAlign = 'left';
    g.lineJoin = 'round';
    const nomeRua = (nome: string, x: number, y: number) => {
      g.strokeStyle = '#3b404b';
      g.lineWidth = 6;
      g.strokeText(nome.toUpperCase(), x, y);
      g.fillStyle = '#e9edf3';
      g.fillText(nome.toUpperCase(), x, y);
    };
    AVENIDAS.forEach((a, i) => {
      const x = p.x(cityBlocks()[i % 2 ? 2 : 5]!.x + 28);
      const y = p.z(a.z) + 0.5;
      nomeRua(a.nome, x, y);
    });
    RUAS_NS.forEach((r, i) => {
      g.save();
      g.translate(p.x(r.x) + 0.5, p.z(cityBlocks().find((q) => q.r === (i % 2 ? 6 : 3))!.z - 28));
      g.rotate(-Math.PI / 2);
      nomeRua(r.nome, 0, 0);
      g.restore();
    });
    // Nome das regiões em volta de Fortaleza.
    g.font = `400 44px ${'Anton'}, sans-serif`;
    g.textAlign = 'center';
    for (const r of REGIOES) {
      if (r.nome === 'Fortaleza') continue;
      g.strokeStyle = 'rgba(20,24,33,0.85)';
      g.lineWidth = 9;
      g.strokeText(r.nome.toUpperCase(), p.x(r.x), p.z(r.z));
      g.fillStyle = '#ffffff';
      g.fillText(r.nome.toUpperCase(), p.x(r.x), p.z(r.z));
    }
    // Sedes: pátio, escudo da torcida, nome e bairro.
    map.sedes.forEach((sd) => {
      const team = sd.team;
      const t = TORCIDAS[team];
      if (!t) return;
      const a = sd.area;
      fillRound(a, '#d7d2c6');
      const [rx, ry, rw, rh] = box(a, 2);
      g.strokeStyle = t.cores[1];
      g.lineWidth = 3;
      g.strokeRect(rx, ry, rw, rh);
      const cx = p.x(a.x);
      const cy = p.z(a.z);
      crest(g, t, cx - 21, cy - 34, 42);
      const mine = team === this.welcome?.team;
      pill(g, (mine ? `${t.nome} (você)` : t.nome).toUpperCase(), cx, cy + 30, mine ? '#ffd84a' : '#141821', mine ? '#1a1400' : '#ffffff', 11);
      const bairro = CITY_SEDES[team]?.bairro;
      if (bairro) {
        g.font = "600 11px 'Archivo', sans-serif";
        g.textAlign = 'center';
        g.lineWidth = 4;
        g.strokeStyle = 'rgba(255,255,255,0.8)';
        g.strokeText(bairro, cx, cy + 49);
        g.fillStyle = '#2a2f3a';
        g.fillText(bairro, cx, cy + 49);
      }
    });
    return b;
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
      KeyB: Buttons.FURY,
      Digit1: Buttons.HEAL,
      Digit2: Buttons.QUICK_HEAL,
    };
    /** Barra de itens: 3 e 4 põem bomba e gás na mão (de novo volta para a arma). Sem estoque não faz nada (não compra). */
    const THROW_KEYS: Record<string, 'bomba' | 'gas'> = { Digit3: 'bomba', Digit4: 'gas' };
    on('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.code === 'Tab' || e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
      // Ctrl desce o helicóptero: Ctrl+S/D/A não salvam a página nem viram favorito (Ctrl+W o Chrome não deixa segurar).
      if (e.ctrlKey && this.predictor?.self?.vehicle) e.preventDefault();
      if (e.repeat) return;
      if (e.code === 'KeyJ') {
        if (this.map?.size === 'morro') return this.cb.onBuyResult(false, 'loja', 'loja_fechada');
        this.cb.onToggleShop();
        return;
      }
      if (e.code === 'KeyM') {
        this.bigMap = !this.bigMap;
        this.cb.onBigMap?.(this.bigMap);
        return;
      }
      if (import.meta.env.DEV && e.code === 'F2') {
        // Solta o mouse para clicar no painel (sem abrir o menu); clicar no jogo prende de novo.
        e.preventDefault();
        if (this.closeDev) {
          this.closeDev();
          this.closeDev = null;
        } else {
          this.openDev();
          this.devSolta = document.pointerLockElement === this.canvas;
          document.exitPointerLock();
        }
        return;
      }
      if (import.meta.env.DEV && e.code === 'KeyX' && this.inputEnabled) {
        this.conn.dev('voar');
        this.cb.onNotice?.(this.predictor?.self?.voo ? 'Voo desligado' : 'Voando: Espaço sobe, C desce, Shift acelera, X pousa', 'ally');
        return;
      }
      if (e.code === 'KeyN') {
        toggleMusic();
        return;
      }
      if (e.code === 'KeyP') {
        this.firstPerson = !this.firstPerson;
        localStorage.setItem(FP_KEY, this.firstPerson ? '1' : '0');
        this.cb.onNotice?.(this.firstPerson ? 'Primeira pessoa (P volta)' : 'Terceira pessoa', 'ally');
        return;
      }
      if (e.code === 'KeyT' && this.inputEnabled && !this.wheel && !this.caido) {
        // Segurado: roda de provocações (soltar no centro sorteia uma).
        this.wheelKind = 'emote';
        this.wheel = { x: 0, y: 0 };
        this.cb.onWheel(this.wheel, false, 'emote');
        return;
      }
      // E perto de um veículo (ou dentro dele) entra/sai em vez de empurrar.
      if (e.code === 'KeyE' && !this.heliNoAr() && this.carInReach()) {
        this.carKey = true;
        return;
      }
      if (e.code === 'KeyE' && this.inputEnabled && this.inGarage()) {
        this.cb.onGarage?.();
        return;
      }
      if (e.code === 'Tab') {
        // Toque = lock-on; segurado = placar (aparece depois de 220 ms, no frame). Loja/menu abertos: nada.
        if (!this.inputEnabled) return;
        this.tabDownAt = performance.now();
        return;
      }
      if (e.code === 'KeyZ') {
        if (!this.inputEnabled || this.wheel || this.caido) return;
        this.wheelKind = 'arma';
        this.wheel = { x: 0, y: 0 };
        this.cb.onWheel(this.wheel, false, 'arma');
        return;
      }
      if (/^Digit[1-5]$/.test(e.code)) this.cb.onHotbar?.();
      const throwable = THROW_KEYS[e.code];
      if (throwable) {
        const me = this.meNow;
        if (this.inputEnabled && me && !this.caido && (throwable === 'bomba' ? me.bombas : me.gases) > 0) this.conn.equip(me.inHand === throwable ? me.weapon : throwable);
        return;
      }
      this.keys.add(e.code);
      const bit = LATCH[e.code];
      if (bit) this.latch |= bit;
    });
    on('keyup', (e) => {
      this.keys.delete(e.code);
      if (e.code === 'KeyE') this.carKey = false;
      if (this.wheel && e.code === (this.wheelKind === 'emote' ? 'KeyT' : 'KeyZ')) {
        this.wheel = null;
        this.cb.onWheel(null, true, this.wheelKind);
      }
      if (e.code === 'Tab' && this.tabDownAt) {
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
        this.cb.onWheel(null, false, this.wheelKind);
      }
      this.tabDownAt = 0;
      if (this.scoreboardShown) {
        this.scoreboardShown = false;
        this.cb.onScoreboard(false);
      }
      this.latch = 0;
      this.conn.sendInput({ moveX: 0, moveZ: 0, aim: this.yaw, buttons: 0 });
    };
    on('blur', releaseAll);
    // Esc com o mouse preso: o navegador solta o lock sem mandar a tecla. Soltou sem a gente pedir = menu.
    const onLock = () => {
      if (this.devSolta && document.pointerLockElement !== this.canvas) {
        this.devSolta = false;
        return;
      }
      if (document.pointerLockElement !== this.canvas && this.closeBigMap()) return; // Esc com o mapa aberto só fecha o mapa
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
      // Mapa aberto (M): o mouse não gira a câmera.
      if (this.bigMap) return;
      if (e.movementX || e.movementY) this.mouseAt = performance.now();
      if (this.wheel) {
        const x = this.wheel.x + e.movementX;
        const y = this.wheel.y + e.movementY;
        const k = Math.min(1, 120 / Math.max(1, Math.hypot(x, y)));
        this.wheel = { x: x * k, y: y * k };
        this.cb.onWheel(this.wheel, false, this.wheelKind);
        return;
      }
      const sens = this.sens * (1 - 0.45 * this.aimT);
      this.pitch = Math.max(PITCH_MIN, Math.min(PITCH_MAX, this.pitch + e.movementY * 0.0022 * sens));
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
        if (this.inputEnabled && Math.abs(e.deltaY) > 0) {
          this.latch |= e.deltaY > 0 ? Buttons.WEAPON_NEXT : Buttons.WEAPON_PREV;
          this.cb.onHotbar?.();
        }
      },
      this.canvas,
    );
    on('contextmenu', (e) => e.preventDefault(), this.canvas);
    on('resize', () => this.resize());
  }

  /** Para onde a câmera olha na vertical (rad, positivo = para baixo). Em 1ª pessoa o ângulo padrão é olhar reto. */
  private lookPitch(): number {
    return this.pitch - (this.fpNow ? 0.25 : 0.1);
  }

  private buildInput() {
    const k = (c: string) => (this.keys.has(c) ? 1 : 0);
    const fwd = k('KeyW') - k('KeyS');
    const side = k('KeyD') - k('KeyA');
    // Movimento relativo à câmera. Direita da câmera = dirFromYaw(yaw - PI/2).
    // Pilotando: relativo ao veículo (A/D viram o guidão sem parar, W acelera, S freia e dá ré).
    const base = this.predictor?.car?.yaw ?? this.yaw;
    const f = dirFromYaw(base);
    const r = dirFromYaw(base - Math.PI / 2);
    const heli = this.predictor?.car?.kind === 'helicoptero';
    // Helicóptero: W/S frente e trás, A/D de lado (setas/numpad também), Q/E giram, Espaço sobe, Ctrl/Shift/C desce.
    const pitch = heli ? fwd + Math.max(k('ArrowUp'), k('Numpad8')) - Math.max(k('ArrowDown'), k('Numpad5')) : fwd;
    const roll = heli ? side + Math.max(k('ArrowRight'), k('Numpad6')) - Math.max(k('ArrowLeft'), k('Numpad4')) : side;
    let mx = f.x * pitch + r.x * roll;
    let mz = f.z * pitch + r.z * roll;
    const len = Math.hypot(mx, mz);
    if (len > 1) {
      mx /= len;
      mz /= len;
    }
    let buttons = this.latch;
    this.latch = 0;
    if (this.mouse & 1) buttons |= Buttons.LIGHT;
    if (this.mouse & 2) buttons |= this.hasGun() ? Buttons.AIM : Buttons.HEAVY;
    // Com arma de fogo na mão, R recarrega em vez de soltar o combo.
    if (buttons & Buttons.SPECIAL && this.hasGun()) buttons ^= Buttons.SPECIAL | Buttons.RELOAD;
    if (this.keys.has('KeyF')) buttons |= Buttons.BLOCK;
    if (this.carKey) buttons |= Buttons.CAR;
    if (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) buttons |= Buttons.RUN;
    // Dentro de veículo: Espaço segurado sobe, C ou Shift segurado desce (só o helicóptero usa; a pé são um toque).
    // Vale em qualquer veículo: o carro previsto (`predictor.car`) só existe para o motorista e às vezes chega depois.
    if (this.predictor?.self?.vehicle) {
      if (this.keys.has('Space')) buttons |= Buttons.JUMP;
      if (['KeyC', 'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight'].some((c) => this.keys.has(c))) buttons |= Buttons.DODGE;
    }
    if (this.predictor?.self?.voo) {
      if (this.keys.has('Space')) buttons |= Buttons.JUMP;
      if (this.keys.has('KeyC')) buttons |= Buttons.DODGE;
    }
    if (!this.inputEnabled) return { moveX: 0, moveZ: 0, aim: this.yaw, buttons: 0 };
    // No helicóptero `aim` é para onde o nariz vai: E gira para a direita (yaw diminui), solto = para de girar.
    if (heli) return { moveX: mx, moveZ: mz, aim: base - (k('KeyE') - k('KeyQ')) * 0.6, buttons };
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
      const fwd = dirFromYaw(this.yaw);
      const right = dirFromYaw(this.yaw - Math.PI / 2);
      const sh = this.fpNow ? 0 : SHOULDER; // 1ª pessoa: a mira sai dos olhos, sem ombro
      const hb = DEFAULT_COMBAT_DATA.weapons[me.weapon]?.moves.light[0]?.hitbox;
      // Sem rival na linha, o tiro fecha onde a mira toca o chão (mirando para baixo é bem perto).
      const look = this.lookPitch();
      const chao = look > 0.07 ? Math.max(1.5, Math.min(25, 1.65 / Math.tan(look))) : 25;
      const rivais = this.lastFighters.filter((f) => f.team !== me.team && f.state !== 'ko' && f.state !== 'dead').map((f) => f.pos);
      const D = me.inHand ? DEFAULT_CONSTANTS.throwables.range : aimDistance(me.pos, this.yaw, sh, rivais, hb?.shape === 'capsule' ? hb.to : 20, chao);
      return yawTo(me.pos, { x: me.pos.x + right.x * sh + fwd.x * D, z: me.pos.z + right.z * sh + fwd.z * D });
    }
    if (buttons & (Buttons.LIGHT | Buttons.HEAVY | Buttons.KICK) && (!this.assist || now > this.assist.until)) {
      let best: FighterSnapshot | null = null;
      let bestScore = Infinity;
      for (const f of this.lastFighters) {
        if (f.team === me.team || f.state === 'ko' || f.state === 'dead') continue;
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
    this.renderer.setPixelRatio(pixelRatioFor(this.quality.level, w, h));
    this.renderer.setSize(w, h, false);
    pointScale.value = this.renderer.domElement.height / 2;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private adaptQuality(fps: number, dt: number): void {
    const next = stepQuality(this.quality, fps, dt);
    const changed = next.level !== this.quality.level;
    this.quality = next;
    if (!changed) return;
    const q = QUALITY_LEVELS[next.level]!;
    this.resize();
    if (this.sun) this.sun.castShadow = q.shadows;
  }

  private readonly frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.frameMs += (dt * 1000 - this.frameMs) * 0.1;
    // Câmera lenta do seu nocaute: só a animação e os efeitos (a simulação segue no tempo real).
    this.slowmo = Math.max(0, this.slowmo - dt);
    const vdt = this.slowmo > 0 ? dt * 0.3 : dt;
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
    // Na moto o lutador continua aparecendo, sentado no banco (no carro ele some lá dentro).
    const riders = new Map<string, { car: string; seat: number }>();
    for (const c of sample.match.cars ?? []) if ((c.kind === 'moto' || c.kind === 'bicicleta') && !c.dead) c.seats.forEach((id, seat) => id && riders.set(id, { car: c.id, seat }));
    // Cria/atualiza/remove bonecos.
    const seen = new Set<string>();
    let me: FighterSnapshot | null = null;
    const byId = new Map(sample.fighters.map((f) => [f.id, f]));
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
      this.emoteNotice(f, r?.nick);
      v.riding = (riders.get(f.id)?.seat ?? -1) + 1;
      v.lookAt = (f.lockTarget && byId.get(f.lockTarget)?.pos) || null;
      if (f.id === you) v.aimPitch = this.lookPitch();
      v.update(f, this.camera, vdt);
      if (f.id === you) me = f;
    }
    this.lastFighters = sample.fighters;
    // Carros: quem está dentro some (o carro aparece); você, dentro, acompanha o carro desenhado.
    // Dirigindo, o seu veículo vem da predição local (sem esperar o servidor), suavizado para a correção não dar tranco.
    let cars = sample.match.cars;
    const pc = this.predictor?.car;
    if (pc && cars) {
      const v = this.carVis?.id === pc.id ? this.carVis : { id: pc.id, x: pc.pos.x, z: pc.pos.z, y: pc.y ?? 0, yaw: pc.yaw };
      const k = 1 - Math.exp(-dt * 30);
      v.x += (pc.pos.x - v.x) * k;
      v.z += (pc.pos.z - v.z) * k;
      v.y += ((pc.y ?? 0) - v.y) * k;
      v.yaw += Math.atan2(Math.sin(pc.yaw - v.yaw), Math.cos(pc.yaw - v.yaw)) * k;
      this.carVis = v;
      // A torre do seu tanque segue a sua mira na hora.
      cars = cars.map((c) => (c.id === pc.id ? { ...c, x: v.x, z: v.z, y: v.y, yaw: v.yaw, ...(c.kind === 'tanque' ? { turret: this.yaw } : {}) } : c));
    } else this.carVis = null;
    this.cars?.update(cars, dt);
    for (const [id, r] of riders) {
      const anchor = this.cars?.riderAnchor(r.car, r.seat);
      if (anchor) this.views.get(id)?.placeOn(anchor);
    }
    const seated = this.frameSeated;
    const myCar = me && sample.match.cars?.find((c) => c.seats.includes(me!.id));
    const drawn = myCar && this.cars?.drawn(myCar.id);
    if (me && drawn) {
      me.pos = { x: drawn.x, z: drawn.z };
      me.y = drawn.y;
    }
    for (const [id, v] of this.views) v.setLocked(!!me && me.lockTarget === id);
    this.fx?.update(vdt);
    // Nocauteado voando: brasa atrás dele por um instante.
    for (const [id, until] of this.flying) {
      const r = this.views.get(id)?.root.position;
      if (!r || now > until) this.flying.delete(id);
      else this.fx?.glow.emit(2, { x: r.x, y: r.y + 1, z: r.z }, { color: '#ffb84a', speed: 0.4, up: 0.3, life: 0.35, size: 0.3, grow: 0.05, jitter: 0.3 });
    }
    this.throwFx?.update(dt, this.conn.latest, this.conn.serverTick(now));
    const kind = me?.inHand;
    const quem = me && this.inputEnabled && !this.caido && !seated.has(me.id) ? me : null;
    const travado = quem?.lockTarget ? sample.fighters.find((f) => f.id === quem.lockTarget) : undefined;
    this.throwFx?.aim(
      quem && (kind === 'bomba' || kind === 'gas')
        ? { kind, from: quem.pos, to: throwLanding(quem.pos, quem.y, travado ? yawTo(quem.pos, travado.pos) : this.assistAim(0), this.solids?.boxes, DEFAULT_CONSTANTS.throwables.range) }
        : null,
    );
    this.armasChao?.update(sample.match.armas, now);
    // Pesado vindo: "!" uma vez e brasa vermelha nas mãos enquanto carrega.
    for (const f of sample.fighters) {
      if (!me || f.team === me.team || me.state === 'ko' || me.state === 'dead' || !pesadoVindo(f, me.pos)) {
        this.pesados.delete(f.id);
        continue;
      }
      if (!this.pesados.has(f.id)) {
        this.pesados.add(f.id);
        this.comicFx(f.id, 'heavy', '!', 1.2);
        this.sfxAt('bigWhoosh', f.pos);
      }
      this.fx?.glow.emit(2, { x: f.pos.x, y: f.y + 1.4, z: f.pos.z }, { color: '#ff3b2f', speed: 0.5, up: 0.4, life: 0.3, size: 0.3, grow: 0.05, jitter: 0.5 });
    }
    for (const [id, v] of this.views) {
      // Fora do snapshot: longe (o servidor só manda quem está perto) ou saiu da partida. Longe só
      // esconde (remontar um boneco VRM a cada vez que alguém cruza a borda pesa); saiu, descarta.
      v.root.visible = seen.has(id) && (!seated.has(id) || riders.has(id));
      if (!seen.has(id) && !this.roster[id]) {
        this.scene.remove(v.root);
        v.dispose();
        this.views.delete(id);
        this.viewKeys.delete(id);
      }
    }

    this.meNow = me;
    // Caiu com a roda aberta: fecha sem escolher nada.
    if (this.wheel && this.caido) {
      this.wheel = null;
      this.cb.onWheel(null, false, this.wheelKind);
    }
    const mySede = this.map?.sedes.find((sd) => sd.team === this.welcome!.team);
    this.lifeFeedback(me, !!(me && mySede && inRect(me.pos, mySede.area)));

    // No veículo: com o mouse parado por um instante, a câmera volta para trás dele (estilo GTA).
    const ride = me && sample.match.cars?.find((c) => c.seats.includes(me!.id));
    if (ride && performance.now() - this.mouseAt > 700) {
      const cy = this.carVis?.id === ride.id ? this.carVis.yaw : ride.yaw;
      this.yaw += Math.atan2(Math.sin(cy - this.yaw), Math.cos(cy - this.yaw)) * Math.min(1, dt * 3);
    }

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
      // Acerto na fúria: zoom de 2% e tremida que somem em 80 ms.
      this.furyPulse = Math.max(0, this.furyPulse - dt / 0.08);
      this.hitPunch = Math.max(0, this.hitPunch - dt / 0.1);
      this.fpNow = this.firstPerson && !ride && !FP_OFF_STATES.has(me.state);
      const fov = ((this.fpNow ? 75 : 65) - 22 * this.aimT) * (1 - 0.02 * this.furyPulse - 0.025 * this.hitPunch);
      if (Math.abs(this.camera.fov - fov) > 0.01) {
        this.camera.fov = fov;
        this.camera.updateProjectionMatrix();
      }
      // Dirigindo: câmera atrás do veículo e centrada, e mais longe quanto mais rápido (até +20%).
      const far = ride ? RIDE_CAM[ride.kind ?? 'carro'] * (1 + Math.min(0.2, Math.abs(ride.speed) * 0.012)) : CAM_DIST;
      this.camFar += (far - this.camFar) * Math.min(1, dt * 4);
      const dist = this.camFar * (1 - 0.5 * this.aimT);
      const shoulder = ride ? 0 : SHOULDER;
      const pivot = new THREE.Vector3(me.pos.x + right.x * shoulder, 1.65 + this.camY, me.pos.z + right.z * shoulder);
      const horiz = Math.cos(this.pitch) * dist;
      const cam = new THREE.Vector3(pivot.x - fwd.x * horiz, pivot.y + Math.sin(this.pitch) * dist, pivot.z - fwd.z * horiz);
      cam.x = Math.max(-this.map.halfW + 0.3, Math.min(this.map.halfW - 0.3, cam.x));
      cam.z = Math.max(-this.map.halfD + 0.3, Math.min((this.map.northZ ?? this.map.halfD) - 0.3, cam.z));
      cam.y = Math.max(0.4 + this.camY, cam.y);
      // Não atravessa paredes: puxa a câmera para antes do primeiro obstáculo entre ela e o jogador.
      const hit = segmentBoxHit(this.map.boxes, pivot, cam);
      if (hit < 1) {
        const t = Math.max(0.12, hit - 0.3 / dist);
        cam.lerpVectors(pivot, cam, t);
      }
      this.shake *= Math.pow(0.02, dt);
      cam.x += Math.sin(now * 0.09) * this.shake;
      cam.y += Math.cos(now * 0.11) * this.shake;
      cam.x += Math.sin(now * 0.37) * 0.12 * this.furyPulse;
      cam.y += Math.cos(now * 0.41) * 0.12 * this.furyPulse;
      this.camera.position.copy(cam);
      // Sombra: acompanha o jogador num raio pequeno (um pouco à frente, onde a câmera olha), presa à grade
      // de texels. No helicóptero cobre muito mais, mais grossa, e só redesenha 1 frame em 3.
      if (this.sun) {
        const heli = ride?.kind === 'helicoptero';
        setShadowArea(this.sun, heli ? SHADOW_HELI : SHADOW_FOOT);
        const ahead = heli ? 40 : 14;
        this.sun.shadow.autoUpdate = !heli;
        if (!heli || this.shadowFrame++ % 3 === 0) {
          followSun(this.sun, me.pos.x + fwd.x * ahead, me.pos.z + fwd.z * ahead);
          this.sun.shadow.needsUpdate = true;
        }
      }
      if (ride) this.camera.lookAt(pivot.x + fwd.x * 3, pivot.y - 0.2, pivot.z + fwd.z * 3);
      else {
        // A pé, olha no ângulo do mouse: mirar num ponto fixo à frente travava a mira perto de 30° para baixo.
        const p = this.lookPitch();
        this.camera.lookAt(cam.x + fwd.x * Math.cos(p), cam.y - Math.sin(p), cam.z + fwd.z * Math.cos(p));
      }
      if (this.fpNow) {
        // 1ª pessoa: olhos um pouco à frente da cabeça; o pitch da órbita (0.25 = padrão) vira olhar reto.
        // shortcut: o próprio boneco some inteiro (sem braços de 1ª pessoa); braços próprios ficam para a fase 1b do plano.
        const p = this.lookPitch();
        const eye = new THREE.Vector3(me.pos.x + fwd.x * 0.25, 1.6 + this.camY, me.pos.z + fwd.z * 0.25);
        this.camera.position.copy(eye);
        this.camera.position.y += Math.cos(now * 0.11) * this.shake * 0.5;
        this.camera.lookAt(eye.x + fwd.x * Math.cos(p), eye.y - Math.sin(p), eye.z + fwd.z * Math.cos(p));
        const mine = this.views.get(me.id);
        if (mine) mine.root.visible = false;
      }
    }
    waterTime.value = now / 1000;
    this.passarHora(now);
    this.renderer.render(this.scene, this.camera);
    this.points?.update(sample.match.points, now, this.camera.position);
    this.markers?.update(this.camera, me?.pos ?? null, sample.match);
    if (this.map) cadeirasVisiveis(this.scene, this.map.stadium, this.camera.position);
    this.dominationNotices(sample.match);
    this.drawMinimap(me, sample.fighters, sample.match.points, sample.match.cars);
    if (this.tabDownAt && !this.scoreboardShown && now - this.tabDownAt >= 220) {
      this.scoreboardShown = true;
      this.cb.onScoreboard(true);
    }

    // HUD a ~10 Hz (React não precisa de 60 fps).
    this.hudAcc += dt;
    if (this.hudAcc >= 0.1) {
      this.hudAcc = 0;
      const sedes = this.map?.sedes;
      const myTeam = this.welcome.team;
      const inSede = (team: number) => {
        const sd = sedes?.find((x) => x.team === team);
        return !!(me && sd && inRect(me.pos, sd.area));
      };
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
        inEnemySede: !!sedes?.some((sd) => sd.team !== myTeam && sd.team !== this.solids?.sedeAberta && inSede(sd.team)),
        inVehicle: !!this.predictor?.self?.vehicle,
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
        danger: this.danger,
        bpm: me ? heartBpm(me.hp, DEFAULT_COMBAT_DATA.constants.maxHp) : 70,
      });
      // Música: mais intensa com briga perto, ponto em disputa e no último minuto.
      const near = me ? sample.fighters.filter((f) => f.team !== me.team && Math.hypot(f.pos.x - me.pos.x, f.pos.z - me.pos.z) < 8).length : 0;
      const lastMinute = sample.match.ticksLeft !== null && sample.match.ticksLeft < 60 * 60;
      const cena = this.map?.size === 'morro' ? cenaDaPartida(sample.match, myTeam, this.solids?.sedeAberta) : 'base';
      const disputa = this.map?.size === 'morro' && sample.match.points[0]?.contested;
      setMusica(Math.min(1, near * 0.25 + (lastMinute ? 0.5 : 0) + (disputa ? 0.3 : 0)), cena, me && sedes && this.map?.size === 'morro' ? cantoDe(sedes, me.pos, myTeam, cena) : { time: myTeam, vol: 0 });
    }
  };
}
