import { TORCIDAS } from '@torcidas/shared';
import { Fragment, useEffect, useState } from 'react';
import { authClient } from '../api';
import { GoogleButton, initialsOf, inkOn } from './kit';
import './screens.css';

// O Google volta para cá; em caso de erro o Better Auth acrescenta ?error=<código>.
function signInWithGoogle() {
  const home = window.location.origin + window.location.pathname;
  return authClient.signIn.social({ provider: 'google', callbackURL: home, errorCallbackURL: home });
}

export function Login({ initialError }: { initialError: string | null }) {
  const [error, setError] = useState(initialError);
  const [redirecting, setRedirecting] = useState(false);

  // Voltar do Google pelo botão do navegador restaura a página do cache com o botão travado.
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => e.persisted && setRedirecting(false);
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, []);

  async function login() {
    setError(null);
    setRedirecting(true);
    const r = await signInWithGoogle();
    if (!r.error) return; // o navegador já está indo para o Google
    setRedirecting(false);
    setError(
      r.error.code === 'PROVIDER_NOT_FOUND'
        ? 'Login com Google não configurado na API (GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET no .env)'
        : (r.error.message ?? 'Não foi possível entrar com Google'),
    );
  }

  async function guest() {
    setError(null);
    setRedirecting(true);
    const r = await authClient.signIn.anonymous();
    if (!r.error) return window.location.reload();
    setRedirecting(false);
    setError(r.error.message ?? 'Não foi possível entrar como visitante');
  }

  return (
    <main className="screen ln">
      <section className="ln-side">
        <span className="ln-tag">Temporada 1 · Fortaleza</span>
        <h1 className="ln-title">
          <small>Briga de</small> Torcidas
        </h1>
        <p>Torcida contra torcida pelas ruas de Fortaleza. Domine os pontos da cidade e derrube o rival.</p>
        <div className="ln-go">
          <GoogleButton onClick={login} disabled={redirecting}>
            {redirecting ? 'Abrindo o Google…' : 'Entrar com Google'}
          </GoogleButton>
          <button type="button" className="ghost" onClick={guest} disabled={redirecting}>
            Jogar como visitante (sem conta)
          </button>
          {error && (
            <p className="err" role="alert">
              {error}
            </p>
          )}
          <small>Usamos só o seu nome e a sua foto do Google. Nada é postado na sua conta. Como visitante, o progresso fica só neste navegador.</small>
        </div>
      </section>
      <section className="ln-art" aria-hidden="true">
        <div className="ln-cards">
          {TORCIDAS.map((t, i) => (
            <Fragment key={t.id}>
              {i > 0 && <i>×</i>}
              <figure className="ln-crest">
                <b style={{ background: t.cores[0], color: inkOn(t.cores[0]), borderColor: t.cores[1] }}>{initialsOf(t)}</b>
                <figcaption>{t.nome}</figcaption>
              </figure>
            </Fragment>
          ))}
        </div>
        <div className="ln-banner">O clássico é na rua</div>
      </section>
    </main>
  );
}
