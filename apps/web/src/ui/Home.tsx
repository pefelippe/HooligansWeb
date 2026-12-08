import { type CharacterVisual, levelFromXp, shopItems, type Torcida, TORCIDAS } from '@torcidas/shared';
import { type KeyboardEvent, useState } from 'react';
import { CharacterPreview } from './CharacterPreview';
import { ControlsList } from './controls';
import { Crest, Key } from './kit';
import { type RoomEntry, Rooms } from './Rooms';
import './screens.css';
import { saveVisual, tabFraming, VisualEditor, type VisualTab } from './VisualEditor';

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
  joining: boolean;
  error: string | null;
  onPlay: () => void;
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
const focusOnMount = (el: HTMLElement | null) => el?.focus({ preventScroll: true });

/** Atalhos da home: Q/E trocam de seção, Enter joga. Fora quando há modal aberto ou foco num campo. */
function onHomeKey(e: KeyboardEvent, view: HomeTab, go: (t: HomeTab) => void, play: () => void, busy: boolean) {
  if (busy || e.target instanceof HTMLInputElement || e.ctrlKey || e.metaKey || e.altKey) return;
  const i = HOME_TABS.findIndex(([id]) => id === view);
  const k = e.key.toLowerCase();
  if (k === 'q' || k === 'e') go(HOME_TABS[(i + (k === 'e' ? 1 : HOME_TABS.length - 1)) % HOME_TABS.length]![0]);
  else if (e.key === 'Enter' && view === 'jogar' && e.target === e.currentTarget) play();
}

