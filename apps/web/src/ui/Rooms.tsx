import { MATCH_SIZES, type MatchSize, ROOM, type RoomSummary } from '@torcidas/shared';
import { useEffect, useState } from 'react';
import { api } from '../api';

export interface RoomEntry {
  code: string;
  ticket: string;
  serverUrl: string;
}

const ERRORS: Record<string, string> = {
  sala_inexistente: 'Não existe sala com esse código',
  expulso: 'Você foi expulso dessa sala',
  sala_cheia: 'A sala está cheia',
  tamanho_invalido: 'Escolha 1×1, 5×5, 10×10 ou 20×20',
  time_cheio: 'A sala está cheia para a sua torcida',
  torcida_fora_da_sala: 'Salas por enquanto são Cearalove × Lions. Sua torcida joga a fila, na cidade.',
  nome_invalido: `O nome da sala precisa ter de ${ROOM.nameMin} a ${ROOM.nameMax} caracteres`,
  codigo_invalido: 'Digite o código da sala',
  servidor_de_jogo_indisponivel: 'Servidor de jogo fora do ar (porta 4000)',
};

export const roomError = (code: string) => ERRORS[code] ?? code;

/** Home: salas públicas, criar sala e entrar com código. */
export function Rooms({ onEnter }: { onEnter: (r: RoomEntry) => void }) {
  const [list, setList] = useState<RoomSummary[] | null>(null);
  const [nome, setNome] = useState('');
  const [publica, setPublica] = useState(true);
  const [tamanho, setTamanho] = useState<MatchSize>(ROOM.defaultSize);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Lista atualiza a cada 5 s enquanto a home está aberta.
  useEffect(() => {
    let alive = true;
    const load = () =>
      api<{ rooms: RoomSummary[] }>('/rooms')
        .then((r) => alive && setList(r.rooms))
        .catch(() => alive && setList([]));
    void load();
    const id = setInterval(load, 5000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  async function go(path: string, body: unknown) {
    setBusy(true);
    setError(null);
    try {
      onEnter(await api<RoomEntry>(path, { method: 'POST', body: JSON.stringify(body) }));
    } catch (e) {
      setError(roomError((e as Error).message));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rooms">
      <div>
        <form
          className="card room-join"
          onSubmit={(e) => {
            e.preventDefault();
            void go('/rooms/join', { code });
          }}
        >
          <b className="panel-title">Entrar com código</b>
          <label className="hint" htmlFor="room-code">
            O líder da sala vê o código no topo do lobby.
          </label>
          <div className="room-code">
            <input id="room-code" value={code} maxLength={6} placeholder="CÓDIGO" spellCheck={false} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} />
            <button disabled={busy || code.length < 6}>Entrar</button>
          </div>
        </form>

        <form
          className="panel room-create"
          onSubmit={(e) => {
            e.preventDefault();
            void go('/rooms', { nome, publica, tamanho });
          }}
        >
          <b className="panel-title">Criar sala</b>
          <label className="room-name">
            <span className="hint">Nome da sala</span>
            <input value={nome} maxLength={ROOM.nameMax} placeholder="ex.: Clássico da firma" onChange={(e) => setNome(e.target.value)} />
          </label>
          <div className="seg" role="radiogroup" aria-label="Visibilidade">
            <button type="button" role="radio" aria-checked={publica} className={publica ? 'on' : ''} onClick={() => setPublica(true)}>
              Pública
            </button>
            <button type="button" role="radio" aria-checked={!publica} className={!publica ? 'on' : ''} onClick={() => setPublica(false)}>
              Só com código
            </button>
          </div>
          <div className="seg" role="radiogroup" aria-label="Tamanho da partida">
            {MATCH_SIZES.map((n) => (
              <button key={n} type="button" role="radio" aria-checked={tamanho === n} className={tamanho === n ? 'on' : ''} onClick={() => setTamanho(n)}>
                {n}×{n}
              </button>
            ))}
          </div>
          <small className="hint">
            {publica ? 'Aparece na lista para todo mundo.' : 'Só entra quem tiver o código ou o link.'} Bots completam as vagas.{' '}
            {tamanho <= 5 ? 'Mapa pequeno, 3 dominações.' : 'Mapa com 5 dominações.'}
          </small>
          <button className="btn-go" disabled={busy}>
            Criar sala
          </button>
        </form>

        {error && (
          <p className="err" role="alert">
            {error}
          </p>
        )}
      </div>

      <div>
        <div className="ve-head">
          <h2 className="panel-title">Salas abertas</h2>
          <small className="hint">atualiza sozinho</small>
        </div>
        <ul className="room-list">
          {list === null && <li className="empty">Carregando…</li>}
          {list?.length === 0 && <li className="empty">Nenhuma sala pública agora. Crie uma!</li>}
          {list?.map((r) => (
            <li key={r.code}>
              <button disabled={busy} aria-label={`Entrar na sala ${r.nome}`} onClick={() => void go('/rooms/join', { code: r.code })}>
                <span>
                  <b>{r.nome}</b>
                  <small>líder {r.lider}</small>
                </span>
                <small>
                  {r.tamanho}×{r.tamanho}
                </small>
                <span className="room-n">
                  {r.total}
                  <small> / {r.tamanho * 2}</small>
                </span>
                <span className={`room-st ${r.fase === 'playing' ? 'playing' : ''}`}>{r.fase === 'playing' ? 'Em jogo' : 'No lobby'}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
