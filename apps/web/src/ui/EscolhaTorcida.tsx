import {
  type CharacterVisual,
  getTorcida,
  NICK_MAX,
  TORCIDAS,
  validateNick,
} from '@torcidas/shared';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { CharacterPreview } from './CharacterPreview';
import { Crest } from './kit';
import { saveVisual as putVisual, tabFraming, VisualEditor, type VisualTab } from './VisualEditor';

interface Props {
  user: { name: string; image: string | null };
  initialNick?: string;
  initialTorcida?: string;
  initialVisual: CharacterVisual;
  /** Etapa em que abre (o "Visual" da home abre direto na 3). */
  startStep?: Step;
  onSaved: () => void;
  /** Presente quando já existe perfil (veio do "Editar"). */
  onCancel?: () => void;
  /** Erro vindo de fora (ex.: login com Google cancelado). */
  notice?: string | null;
}

const NICK_ERRORS: Record<string, string> = {
  nick_curto: 'Mínimo de 3 caracteres',
  nick_longo: `Máximo de ${NICK_MAX} caracteres`,
  nick_caracteres: 'Só letras, números, ponto, hífen e _',
  nick_invalido: 'Só letras, números, ponto, hífen e _ (3 a 16)',
  nick_em_uso: 'Esse nick já tem dono',
  torcida_invalida: 'Escolha uma torcida',
};

type Step = 'torcida' | 'nick' | 'visual';

type Check =
  | { status: 'idle' | 'checking' | 'ok' }
  | { status: 'error'; error: string; suggestions: string[] };

interface CheckResult {
  nick: string;
  ok: boolean;
  error?: string;
  suggestions: string[];
}

