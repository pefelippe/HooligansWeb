import { type CharacterVisual, clampVisual, type DailyDef, getTorcida, levelFromXp, type QueueMode, randomVisual, sanitizeNick, validateVisual, visualSeed } from '@torcidas/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, authClient } from './api';
import { joinQueue, retryable } from './queue';
import { EscolhaTorcida } from './ui/EscolhaTorcida';
import { Game } from './ui/Game';
import { Home } from './ui/Home';
import { Lobby } from './ui/Lobby';
import { Login } from './ui/Login';
import { useMenuMusic, useMenuSounds } from './ui/menuSound';
import { type RoomEntry, roomError } from './ui/Rooms';

export interface Daily {
  day: string;
  renewInMs: number;
  firstWinUsed: boolean;
  list: (DailyDef & { progress: number })[];
}

interface Me {
  daily: Daily;
  user: { id: string; name: string; image: string | null; anonymous: boolean };
  profile: { nick: string; torcidaId: string; visual: Partial<CharacterVisual> } | null;
  stats: { matches: number; wins: number; kos: number; deaths: number; assists: number; xp: number } | null;
}

const INVITE_KEY = 'torcidas.convite';

/**
 * Convite por link (?sala=CODIGO). Guarda na sessão para sobreviver ao login com Google,
 * que volta sem a query string.
 */
function takeInvite(): void {
  const url = new URL(window.location.href);
  const code = url.searchParams.get('sala');
  if (!code) return;
  try {
    sessionStorage.setItem(INVITE_KEY, code.toUpperCase());
  } catch {
    /* sem storage: o convite vale só se já estiver logado */
  }
  url.searchParams.delete('sala');
  window.history.replaceState(null, '', url);
}

function pendingInvite(): string | null {
  try {
    const code = sessionStorage.getItem(INVITE_KEY);
    sessionStorage.removeItem(INVITE_KEY);
    return code;
  } catch {
    return null;
  }
}

takeInvite();

function takeLoginError(): string | null {
  const url = new URL(window.location.href);
  const code = url.searchParams.get('error');
  if (!code) return null;
  url.searchParams.delete('error');
  window.history.replaceState(null, '', url);
  return code === 'access_denied' ? 'Login com Google cancelado' : `Não foi possível entrar com Google (${code})`;
}

