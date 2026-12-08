import { Key } from './kit';

/** Atalhos do jogo: tecla e o que faz. */
export const CONTROLS: [string, string][] = [
  ['WASD', 'Mover'],
  ['Shift', 'Correr'],
  ['Espaço', 'Pular · perto de grade/carro: pular por cima, subir · correndo: capô'],
  ['Mouse esq.', 'Leve · combo'],
  ['Mouse dir.', 'Pesado · segure'],
  ['F', 'Bloquear · parry'],
  ['C', 'Passo · rolar correndo'],
  ['E', 'Empurrão (contra o carro esmaga) · cabeçada'],
  ['Q', 'Chute · correndo: carrinho · no ar: voadora · caindo do alto: pisão'],
  ['R', 'Especial'],
  ['G', 'Grito da torcida'],
  ['4', 'Curativo'],
  ['5', 'Bandagem · aperte seguido'],
  ['X', 'Levantar aliado'],
  ['Tab', 'Travar mira · segure: placar'],
  ['Roda', 'Trocar de arma · bomba · gás (clique arremessa)'],
  ['Z (segure)', 'Roda de itens: mire com o mouse e solte · pega o que faltar'],
  ['Puxão do mouse', 'Trocar alvo travado'],
  ['J', 'Loja'],
  ['V (segure)', 'Olhar para trás'],
  ['T', 'Entrar / sair do carro · dentro: WASD dirige'],
  ['B (segure)', 'Mapa inteiro'],
  ['M · N', 'Efeitos sonoros · música (liga/desliga)'],
  ['H', 'Esconder comandos'],
];
const CONTROL_LABEL = new Map(CONTROLS);

/** Atalhos agrupados (chaves de CONTROLS). */
const CONTROL_GROUPS: [string, string[]][] = [
  ['Movimento', ['WASD', 'Shift', 'Espaço', 'C', 'V (segure)', 'T']],
  ['Combate', ['Mouse esq.', 'Mouse dir.', 'F', 'E', 'Q', 'R', 'G']],
  ['Itens', ['4', '5', 'Roda', 'Z (segure)', 'J']],
  ['Time e câmera', ['X', 'Tab', 'B (segure)', 'Puxão do mouse', 'M · N']],
];

/** Lista de atalhos em grupos (pausa da partida e ajuda da home). */
export function ControlsList() {
  return (
    <div className="ctl-groups">
      {CONTROL_GROUPS.map(([title, keys]) => (
        <div key={title}>
          <small className="ctl-title">{title}</small>
          <dl>
            {keys.map((k) => (
              <div key={k}>
                <dt>
                  <Key wide={k.length > 2}>{k}</Key>
                </dt>
                <dd>{CONTROL_LABEL.get(k)}</dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </div>
  );
}
