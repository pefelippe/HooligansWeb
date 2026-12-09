import { BANDAGEM, BOMBA, CHAT_MAX, cityPlace, COLETE, CURATIVO, DEFAULT_COMBAT_DATA, GAS, inDominacao, type MatchResult, type ShopCategory, shopItems, type TeamSide, torcidaOfTeam, TORCIDAS, type WeaponDef } from '@torcidas/shared';
import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
import { type FeedEntry, GameEngine, type HudState } from '../game/engine';
import { getVolume, playSound, setVolume, type VolumeKind } from '../game/sfx';
import { reduceFlashes, setReduceFlashes } from '../game/feedback';
import { CONTROLS, ControlsList } from './controls';
import { Badge, Crest, inkOn, ItemIcon, Key, Meter, teamGlow } from './kit';
import './hud.css';
import './markers.css';
import { type MatchProgress, ResultProgress } from './ResultProgress';
import './screens.css';

const C = DEFAULT_COMBAT_DATA.constants;
const ITEMS = shopItems();
const CATEGORIES: [ShopCategory, string][] = [
  ['branca', 'Armas brancas'],
  ['arremessavel', 'Arremessáveis'],
  ['fogo', 'Armas de fogo'],
  ['equipamento', 'Equipamento'],
];
/** Roda de armas (Z): no mínimo 8 fatias, as que sobram ficam vazias. */
const WHEEL_MIN = 8;
/** Armas que você tem (na ordem da roda do mouse, como o wheelOf do servidor) e os arremessáveis com estoque. */
function wheelItems(me: { weapon: string; bag: string[]; bombas: number; gases: number }): string[] {
  return [...Object.keys(DEFAULT_COMBAT_DATA.weapons).filter((id) => id === me.weapon || me.bag.includes(id)), ...(me.bombas > 0 ? [BOMBA.id] : []), ...(me.gases > 0 ? [GAS.id] : [])];
}
/** Fatia da roda para onde o mouse aponta (0 = topo, sentido horário), ou -1 no centro. */
function wheelSlice(v: { x: number; y: number }, n: number): number {
  if (Math.hypot(v.x, v.y) < 30) return -1;
  const a = (Math.atan2(v.x, -v.y) + 2 * Math.PI) % (2 * Math.PI);
  return Math.round(a / ((2 * Math.PI) / n)) % n;
}
/** Geometria da roda (px num quadrado de 640): fatias com vão de 6 px, anel de 128 a 290. */
const RW = { c: 320, r: 128, R: 290 };
function wheelPaths(n: number): { d: string; icon: { x: number; y: number }; arc: string }[] {
  const step = (2 * Math.PI) / n;
  const pt = (rad: number, a: number) => `${(RW.c + rad * Math.sin(a)).toFixed(1)} ${(RW.c - rad * Math.cos(a)).toFixed(1)}`;
  return Array.from({ length: n }, (_, i) => {
    const a0 = (i - 0.5) * step;
    const a1 = (i + 0.5) * step;
    const go = 3 / RW.R;
    const gi = 3 / RW.r;
    const mid = (RW.R + RW.r) / 2;
    return {
      d: `M${pt(RW.R, a0 + go)}A${RW.R} ${RW.R} 0 0 1 ${pt(RW.R, a1 - go)}L${pt(RW.r, a1 - gi)}A${RW.r} ${RW.r} 0 0 0 ${pt(RW.r, a0 + gi)}Z`,
      icon: { x: RW.c + mid * Math.sin(i * step), y: RW.c - mid * Math.cos(i * step) },
      arc: `M${pt(RW.R + 12, a0 + 0.04)}A${RW.R + 12} ${RW.R + 12} 0 0 1 ${pt(RW.R + 12, a1 - 0.04)}`,
    };
  });
}
const THROW_NAME: Record<string, string> = { bomba: 'Bomba', gas: 'Gás' };
const itemName = (id: string) => THROW_NAME[id] ?? DEFAULT_COMBAT_DATA.weapons[id]?.nome ?? id;
/** Uma linha sobre o item na roda (mesmos fatos da loja). */
function itemHint(id: string): string {
  if (id === BOMBA.id) return `Clique arremessa: derruba quem estiver a ${C.throwables.bomba.radius} m.`;
  if (id === GAS.id) return 'Clique arremessa: nuvem que deixa o rival lento.';
  const w = DEFAULT_COMBAT_DATA.weapons[id];
  if (!w) return '';
  return w.municao ? `${w.municao} balas, sem recarga. Botão direito mira.` : w.durabilidade ? `Aguenta ${w.durabilidade} golpes.` : 'Não quebra.';
}

/** Ícones de traço (24×24) do HUD: status, local, dinheiro, jogadores. */
const HUD_ICONS: Record<string, string> = {
  vida: 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z',
  colete: 'M12 3l7 3v5c0 4.6-3 8.4-7 10-4-1.6-7-5.4-7-10V6Z',
  folego: 'M13 3L5 14h6l-1 7 8-11h-6Z',
  raca: 'M12 3c1 4 5 5.5 5 10a5 5 0 0 1-10 0c0-2.2 1-3.6 2-4.6.3 1.6 1 2.6 2 2.6 0-3 .2-5.6 1-8Z',
  furia: 'M12 2v6M12 16v6M2 12h6M16 12h6M5 5l4 4M15 15l4 4M19 5l-4 4M9 15l-4 4',
  ar: 'M12 4v7M12 11l-3 2M12 11l3 2M8.5 7.5C5 8 4 12 4 16c0 2 1 3 2.5 3S9 17 9 15v-4M15.5 7.5C19 8 20 12 20 16c0 2-1 3-2.5 3S15 17 15 15v-4',
  pin: 'M12 21s-6-6.2-6-11a6 6 0 0 1 12 0c0 4.8-6 11-6 11ZM12 7.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4',
  grana: 'M3 6h18v12H3zM12 9.4a2.6 2.6 0 1 0 0 5.2 2.6 2.6 0 0 0 0-5.2',
  gente: 'M9 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6M3 19c.6-3.4 3-5 6-5s5.4 1.6 6 5M16 5.5a3 3 0 0 1 0 5.6M18 14.4c1.6.6 2.6 2 3 4.6',
  relogio: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16M12 8v4l3 2',
  ok: 'M5 12.5l4.5 4.5L19 7.5',
  alerta: 'M12 4l9 16H3ZM12 10v4M12 17v.5',
};
function HudIcon({ name, size = 18 }: { name: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={HUD_ICONS[name]} />
    </svg>
  );
}
/** Cartões de aviso (topo à direita): título e ícone por tipo. */
const TOAST: Record<'ally' | 'enemy' | 'cash', { title: string; icon: string }> = {
  ally: { title: 'Dominação', icon: 'ok' },
  enemy: { title: 'Sob ataque', icon: 'alerta' },
  cash: { title: 'Renda', icon: 'ok' },
};
const CHANNEL_LABEL: Record<string, string> = { healing: 'Aplicando curativo', reviving: 'Levantando aliado' };

