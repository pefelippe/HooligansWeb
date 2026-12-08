import { type CharacterVisual, levelFromXp, shopItems, type Torcida, TORCIDAS } from '@torcidas/shared';
import { useState } from 'react';
import { CharacterPreview } from './CharacterPreview';
import { ControlsList } from './controls';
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

/** Início: cartaz do clássico com o seu lutador e três ações (jogar, com amigos, visual). */
export function Home({ user, nick, torcida, visual, stats, joining, error, onPlay, onEdit, onVisualSaved, onSignOut, onEnterRoom }: Props) {
  // Rascunho do visual: presente enquanto o editor está aberto; a prévia grande mostra ele ao vivo.
  const [draft, setDraft] = useState<CharacterVisual | null>(null);
  const [tab, setTab] = useState<VisualTab>('corpo');
  const [saving, setSaving] = useState(false);
  const [visualError, setVisualError] = useState<string | null>(null);
  const [panel, setPanel] = useState<'amigos' | 'controles' | 'conta' | null>(null);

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

  return (
    <main className="screen hm">
      <header className="hm-top">
        <span />
        <div className="hm-actions">
          <button className="icon-btn" aria-label="Controles" onClick={() => setPanel('controles')}>
            ?
          </button>
          <button className="hm-me" aria-expanded={panel === 'conta'} onClick={() => setPanel(panel === 'conta' ? null : 'conta')}>
            {user.image ? <img src={user.image} alt="" referrerPolicy="no-referrer" /> : <i className="avatar" />}
            <span>
              <b>{nick}</b>
              <span
                className="hm-lv"
                role="progressbar"
                aria-label={`Nível ${lv.level}, XP até o próximo`}
                aria-valuemin={0}
                aria-valuemax={lv.need}
                aria-valuenow={lv.into}
              >
                NV {lv.level}
                <i>
                  <em style={{ width: `${(lv.into / lv.need) * 100}%` }} />
                </i>
              </span>
            </span>
          </button>
        </div>
      </header>

      {panel === 'conta' && (
        <div className="card hm-menu">
          <small>
            {user.name} · {torcida.nome}
            <br />
            {s.matches} partidas · {s.wins} vitórias · {s.kos} nocautes · K/M {km}
            <br />
            {lv.into}/{lv.need} XP{nextUnlock ? ` · nível ${nextUnlock.nivelMin} libera ${nextUnlock.nome}` : ''}
          </small>
          <button className="ghost" onClick={() => onEdit('nick')}>
            Mudar nick
          </button>
          <button className="ghost" onClick={onSignOut}>
            Sair da conta
          </button>
        </div>
      )}

      <div className="hm-hero">
        <h1 className="plaque">Torcidas</h1>
        <div className="hm-team">
          <p>
            Você é <b>{torcida.nome}</b>. O rival é <b>{rival.nome}</b>.
          </p>
          <button onClick={() => onEdit('torcida')}>Trocar de torcida</button>
        </div>
      </div>

      <div className="hm-bottom">
        <button className="hm-side-btn" onClick={() => setPanel('amigos')}>
          <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="9" cy="8" r="3.5" />
            <path d="M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.8c2 .7 3.2 2.5 3.6 5.2" />
          </svg>
          Jogar com amigos
        </button>
        <div className="hm-play">
          {error && (
            <p className="err" role="alert">
              {error}
            </p>
          )}
          <button className="btn-go" onClick={onPlay} disabled={joining}>
            {joining ? 'Entrando…' : 'Jogar'}
          </button>
          <p>10 contra 10 · domine as praças A, B e C</p>
        </div>
        <button
          className="hm-side-btn"
          onClick={() => {
            setTab('corpo');
            setDraft(visual);
          }}
        >
          <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4" />
          </svg>
          Mudar visual
        </button>
      </div>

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
