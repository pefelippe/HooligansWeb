import { type LobbyClientMessage, type LobbyServerMessage, PROTOCOL_VERSION, type RoomInfo, type TeamSide, TORCIDAS } from '@torcidas/shared';
import { useEffect, useRef, useState } from 'react';
import { Game } from './Game';
import { Badge, Key } from './kit';
import './screens.css';

interface Props {
  ticket: string;
  serverUrl: string;
  /** Saiu da sala (botão Sair, expulso, sala fechou). `reason` vira aviso na home. */
  onLeave: (reason?: string) => void;
}

const CLOSE_REASONS: Record<number, string> = {
  4009: 'Você foi expulso da sala',
  4005: 'Essa sala não existe mais',
  4006: 'A sala está cheia para a sua torcida',
  4010: 'Você entrou nesta sala em outra aba',
  4004: 'Convite expirado: entre na sala de novo',
};

const ERRORS: Record<string, string> = {
  so_o_lider: 'Só o líder pode fazer isso',
  ja_em_partida: 'A partida já começou',
  sem_jogadores: 'Precisa de alguém na sala',
  invalido: 'Ação inválida',
};

const focusOnMount = (el: HTMLElement | null) => el?.focus({ preventScroll: true });

/** Lobby da sala: lista por torcida, bots, expulsar, começar. A partida abre por cima e volta para cá. */
export function Lobby({ ticket, serverUrl, onLeave }: Props) {
  const [room, setRoom] = useState<RoomInfo | null>(null);
  const [you, setYou] = useState('');
  const [match, setMatch] = useState<{ ticket: string; serverUrl: string } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const ws = useRef<WebSocket | null>(null);
  const leaving = useRef(false);
  const onLeaveRef = useRef(onLeave);
  onLeaveRef.current = onLeave;

  useEffect(() => {
    const sock = new WebSocket(serverUrl);
    ws.current = sock;
    sock.onopen = () => sock.send(JSON.stringify({ t: 'helloLobby', v: PROTOCOL_VERSION, ticket } satisfies LobbyClientMessage));
    sock.onmessage = (ev) => {
      const msg = JSON.parse(String(ev.data)) as LobbyServerMessage;
      if (msg.t === 'room') {
        setRoom(msg.room);
        setYou(msg.you);
      } else if (msg.t === 'matchStart') setMatch({ ticket: msg.ticket, serverUrl: msg.serverUrl });
      else if (msg.t === 'error') {
        setToast(ERRORS[msg.code] ?? msg.code);
        setTimeout(() => setToast(null), 2500);
      }
    };
    sock.onclose = (ev) => {
      if (ws.current !== sock || leaving.current) return;
      onLeaveRef.current(CLOSE_REASONS[ev.code] ?? 'Conexão com a sala caiu');
    };
    return () => {
      if (ws.current === sock) ws.current = null;
      sock.close();
    };
  }, [ticket, serverUrl]);

  const send = (msg: LobbyClientMessage) => ws.current?.readyState === WebSocket.OPEN && ws.current.send(JSON.stringify(msg));

  // key: um ticket novo (próxima partida, voltar para a partida) monta o Game do zero, sem o resultado anterior.
  if (match) return <Game key={match.ticket} serverUrl={match.serverUrl} ticket={match.ticket} onExit={() => setMatch(null)} />;

  if (!room) {
    return (
      <main className="screen center">
          <p className="muted">Entrando na sala…</p>
      </main>
    );
  }

  const isLeader = room.liderId === you;
  const link = `${window.location.origin}${window.location.pathname}?sala=${room.code}`;

  function leave() {
    leaving.current = true;
    ws.current?.close();
    onLeave();
  }

  async function shareLink() {
    // Cancelar a janela de compartilhar também cai no catch: não é erro.
    await navigator.share({ title: `Briga de Torcidas · ${room?.nome ?? 'sala'}`, text: `Entra na minha sala (código ${room?.code})`, url: link }).catch(() => {});
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setToast('Não deu para copiar: o código é ' + room?.code);
    }
  }

  const team = (t: TeamSide) => {
    const torcida = TORCIDAS[t];
    const players = room.players.filter((p) => p.team === t);
    const bots = room.bots[t];
    const max = room.tamanho - players.length;
    const open = Math.max(0, room.tamanho - players.length - bots);
    return (
      <section key={t} className="lb-team" aria-label={torcida.nome}>
        <header>
          <Badge torcida={torcida} size={44} />
          <b>{torcida.nome}</b>
          <small>
            {players.length + bots} / {room.tamanho}
          </small>
        </header>
        <ul>
          {players.map((p) => (
            <li key={p.id} className={p.id === you ? 'me' : ''}>
              <b>{p.nick}</b>
              {p.id === room.liderId && <em className="lb-tag">Líder</em>}
              {p.id === you && <em className="lb-tag">Você</em>}
              {isLeader && p.id !== you && (
                <button className="ghost danger" aria-label={`Expulsar ${p.nick}`} onClick={() => send({ t: 'kick', userId: p.id })}>
                  Expulsar
                </button>
              )}
            </li>
          ))}
          {bots > 0 && (
            <li className="empty">
              <span>{bots === 1 ? '1 bot' : `${bots} bots`}</span>
            </li>
          )}
          {open > 0 && (
            <li className="empty">
              <span>{open === 1 ? '1 vaga livre' : `${open} vagas livres`}</span>
            </li>
          )}
        </ul>
        <div className="lb-bots">
          <span>Bots</span>
          {isLeader ? (
            <>
              <button className="ghost" disabled={bots >= max} onClick={() => send({ t: 'setBots', team: t, count: max })}>
                Completar
              </button>
              <div className="num">
                <button aria-label="Menos um bot" disabled={bots <= 0} onClick={() => send({ t: 'setBots', team: t, count: bots - 1 })}>
                  −
                </button>
                <b>{bots}</b>
                <button aria-label="Mais um bot" disabled={bots >= max} onClick={() => send({ t: 'setBots', team: t, count: bots + 1 })}>
                  +
                </button>
              </div>
            </>
          ) : (
            <b>{bots}</b>
          )}
        </div>
      </section>
    );
  };

  return (
    <main className="screen lb" tabIndex={-1} ref={focusOnMount} onKeyDown={(e) => e.key === 'Escape' && !(e.target instanceof HTMLInputElement) && leave()}>
      <header className="topbar">
        <button className="ghost" data-sound="back" onClick={leave}>
          <Key>Esc</Key> Sair da sala
        </button>
        <h1>{room.nome}</h1>
        <div className="lb-code">
          Código
          <b>{room.code}</b>
          <button onClick={copyLink}>{copied ? 'Link copiado!' : 'Copiar convite'}</button>
          {'share' in navigator && (
            <button className="ghost" onClick={() => void shareLink()}>
              Compartilhar
            </button>
          )}
        </div>
      </header>

      <div className="lb-meta">
        <span>
          {room.tamanho}×{room.tamanho} · {room.players.length} {room.players.length === 1 ? 'pessoa' : 'pessoas'} · {room.players.length + room.bots[0] + room.bots[1]}/{room.tamanho * 2} lutadores
        </span>
        {isLeader ? (
          <button onClick={() => send({ t: 'setPublic', publica: !room.publica })}>{room.publica ? 'Pública · tornar privada' : 'Privada · tornar pública'}</button>
        ) : (
          <span className="muted">{room.publica ? 'Sala pública' : 'Sala privada'}</span>
        )}
      </div>

      <div className="lb-teams">
        {team(0)}
        <div className="lb-vs" aria-hidden="true">
          ×
        </div>
        {team(1)}
      </div>

      <footer className="footbar lb-foot">
        {toast && (
          <p className="err" role="alert">
            {toast}
          </p>
        )}
        {room.fase === 'playing' ? (
          <>
            <span>Partida em andamento</span>
            <button className="btn-go" onClick={() => send({ t: 'rejoin' })}>
              Voltar ao jogo
            </button>
          </>
        ) : isLeader ? (
          <>
            <span>Vaga livre fica vazia na partida: use os bots para completar</span>
            <button className="btn-go" onClick={() => send({ t: 'start' })}>
              Começar partida
            </button>
          </>
        ) : (
          <span>Esperando o líder começar…</span>
        )}
      </footer>
    </main>
  );
}