const REASONS: Record<string, string> = {
  fora_da_sede: 'Só dá para comprar dentro da sua sede',
  saldo_insuficiente: 'Saldo insuficiente',
  ja_possui: 'Essa arma já está com você (roda do mouse troca)',
  limite: 'Você já está no limite desse item',
  nivel: 'Seu nível ainda não libera esse item',
  morto: 'Caído não compra: espere ser levantado ou renascer',
  partida_encerrada: 'A partida acabou',
  fora_da_garagem: 'Só dá para tirar veículo na garagem da sua sede',
  espera: 'Espere um pouco para tirar outro veículo',
  limite_torcida: 'Sua torcida já tem veículos demais na rua',
  sem_vaga: 'Garagem lotada: tire os veículos do pátio',
};
const VEHICLE_NAME: Record<string, string> = { moto: 'Moto', carro: 'Carro' };

/** Atributos de 0 a 1 para os cards da loja. */
function weaponStats(w: WeaponDef) {
  const l = w.moves.light[0];
  const reach = l?.hitbox.shape === 'arc' ? l.hitbox.range : l?.hitbox.shape === 'capsule' ? l.hitbox.to : 1;
  return [
    ['Dano', Math.min(1, (l?.damage ?? 6) / 18)],
    ['Alcance', Math.min(1, reach / 2.3)],
    ['Velocidade', Math.min(1, 5 / (l?.startup ?? 5) / 1.25)],
    ['Defesa', Math.min(1, w.blockAbsorb)],
  ] as const;
}