export function EscolhaTorcida({ user, initialNick, initialTorcida, initialVisual, startStep, onSaved, onCancel, notice }: Props) {
  const [step, setStep] = useState<Step>(startStep ?? (initialTorcida ? 'nick' : 'torcida'));
  const [visual, setVisual] = useState(initialVisual);
  const [tab, setTab] = useState<VisualTab>('corpo');
  const [torcidaId, setTorcidaId] = useState(initialTorcida ?? '');
  const [nick, setNick] = useState(initialNick ?? '');
  const [check, setCheck] = useState<Check>({ status: 'idle' });
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const latest = useRef(nick);
  const torcida = getTorcida(torcidaId);
  const firstName = user.name.split(' ')[0];

  async function runCheck(value: string, signal?: AbortSignal) {
    const r = await api<CheckResult>(`/nick/check?nick=${encodeURIComponent(value)}`, { signal });
    if (r.nick !== latest.current) return; // resposta de um nick que já foi trocado
    setCheck(r.ok ? { status: 'ok' } : { status: 'error', error: r.error ?? 'nick_invalido', suggestions: r.suggestions });
  }

  // Valida na hora o formato e confere a disponibilidade com um pequeno atraso (inclusive o nick pré-preenchido).
  useEffect(() => {
    latest.current = nick;
    if (!nick) return setCheck({ status: 'idle' });
    const local = validateNick(nick);
    if (local) return setCheck({ status: 'error', error: local, suggestions: [] });
    setCheck({ status: 'checking' });
    const ctrl = new AbortController();
    const t = setTimeout(() => runCheck(nick, ctrl.signal).catch(() => setCheck({ status: 'idle' })), 300);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [nick]);

  function pickTorcida(id: string) {
    setTorcidaId(id);
    setStep('nick');
  }

  async function save() {
    if (!torcida || check.status !== 'ok' || saving) return;
    setSaveError(null);
    setSaving(true);
    try {
      await api('/profile', { method: 'PUT', body: JSON.stringify({ nick, torcidaId }) });
      // Primeira vez: segue para o visual. Editando: salvou, volta.
      if (onCancel) onSaved();
      else setStep('visual');
    } catch (e) {
      const code = (e as Error).message;
      // Alguém pegou o nick entre a checagem e o salvar: mostra as sugestões em vez de um erro solto.
      if (code === 'nick_em_uso') await runCheck(nick).catch(() => setSaveError(NICK_ERRORS[code]!));
      else setSaveError(NICK_ERRORS[code] ?? code);
    } finally {
      setSaving(false);
    }
  }

  async function saveVisual() {
    if (saving) return;
    setSaveError(null);
    setSaving(true);
    const err = await putVisual(visual);
    setSaving(false);
    if (err) setSaveError(err);
    else onSaved();
  }

  const stepNum = step === 'torcida' ? 1 : step === 'nick' ? 2 : 3;
  const error = (saveError ?? notice) && (
    <p className="err" role="alert">
      {saveError ?? notice}
    </p>
  );
  return (
    <main className={`screen ob ${step === 'visual' ? 'hm-editing' : ''}`}>
      <span className="ob-step">
        {onCancel ? 'Editar perfil' : `Fala, ${firstName}!`} · {stepNum} de 3
      </span>

      {step === 'torcida' ? (
        <>
          <h1>Escolha sua torcida</h1>
          <section className="ob-pick" role="radiogroup" aria-label="Torcida">
            {TORCIDAS.map((t) => (
              <button
                key={t.id}
                role="radio"
                aria-checked={t.id === torcidaId}
                className={`ob-team ${t.id === torcidaId ? 'on' : ''}`}
                style={{ '--c1': t.cores[0], '--c2': t.cores[1] } as React.CSSProperties}
                onClick={() => pickTorcida(t.id)}
              >
                <span className="flag">
                  <Crest torcida={t} size={80} />
                </span>
                <span className="info">
                  <span>
                    <b>{t.nome}</b>
                    <small>
                      {t.cidade} · nasce na {t.sede}
                    </small>
                  </span>
                  <i className="tick" />
                </span>
              </button>
            ))}
          </section>
          <p className="hint">Você só enfrenta a torcida rival.</p>
          {onCancel && (
            <button className="ghost" onClick={onCancel}>
              Cancelar
            </button>
          )}
        </>
      ) : step === 'nick' ? (
        torcida && (
          <>
            <h1>Seu nick</h1>
            <section className="card ob-card">
              <div className="ob-chosen">
                <Crest torcida={torcida} size={40} />
                <div>
                  <span className="label">Sua torcida</span>
                  <b>{torcida.nome}</b>
                </div>
                <button className="ghost" onClick={() => setStep('torcida')}>
                  Trocar
                </button>
              </div>

              <label className="ob-field">
                <span className="label">
                  Nick · {[...nick].length}/{NICK_MAX}
                </span>
                <input
                  autoFocus
                  placeholder="SeuNick"
                  value={nick}
                  maxLength={NICK_MAX}
                  spellCheck={false}
                  autoComplete="off"
                  aria-invalid={check.status === 'error'}
                  aria-describedby="nick-status"
                  onChange={(e) => setNick(e.target.value.trim())}
                  onKeyDown={(e) => e.key === 'Enter' && void save()}
                />
              </label>

              <div id="nick-status" className={`nick-status ${check.status}`} aria-live="polite">
                {check.status === 'idle' && '3 a 16 caracteres: letras, números, ponto, hífen e _'}
                {check.status === 'checking' && 'Conferindo…'}
                {check.status === 'ok' && '✓ Disponível'}
                {check.status === 'error' && `✕ ${NICK_ERRORS[check.error] ?? check.error}`}
              </div>
              {check.status === 'error' && check.suggestions.length > 0 && (
                <div className="suggestions">
                  <small className="hint">Que tal:</small>
                  {check.suggestions.map((s) => (
                    <button key={s} onClick={() => setNick(s)}>
                      {s}
                    </button>
                  ))}
                </div>
              )}

              {error}
              <div className="ob-row">
                {onCancel && (
                  <button className="ghost" onClick={onCancel}>
                    Cancelar
                  </button>
                )}
                <button className="btn-go" disabled={check.status !== 'ok' || saving} onClick={save}>
                  {saving ? 'Salvando…' : onCancel ? 'Salvar' : 'Continuar'}
                </button>
              </div>
              {!onCancel && <small className="hint">Dá para trocar depois.</small>}
            </section>
          </>
        )
      ) : (
        torcida && (
          <div className="vs-layout">
            <section className="vs-stage" aria-label="Prévia do lutador">
              <CharacterPreview team={torcida.team} visual={visual} framing={tabFraming(tab)} />
              <small>Arraste para girar</small>
            </section>
            <section className="vs-panel" aria-label="Opções do visual">
              <h1>Seu visual</h1>
              <VisualEditor visual={visual} onChange={setVisual} tab={tab} onTab={setTab} />
              {error}
              <div className="vs-actions">
                {onCancel && (
                  <button className="ghost" onClick={onCancel}>
                    Cancelar
                  </button>
                )}
                <button className="btn-go" disabled={saving} onClick={saveVisual}>
                  {saving ? 'Salvando…' : onCancel ? 'Salvar' : 'Entrar na torcida'}
                </button>
              </div>
            </section>
          </div>
        )
      )}
    </main>
  );
}