export function App() {
  useMenuSounds();
  // undefined: carregando; null: sem sessão (tela de login).
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  /** Editando o perfil: abre na etapa do nick (Editar) ou do visual (Visual). */
  const [editing, setEditing] = useState<false | 'torcida' | 'nick' | 'visual'>(false);
  const [error, setError] = useState<string | null>(takeLoginError);
  const [match, setMatch] = useState<{ ticket: string; serverUrl: string } | null>(null);
  // Partida tem a própria batucada.
  useMenuMusic(!match);
  const [joining, setJoining] = useState(false);
  const [room, setRoom] = useState<RoomEntry | null>(null);

  const load = useCallback(async () => {
    try {
      setMe(await api<Me>('/me'));
    } catch (e) {
      if ((e as Error).message !== 'nao_autenticado') throw e;
      setMe(null);
    }
  }, []);
  useEffect(() => {
    load().catch(() => setError(import.meta.env.PROD ? 'Servidor fora do ar. Tente de novo em instantes.' : `API fora do ar (${import.meta.env.VITE_API_URL ?? 'http://localhost:3000'}) ou banco desligado (docker compose up -d)`));
  }, [load]);

  // Convite por link: entra na sala assim que estiver logado e com perfil.
  const hasProfile = !!me?.profile;
  useEffect(() => {
    if (!hasProfile) return;
    const code = pendingInvite();
    if (!code) return;
    api<RoomEntry>('/rooms/join', { method: 'POST', body: JSON.stringify({ code }) })
      .then(setRoom)
      .catch((e: Error) => setError(roomError(e.message)));
  }, [hasProfile]);

  async function signOut() {
    playRun.current++; // cancela tentativas de entrar em andamento
    setJoining(false);
    await authClient.signOut();
    setMatch(null);
    setRoom(null);
    setEditing(false);
    setError(null);
    setMe(null);
  }

  /** Cada clique em Jogar (ou sair) invalida o laço de tentativas anterior. */
  const playRun = useRef(0);
  /** Último modo escolhido: "jogar de novo" e a reconexão repetem. */
  const lastMode = useRef<QueueMode>('morro');
  async function play(mode: QueueMode = lastMode.current) {
    lastMode.current = mode;
    const run = ++playRun.current;
    const live = () => run === playRun.current;
    setJoining(true);
    setError(null);
    try {
      const m = await joinQueue(() => api<{ ticket: string; serverUrl: string }>('/queue', { method: 'POST', body: JSON.stringify({ mode }) }), {
        live,
        onWait: (s) => setError(`Servidor de jogo fora do ar. Tentando de novo em ${s}s…`),
      });
      if (!m) return;
      setError(null);
      setMatch(m);
    } catch (e) {
      if (live()) setError(retryable(e) ? 'Servidor de jogo fora do ar. Tente de novo em instantes.' : (e as Error).message);
    } finally {
      if (live()) setJoining(false);
    }
  }

  if (room) {
    return (
      <Lobby
        ticket={room.ticket}
        serverUrl={room.serverUrl}
        onLeave={(reason) => {
          setRoom(null);
          setError(reason ?? null);
          void load();
        }}
      />
    );
  }
  if (match) {
    return (
      <Game
        key={match.ticket}
        serverUrl={match.serverUrl}
        ticket={match.ticket}
        onReconnect={() => {
          setMatch(null);
          void play();
        }}
        {...(me ? { progress: { xp: me.stats?.xp ?? 0, daily: me.daily } } : {})}
        onPlayAgain={() => {
          setMatch(null);
          void load();
          void play();
        }}
        onExit={() => {
          setMatch(null);
          void load();
        }}
      />
    );
  }
  if (error && me === undefined) {
    return (
      <main className="screen center">
        <p className="banner danger">{error}</p>
      </main>
    );
  }
  if (me === undefined) {
    return (
      <main className="screen center">
        <p className="muted">Carregando…</p>
      </main>
    );
  }
  if (me === null) return <Login initialError={error} />;
  const t = me.profile ? getTorcida(me.profile.torcidaId) : undefined;
  const level = levelFromXp(me.stats?.xp ?? 0).level;
  // Sem visual salvo: o sorteio pelo id (o mesmo da partida), sem itens acima do nível.
  const savedVisual = me.profile && Object.keys(me.profile.visual).length ? validateVisual(me.profile.visual) : null;
  const visual = savedVisual ?? clampVisual(randomVisual(visualSeed(me.user.id)), level);
  if (!me.profile || !t || editing) {
    return (
      <EscolhaTorcida
        user={me.user}
        initialNick={me.profile?.nick ?? sanitizeNick(me.user.name)}
        initialTorcida={t?.id}
        initialVisual={visual}
        level={level}
        {...(editing ? { startStep: editing } : {})}
        onCancel={me.profile && t ? () => setEditing(false) : undefined}
        notice={error}
        onSaved={() => {
          setEditing(false);
          void load();
        }}
      />
    );
  }
  return (
    <Home
      user={me.user}
      nick={me.profile.nick}
      torcida={t}
      visual={visual}
      stats={me.stats}
      daily={me.daily}
      joining={joining}
      error={error}
      onPlay={(mode) => void play(mode)}
      onCancelPlay={() => {
        playRun.current++;
        setJoining(false);
        setError(null);
      }}
      onEdit={setEditing}
      onVisualSaved={load}
      onSignOut={signOut}
      onEnterRoom={(r) => {
        setError(null);
        setRoom(r);
      }}
    />
  );
}