const fmtClock = (secs: number) => `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;

interface Props {
  serverUrl: string;
  ticket: string;
  onExit: () => void;
  /** Partida rápida: pede a vaga de volta (o servidor devolve a mesma partida). */
  onReconnect?: () => void;
  /** Partida rápida: XP e desafios de antes, para a tela de progresso no fim. */
  progress?: MatchProgress;
  /** Partida rápida: botão "Jogar de novo" no resultado. */
  onPlayAgain?: () => void;
}

const MATCHES_KEY = 'torcidas.partidas';
function firstMatches(): boolean {
  const n = Number(localStorage.getItem(MATCHES_KEY)) || 0;
  localStorage.setItem(MATCHES_KEY, String(n + 1));
  return n < 3;
}

export function Game({ serverUrl, ticket, onExit, onReconnect, progress, onPlayAgain }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const minimapRef = useRef<HTMLCanvasElement>(null);
  const [bigMap, setBigMap] = useState(false);
  // Barra de itens: some sozinha; 1–5 ou a roda do mouse mostram por 2,5 s.
  const [hotbar, setHotbar] = useState(false);
  const hotbarTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const engineRef = useRef<GameEngine | null>(null);
  const [hud, setHud] = useState<HudState | null>(null);
  /** Chat (topo à esquerda): sistema (nocautes, dominações) e as mensagens dos jogadores. */
  const [chat, setChat] = useState<FeedEntry[]>([]);
  /** Digitando no chat (Enter abre): para todos ou só para a torcida (Tab troca). */
  const [talk, setTalk] = useState<{ toTeam: boolean; text: string } | null>(null);
  const talkRef = useRef(false);
  const [shopOpen, setShopOpen] = useState(false);
  const [toast, setToast] = useState<{ text: string; ok: boolean } | null>(null);
  /** Avisos de dominação/renda: cartões no topo à direita (até 3). */
  const [notices, setNotices] = useState<{ id: number; text: string; kind: 'ally' | 'enemy' | 'cash' }[]>([]);
  /** Tab segurado: placar. */
  const [board, setBoard] = useState(false);
  const markerRef = useRef<HTMLDivElement>(null);
  const [result, setResult] = useState<MatchResult | null>(null);
  const [closed, setClosed] = useState<string | null>(null);
  /** A rede caiu (não foi o servidor que encerrou): volta sozinho para a vaga guardada. */
  const [dropped, setDropped] = useState(false);
  // Queda de rede no meio da partida: tenta voltar em 1,5 s (a vaga fica guardada 60 s no servidor).
  const autoReconnect = dropped && !result && onReconnect;
  useEffect(() => {
    if (!autoReconnect) return;
    const t = setTimeout(autoReconnect, 1500);
    return () => clearTimeout(t);
  }, [autoReconnect]);
  const [hitDirs, setHitDirs] = useState<{ id: number; angle: number; power: number }[]>([]);
  /** Flash verde da cura e faixa "FÚRIA PRONTA" (id troca = anima de novo). */
  const [healFlash, setHealFlash] = useState(0);
  const [furyBanner, setFuryBanner] = useState(0);
  const [vols, setVols] = useState(() => ({ sfx: getVolume('sfx'), music: getVolume('music'), alert: getVolume('alert') }));
  const [lessFlash, setLessFlash] = useState(reduceFlashes);
  // Nas 3 primeiras partidas os comandos já começam abertos (H esconde).
  const [showControls, setShowControls] = useState(firstMatches);
  const [pick, setPick] = useState(ITEMS[0]?.id ?? '');
  const [cat, setCat] = useState<ShopCategory>('branca');
  const shopOpenRef = useRef(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [garageOpen, setGarageOpen] = useState(false);
  const garageRef = useRef(false);
  // Painel abrindo (loja ou menu): vush.
  useEffect(() => {
    if (shopOpen || menuOpen) playSound('uiWhoosh', { volume: 0.8 });
  }, [shopOpen, menuOpen]);
  const [menuKeys, setMenuKeys] = useState(false);
  const menuOpenRef = useRef(false);
  const menuAt = useRef(0);
  const resultRef = useRef(false);
  const [sens, setSens] = useState(1);
  const [wheel, setWheel] = useState<{ x: number; y: number } | null>(null);
  const wheelRef = useRef<{ x: number; y: number } | null>(null);
  /** O que está na roda agora (o callback do engine é criado uma vez só). */
  const wheelItemsRef = useRef<string[]>([]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'KeyH' && !e.repeat) setShowControls((v) => !v);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let hitId = 0;
    let noticeId = 0;
    const engine = new GameEngine(canvas, serverUrl, ticket, {
      onHud: setHud,
      onPulse: (kind) => {
        const id = Date.now();
        if (kind === 'heal') {
          if (!reduceFlashes()) setHealFlash(id);
          return;
        }
        setFuryBanner(id);
        setTimeout(() => setFuryBanner((b) => (b === id ? 0 : b)), 1500);
      },
      onNotice: (text, kind) => {
        const id = ++noticeId;
        setNotices((n) => [{ id, text, kind }, ...n].slice(0, 3));
        setTimeout(() => setNotices((n) => n.filter((x) => x.id !== id)), 4000);
      },
      onFeed: (e) => {
        setChat((f) => [...f, e].slice(-6));
        setTimeout(() => setChat((f) => f.filter((x) => x.id !== e.id)), e.from ? 15000 : 8000);
      },
      onHitFrom: (angle, damage) => {
        const id = ++hitId;
        // Golpe mais forte = arco maior e mais opaco.
        const power = Math.min(1, 0.35 + damage / 30);
        setHitDirs((h) => [...h, { id, angle, power }]);
        // Apanhou com a loja aberta: fecha para você reagir (a loja não pausa a briga).
        if (shopOpenRef.current) {
          shopOpenRef.current = false;
          setShopOpen(false);
          engine.inputEnabled = true;
        }
        setTimeout(() => setHitDirs((h) => h.filter((x) => x.id !== id)), 700);
      },
      onBuyResult: (ok, item, reason) => {
        const nome = ITEMS.find((i) => i.id === item)?.nome ?? VEHICLE_NAME[item] ?? item;
        setToast({ text: ok ? `Pegou: ${nome}` : (REASONS[reason ?? ''] ?? reason ?? 'Compra negada'), ok });
        setTimeout(() => setToast(null), 2200);
      },
      onMatchEnd: (r) => {
        resultRef.current = true;
        menuOpenRef.current = false;
        setMenuOpen(false);
        setResult(r);
        if (document.pointerLockElement) document.exitPointerLock();
      },
      onToggleShop: () => {
        const open = !shopOpenRef.current;
        shopOpenRef.current = open;
        setShopOpen(open);
        engine.inputEnabled = !open;
        if (open && document.pointerLockElement) document.exitPointerLock();
        if (!open) engine.requestPointerLock();
      },
      onGarage: () => openGarage(),
      onBigMap: setBigMap,
      onHotbar: () => {
        setHotbar(true);
        clearTimeout(hotbarTimer.current);
        hotbarTimer.current = setTimeout(() => setHotbar(false), 2500);
      },
      onMenu: () => openMenu(),
      onWheel: (v, commit) => {
        const last = wheelRef.current;
        wheelRef.current = v;
        setWheel(v);
        const items = wheelItemsRef.current;
        const id = last ? items[wheelSlice(last, Math.max(WHEEL_MIN, items.length))] : undefined;
        if (commit && id) engine.equip(id);
      },
      onScoreboard: setBoard,
      onClose: (reason, code) => {
        setClosed(reason);
        setDropped(code < 4000);
      },
    });
    engine.setMinimapCanvas(minimapRef.current);
    engine.setMarkerLayer(markerRef.current);
    engineRef.current = engine;
    setSens(engine.sensitivity);
    return () => engine.destroy();
  }, [serverUrl, ticket]);

  // Esc: fecha a loja; senão abre/fecha o menu. Com o mouse preso o Esc chega como "perdeu o lock" (onMenu).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || talkRef.current) return;
      if (garageRef.current && (e.key === 'Escape' || e.code === 'KeyE')) return closeGarage();
      if (e.key === 'Enter' && !shopOpen && !menuOpen && !resultRef.current && engineRef.current?.inputEnabled) return openTalk();
      if (e.key !== 'Escape') return;
      if (engineRef.current?.closeBigMap()) return;
      if (shopOpen) closeShop();
      // O mesmo Esc pode chegar como tecla logo depois de soltar o lock: não fecha o menu que acabou de abrir.
      else if (menuOpen) {
        if (performance.now() - menuAt.current > 300) closeMenu();
      } else openMenu();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // shortcut: o menu não pausa a partida (é online), só tira o controle; poderia avisar o time no futuro.
  function openMenu() {
    if (menuOpenRef.current || shopOpenRef.current || garageRef.current || resultRef.current) return;
    menuOpenRef.current = true;
    menuAt.current = performance.now();
    setMenuKeys(false);
    setMenuOpen(true);
    const engine = engineRef.current;
    if (engine) engine.inputEnabled = false;
    if (document.pointerLockElement) document.exitPointerLock();
  }

  // Chat: enquanto digita o boneco para (as teclas vão para o campo) e o mouse fica solto.
  function openTalk() {
    talkRef.current = true;
    setTalk({ toTeam: false, text: '' });
    const engine = engineRef.current;
    if (engine) engine.inputEnabled = false;
    if (document.pointerLockElement) document.exitPointerLock();
  }

  function closeTalk(send: boolean) {
    if (send && talk?.text.trim()) engineRef.current?.say(talk.text, talk.toTeam);
    talkRef.current = false;
    setTalk(null);
    const engine = engineRef.current;
    if (!engine) return;
    engine.inputEnabled = true;
    engine.requestPointerLock();
  }

  // Garagem da sede (E no pátio): escolhe moto ou carro; o servidor confere a regra e responde no toast.
  function openGarage() {
    if (garageRef.current || menuOpenRef.current || shopOpenRef.current || resultRef.current) return;
    garageRef.current = true;
    setGarageOpen(true);
    const engine = engineRef.current;
    if (engine) engine.inputEnabled = false;
    if (document.pointerLockElement) document.exitPointerLock();
  }

  function closeGarage() {
    garageRef.current = false;
    setGarageOpen(false);
    const engine = engineRef.current;
    if (!engine) return;
    engine.inputEnabled = true;
    engine.requestPointerLock();
  }

  function closeMenu() {
    menuOpenRef.current = false;
    setMenuOpen(false);
    const engine = engineRef.current;
    if (!engine) return;
    engine.inputEnabled = true;
    engine.requestPointerLock();
  }

  const closeShop = () => {
    shopOpenRef.current = false;
    setShopOpen(false);
    if (engineRef.current) {
      engineRef.current.inputEnabled = true;
      engineRef.current.requestPointerLock();
    }
  };

  const me = hud?.me ?? null;
  const money = me?.money ?? null;
  const lastMoney = useRef<number | null>(null);
  const [gain, setGain] = useState<{ id: number; v: number } | null>(null);
  useEffect(() => {
    const prev = lastMoney.current;
    lastMoney.current = money;
    if (prev !== null && money !== null && money > prev) setGain({ id: Date.now(), v: money - prev });
  }, [money]);
  const team = hud?.team ?? 0;
  /** null na cidade sem fim (sem relógio). */
  const secs = hud?.match?.ticksLeft == null ? null : Math.ceil(hud.match.ticksLeft / 60);
  // Sair da cidade sem fim: pede o resultado da sessão; se não chegar logo, sai assim mesmo.
  const exit = () => {
    const engine = engineRef.current;
    if (!engine || result || hud?.match?.ticksLeft !== null) return onExit();
    engine.leave();
    setTimeout(() => {
      if (!resultRef.current) onExit();
    }, 1500);
  };
  const nick = (id: string) => hud?.roster[id]?.nick ?? id;
  const weapon = me ? DEFAULT_COMBAT_DATA.weapons[me.weapon] : undefined;
  const lowHp = !!me && !!hud?.danger && me.state !== 'ko' && me.state !== 'dead';
  // Perigo 0..1 (35% de vida → 5%) para a borda vermelha e a dessaturação.
  const perigo = lowHp && me ? Math.max(0.25, Math.min(1, (0.35 - me.hp / C.maxHp) / 0.3)) : 0;
  const furyReady = !!me && me.fury >= C.fury.max && !me.furyMode;
  const myTorcida = TORCIDAS[team];
  // Loja: estado de compra de cada item (mesmas regras do servidor, só para o botão).
  // Loja em qualquer lugar; só caído no chão não compra.
  const canShop = me?.state !== 'downed';
  const itemState = (id: string) => {
    const it = ITEMS.find((i) => i.id === id);
    if (!it || !me) return { owned: false, locked: false, disabled: true, label: 'Comprar' };
    const full: Record<string, boolean> = {
      [COLETE.id]: me.colete >= C.colete.hp,
      [BANDAGEM.id]: me.bandagens >= BANDAGEM.max,
      [BOMBA.id]: me.bombas >= BOMBA.max,
      [GAS.id]: me.gases >= GAS.max,
      [CURATIVO.id]: me.curativos >= CURATIVO.maxPorJogador,
    };
    const owned = it.tipo === 'arma' ? me.weapon === it.id || me.bag.includes(it.id) : !!full[it.id];
    const locked = me.level < it.nivelMin;
    const label = owned
      ? it.tipo === 'arma'
        ? me.weapon === it.id
          ? 'Equipada'
          : 'Na mochila'
        : 'Limite atingido'
      : locked
        ? `Libera no nível ${it.nivelMin}`
        : !canShop
          ? 'Caído não compra'
          : me.money < it.preco
            ? 'Saldo insuficiente'
            : it.preco === 0
              ? 'Pegar'
              : `Comprar · $${it.preco}`;
    return { owned, locked, disabled: owned || locked || !canShop || me.money < it.preco, label };
  };
  const sel = ITEMS.find((i) => i.id === pick) ?? ITEMS[0];
  const selWeapon = sel ? DEFAULT_COMBAT_DATA.weapons[sel.id] : undefined;
  const selState = itemState(sel?.id ?? '');
  const dominacoes = engineRef.current?.dominacoes ?? [];
  const teams: TeamSide[] = engineRef.current?.teams ?? [0, 1];

  const items = me ? wheelItems(me) : [];
  wheelItemsRef.current = items;
  const slices = Math.max(WHEEL_MIN, items.length);
  const paths = useMemo(() => wheelPaths(slices), [slices]);
  const wheelOpen = !!wheel && !!me;
  const hudHidden = shopOpen || menuOpen || !!result;
  // Dominação no topo: a que você pisa ou a que seu time está enchendo.
  const dom = (() => {
    if (!me || !hud?.match) return null;
    const capId = hud.match.capturing?.[team] ?? null;
    // Dentro de veículo não domina (o servidor não conta): a barra só mostra a que seu time está enchendo.
    const def = (hud.inVehicle ? undefined : dominacoes.find((d) => inDominacao(me.pos, d))) ?? dominacoes.find((d) => d.id === capId);
    const p = def && hud.match.points.find((x) => x.id === def.id);
    if (!def || !p) return null;
    const pct = Math.round(p.progress * 100);
    const mine = p.owner === team && (p.capTeam === null || p.capTeam === team) && p.progress >= 1;
    // Barra do rival esvaziando com o seu time no ponto: você está neutralizando, não ele dominando.
    const draining = p.capTeam !== null && p.capTeam !== team && capId === p.id;
    const enemy = p.contested || (p.capTeam !== null && p.capTeam !== team && !draining);
    const label = p.contested ? 'em disputa' : mine ? 'do seu time' : p.capTeam === team ? `dominando · ${pct}%` : draining ? `neutralizando · ${100 - pct}%` : p.capTeam !== null ? `rival dominando · ${pct}%` : 'fique no ponto';
    const color = p.capTeam === null ? 'transparent' : p.capTeam === team ? 'var(--hud-acc)' : teamGlow(torcidaOfTeam(p.capTeam));
    return { def, p, pct, label, color, enemy };
  })();
  const place = me && engineRef.current?.isCity ? cityPlace(me.pos) : null;
  const placeNear = me && dominacoes.find((d) => inDominacao(me.pos, d))?.nome;

  return (
    <div className={`game${wheelOpen ? ' wheel-open' : ''}${hud?.respawnIn != null && !result ? ' ko-on' : ''}`}>
      <canvas
        ref={canvasRef}
        className="game-canvas"
        style={perigo ? { filter: `saturate(${(1 - 0.4 * perigo).toFixed(2)})` } : undefined}
        onClick={() => !shopOpen && !menuOpen && !result && engineRef.current?.requestPointerLock()}
      />
      {lowHp && <div className={`vignette${hud?.danger === 2 ? ' crit' : ''}${lessFlash ? ' still' : ''}`} style={{ '--perigo': perigo.toFixed(2), '--bpm': Math.round(hud?.bpm ?? 70) } as CSSProperties} />}
      {/* Fúria: tela inteira tingida de vermelho (o perigo fica só nas bordas). */}
      <div className={`fury-tint${me?.furyMode ? ' on' : ''}`} />
      {healFlash > 0 && <div key={healFlash} className="heal-flash" onAnimationEnd={() => setHealFlash(0)} />}
      {furyBanner > 0 && !hudHidden && (
        <div className={`fury-banner${lessFlash ? ' still' : ''}`}>
          FÚRIA PRONTA · <Key>B</Key>
        </div>
      )}
      {me?.furyMode && me.furyCombo >= 2 && !hudHidden && (
        <div key={me.furyCombo} className={`fury-combo${lessFlash ? ' still' : ''}`} style={{ fontSize: `${Math.min(88, 40 + me.furyCombo * 5)}px` }}>
          ×{me.furyCombo}
        </div>
      )}

      {/* Dominação: marcadores na tela (o engine move a cada quadro) */}
      <div className="h-markers" ref={markerRef} hidden={hudHidden} />

      {/* Topo à esquerda: chat. Por enquanto só o sistema fala (nocautes, dominações). */}
      {(chat.length > 0 || talk) && !hudHidden && (
        <section className={`hx-chat${talk ? ' typing' : ''}`} aria-label="Chat" aria-live="polite">
          {chat.map((m) => (
            <p key={m.id}>
              {m.from ? (
                <span className="hx-tag" style={{ background: teamGlow(torcidaOfTeam(m.from.team)), color: inkOn(teamGlow(torcidaOfTeam(m.from.team))) }}>
                  {m.from.nick}
                  {m.from.toTeam ? ' · torcida' : ''}
                </span>
              ) : m.mine ? (
                <span className="hx-tag" style={{ background: teamGlow(myTorcida), color: inkOn(teamGlow(myTorcida)) }}>
                  Torcida
                </span>
              ) : (
                <span className="hx-tag sys">Sistema</span>
              )}
              {m.text}
            </p>
          ))}
          {talk && (
            <label className="hx-talk">
              <span className={`hx-tag${talk.toTeam ? '' : ' sys'}`}>{talk.toTeam ? 'Torcida' : 'Todos'}</span>
              <input
                autoFocus
                maxLength={CHAT_MAX}
                value={talk.text}
                placeholder="Fala aí… (Tab: todos / torcida)"
                onChange={(e) => setTalk({ ...talk, text: e.target.value })}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Enter') closeTalk(true);
                  else if (e.key === 'Escape') closeTalk(false);
                  else if (e.key === 'Tab') {
                    e.preventDefault();
                    setTalk({ ...talk, toTeam: !talk.toTeam });
                  }
                }}
                onBlur={() => closeTalk(false)}
              />
            </label>
          )}
        </section>
      )}

      {/* Topo no meio: dominação em andamento */}
      {dom && !hudHidden && (
        <div className={`hx-dom${dom.enemy ? ' enemy' : ''}`}>
          <b>{dom.def.nome}</b>
          <span>
            <i>
              <i style={{ width: `${dom.pct}%`, background: dom.color }} />
            </i>
            {dom.label}
          </span>
        </div>
      )}

      {/* Topo à direita: dinheiro, jogadores, relógio, rede; avisos embaixo */}
      {me && !hudHidden && (
        <div className="hx-tr">
          <div className="hx-chips">
            <span className="hx-chip cash" title="Dinheiro: nocautes, dominações e renda dos locais do seu time">
              <HudIcon name="grana" />${me.money}
              {gain && (
                <em key={gain.id} className="h-gain">
                  +${gain.v}
                </em>
              )}
            </span>
            <span className="hx-chip" title="Jogadores na partida">
              <HudIcon name="gente" />
              {hud?.fighters.length ?? 0}
            </span>
            {secs !== null && (
              <span className={`hx-chip${secs <= 60 ? ' urgent' : ''}`} title={hud?.match?.scoreToWin ? `Primeiro a ${hud.match.scoreToWin}` : 'Tempo'}>
                <HudIcon name="relogio" />
                {fmtClock(secs)}
              </span>
            )}
            <span className="hx-chip net">
              {hud ? `${Math.round(hud.rtt)} ms` : '—'}
              {hud?.perf && <span title={`${hud.perf.ms.toFixed(1)} ms · ${hud.perf.calls} draw calls · ${Math.round(hud.perf.tris / 1000)}k triângulos · qualidade ${hud.perf.quality}`}> · {hud.perf.fps} fps</span>}
              {hud?.muted && <span className="h-muted"> · sem efeitos</span>}
            </span>
          </div>
          {notices.map((n) => (
            <div key={n.id} className={`hx-toast ${n.kind}`}>
              <span className="hx-toast-ico">
                <HudIcon name={TOAST[n.kind].icon} />
              </span>
              <div>
                <small>{TOAST[n.kind].title}</small>
                <p>{n.text}</p>
              </div>
              <i />
            </div>
          ))}
        </div>
      )}

      {/* Direita: status em quadrados que enchem de baixo para cima; efeitos ativos em cima */}
      {me && !hudHidden && (
        <div className="hx-status">
          <div className="h-chips">
            {me.buffed && <span className="chip gold">Grito</span>}
            {me.counter && <span className="chip gold">Contra-golpe</span>}
            {me.bleeding > 0 && <span className="chip red">Sangrando ×{me.bleeding}</span>}
            {me.invulnerable && me.state !== 'dodge' && <span className="chip blue">Protegido</span>}
            {me.slowed && <span className="chip red">Lento</span>}
            {me.furyMode && <span className="chip red">Fúria</span>}
          </div>
          {(
            [
              ['vida', 'Vida', me.state === 'downed' ? 0 : me.hp / C.maxHp, lowHp ? `low${lessFlash ? ' still' : ''}` : ''],
              ['colete', 'Colete', me.colete / C.colete.hp, me.colete > 0 ? '' : 'off'],
              ['folego', 'Fôlego', me.stamina / C.maxStamina, ''],
              ['raca', `Raça · R combo${me.raca >= C.raca.shoutCost ? ' · G grito' : ''}`, me.raca / C.raca.max, me.raca >= C.raca.shoutCost ? 'full' : me.raca >= C.raca.specialCost ? 'ready' : ''],
              // Ar: só nadando no fundo.
              ...(me.water === 'fundo' ? ([['ar', 'Ar: nadando no fundo ele acaba; sem ar, você se afoga. Fora do fundo, volta', me.ar / C.agua.ar, me.water === 'fundo' && me.ar < C.agua.ar * 0.3 ? 'low' : '']] as const) : []),
              ...(me.fury > 0 || me.furyMode
                ? ([['furia', 'Fúria: enche apanhando (mais no cerco) e batendo; cheia, B solta: derruba quem está perto e dá 6 s de fúria', me.furyMode ? 1 : me.fury / C.fury.max, me.furyMode ? 'on' : furyReady ? `fury-ready${lessFlash ? ' still' : ''}` : '']] as const)
                : []),
            ] as const
          ).map(([k, title, v, mod]) => (
            <div key={k} className={`hx-sq ${k} ${mod}`} title={title}>
              <span style={{ height: `${Math.max(0, Math.min(1, v)) * 100}%` }} />
              <HudIcon name={k} size={24} />
            </div>
          ))}
        </div>
      )}

      {/* Embaixo à esquerda: onde você está e o minimapa. Com M, o mapa inteiro. */}
      <div className={`h-map${bigMap ? ' big' : ''}`} hidden={hudHidden && !bigMap}>
        {bigMap ? (
          <header className="hx-maphead">
            <div>
              <small>
                Mapa · <Key>M</Key> fecha
              </small>
              <h2>{engineRef.current?.isCity ? 'Fortaleza' : 'Mapa'}</h2>
            </div>
            <ul>
              <li>
                <Badge torcida={myTorcida} size={18} />
                Sede de torcida
              </li>
              <li>
                <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
                  <circle cx="12" cy="12" r="10" fill="#fff" />
                  <path d="M8 18V6l8 3-8 3" fill="#141821" stroke="#141821" strokeWidth="1.6" />
                </svg>
                Dominação
              </li>
              <li>
                <i className="lg-av" />
                Avenida
              </li>
              <li>
                <i className="lg-sq" style={{ background: '#7fb069' }} />
                Parque e praça
              </li>
              <li>
                <i className="lg-sq" style={{ background: '#4f9bd1' }} />
                Água
              </li>
              <li>
                <i className="lg-dot" style={{ background: '#ffd166' }} />
                Você
              </li>
              <li>
                <i className="lg-dot" style={{ background: '#4dabf7' }} />
                Aliado
              </li>
              <li>
                <i className="lg-dot" style={{ background: '#ff5c5c' }} />
                Inimigo
              </li>
            </ul>
          </header>
        ) : (
          place && (
            <div className="hx-loc">
              <span>
                <HudIcon name="pin" />
              </span>
              <b>{place.bairro}</b>
              <small>· {placeNear ?? place.perto}</small>
            </div>
          )
        )}
        <canvas ref={minimapRef} width={300} height={210} />
      </div>

      {/* Mira e indicadores */}
      {hud?.pointerLocked && <div className={`crosshair${hud.aiming ? ' aim' : ''}`} />}
      {/* Dentro de uma dominação: anel de captura em volta da mira (o nome e o % ficam no topo). */}
      {dom && me && !hud?.inVehicle && inDominacao(me.pos, dom.def) && (
        <div className={`h-ring${dom.p.contested ? ' contested' : ''}`} style={{ background: `conic-gradient(${dom.color} 0 ${dom.pct}%, rgba(255,255,255,0.16) ${dom.pct}% 100%)` }} />
      )}
      {hud?.lockTargetNick && <div className="lock-tag">Alvo · {hud.lockTargetNick}</div>}
      {hitDirs.map((h) => (
        <div key={h.id} className="hitdir" style={{ transform: `translate(-50%, -50%) rotate(${-h.angle}rad) scale(${0.8 + h.power * 0.5})` }}>
          {/* A animação do contêiner some com o arco; a força do golpe vai na opacidade do arco. */}
          <i style={{ opacity: h.power }} />
        </div>
      ))}

      {/* Canalização */}
      {me && CHANNEL_LABEL[me.state] && (
        <div className="channel">
          <span>{CHANNEL_LABEL[me.state]}</span>
          <Meter kind="channel" value={me.channel} max={1} />
        </div>
      )}

      {/* Embaixo no meio: dica de contexto (só a mais importante) e a barra de itens 1–5 */}
      {me && !hudHidden && (
        <div className="hx-bottom">
          {(() => {
            if (toast) return <div className={`hx-prompt ${toast.ok ? 'ok' : 'danger'}`}>{toast.text}</div>;
            const warn = hud?.warnings[0];
            if (warn) return <div className="hx-prompt danger">{warn}</div>;
            if (hud?.inEnemySede) return <div className="hx-prompt danger">Sede rival: você está perdendo vida</div>;
            const t = hud?.prompts[0];
            const m = t ? /^([A-Z0-9]+)(?: \(segure\))?: (.*)$/.exec(t) : null;
            if (t && !m) return <div className="hx-prompt">{t}</div>;
            const [k, text] = m ? [m[1], m[2]] : hud?.inOwnSede ? ['J', 'Loja · na sede a vida regenera'] : [null, null];
            if (!k) return null;
            return (
              <div className="hx-prompt">
                <Key>{k}</Key>
                <span>
                  <small>{/segure/.test(t ?? '') ? 'Segure' : 'Interagir'}</small>
                  {text}
                </span>
              </div>
            );
          })()}
          <div className="hx-hotbar" hidden={!hotbar}>
            {(
              [
                ['1', CURATIVO.id, 'Curativo', me.curativos],
                ['2', BANDAGEM.id, 'Bandagem', me.bandagens],
                ['3', BOMBA.id, 'Bomba', me.bombas],
                ['4', GAS.id, 'Gás', me.gases],
                ['5', null, 'Vazio', 0],
              ] as const
            ).map(([k, id, nome, n]) => (
              <div key={k} className={`hx-slot${id && me.inHand === id ? ' on' : ''}${id && n === 0 ? ' off' : ''}${id ? '' : ' empty'}`}>
                <Key>{k}</Key>
                {id && <small>{n}x</small>}
                {id && <ItemIcon id={id} size={30} />}
                <b>{nome}</b>
              </div>
            ))}
          </div>
          {/* Sempre à vista: dá para provocar o rival e falar no chat. */}
          <div className="hx-social">
            <span>
              <Key>T</Key> Provocar o rival
            </span>
            <span>
              <Key>Enter</Key> Chat
            </span>
          </div>
        </div>
      )}
      {/* Embaixo à direita: o que está na mão (munição quando tem). */}
      {me && !hudHidden && (() => {
        const held = me.inHand ?? me.weapon;
        const municao = held === me.weapon ? DEFAULT_COMBAT_DATA.weapons[held]?.municao : undefined;
        const n = held === BOMBA.id ? me.bombas : held === GAS.id ? me.gases : null;
        return (
          <div className={`hx-weapon${me.inHand ? ' throw' : ''}`}>
            <div>
              <b>{itemName(held)}</b>
              {municao && me.durability !== null ? <span>{me.durability} / {municao}</span> : n !== null ? <span>×{n}</span> : null}
            </div>
            <ItemIcon id={held} size={40} />
          </div>
        );
      })()}

      {/* Caído / nocauteado */}
      {me?.state === 'downed' && !result && (
        <div className="status-banner downed">
          <h2>Caído</h2>
          <p>Você não consegue se mexer. Um aliado te levanta segurando X.</p>
          <Meter kind="bleedout" value={1 - me.channel} max={1} />
        </div>
      )}
      {hud?.respawnIn !== null && hud?.respawnIn !== undefined && !result && (
        <div className="ko-screen">
          {/* Faixa escura no meio da tela, letreiro gigante batendo; o jogo atrás fica em preto e branco. */}
          <div className="ko-band">
            <h2>Se fudeu</h2>
          </div>
          <p>Renascendo na sede em {Math.ceil(hud.respawnIn)} s</p>
          <p className="h-ko-shop">
            <Key>J</Key> Loja: o que comprar agora vem com você
          </p>
        </div>
      )}

      {/* Roda de armas (Z segurado): fatias com o que você tem, a mirada em dourado; soltar equipa. */}
      {wheelOpen && me && (() => {
        const sel = wheelSlice(wheel, slices);
        const id = items[sel];
        const held = me.inHand ?? me.weapon;
        const w = id ? DEFAULT_COMBAT_DATA.weapons[id] : undefined;
        const stats = w ? weaponStats(w) : null;
        const count = (it: string) =>
          it === BOMBA.id ? `×${me.bombas}` : it === GAS.id ? `×${me.gases}` : it === me.weapon && me.durability !== null && DEFAULT_COMBAT_DATA.weapons[it]?.municao ? `${me.durability} / ${DEFAULT_COMBAT_DATA.weapons[it]?.municao}` : null;
        return (
          <>
            <div className="rw-dim" />
            {stats && (
              <div className="rw-stats">
                {[stats[0], stats[2], stats[1], stats[3]].map(([label, v]) => (
                  <div key={label}>
                    <span>{label}</span>
                    <i>
                      <i style={{ width: `${v * 100}%` }} />
                    </i>
                  </div>
                ))}
              </div>
            )}
            <div className="rw">
              <svg width="640" height="640" viewBox="0 0 640 640" aria-hidden="true">
                {paths.map((p, i) => (
                  <path key={i} d={p.d} className={i === sel && items[i] ? 'on' : items[i] ? '' : 'empty'} />
                ))}
                {sel >= 0 && items[sel] && <path d={paths[sel]?.arc} className="arc" />}
              </svg>
              {items.map((it, i) => {
                const pos = paths[i]?.icon;
                if (!pos) return null;
                const n = count(it);
                return (
                  <div key={it} className={`rw-slot${i === sel ? ' on' : ''}${it === held ? ' held' : ''}`} style={{ left: pos.x, top: pos.y }}>
                    <ItemIcon id={it} size={40} />
                    {n && <small>{n}</small>}
                  </div>
                );
              })}
              <div className="rw-center">
                {id ? (
                  <>
                    <b>{itemName(id)}</b>
                    <span>{itemHint(id)}</span>
                    <em>
                      {id === held ? (
                        'já está na mão'
                      ) : (
                        <>
                          solte <Key>Z</Key> para equipar
                        </>
                      )}
                    </em>
                  </>
                ) : (
                  <span>Mire com o mouse</span>
                )}
              </div>
            </div>
          </>
        );
      })()}
      {hud && !hud.pointerLocked && !shopOpen && !menuOpen && !result && <div className="lock-hint">Clique na tela para controlar a câmera</div>}

      {/* Comandos: escondidos (H mostra; também ficam no menu do Esc) */}
      {!result && showControls && (
        <div className="controls">
          {CONTROLS.map(([k, label]) => (
            <div key={k}>
              <Key wide={k.length > 2}>{k}</Key>
              <span>{label}</span>
            </div>
          ))}
        </div>
      )}

      {garageOpen && (
        <div className="overlay h-pause" onClick={closeGarage}>
          <div className="h-menu" onClick={(e) => e.stopPropagation()}>
            <header>
              <h2>Garagem</h2>
              <small>De graça · 1 por vez · 30 s entre um e outro</small>
            </header>
            <div className="h-menu-actions">
              {(['moto', 'carro'] as const).map((kind) => (
                <button
                  key={kind}
                  className="h-menu-btn h-garage"
                  onClick={() => {
                    engineRef.current?.garage(kind);
                    closeGarage();
                  }}
                >
                  <b>{VEHICLE_NAME[kind]}</b>
                  <small>{kind === 'moto' ? 'Mais rápida · piloto e garupa' : '4 lugares · aguenta mais pancada'}</small>
                </button>
              ))}
            </div>
            <p className="h-sec">Tirar outro some com o anterior, inteiro ou quebrado. Até 6 por torcida.</p>
            <button className="h-menu-back" onClick={closeGarage}>
              Voltar <Key>Esc</Key>
            </button>
          </div>
        </div>
      )}

      {/* Menu do Esc: som, música, sensibilidade, atalhos e sair. A partida continua rolando. */}
      {menuOpen && !result && (
        <div className="overlay h-pause">
          <div className={`h-menu${menuKeys ? ' wide' : ''}`} role="dialog" aria-labelledby="h-menu-title">
            <header>
              <h2 id="h-menu-title">{menuKeys ? 'Controles' : 'Pausa'}</h2>
              <small>o jogo segue rolando</small>
            </header>
            {menuKeys ? (
              <>
                <ControlsList />
                <button className="h-menu-btn" onClick={() => setMenuKeys(false)}>
                  Voltar
                </button>
              </>
            ) : (
              <>
                <button className="h-menu-back" onClick={closeMenu}>
                  Voltar ao jogo <Key>Esc</Key>
                </button>
                <div className="h-menu-box">
                  <div className="h-menu-row">
                    <span>
                      Efeitos
                    </span>
                    <button className={`h-switch${hud?.muted ? '' : ' on'}`} aria-pressed={!hud?.muted} aria-label="Efeitos sonoros" onClick={() => engineRef.current?.toggleMute()}>
                      <i />
                    </button>
                  </div>
                  <div className="h-menu-row">
                    <span>
                      Música <Key>N</Key>
                    </span>
                    <button className={`h-switch${hud?.musicOn ? ' on' : ''}`} aria-pressed={!!hud?.musicOn} aria-label="Música (N)" onClick={() => engineRef.current?.switchMusic()}>
                      <i />
                    </button>
                  </div>
                  <label className="h-menu-row col">
                    <span>
                      Mouse <b>{sens.toFixed(1)}×</b>
                    </span>
                    <input
                      type="range"
                      min={0.3}
                      max={2.5}
                      step={0.1}
                      value={sens}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setSens(v);
                        if (engineRef.current) engineRef.current.sensitivity = v;
                      }}
                    />
                  </label>
                  {(
                    [
                      ['sfx', 'Volume dos efeitos'],
                      ['music', 'Volume da música'],
                      ['alert', 'Alertas (vida baixa, fúria)'],
                    ] as const satisfies readonly (readonly [VolumeKind, string])[]
                  ).map(([k, label]) => (
                    <label key={k} className="h-menu-row col">
                      <span>
                        {label} <b>{Math.round(vols[k] * 100)}%</b>
                      </span>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={vols[k]}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          setVolume(k, v);
                          setVols((o) => ({ ...o, [k]: v }));
                        }}
                      />
                    </label>
                  ))}
                  <div className="h-menu-row">
                    <span>Reduzir flashes</span>
                    <button
                      className={`h-switch${lessFlash ? ' on' : ''}`}
                      aria-pressed={lessFlash}
                      aria-label="Reduzir flashes"
                      onClick={() => {
                        setReduceFlashes(!lessFlash);
                        setLessFlash(!lessFlash);
                      }}
                    >
                      <i />
                    </button>
                  </div>
                </div>
                <div className="h-menu-actions">
                  <button className="h-menu-btn" onClick={() => setMenuKeys(true)}>
                    Controles
                  </button>
                  <button className="h-menu-btn exit" onClick={exit}>
                    Sair da partida
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Loja: lista de itens, detalhe e inventário */}
      {shopOpen && me && (
        <div className="overlay">
          <div className="h-shop" role="dialog" aria-labelledby="h-shop-title">
            <header className="h-shop-head">
              <div>
                <small>{myTorcida.sede}</small>
                <h2 id="h-shop-title">Loja</h2>
              </div>
              <dl className="h-inv">
                <div>
                  <dt>Arma</dt>
                  <dd>{weapon?.nome ?? me.weapon}</dd>
                </div>
                <div>
                  <dt>Curativos</dt>
                  <dd>
                    {me.curativos}/{CURATIVO.maxPorJogador}
                  </dd>
                </div>
                <div>
                  <dt>Bandagens</dt>
                  <dd>
                    {me.bandagens}/{BANDAGEM.max}
                  </dd>
                </div>
                <div>
                  <dt>Bomba · Gás</dt>
                  <dd>
                    {me.bombas} · {me.gases}
                  </dd>
                </div>
              </dl>
              <button className="h-close" onClick={closeShop}>
                Fechar <Key>J</Key>
              </button>
            </header>
            {!canShop && <p className="banner danger">Caído não compra: espere ser levantado ou renascer.</p>}
            <div className="h-shop-body">
              <ul className="h-list">
                <li className="h-tabs" role="tablist">
                  {CATEGORIES.map(([id, nome]) => (
                    <button key={id} role="tab" aria-selected={cat === id} className={cat === id ? 'on' : ''} onClick={() => setCat(id)}>
                      {nome}
                    </button>
                  ))}
                </li>
                {ITEMS.filter((it) => it.categoria === cat).map((it) => {
                  const st = itemState(it.id);
                  return (
                    <li key={it.id}>
                      <button className={`h-row ${sel?.id === it.id ? 'on' : ''}`} onClick={() => setPick(it.id)} aria-pressed={sel?.id === it.id}>
                        <span className="h-ico">
                          <ItemIcon id={it.id} size={26} />
                        </span>
                        <b>{it.nome}</b>
                        <small>{st.owned ? (it.tipo === 'arma' ? (me.weapon === it.id ? 'Equipada' : 'Na mochila') : 'No limite') : it.tipo === 'arma' ? DEFAULT_COMBAT_DATA.weapons[it.id]?.tipo : it.id === BANDAGEM.id ? 'Cura rápida' : it.id === BOMBA.id || it.id === GAS.id ? 'Arremesso' : it.id === COLETE.id ? 'Proteção' : 'Consumível'}</small>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {sel && (
                <section className="h-detail">
                  <div className="h-detail-head">
                    <span className="h-ico big">
                      <ItemIcon id={sel.id} size={44} />
                    </span>
                    <div>
                      <small className="h-kicker">{selWeapon ? selWeapon.tipo : 'Consumível'}</small>
                      <h3>{sel.nome}</h3>
                    </div>
                  </div>
                  {selWeapon ? (
                    <>
                      {weaponStats(selWeapon).map(([label, v]) => (
                        <div key={label} className="h-stat">
                          <span>{label}</span>
                          <Meter kind="stat" value={v} max={1} />
                        </div>
                      ))}
                      <p className="muted">
                        {selWeapon.municao ? `${selWeapon.municao} balas, sem recarga: acabou, sai da mão. Parede e carro seguram o tiro.` : selWeapon.durabilidade ? `Aguenta ${selWeapon.durabilidade} golpes.` : 'Não quebra.'} Fica com você mesmo se for nocauteado.
                      </p>
                    </>
                  ) : sel.id === COLETE.id ? (
                    <p className="muted">
                      Segura {C.colete.absorb * 100}% do dano de cada golpe até gastar {C.colete.hp} pontos. Comprar de novo conserta. O seu está em {me.colete}/{C.colete.hp}.
                    </p>
                  ) : sel.id === BOMBA.id ? (
                    <p className="muted">
                      Tecla 3 (ou a roda do mouse) põe na mão; clique joga {C.throwables.range} m à frente e explode na queda. Derruba e empurra todo rival num raio de {C.throwables.bomba.radius} m. Não tira vida. Esquiva na hora certa escapa. Você tem {me.bombas}/{BOMBA.max}.
                    </p>
                  ) : sel.id === GAS.id ? (
                    <p className="muted">
                      Tecla 4 (ou a roda do mouse) põe na mão; clique solta uma nuvem de {C.throwables.gas.ticks / 60} s onde cai. Rival dentro fica lento, sem correr, perde fôlego e para tossindo. Não tira vida. Você tem {me.gases}/{GAS.max}.
                    </p>
                  ) : sel.id === BANDAGEM.id ? (
                    <p className="muted">
                      {BANDAGEM.pacote} bandagens. Cada uma cura +{C.bandagem.amount} na hora, sem parar de andar; dá para apertar seguido (tecla 2). Não estanca sangramento. Você tem {me.bandagens}/{BANDAGEM.max}.
                    </p>
                  ) : (
                    <p className="muted">
                      +{(C.curativo.ticks / C.curativo.interval) * C.curativo.amount} de vida em 2 s e estanca o sangramento. Use com a tecla 1. Você tem {me.curativos}.
                    </p>
                  )}
                  <button className="h-buy" disabled={selState.disabled} onClick={() => engineRef.current?.buy(sel.id)}>
                    {selState.label}
                  </button>
                </section>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Placar: Tab segurado */}
      {board && hud && (
        <div className="overlay soft">
          <div className="panel wide">
            <Scoreboard
              teams={teams}
              rows={teams.map((t) =>
                hud.fighters
                  .filter((f) => f.team === t)
                  .map((f) => ({ id: f.id, nick: nick(f.id), bot: !!hud.roster[f.id]?.bot, kos: f.kos, deaths: f.deaths, assists: f.assists, money: null, state: f.state, weapon: f.weapon })),
              )}
              score={hud.match?.score ?? [0, 0, 0, 0]}
              you={hud.you}
            />
          </div>
        </div>
      )}

      {/* Resultado */}
      {result && (
        <div className="overlay">
          <div className="panel wide result">
            <div className={`result-banner ${result.winner === null ? 'draw' : result.winner === team ? 'win' : 'loss'}`}>
              <span>
                {result.session
                  ? result.winner === null ? 'Saiu no empate' : result.winner === team ? 'Saiu na frente' : 'Saiu atrás'
                  : result.winner === null ? 'Empate' : result.winner === team ? 'Vitória' : 'Derrota'}
              </span>
              <div className="final">
                {teams.map((t, k) => (
                  <span key={t} className="final-team">
                    {k > 0 && <i>×</i>}
                    <Crest torcida={torcidaOfTeam(t)} size={36} />
                    <b>{result.score[t]}</b>
                  </span>
                ))}
              </div>
            </div>
            {(() => {
              const p = result.players.find((x) => x.id === hud?.you);
              if (!p || p.bot) return null;
              if (result.session && !result.counted) return <p className="muted">Menos de 1 minuto na cidade não conta partida.</p>;
              return <ResultProgress r={{ ...p, won: result.session ? !!result.won : result.winner === p.team, mvp: result.mvp === p.id }} {...(progress ? { progress } : {})} />;
            })()}
            {result.mvp && (
              <div className="mvp">
                <small>Melhor em campo</small>
                <b>{result.players.find((p) => p.id === result.mvp)?.nick}</b>
                <span className="muted">
                  {(() => {
                    const p = result.players.find((x) => x.id === result.mvp);
                    return p ? `${p.kos} nocautes · ${p.assists} assistências` : '';
                  })()}
                </span>
              </div>
            )}
            {result.session ? (
              <div className="final muted">
                Na sessão: {result.players[0]?.kos ?? 0} nocautes · {result.players[0]?.assists ?? 0} assistências · {result.players[0]?.captures ?? 0} dominações
              </div>
            ) : (
              <Scoreboard
                teams={teams}
                rows={teams.map((t) =>
                  result.players.filter((p) => p.team === t).map((p) => ({ id: p.id, nick: p.nick, bot: p.bot, kos: p.kos, deaths: p.deaths, assists: p.assists, money: null })),
                )}
                score={result.score}
                you={hud?.you ?? null}
              />
            )}
            <footer>
              {onPlayAgain && (
                <button className="primary" onClick={onPlayAgain} autoFocus>
                  Jogar de novo <Key>Enter</Key>
                </button>
              )}
              <button className={onPlayAgain ? '' : 'primary'} onClick={onExit}>
                Voltar ao início
              </button>
            </footer>
          </div>
        </div>
      )}

      {closed && !result && (
        <div className="overlay">
          <div className="panel">
            <h2>{dropped && onReconnect ? 'Reconectando…' : 'Desconectado'}</h2>
            <p className="muted">{closed}</p>
            {onReconnect && (
              <>
                <p className="muted">Sua vaga fica guardada por 60 s (um bot joga por você enquanto isso).</p>
                <button className="primary" onClick={onReconnect}>
                  Voltar para a partida
                </button>
              </>
            )}
            <button className={onReconnect ? '' : 'primary'} onClick={onExit}>
              Voltar ao início
            </button>
          </div>
        </div>
      )}

      {!hud && !closed && <div className="status-banner">Conectando ao servidor…</div>}
    </div>
  );
}

interface Row {
  id: string;
  nick: string;
  bot: boolean;
  kos: number;
  deaths: number;
  assists: number;
  money: number | null;
  /** Só durante a partida (no resultado não tem). */
  state?: string;
  weapon?: string;
}

/** No chão (caído, nocauteado ou esperando renascer). */
function isDown(state: string): boolean {
  return state === 'downed' || state === 'ko' || state === 'dead';
}

const STATE_LABEL: Record<string, string> = { downed: 'Caído', ko: 'Nocauteado', dead: 'Renascendo' };

function Scoreboard({ teams, rows, score, you }: { teams: TeamSide[]; rows: Row[][]; score: readonly number[]; you: string | null }) {
  return (
    <div className="scoreboard">
      {rows.map((list, k) => {
        const t = teams[k] ?? 0;
        const torcida = torcidaOfTeam(t);
        const showMoney = list.some((r) => r.money !== null);
        const winning = teams.every((o) => o === t || (score[t] ?? 0) > (score[o] ?? 0));
        return (
          <table key={t} style={{ ['--tc' as string]: teamGlow(torcida) }}>
            <thead>
              <tr className="sb-head">
                <th colSpan={2}>
                  <span className="sb-team">
                    <Crest torcida={torcida} size={26} /> {torcida.nome}
                    <b className={winning ? 'lead' : ''}>{score[t]}</b>
                  </span>
                </th>
                <th title="Nocautes">KO</th>
                <th title="Mortes">Mortes</th>
                <th title="Assistências">Assist.</th>
                {showMoney && <th title="Dinheiro">$</th>}
              </tr>
            </thead>
            <tbody>
              {[...list]
                .sort((a, b) => b.kos - a.kos || b.assists - a.assists || a.deaths - b.deaths)
                .map((r, i) => (
                  <tr key={r.id} className={`${r.id === you ? 'me' : ''}${r.state && isDown(r.state) ? ' down' : ''}`}>
                    <td className="sb-rank">{i + 1}</td>
                    <td>
                      <span className="sb-name">
                        {r.weapon && <ItemIcon id={r.weapon} size={14} />}
                        {r.nick} {r.bot && <span className="tag">BOT</span>}
                        {r.state && STATE_LABEL[r.state] && <span className="sb-state">{STATE_LABEL[r.state]}</span>}
                      </span>
                    </td>
                    <td className="sb-ko">{r.kos}</td>
                    <td>{r.deaths}</td>
                    <td>{r.assists}</td>
                    {showMoney && <td className="sb-money">{r.money ?? ''}</td>}
                  </tr>
                ))}
            </tbody>
          </table>
        );
      })}
    </div>
  );
}
