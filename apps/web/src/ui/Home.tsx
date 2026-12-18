import { type CharacterVisual, FIRST_WIN_XP, levelFromXp, nextUnlocks, getTorcida, type QueueMode, type Torcida, TORCIDAS } from '@torcidas/shared';
import { type CSSProperties, type KeyboardEvent, useEffect, useState } from 'react';
import type { Daily } from '../App';
import { isMusicOn, toggleMusic } from '../game/music';
import { isMuted, playSound, setMuted } from '../game/sfx';
import { CharacterPreview } from './CharacterPreview';
import { ControlsList } from './controls';
import { Badge, Key } from './kit';
import { type RoomEntry, Rooms } from './Rooms';
import './screens.css';
import { saveVisual, tabFraming, usePreviewVisual, VisualEditor, type VisualTab } from './VisualEditor';

interface Props {
  user: { name: string; image: string | null };
  nick: string;
  torcida: Torcida;
  visual: CharacterVisual;
  stats: {
    matches: number;
    wins: number;
    kos: number;
    deaths: number;
    assists: number;
    xp: number;
  } | null;
  daily: Daily;
  joining: boolean;
  error: string | null;
  onPlay: (mode: QueueMode) => void;
  /** Para de procurar partida. */
  onCancelPlay: () => void;
  onEdit: (step: 'torcida' | 'nick') => void;
  /** Visual salvo: recarrega o perfil (resolve quando a home já tem o visual novo). */
  onVisualSaved: () => Promise<void>;
  onSignOut: () => void;
  onEnterRoom: (r: RoomEntry) => void;
}

const CloseIcon = () => (
  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round">
    <path d="M6 6l12 12M18 6 6 18" />
  </svg>
);

type HomeTab = 'jogar' | 'visual' | 'perfil';
const HOME_TABS: [HomeTab, string][] = [
  ['jogar', 'Jogar'],
  ['visual', 'Visual'],
  ['perfil', 'Perfil'],
];

type ModeId = QueueMode | 'amigos';
/** Modos da aba Jogar: o escolhido aparece no pôster e no botão JOGAR. */
const MODES: { id: ModeId; nome: string; sub: string; sobre: string }[] = [
  { id: 'morro', nome: 'Rei do Morro', sub: '5 × 5 · 8 min', sobre: 'Um ponto só, que muda de lugar. Com 3 dominações o portão rival cai: tome a sede e vença.' },
  { id: 'cidade', nome: 'Cidade sem fim', sub: 'Sem tempo', sobre: 'A cidade toda aberta: domine os bairros, pegue carro e moto.' },
  { id: 'amigos', nome: 'Com amigos', sub: 'Sala privada', sobre: 'Crie a sala e chame a galera pelo código.' },
];
const focusOnMount = (el: HTMLElement | null) => el?.focus({ preventScroll: true });

/** Dicas da busca de partida: uma por vez, trocando a cada 8 s. */
const TIPS: [string, string][] = [
  ['Bloqueie no instante do golpe', 'F na hora certa vira parry e libera o contra-golpe. Quem só bloqueia gasta estamina e toma guarda quebrada.'],
  ['Empurre contra o carro', 'E com o rival de costas para um carro esmaga ele na lataria: dano extra.'],
  ['Grite junto', 'G puxa o grito da torcida: quanto mais aliados perto, mais forte fica todo mundo.'],
  ['Corra e chute', 'Q correndo é carrinho; no ar é voadora; caindo do alto vira pisão.'],
];

