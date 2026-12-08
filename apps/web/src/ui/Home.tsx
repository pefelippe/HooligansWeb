import { type CharacterVisual, FIRST_WIN_XP, levelFromXp, nextUnlocks, getTorcida, type Torcida, TORCIDAS } from '@torcidas/shared';
import { type KeyboardEvent, useEffect, useState } from 'react';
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
  onPlay: () => void;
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
const SERVER = 'Servidor: América do Sul (Fortaleza)';
const focusOnMount = (el: HTMLElement | null) => el?.focus({ preventScroll: true });

/** Dicas da busca de partida: uma por vez, trocando a cada 8 s. */
const TIPS: [string, string][] = [
  ['Bloqueie no instante do golpe', 'F na hora certa vira parry e libera o contra-golpe. Quem só bloqueia gasta estamina e toma guarda quebrada.'],
  ['Empurre contra o carro', 'E com o rival de costas para um carro esmaga ele na lataria: dano extra.'],
  ['Ninguém fica no chão', 'Aliado caído sangra até o fim. Aperte X perto dele para levantar antes que seja tarde.'],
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
      onPlay();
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

  const stage = (
    <section className="stage" aria-label="Seu lutador">
      <CharacterPreview team={torcida.team} visual={visual} facing={0.35} still />
      <button className="hm-stage-edit" onClick={() => go('visual')}>
        Mudar visual
      </button>
    </section>
  );

  return (
    <main className="screen hm" onKeyDown={onKey} tabIndex={-1} ref={focusOnMount}>
      <header className="topbar">
        <span className="brand">Briga de Torcidas</span>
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
              <small>
                Nível {lv.level} · {torcida.nome}
              </small>
            </span>
          </button>
        </div>
      </header>

      {view === 'visual' && draft ? (
        <div className="vs-layout">
          <section className="vs-panel" aria-label="Opções do visual">
            <VisualEditor visual={draft} onChange={setDraft} tab={tab} onTab={setTab} level={lv.level} />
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
            <div className="hm-row">
              <button onClick={() => onEdit('nick')}>Mudar nick</button>
              <button className="danger" onClick={onSignOut}>
                Sair da conta
              </button>
            </div>
          </section>
          {stage}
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
                <small>{error ?? 'Clássico · 10 contra 10'}</small>
              </span>
              <time>{mmss(waited)}</time>
              <button data-sound="back" onClick={onCancelPlay}>
                Cancelar <Key>Esc</Key>
              </button>
            </div>
          )}
          <section className="hm-col">
            <div className="hm-feature">
              <span className="hm-feature-tag">Modo em destaque</span>
              <span className="hm-feature-art" aria-hidden="true">
                <Badge torcida={torcida} size={64} />
                <i>×</i>
                <Badge torcida={rival} size={64} />
              </span>
              <h2>Clássico</h2>
              <small>4 torcidas · 10 por torcida · domine a cidade</small>
            </div>
            <button className="slant on go" onClick={onPlay} disabled={joining}>
              {joining ? 'Procurando…' : 'Partida rápida'}
              <Key>Enter</Key>
            </button>
            <button className="slant" onClick={() => setPanel('amigos')} disabled={joining}>
              Com amigos
            </button>
            <button className="slant" onClick={() => onEdit('torcida')} disabled={joining}>
              Trocar de torcida
            </button>
            <button className="slant" onClick={() => setPanel('controles')}>
              Controles
            </button>
            {error && !joining && (
              <p className="err" role="alert">
                {error}
              </p>
            )}
          </section>
          {stage}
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
                <ul className="hm-daily">
                  {daily.list.map((d) => {
                    const done = d.progress >= d.meta;
                    return (
                      <li key={d.id} className={done ? 'done' : ''}>
                        <div>
                          <b>{d.texto}</b>
                          <span>{done ? 'Feito' : `+${d.xp} XP`}</span>
                        </div>
                        <i role="progressbar" aria-label={d.texto} aria-valuemin={0} aria-valuemax={d.meta} aria-valuenow={d.progress}>
                          <em style={{ width: `${(Math.min(d.progress, d.meta) / d.meta) * 100}%` }} />
                        </i>
                        <small>
                          {Math.min(d.progress, d.meta)} de {d.meta}
                        </small>
                      </li>
                    );
                  })}
                </ul>
                {!daily.firstWinUsed && <p className="hm-firstwin">1ª vitória do dia: +{FIRST_WIN_XP} XP</p>}
                {xpCard}
                <div className="panel">
                  <p className="hm-card-line">
                    <span>Vitórias</span>
                    <b>{s.wins}</b>
                  </p>
                  <p className="hm-card-line">
                    <span>Nocautes</span>
                    <b>{s.kos}</b>
                  </p>
                  {upcoming[0] && (
                    <p className="hm-card-line">
                      <span>Nível {upcoming[0].level} libera</span>
                      <b>{upcoming[0].nome}</b>
                    </p>
                  )}
                </div>
              </>
            )}
          </section>
        </div>
      )}

      <footer className="footbar">
        <span>
          <b>Q / E</b> Seções
        </span>
        {view === 'jogar' && (
          <span>
            <b>{joining ? 'Esc' : 'Enter'}</b> {joining ? 'Cancelar busca' : 'Partida rápida'}
          </span>
        )}
        <span className="end">{SERVER}</span>
      </footer>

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
        ♪
      </button>
      <button className={`ghost icon-btn snd ${sfx ? '' : 'off'}`} aria-pressed={sfx} aria-label="Efeitos sonoros" title={sfx ? 'Efeitos ligados' : 'Efeitos desligados'} onClick={() => { setMuted(sfx); setSfx(!sfx); }}>
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" />{sfx && <path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" />}</svg>
      </button>
    </>
  );
}
