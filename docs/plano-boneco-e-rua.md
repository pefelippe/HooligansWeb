# Plano: boneco fluido e rua bonita (2026-12-15)

Foco total no personagem. Depois dele, só o básico da rua: chão, calçada, céu, árvores e muros.

## Regras

- **Só muda o visual.** Velocidade, alcance, dano e tempo dos golpes ficam como estão. Nada no servidor nem no protocolo.
- **O golpe manda na animação:** o impacto do clipe cai no primeiro tick ativo (`attackTime`).
- **60 fps:** medir antes e depois de cada fase, na mesma cena e já aquecida.
- Feito em 2026-12-15: o boneco novo é o padrão; `?boneco=antigo` volta ao anterior, para comparar.
- Cada fase termina com prints e com o usuário jogando. Só depois começa a próxima.

## Fase 0: preparar

1. Confirmar que o MCP do Tripo está na conta certa (hoje ela aparece sem modelos, imagens nem tarefas).
2. Se for a mesma conta, usar o torcedor com esqueleto que já está lá. Se ele não aparecer, importar `personagem-rig.glb` (1,4 MB) ou `personagem-leve.glb` e refazer o esqueleto.
3. **Teste com um clipe só**, o `front_kick_01`: gerar, baixar e tocar no jogo. Se os ossos ou a escala não baterem, parar aqui, com cerca de 20 créditos gastos.
4. `build-tripo.mjs` passa a juntar os clipes em `public/models/torcedor-anims.glb`, sem malha.
5. `vrmFighter.ts`: os clipes do Tripo substituem os do mannequin só neste boneco. O que não tiver substituto continua como hoje.
6. Cena `movimento` em `shot.ts`: cada movimento em 5 instantes, para ver a sequência e não só uma pose.

## Fase 1: bater, chutar e levar dano

| Movimento | Hoje | Clipe do Tripo | Ajuste |
|---|---|---|---|
| Soco 1, 2 e 3 | `Punch_Jab`, `Punch_Cross`, `Melee_Hook` | `box_01`, `box_02`, `box_03` | Trocar só os que ficarem melhores que o atual |
| Soco forte | `Punch_Cross` | o mais pesado dos três | Manter a pose de carga |
| Chute | Pose em código (`kickPose`) | `front_kick_01` ou `front_kick_02` | Impacto em 9 ticks; corpo e braços acompanham |
| Dano na cabeça | `Hit_Head` | `hit_to_head` | Golpe forte |
| Dano no corpo | `Hit_Chest` | `hit_to_body_01`, `hit_to_body_02` | Alternar, para dois golpes seguidos não repetirem |
| Dano na barriga | não tem | `hit_to_stomach` | Depois de chute |
| Dano de lado | não tem | `hit_to_side` | Pela direção do empurrão, que o cliente já calcula (`velLocal`) |

- **Reação começa no susto:** cortar o começo parado do clipe. Hoje ele inteiro é espremido no tempo do atordoamento (16 ticks no golpe leve), e clipe longo fica acelerado.
- **Passagens:** 0,07 s para entrar no golpe e mais tempo para sair dele. Hoje os dois usam o mesmo valor.

**Pronto quando:** combo de três socos, chute e cada reação se leem sem tranco, e o pé ou o punho encosta no momento do dano.

## Fase 2: andar, correr e pular

| Movimento | Hoje | Clipe do Tripo | Ajuste |
|---|---|---|---|
| Parado | `Idle_Loop` | `idle` | Só se tiver postura de briga |
| Andar | `Walk_Loop` | `walk` | Medir a velocidade do clipe, para o pé não patinar |
| Correr | `Sprint_Loop` | `run` | Idem; o trote do meio continua o atual |
| Pular | Pose parada com o joelho alto | `jump` | Impulso, subida, queda e chegada, pela velocidade vertical |
| Cair de alto | `NinjaJump_Land` | `jump_down` | Só em queda longa |

- O pulo sai na hora em que se aperta o botão: o impulso toca já no ar, sem atraso.
- O deslocamento gravado no clipe é zerado, porque quem move o boneco é o jogo.

**Pronto quando:** parar, andar, correr, pular e cair correndo passam de um para o outro sem salto nem pé patinando.

## Fase 3: rua

Sem créditos do Tripo, menos as árvores. Textura e luz resolvem chão, muro e céu com menos peso que um modelo 3D.

| Item | Hoje | O que muda |
|---|---|---|
| Rua | Textura de 256 px que se repete a cada 8 m | 512 px, remendos maiores e sarjeta mais escura, para a repetição sumir |
| Calçada | Piso liso com meio-fio | Placas com junta, cor variada e desgaste na borda |
| Céu | Céu do three.js, com pouca nuvem | Azul mais forte, nuvens de desenho e névoa da mesma cor |
| Árvores | Uma bola verde num cilindro | 2 modelos do Tripo com até 1.500 triângulos, instanciados e com o vento atual; tamanho e giro variam |
| Muros | Reboco pintado em 6 variações | Topo com pingadeira, pilares com volume e cores de casa |

Junto: virar o "SÓ MEMBROS" do chão, que aparece de cabeça para baixo para quem chega na sede.

**Ordem:** céu, rua e calçada, muros, árvores. O céu vem primeiro porque muda a cor de tudo.

## Fase 4: virar o padrão

1. Partida cheia: fps com o boneco novo igual ou melhor que com o antigo. Se cair, criar uma versão mais leve para quem está longe.
2. Conferir o que ainda não foi testado nele: arma na mão, rolar, cair e levantar, nadar e dirigir.
3. Editor: ligar as opções que funcionam, esconder as outras e arrumar a câmera da prévia.
4. Tirar o `?boneco=tripo` (feito).

## Créditos (estimativa pelos preços vistos no site)

| O quê | Conta | Créditos |
|---|---|---|
| Animações da Fase 1 | 10 × 20 | 200 |
| Animações da Fase 2 | 5 × 20 | 100 |
| Árvores | 2 × 70 | 140 |
| Refazer alguma coisa | | 160 |
| **Teto** | | **600** |

O MCP não mostra o saldo nem trava o gasto. O controle é contar cada geração e parar no teto.

## Fora deste plano

Polícia, mascote, paredão de som, bateria, personagens extras e mudanças nas regras de combate.