/** Início: seções no topo (Q/E), modos à esquerda, seu lutador no centro, carreira à direita. */
export function Home({ user, nick, torcida, visual, stats, joining, error, onPlay, onEdit, onVisualSaved, onSignOut, onEnterRoom }: Props) {
  // Rascunho do visual: presente enquanto o editor está aberto; a prévia grande mostra ele ao vivo.
  const [draft, setDraft] = useState<CharacterVisual | null>(null);
  const [tab, setTab] = useState<VisualTab>('corpo');
  const [saving, setSaving] = useState(false);
  const [visualError, setVisualError] = useState<string | null>(null);
  const [panel, setPanel] = useState<'amigos' | 'controles' | null>(null);
  const [view, setView] = useState<Exclude<HomeTab, 'visual'>>('jogar');

  async function save() {
    if (!draft || saving) return;
    setSaving(true);
    setVisualError(null);
    const err = await saveVisual(draft);
    if (err) setVisualError(err);
    else {
      await onVisualSaved();
      setDraft(null);
    }
    setSaving(false);
  }

  function closeEditor() {
    setDraft(null);
    setVisualError(null);
  }

  const rival = TORCIDAS[torcida.team === 0 ? 1 : 0];
  const s = stats ?? { matches: 0, wins: 0, kos: 0, deaths: 0, assists: 0, xp: 0 };
  const lv = levelFromXp(s.xp);
  const nextUnlock = shopItems()
    .filter((i) => i.nivelMin > lv.level)
    .sort((a, b) => a.nivelMin - b.nivelMin)[0];
  const km = s.deaths > 0 ? (s.kos / s.deaths).toFixed(2) : String(s.kos);

  if (draft) {
    return (
      <main className="screen hm hm-editing">
        <header className="hm-edit-top">
          <button className="ghost" onClick={closeEditor} disabled={saving}>
            ← Voltar
          </button>
          <h1>Visual</h1>
        </header>
        <div className="vs-layout">
          <section className="vs-stage" aria-label="Prévia do lutador">
            <CharacterPreview team={torcida.team} visual={draft} framing={tabFraming(tab)} />
            <small>Arraste para girar</small>
          </section>
          <section className="vs-panel" aria-label="Opções do visual">
            <VisualEditor visual={draft} onChange={setDraft} tab={tab} onTab={setTab} />
            {visualError && (
              <p className="err" role="alert">
                {visualError}
              </p>
            )}
            <div className="vs-actions">
              <button className="btn-go" onClick={save} disabled={saving}>
                {saving ? 'Salvando…' : 'Salvar'}
              </button>
            </div>
          </section>
        </div>
      </main>
    );
  }

  const openVisual = () => {
    setTab('corpo');
    setDraft(visual);
  };
  const go = (t: HomeTab) => {
    setPanel(null);
    if (t === 'visual') openVisual();
    else setView(t);
  };

  return (
    <main className="screen hm" onKeyDown={(e) => onHomeKey(e, view, go, onPlay, joining || panel !== null)} tabIndex={-1} ref={focusOnMount}>
      <header className="hm-nav">
        <Key>Q</Key>
        <nav className="hm-tabs" aria-label="Seções">
          {HOME_TABS.map(([id, nome]) => (
            <button key={id} className={id === view ? 'on' : ''} aria-current={id === view ? 'page' : undefined} onClick={() => go(id)}>
              {nome}
            </button>
          ))}
        </nav>
        <Key>E</Key>
        <div className="hm-actions">
          <button className="icon-btn" aria-label="Controles" onClick={() => setPanel('controles')}>
            ?
          </button>
          <button className="hm-me" onClick={() => go('perfil')}>
            {user.image ? <img src={user.image} alt="" referrerPolicy="no-referrer" /> : <i className="avatar" />}
            <span>
              <b>{nick}</b>
              <span className="hm-lv">NV {lv.level}</span>
            </span>
          </button>
        </div>
      </header>

      <div className="hm-body">
        <aside className="hm-left">
          {view === 'jogar' ? (
            <>
              <div className="hm-feature" style={{ ['--a' as string]: torcida.cores[0], ['--b' as string]: rival.cores[0] }}>
                <span className="hm-feature-art" aria-hidden="true">
                  <Crest torcida={torcida} size={46} />
                  <i>×</i>
                  <Crest torcida={rival} size={46} />
                </span>
                <b>Clássico</b>
                <small>10 contra 10 · domine as praças A, B e C</small>
              </div>
              <ul className="hm-modes">
                <li>
                  <button className="hm-mode on" onClick={onPlay} disabled={joining}>
                    {joining ? 'Entrando…' : 'Partida rápida'}
                    <Key>Enter</Key>
                  </button>
                </li>
                <li>
                  <button className="hm-mode" onClick={() => setPanel('amigos')}>
                    Com amigos
                  </button>
                </li>
                <li>
                  <button className="hm-mode" onClick={() => onEdit('torcida')}>
                    Trocar de torcida
                  </button>
                </li>
                <li className="hm-modes-sep" aria-hidden="true" />
                <li>
                  <button className="hm-mode small" onClick={() => setPanel('controles')}>
                    Controles
                  </button>
                </li>
              </ul>
              {error && (
                <p className="err" role="alert">
                  {error}
                </p>
              )}
            </>
          ) : (
            <div className="hm-profile">
              <h2>{nick}</h2>
              <small>
                {user.name} · {torcida.nome}
              </small>
              <dl>
                <dt>Partidas</dt>
                <dd>{s.matches}</dd>
                <dt>Vitórias</dt>
                <dd>{s.wins}</dd>
                <dt>Nocautes</dt>
                <dd>{s.kos}</dd>
                <dt>K/M</dt>
                <dd>{km}</dd>
                <dt>Assistências</dt>
                <dd>{s.assists}</dd>
              </dl>
              <ul className="hm-modes">
                <li>
                  <button className="hm-mode small" onClick={() => onEdit('nick')}>
                    Mudar nick
                  </button>
                </li>
                <li>
                  <button className="hm-mode small" onClick={onSignOut}>
                    Sair da conta
                  </button>
                </li>
              </ul>
            </div>
          )}
        </aside>

        <section className="hm-stage" aria-label="Seu lutador">
          <CharacterPreview team={torcida.team} visual={visual} facing={0.35} still />
          <button className="hm-stage-edit" onClick={openVisual}>
            Mudar visual
          </button>
        </section>

        <aside className="hm-right">
          <div className="hm-card">
            <h3>Carreira</h3>
            <div className="hm-xp" role="progressbar" aria-label={`Nível ${lv.level}, XP até o próximo`} aria-valuemin={0} aria-valuemax={lv.need} aria-valuenow={lv.into}>
              <b>NV {lv.level}</b>
              <i>
                <em style={{ width: `${(lv.into / lv.need) * 100}%` }} />
              </i>
              <small>
                {lv.into}/{lv.need} XP
              </small>
            </div>
            <p className="hm-card-line">
              <span>Vitórias</span>
              <b>{s.wins}</b>
            </p>
            <p className="hm-card-line">
              <span>Nocautes</span>
              <b>{s.kos}</b>
            </p>
            {nextUnlock && (
              <p className="hm-card-line">
                <span>Nível {nextUnlock.nivelMin} libera</span>
                <b>{nextUnlock.nome}</b>
              </p>
            )}
          </div>
        </aside>
      </div>

      <footer className="hm-foot">
        <span>
          <Key>Enter</Key> Jogar
        </span>
        <span>
          <Key>Q</Key>
          <Key>E</Key> Trocar seção
        </span>
      </footer>

      {panel === 'amigos' && (
        <div className="modal" onClick={(e) => e.target === e.currentTarget && setPanel(null)}>
          <div className="card" role="dialog" aria-labelledby="hm-amigos">
            <div className="modal-head">
              <h2 id="hm-amigos">Com amigos</h2>
              <button className="icon-btn" aria-label="Fechar" onClick={() => setPanel(null)}>
                <CloseIcon />
              </button>
            </div>
            <Rooms onEnter={onEnterRoom} />
          </div>
        </div>
      )}

      {panel === 'controles' && (
        <div className="modal" onClick={(e) => e.target === e.currentTarget && setPanel(null)}>
          <div className="card wide" role="dialog" aria-labelledby="hm-ctl">
            <div className="modal-head">
              <h2 id="hm-ctl">Controles</h2>
              <button className="icon-btn" aria-label="Fechar" onClick={() => setPanel(null)}>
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