/** "14h" ou "35min" até os desafios renovarem. */
const renewIn = (ms: number) => (ms >= 3_600_000 ? `${Math.floor(ms / 3_600_000)}h` : `${Math.max(1, Math.ceil(ms / 60_000))}min`);

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** Início: seções no topo (Q/E), modos à esquerda, seu lutador no centro, carreira à direita. */
export function Home({ user, nick, torcida, visual, stats, daily, joining, error, onPlay, onCancelPlay, onEdit, onVisualSaved, onSignOut, onEnterRoom }: Props) {
  const [view, setView] = useState<HomeTab>('jogar');
  // Rascunho do visual: existe enquanto a aba Visual está aberta; a prévia mostra ele ao vivo.
  const [draft, setDraft] = useState<CharacterVisual | null>(null);
  const [tab, setTab] = useState<VisualTab>('corpo');
  const preview = usePreviewVisual(draft ?? visual, tab);
  const [saving, setSaving] = useState(false);
  const [visualError, setVisualError] = useState<string | null>(null);
  const [panel, setPanel] = useState<'amigos' | 'controles' | null>(null);
  useEffect(() => {
    if (panel) playSound('uiWhoosh');
  }, [panel]);
  const [waited, setWaited] = useState(0);
  const [mode, setMode] = useState<ModeId>('morro');
  const cur = MODES.find((m) => m.id === mode)!;
  const play = () => (mode === 'amigos' ? setPanel('amigos') : onPlay(mode));

  useEffect(() => {
    if (!joining) return;
    setWaited(0);
    const id = setInterval(() => setWaited((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [joining]);

  async function save() {
    if (!draft || saving) return;
    setSaving(true);
    setVisualError(null);
    const err = await saveVisual(draft);
    if (err) setVisualError(err);
    else {
      await onVisualSaved();
      setView('jogar');
      setDraft(null);
    }
    setSaving(false);
  }

  const go = (t: HomeTab) => {
    setPanel(null);
    setVisualError(null);
    if (t === 'visual') {
      setTab('corpo');
      setDraft(visual);
    } else setDraft(null);
    setView(t);
  };

  /** Atalhos: Q/E trocam de seção, Enter joga, Esc cancela a busca. Fora quando há janela aberta ou foco num campo. */
  function onKey(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey || panel !== null) return;
    if (e.key === 'Escape' && joining) return onCancelPlay();
    if (joining || e.target instanceof HTMLInputElement) return;
    const i = HOME_TABS.findIndex(([id]) => id === view);
    const k = e.key.toLowerCase();
    if (k === 'q' || k === 'e') {
      playSound('uiMove');
      go(HOME_TABS[(i + (k === 'e' ? 1 : HOME_TABS.length - 1)) % HOME_TABS.length]![0]);
    } else if (e.key === 'Enter' && view === 'jogar' && e.target === e.currentTarget) {
      playSound('uiOk');
      play();
    }
  }

  const rival = getTorcida(torcida.rivais[0] ?? '') ?? TORCIDAS[torcida.team === 0 ? 1 : 0];
  const s = stats ?? { matches: 0, wins: 0, kos: 0, deaths: 0, assists: 0, xp: 0 };
  const lv = levelFromXp(s.xp);
  const km = s.deaths > 0 ? (s.kos / s.deaths).toFixed(2) : String(s.kos);
  const upcoming = nextUnlocks(lv.level, 4);
  const tip = TIPS[Math.floor(waited / 8) % TIPS.length]!;

  if (panel === 'amigos') {
    return (
      <main className="screen" onKeyDown={(e) => e.key === 'Escape' && setPanel(null)} tabIndex={-1} ref={focusOnMount}>
        <header className="topbar">
          <button className="ghost" data-sound="back" onClick={() => setPanel(null)}>
            <Key>Esc</Key> Voltar
          </button>
          <h1>Com amigos</h1>
        </header>
        <Rooms onEnter={onEnterRoom} />
      </main>
    );
  }

  const xpCard = (
    <div className="card hm-xp" role="progressbar" aria-label={`Nível ${lv.level}, XP até o próximo`} aria-valuemin={0} aria-valuemax={lv.need} aria-valuenow={lv.into}>
      <div>
        <b>Nível {lv.level}</b>
        <small>
          {lv.into} / {lv.need} XP
        </small>
      </div>
      <i>
        <em style={{ width: `${(lv.into / lv.need) * 100}%` }} />
      </i>
    </div>
  );

  const stage = (plate?: boolean) => (
    <section className="stage" aria-label="Seu lutador">
      <CharacterPreview team={torcida.team} visual={visual} facing={0.35} still />
      {!plate && (
        <button className="hm-stage-edit" onClick={() => go('visual')}>
          Mudar visual
        </button>
      )}
      {plate && (
        <div className="hm-plate">
          <div role="progressbar" aria-label={`Nível ${lv.level}, XP até o próximo`} aria-valuemin={0} aria-valuemax={lv.need} aria-valuenow={lv.into}>
            <p>
              <span>Nível {lv.level}</span>
              <small>
                {lv.into} / {lv.need} XP
              </small>
            </p>
            <i>
              <em style={{ width: `${(lv.into / lv.need) * 100}%` }} />
            </i>
            {upcoming[0] && (
              <small>
                Próximo: <b>{upcoming[0].nome}</b> no nível {upcoming[0].level}
              </small>
            )}
          </div>
          <button onClick={() => go('visual')} disabled={joining}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 7 16 3l-4 2-4-2-4 4 3 3v11h10V10z" /></svg>
            Visual
          </button>
        </div>
      )}
    </section>
  );

  return (
    <main className="screen hm" onKeyDown={onKey} tabIndex={-1} ref={focusOnMount}>
      {/* Os três fundos ficam montados: trocar de modo só muda qual aparece. */}
      <div className="hm-bg" aria-hidden="true">
        {MODES.map((m) => (
          <img key={m.id} src={`/menu/fundo-${m.id}.webp`} alt="" className={m.id === mode ? 'on' : ''} />
        ))}
      </div>
      <header className="topbar">
        <span className="brand">Hooligans</span>
        <Key>Q</Key>
        <nav className="hm-tabs" aria-label="Seções">
          {HOME_TABS.map(([id, nome]) => (
            <button key={id} className={id === view ? 'on' : ''} aria-current={id === view ? 'page' : undefined} disabled={joining && id !== view} onClick={() => go(id)}>
              {nome}
            </button>
          ))}
        </nav>
        <Key>E</Key>
        <div className="hm-actions">
          <SoundToggles />
          <button className="ghost icon-btn" aria-label="Controles" onClick={() => setPanel('controles')}>
            ?
          </button>
          <button className="hm-me" onClick={() => go('perfil')} disabled={joining}>
            <Badge torcida={torcida} size={40} />
            <span>
              <b>{nick}</b>
              <small>{torcida.nome}</small>
            </span>
            <em className="hm-lv" style={{ '--p': `${(lv.into / lv.need) * 100}%` } as CSSProperties} aria-label={`Nível ${lv.level}`}>
              {lv.level}
            </em>
          </button>
        </div>
      </header>

      {view === 'visual' && draft ? (
        <div className="vs-layout">
          <section className="vs-panel" aria-label="Opções do visual">
            <VisualEditor visual={draft} onChange={setDraft} tab={tab} onTab={setTab} level={lv.level} torcida={torcida.id} />
            {visualError && (
              <p className="err" role="alert">
                {visualError}
              </p>
            )}
            <div className="vs-actions">
              <button className="ghost" data-sound="back" onClick={() => go('jogar')} disabled={saving}>
                Descartar
              </button>
              <button className="btn-go" onClick={save} disabled={saving}>
                {saving ? 'Salvando…' : 'Salvar visual'}
              </button>
            </div>
          </section>
          <section className="stage vs-stage" aria-label="Prévia do lutador">
            <CharacterPreview team={torcida.team} visual={preview} framing={tabFraming(tab)} />
            <small>Arraste para girar</small>
          </section>
        </div>
      ) : view === 'perfil' ? (
        <div className="hm-body">
          <section className="hm-col">
            <div className="hm-wanted">
            <p className="hm-wanted-title" aria-hidden="true">
              Procurado
              <small>por arruaça em via pública</small>
            </p>
            <div className="hm-who">
              <Badge torcida={torcida} size={72} />
              <span>
                <h2>{nick}</h2>
                <small>
                  {user.name} · {torcida.nome}
                </small>
              </span>
            </div>
            <dl className="hm-stats">
              {(
                [
                  ['Partidas', s.matches],
                  ['Vitórias', s.wins],
                  ['Nocautes', s.kos],
                  ['K/M', km],
                  ['Assistências', s.assists],
                  ['XP total', s.xp],
                ] as const
              ).map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
            </div>
            <div className="hm-row">
              <button onClick={() => onEdit('nick')}>Mudar nick</button>
              <button className="danger" onClick={onSignOut}>
                Sair da conta
              </button>
            </div>
          </section>
          {stage()}
          <section className="hm-col">
            {xpCard}
            {upcoming.length > 0 && (
              <>
                <h3 className="panel-title">Próximos desbloqueios</h3>
                <ul className="hm-unlocks">
                  {upcoming.map((u) => (
                    <li key={`${u.key}.${u.id}`}>
                      <em>NV {u.level}</em>
                      {u.nome}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        </div>
      ) : (
        <div className="hm-body">
          {joining && (
            <div className="fila" role="status">
              <span>
                <b>Procurando partida</b>
                <small>{error ?? `${torcida.nome} × ${rival.nome}`}</small>
              </span>
              <time>{mmss(waited)}</time>
              <button data-sound="back" onClick={onCancelPlay}>
                Cancelar <Key>Esc</Key>
              </button>
            </div>
          )}
          <section className="hm-col">
            <h3 className="panel-title">Escolha o modo</h3>
            <div className="hm-modes" role="radiogroup" aria-label="Modo de jogo">
              {MODES.map((m) => (
                <button key={m.id} role="radio" aria-checked={m.id === mode} className={m.id === mode ? 'on' : ''} onClick={() => setMode(m.id)} disabled={joining}>
                  <img src={`/menu/${m.id}.webp`} alt="" />
                  <b>{m.nome}</b>
                  <small>{m.sub}</small>
                  <span>{m.sobre}</span>
                </button>
              ))}
            </div>
            {error && !joining && (
              <p className="err" role="alert">
                {error}
              </p>
            )}
            <div className="hm-row">
              <button onClick={() => onEdit('torcida')} disabled={joining}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M17 2l4 4-4 4" /><path d="M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4" /><path d="M21 13v2a3 3 0 0 1-3 3H3" /></svg>
                Trocar torcida
              </button>
              <button onClick={() => setPanel('controles')}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><rect x="2" y="6" width="20" height="12" rx="3" /><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h8" /></svg>
                Controles
              </button>
            </div>
          </section>
          {stage(true)}
          <section className="hm-col">
            {joining ? (
              <div className="card tip">
                <span className="tip-tag">Dica</span>
                <b>{tip[0]}</b>
                <p>{tip[1]}</p>
              </div>
            ) : (
              <>
                <div className="hm-daily-head">
                  <h3 className="panel-title">Desafios do dia</h3>
                  <small className="hint">renova em {renewIn(daily.renewInMs)}</small>
                </div>
                <div className="hm-daily-box">
                  <ul className="hm-daily">
                    {daily.list.map((d) => {
                      const done = d.progress >= d.meta;
                      return (
                        <li key={d.id} className={done ? 'done' : ''}>
                          <strong className="hm-daily-n">
                            {Math.min(d.progress, d.meta)}/{d.meta}
                          </strong>
                          <div>
                            <b>{d.texto}</b>
                            <i role="progressbar" aria-label={d.texto} aria-valuemin={0} aria-valuemax={d.meta} aria-valuenow={d.progress}>
                              <em style={{ width: `${(Math.min(d.progress, d.meta) / d.meta) * 100}%` }} />
                            </i>
                          </div>
                          <span>{done ? 'Feito' : `+${d.xp} XP`}</span>
                        </li>
                      );
                    })}
                  </ul>
                  {!daily.firstWinUsed && (
                    <p className="hm-firstwin">
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round" aria-hidden="true"><path d="M12 2l3 6.5 7 .8-5.2 4.8 1.4 7L12 17.6 5.8 21l1.4-7L2 9.3l7-.8z" /></svg>
                      <b>1ª vitória do dia</b>
                      <span>+{FIRST_WIN_XP} XP</span>
                    </p>
                  )}
                </div>
              </>
            )}
            <button className="slant on go hm-play" onClick={play} disabled={joining}>
              <span>
                {joining ? 'Procurando…' : 'Jogar'}
                <small>
                  {cur.nome} · {cur.sub}
                </small>
              </span>
              <Key>Enter</Key>
              <svg className="hm-play-go" width="34" height="34" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 3.5v17L20.5 12z" /></svg>
            </button>
          </section>
        </div>
      )}


      {panel === 'controles' && (
        <div className="modal" onClick={(e) => e.target === e.currentTarget && setPanel(null)} onKeyDown={(e) => e.key === 'Escape' && setPanel(null)}>
          <div className="card wide" role="dialog" aria-labelledby="hm-ctl">
            <div className="modal-head">
              <h2 id="hm-ctl">Controles</h2>
              <button className="icon-btn" aria-label="Fechar" data-sound="back" onClick={() => setPanel(null)} autoFocus>
                <CloseIcon />
              </button>
            </div>
            <ControlsList />
          </div>
        </div>
      )}
    </main>
  );
}

/** Liga/desliga música e efeitos (as mesmas preferências da partida). */
function SoundToggles() {
  const [music, setMusic] = useState(isMusicOn);
  const [sfx, setSfx] = useState(() => !isMuted());
  return (
    <>
      <button className={`ghost icon-btn snd ${music ? '' : 'off'}`} aria-pressed={music} aria-label="Música" title={music ? 'Música ligada' : 'Música desligada'} onClick={() => { toggleMusic(); setMusic(isMusicOn()); }}>
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4l11-2v14.5a3.5 3.5 0 1 1-2.5-3.3V7l-6 1.1v10.4A3.5 3.5 0 1 1 9 15.2z" fill="currentColor" /></svg>
      </button>
      <button className={`ghost icon-btn snd ${sfx ? '' : 'off'}`} aria-pressed={sfx} aria-label="Efeitos sonoros" title={sfx ? 'Efeitos ligados' : 'Efeitos desligados'} onClick={() => { setMuted(sfx); setSfx(!sfx); }}>
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" />{sfx && <path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" />}</svg>
      </button>
    </>
  );
}
