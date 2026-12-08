/** Espera (s) antes de cada tentativa: ~60 s no total, o mesmo prazo da vaga guardada no servidor. */
export const PLAY_RETRY_S = [0, 2, 3, 5, 8, 12, 15, 15];

/** Vale tentar de novo: servidor de jogo fora (503) ou fetch sem resposta (TypeError: API ou rede fora). */
export const retryable = (e: unknown) => e instanceof TypeError || (e as Error).message === 'servidor_de_jogo_indisponivel';

/**
 * Entra na fila tentando de novo enquanto o erro for passageiro. `onWait(s)` avisa a contagem;
 * `live()` falso (outro clique, saiu da conta) cancela e devolve null. Erro definitivo ou fim das tentativas: lança.
 */
export async function joinQueue<T>(
  attempt: () => Promise<T>,
  { live, onWait, sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)), waits = PLAY_RETRY_S }: { live: () => boolean; onWait: (s: number) => void; sleep?: (ms: number) => Promise<void>; waits?: number[] },
): Promise<T | null> {
  let last: unknown;
  for (const wait of waits) {
    for (let s = wait; s > 0; s--) {
      if (!live()) return null;
      onWait(s);
      await sleep(1000);
    }
    if (!live()) return null;
    try {
      const r = await attempt();
      return live() ? r : null;
    } catch (e) {
      if (!retryable(e)) throw e;
      last = e;
    }
  }
  throw last;
}
