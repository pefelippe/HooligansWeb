import { Key } from './kit';

interface Atalho {
  /** Tecla como aparece nas dicas da tela. */
  k: string;
  acao: string;
  /** Linha de baixo, apagada (variações e "segure"). */
  hint?: string;
  /** Botão do mouse: desenha o mouse com o lado apertado no lugar do texto. */
  mouse?: 'esq' | 'dir';
}

/** Atalhos agrupados (pausa da partida e ajuda da home). Uma tecla pode aparecer em mais de um grupo. */
const CONTROL_GROUPS: [string, Atalho[]][] = [
  [
    'Movimento',
    [
      { k: 'WASD', acao: 'Mover' },
      { k: 'Shift', acao: 'Correr' },
      { k: 'Espaço', acao: 'Pular', hint: 'sobe em grade e carro · correndo: capô' },
      { k: 'C', acao: 'Passo', hint: 'correndo: rolar' },
      { k: 'V', acao: 'Olhar para trás', hint: 'segure' },
      { k: 'E', acao: 'Entrar no veículo', hint: 'perto dele · de novo: sair' },
    ],
  ],
  [
    'Combate',
    [
      { k: 'Mouse esq.', mouse: 'esq', acao: 'Golpe leve', hint: 'combo' },
      { k: 'Mouse dir.', mouse: 'dir', acao: 'Golpe pesado', hint: 'segure' },
      { k: 'F', acao: 'Bloquear', hint: 'na hora certa: parry' },
      { k: 'E', acao: 'Empurrão', hint: 'contra o carro esmaga · cabeçada' },
      { k: 'Q', acao: 'Chute', hint: 'correndo, no ar ou do alto muda o golpe' },
      { k: 'R', acao: 'Combo', hint: 'gasta Raça · sequência de golpes, o último derruba' },
      { k: 'G', acao: 'Grito da torcida' },
      { k: 'B', acao: 'Fúria', hint: 'com a barra cheia: derruba quem está perto' },
    ],
  ],
  [
    'Itens',
    [
      { k: '1', acao: 'Curativo' },
      { k: '2', acao: 'Bandagem', hint: 'aperte seguido' },
      { k: '3', acao: 'Bomba na mão', hint: 'de novo: volta para a arma' },
      { k: '4', acao: 'Gás na mão', hint: 'clique arremessa' },
      { k: 'Z', acao: 'Roda de armas', hint: 'segure, mire e solte' },
      { k: 'Roda', acao: 'Trocar de arma' },
      { k: 'J', acao: 'Loja' },
    ],
  ],
  [
    'Veículos',
    [
      { k: 'E', acao: 'Entrar / sair', hint: 'helicóptero: só pousado' },
      { k: 'Espaço', acao: 'Helicóptero: subir', hint: 'segure' },
      { k: 'Shift ou C', acao: 'Helicóptero: descer', hint: 'segure · pousa no chão ou na laje' },
      { k: 'Mouse esq.', mouse: 'esq', acao: 'Tanque: canhão', hint: 'mira com a câmera · recarga 3 s' },
    ],
  ],
  [
    'Time e câmera',
    [
      { k: 'X', acao: 'Levantar aliado' },
      { k: 'Tab', acao: 'Travar mira', hint: 'segure: placar' },
      { k: 'Mouse', acao: 'Trocar alvo travado', hint: 'puxão rápido' },
      { k: 'T', acao: 'Provocar', hint: 'parado · mexeu, para' },
      { k: 'M', acao: 'Mapa inteiro', hint: 'abre / fecha' },
      { k: 'N', acao: 'Música', hint: 'liga / desliga · efeitos no Esc' },
    ],
  ],
];

/** Atalhos do jogo: tecla e o que faz (dicas na tela). Tecla repetida vira uma linha só. */
export const CONTROLS: [string, string][] = [
  ...CONTROL_GROUPS.flatMap(([, list]) => list)
    .reduce((m, a) => {
      const label = `${a.acao}${a.hint ? ' · ' + a.hint : ''}`;
      return m.set(a.k, m.has(a.k) ? `${m.get(a.k)} · ${label}` : label);
    }, new Map<string, string>())
    .entries(),
  ['H', 'Esconder comandos'],
];

/** Mouse com o botão apertado preenchido. */
function MouseIcon({ side }: { side: 'esq' | 'dir' }) {
  return (
    <svg width="12" height="18" viewBox="0 0 16 22" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d={side === 'esq' ? 'M8 1.6A6.4 6.4 0 0 0 1.6 8V9H8Z' : 'M8 1.6A6.4 6.4 0 0 1 14.4 8V9H8Z'} fill="currentColor" stroke="none" />
      <rect x="1" y="1" width="14" height="20" rx="7" />
      <path d="M8 1v8M1 9h14" />
    </svg>
  );
}

/** Lista de atalhos em grupos (pausa da partida e ajuda da home). */
export function ControlsList() {
  return (
    <div className="ctl">
      <div className="ctl-groups">
        {CONTROL_GROUPS.map(([title, list]) => (
          <section key={title}>
            <h3 className="ctl-title">{title}</h3>
            <dl>
              {list.map((a) => (
                <div key={a.k + a.acao}>
                  <dt>
                    {a.mouse ? (
                      <Key wide>
                        <MouseIcon side={a.mouse} />
                        {a.mouse === 'esq' ? 'Esq.' : 'Dir.'}
                      </Key>
                    ) : (
                      <Key wide={a.k.length > 2}>{a.k}</Key>
                    )}
                  </dt>
                  <dd>
                    {a.acao}
                    {a.hint && <small>{a.hint}</small>}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
      <p className="ctl-foot">
        <Key>H</Key> esconde os comandos da tela
      </p>
    </div>
  );
}
