# Plano de melhoria (2026-12-10)

Objetivo: transformar a briga, que já é gostosa, num **loop redondo e viciante**: cada minuto rende algo que se vê, cada sessão tem um pico e um fim, e há um motivo claro para voltar amanhã. Tudo numa **cidade única e global**, sempre cheia: no mínimo 20 por torcida, completados com bots.

Regras do projeto que valem aqui:
- Prioridade: 60 fps, leve e simples. Diversão e dopamina valem mais que beleza (`plano-visual.md`).
- Toda recompensa é cosmética ou XP. Nada de pay-to-win.
- O servidor é autoritativo, e a conta mora em `packages/shared`. A API é a fronteira de confiança.
- A fila rápida é a cidade sem fim, sem timer. **A fase 2 não põe relógio**: a rodada fecha por placar.
- Armas de fogo são raras. **Hoje isso não vale** (ver diagnóstico). A fase 3 volta à regra.
- A loja é grátis (`FREE_SHOP`). **A fase 3 propõe mudar essa decisão** para o dinheiro da partida. Precisa do seu ok.
- Só desktop. Sem Sentry.
- **Uma cidade só, global (decisão de 2026-12-10).** Um servidor, uma cidade, sem limite de jogadores, e no mínimo 20 por torcida, completados com bots. Hoje o `allocate` abre uma cidade nova quando uma torcida chega a 20 humanos (`apps/game/src/index.ts:64-68`).

---

## Diagnóstico

| Eixo | Nota 0–5 | Maior problema | Evidência |
|---|---|---|---|
| 1. Primeiros 5 minutos | 2 | O jogador nasce com 12 armas, 8 dominações, carros e fúria, e nada diz "faça isto agora". As dicas só reagem ao que está perto (carro, aliado caído, curativo). Nenhuma diz qual é o objetivo. | `apps/web/src/game/engine.ts:1025-1068` (`contextHints`), `packages/shared/src/combat/sim.ts:529-536` |
| 2. Sensação do combate | 4 | O juice já é bom: tremor, soco de zoom, câmera lenta no seu nocaute, sequência "DUPLO/TRIPLO", combo da fúria com tom subindo e alarme de "morrendo". Falta o hit marker na mira. | `engine.ts:130`, `engine.ts:652-671`, `engine.ts:740-750`; hit marker ausente em `ui/hud.css:24-31` |
| 3. Loop e objetivos | 2 | **A sessão não tem pico nem fim.** A "vitória" é estar na frente quando você sai, depois de 3 min. Ninguém vê esse momento. | `apps/game/src/match.ts:294-300` (`won = long && lead === r.team`) |
| 3b. Economia | 1 | **O dinheiro é oco.** O jogador ganha "+$" na captura, na renda e no KO, mas não tem onde gastar: a loja é grátis, todos nascem com todas as armas e o preço dos veículos está desligado. | `packages/shared/src/combat/shop.ts:9`, `packages/shared/src/match.ts:31-33` e `:512-514`, `sim.ts:529-536` |
| 4. Retenção e meta | 2 | O XP e os desafios só aparecem quando você **sai**. As peças novas do guarda-roupa não sobem por nível. "Vença 1 partida" não tem sentido claro na cidade sem fim. Não há ranking nem torcida como clã. | `ui/Game.tsx:127`, `packages/shared/src/visual.ts:430` (`PECAS_NOVAS_POR_NIVEL = false`), `packages/shared/src/daily.ts:36` |
| 5. Netcode | 3 | Predição e reconciliação estão boas, e o tiro tem compensação de lag. Quem dirige não tem predição e sente a latência. A fila **divide os jogadores**: uma torcida com 20 humanos abre outra cidade. Isso contraria a decisão da cidade única. **Medido:** com 80 lutadores o tick fica dentro da meta (p99 7,7 ms). Com 140 passa (13,3 ms) e com 240 estoura o orçamento de 16,7 ms (p99 29 ms). O snapshot pesa **~10 KB com 80 lutadores, a 20 Hz: ~1,6 Mbit/s por jogador**. Com 100 jogadores, são 160 Mbit/s saindo do servidor. | `apps/game/src/index.ts:64-68`, `sim.ts:1541`, `apps/game/src/match.ts:36-42`, `pnpm --filter @torcidas/game load 1 15 {20,50,100}` |
| 6. Mundo e visual | 3 | O centro já tem cara de cidade: prédios com loja no térreo, letreiros, varal de bandeirinhas e ar-condicionado. Mas sobram **caixas lisas de greybox**: duas caixas vermelhas enormes no alto do mapa e uma caixa verde-oliva à esquerda. | `shots/avaliacao-2026-12-10/heli.png`, `centro.png` |
| 6b. Lugares do mapa (sedes e dominações) | 1 | **Sede:** um caixote preto com duas listras brancas e letreiros grandes. Não tem janela, beiral nem volume, e de longe não parece um prédio. **Dominações:** retângulos vazios de chão na frente de um prédio, com anel no chão e bandeirinhas. Nenhuma tem cobertura, altura ou entrada. A Raute é um "T" de asfalto vazio, e a do Centro de Eventos é uma praça de terra lisa. | `shots/avaliacao-2026-12-10/sede.png`, `heli.png`, `centro.png`; `packages/shared/src/city.ts:190-311`, `apps/web/src/game/scene.ts:1488-1640` |
| 7. Áudio | 3 | Tem barramentos, alarme, cura e "SE FUDEU". Falta o ambiente: cântico da torcida perto da sede e de uma dominação disputada. | `apps/web/src/game/sfx.ts`, `docs/plano-dopamina.md` fase 6 |
| 8. Performance e técnica | 2 | **As 4 cenas passam do orçamento do `plano-visual.md`** (menos de 250 draw calls e de 300 mil triângulos): de 268 a 495 draw calls, e o centro chega a 466 mil triângulos. Isso numa **RX 9070 XT**, uma placa topo de linha, a 13 ms por quadro. Em placa integrada não chega a 60 fps. A sombra sozinha custa de 60 a 126 draw calls por cena. Testes e tipos estão verdes. Arquivos gigantes: `scene.ts` 2207 linhas, `engine.ts` 1994, `character.ts` 1849. | `shots/avaliacao-2026-12-10/medidas.json` |
| 9. Produção | 2 | **Não há como saber se o jogo vicia.** Não se mede duração de sessão, retorno no dia seguinte nem onde o jogador desiste. A API no Render free dorme. | `render.yaml:7`, `apps/game/src/index.ts:34-36` (só grava stats) |

Decisões que o código contradiz hoje:
- **Armas de fogo raras:** todo mundo nasce e renasce com todas as armas, pistola e revólver incluídos. `packages/shared/src/match.ts:174` (`allWeapons: true`) e `packages/shared/src/combat/sim.ts:529-542`.
- **Cidade única:** a fila abre outra cidade quando uma torcida chega a 20 humanos. `apps/game/src/index.ts:64-68`.
- **Prioridade de 60 fps:** as 4 cenas passam do orçamento de draw calls (ver eixo 8).
- **Captura lenta (60 s):** o código ainda está em 8 s. `packages/shared/src/match.ts:26` (`captureTicks: 480`).

Medições (2026-12-10):
- Testes: 335/335 passam (shared 269, web 45, game 21). Typecheck: 0 erros. Lint: 0 problemas.
- Carga, 1 cidade com bots, 15 s (`load 1 15 N`):

| Lutadores | Tick p50 | Tick p99 | Tick máx | Snapshot | Banda por jogador |
|---|---|---|---|---|---|
| 80 | 1,5 ms | 7,7 ms | 33 ms | 9,9 KB | 1,6 Mbit/s |
| 140 | 3,3 ms | 13,3 ms | 48 ms | 14,2 KB | 2,3 Mbit/s |
| 240 | 8,0 ms | **29,0 ms** | 56 ms | 21,4 KB | 3,4 Mbit/s |

- Prints (`shots/avaliacao-2026-12-10/`, RX 9070 XT, headless):

| Cena | fps | ms | Draw calls (sem sombra) | Triângulos |
|---|---|---|---|---|
| orla | 77 | 13,0 | 268 (206) | 274 mil |
| centro | 76 | 13,1 | **411** (305) | **466 mil** |
| sede | 94 | 10,7 | 349 (239) | 355 mil |
| heli | 86 | 11,6 | **495** (369) | 339 mil |

- **Não jogado:** jogar exige Postgres, e eu não subi o Docker sem perguntar. Avaliado pelo código e pelos prints.

Já planejado em outros docs (não repetido aqui):
- [`plano-dopamina.md`](plano-dopamina.md): falta a fase 6, com hit marker, caveira no nocaute e música adaptativa por camada. **Continua prioridade**, porque é barata e entra junto da fase 1 deste plano.
- [`plano-visual.md`](plano-visual.md): blocos A–D. **Agora é prioridade alta.** O passo 1 (prints) já existe e mostrou as 4 cenas acima do orçamento. O **passo 2** (instanciar postes, árvores, carros parados e barracas, e sombra só perto do jogador) precisa vir **antes das fases 6 e 7**, que acrescentam detalhe às sedes e dominações. Sem folga, o detalhe novo derruba o fps.
- [`plano-movimento-combate.md`](plano-movimento-combate.md): faltam `_Rec`, reação de golpe pela direção e tremor proporcional ao hitstop. Prioridade baixa: o combate já é o ponto mais forte.
- [`plano-personagens-hq.md`](plano-personagens-hq.md): faltam boca e olhos expressivos. Baixa.
- [`plano-viciante.md`](plano-viciante.md): falta a fase 5. Este plano a complementa: lá está o que se grava, aqui está o que se **vê durante a briga**.
- [`plano-mundo.md`](plano-mundo.md): escrito para o estacionamento antigo. O que serve para a cidade já está no `plano-visual.md`.

---

## Fase 0. Cidade única global (pedido do usuário)
O que o jogador vê: todo mundo que aperta Jogar cai na **mesma cidade**. Cada torcida tem sempre pelo menos 20 lutadores. Quando entra um humano, um bot sai. Quando passa de 20 humanos, a torcida simplesmente cresce. A cidade fica sempre cheia, e quanto mais gente, mais caos.

O que muda:
- `apps/game/src/index.ts:61-72` (`allocate`): sempre devolve a cidade global e só cria uma se ela não existir. Some o limite `humans(team) < MATCH.teamSize`.
- `apps/game/src/match.ts`:
  - `maxPerTeam` deixa de ser teto na cidade: vira o **mínimo** de lutadores por torcida;
  - o `join` só tira bot se a torcida estiver acima de 20;
  - quem sai repõe um bot só se a torcida cair abaixo de 20.
- Salas privadas continuam como estão, com teto.
- **Escala, que é o que limita o "sem limite":**
  - `separate` (`packages/shared/src/combat/sim.ts:1541`) e a busca de alvo dos golpes comparam todos com todos, ou seja, crescem com n². Passam a usar a grade espacial que o mapa já tem.
  - O snapshot é filtrado e codificado **por cliente**, então o custo cresce com jogadores × lutadores perto. Snapshots iguais para quem está na mesma célula da grade podem ser reaproveitados.
  - Um processo Node usa um núcleo. "Sem limite" na prática vira "até onde o tick cabe em 16 ms". **Medido hoje: quebra entre 140 e 240 lutadores** (p99 de 13 para 29 ms).
  - **Banda, o gargalo que aparece antes da CPU:**
    - o snapshot é o estado inteiro, sem delta: ~10 KB a 20 Hz, ou 1,6 Mbit/s por jogador com 80 lutadores;
    - os aliados vêm sempre, mesmo do outro lado do mapa. Com torcidas grandes, isso explode.
    - Correção: aliados longe entram no filtro de interesse (só no minimapa, a 2 Hz), e só vai o que mudou desde o último snapshot confirmado (delta pelo `ackSeq`, que já existe).
    - Meta: menos de 300 kbit/s por jogador.

Como saber que deu certo:
- `pnpm --filter @torcidas/game load 1 15 N` com 80, 200 e 400 lutadores. Linha de base acima, na tabela de medições.
- Meta: tick p99 < 8 ms com 200 lutadores e snapshot < 2 KB com 80.
- Teste: o 21º humano de uma torcida entra na mesma cidade, e a torcida volta a 20 com bots quando ele sai.

Impacto: alto (a cidade nunca fica vazia nem dividida) | Esforço: P na alocação, M na escala

## Fase 1. Progresso que se vê durante a briga
O que o jogador vê:
- A cada KO, assistência ou captura, um "+20 XP" sobe ao lado do "+$" e enche uma barrinha de nível no HUD.
- Ao completar um desafio do dia, um toast dourado: "DESAFIO: Derrube 6 rivais ✔ +150 XP", com som de recompensa.
- Ao subir de nível no meio da briga, um banner "NÍVEL 7 · liberou moicano". Hoje isso só aparece quando você sai.

O que muda:
- `packages/shared/src/xp.ts`: `liveXp(stats)` reusa `matchXp` sem o bônus de vitória e de MVP, que só fecham na saída.
- `packages/shared/src/daily.ts`: o cliente já recebe `progress` no início (`Game.tsx:127`). Com `applyResult` em parciais, o cliente prevê o que completou. Quem grava continua sendo o servidor, então a fronteira de confiança não muda.
- `apps/web/src/ui/Game.tsx` + `hud.css`: barra de XP, toast de desafio e banner de nível, reusando `onBanner` (`engine.ts:126`).
- `packages/shared/src/visual.ts:430`: ligar `PECAS_NOVAS_POR_NIVEL`, para que cada nível tenha algo novo a mostrar.
- Juntar aqui o hit marker e a caveira da fase 6 do `plano-dopamina.md`.

Como saber que deu certo:
- Teste puro: `liveXp` + `applyResult` em parciais batem com o resultado da saída.
- Numa sessão de 5 min, o jogador vê pelo menos 3 recompensas na tela.

Impacto: alto | Esforço: P

## Fase 2. Rodadas na cidade global (pico e fim sem relógio)
O que o jogador vê:
- A primeira torcida a chegar a **N pontos** (ex.: 300) **ganha a rodada da cidade**.
- A cidade inteira vê o banner "LIONS DO PICI TOMOU A CIDADE", com fogos e torcida no som. Vem um resumo de 6 s: MVP da rodada, seus números e o XP de rodada.
- O placar zera e a briga continua no mesmo lugar, sem fila e sem loading.
- Quando uma torcida está perto de fechar, aparece "LIONS A 30 PONTOS", a música acelera e o mapa pisca as dominações dela. Isso cria virada e tensão.

O que muda:
- `packages/shared/src/match.ts`: `roundTarget` no modo `endless`. Ao chegar ao alvo: evento `roundEnd`, placar e dominações voltam a neutro, e todo mundo renasce na sede.
- `apps/game/src/match.ts:294-300`: `won` passa a contar **rodadas ganhas na sessão**, sem depender de "estar na frente quando sai". O desafio "Vença 1 partida" (`daily.ts:36`) vira "Vença 1 rodada".
- O XP de vitória e o de MVP são pagos por rodada. O relatório da sessão soma as rodadas.
- `engine.ts` + `Game.tsx`: banner, tela curta de rodada e aviso de "match point". `music.ts` acelera no match point.
- Protocolo: sobe `PROTOCOL_VERSION`.

Como saber que deu certo:
- Teste em `packages/shared/test`: chegar ao alvo fecha a rodada, zera o placar e paga XP uma vez só.
- Métrica da fase 5: duração média de uma rodada entre 6 e 10 min com 4 torcidas de bots. Se a rodada ficar curta demais com muita gente, o alvo N cresce com o número de lutadores na cidade.

Impacto: alto | Esforço: M

## Fase 3. Dinheiro com sentido (precisa de decisão)
O que o jogador vê:
- Nasce com punhos, uma arma branca e uma bomba.
- O dinheiro da partida, que já se ganha com KO, captura e renda, compra na sede ou na roda de compra:
  - armas melhores;
  - **arma de fogo, cara e com pouca munição**, o que volta à regra das armas de fogo raras;
  - tanque e helicóptero, cujos limites por preço e por dominação já estão prontos em `vehicleAllowed`.
- O "+$" passa a dar vontade de alguma coisa, e a renda das dominações vira motivo para defendê-las.

O que muda:
- **Decisão:** `FREE_SHOP` fica `false` só para o dinheiro da partida, que nunca é salvo. Continua sem dinheiro real e sem pay-to-win. A alternativa, se a loja continuar grátis, é **tirar o "$" do HUD** e manter só o placar.
- `packages/shared/src/combat/shop.ts:9` e `packages/shared/src/match.ts:174`: `allWeapons: false` na fila, e kit inicial em `sim.ts:529-542` (há um `shortcut:` ali que já previa isso).
- Ligar os preços dos veículos (`match.ts:306`).
- Bots compram com a mesma regra, em `packages/shared/src/bots.ts`.

Como saber que deu certo:
- Teste: o kit inicial não tem arma de fogo, a compra desconta o dinheiro e o servidor recusa a compra sem saldo.
- Na partida, menos de 10% dos lutadores com arma de fogo ao mesmo tempo.

Impacto: alto | Esforço: M

## Fase 4. Primeira briga guiada
O que o jogador vê, na primeira sessão (flag no perfil):
1. Uma seta para o rival mais perto: "Bata (clique) · segure para pesado". Some depois de 3 golpes acertados.
2. Uma seta para a dominação neutra mais perto: "Fique dentro para tomar". Some depois da primeira captura.
3. Quando a barra enche: "FÚRIA PRONTA · B".
4. "Volte à sede para curar".

Cada passo vira um mini desafio com XP, aproveitando a fase 1. Depois da primeira sessão, as dicas de objetivo continuam: sempre que o time não estiver dominando nada, aparece "Seu time não domina nada: vá para Praça do Ferreira (120 m)".

O que muda:
- `engine.ts:1025` (`contextHints`): dica de objetivo e passos do tutorial. A função de "próximo passo" fica pura e testável, em `apps/web/src/game/feedback.ts`.
- `apps/api` perfil: campo `tutorialDone`.
- Hoje a pessoa já nasce com 12 armas. Com a fase 3, a roda começa com 2 e o ensino fica natural.

Como saber que deu certo:
- Métrica da fase 5: porcentagem de novatos que fazem a 1ª captura na 1ª sessão, e quantos saem antes de 2 min.

Impacto: alto | Esforço: M

## Fase 5. Torcida como clã e métrica de vício
O que o jogador vê:
- Na home, um **ranking semanal das torcidas**: a soma do XP dos membros na semana, com "Cearalove 1º · faltam 12 mil para passar os Lions".
- No fim da sessão: "você deu +340 para a Cearalove".
- Ranking pessoal da semana dentro da torcida (top 10).
- A rivalidade de verdade vira o motivo para voltar amanhã.

O que muda:
- `apps/api/src/db/schema.ts`: tabela `sessions` com user, torcida, dia, duração, KOs, capturas, XP e rodadas. Uma migração.
- `apps/game/src/index.ts:34` já manda o relatório; ele passa a levar também `ticks`, que o `SessionReport` já tem.
- `apps/api/src/routes`: `GET /torcidas/semana`, uma soma agrupada.
- A mesma tabela responde, por SQL, às perguntas de produto: sessões por dia, duração mediana, quem voltou no D1 e D7, quantos saem antes de 2 min. Sem ferramenta nova.
- `apps/web/src/ui/Home.tsx`: painel do ranking.

Como saber que deu certo:
- Teste de rota com o resultado idempotente pelo `sessionId` (já é assim no `daily`).
- A consulta de D1 roda.

Impacto: médio-alto | Esforço: M

---

## Fase 6. Sedes de verdade: maiores, 3 andares, cheias de detalhe (pedido do usuário)
Problema (feedback de 2026-12-10): as sedes parecem mal feitas. Faltam detalhe e definição, e poderiam ser maiores. Hoje é um duplex de 2 andares (`packages/shared/src/sede.ts:14-26`: piso de cima a 4,48 m, paredes até 9 m, telhado vazado só com treliças). O desenho está em `apps/web/src/game/scene.ts:1488-1640` (`duplexDecor`), com o escudo debaixo do vão, o bandeirão, o portão de enrolar, o letreiro e os móveis em caixas lisas.

O que o jogador vê: de longe, um **prédio de 3 andares com terraço**, que é o marco mais forte do bairro. Dá para reconhecer a torcida a 100 m pela cor, pelo letreiro aceso e pelo bandeirão. Por dentro, cada andar tem uma função e cara de sede de torcida.

**Estrutura [jogo: colisão, escadas e navegação dos bots]:**
- `packages/shared/src/sede.ts`:
  - `DUPLEX` vira `SEDE` com 3 pisos (0; 4,48; 8,96) e **terraço** a ~13,4 m, com guarda-corpo e mastro;
  - escadas em U entre os andares, usando o mesmo degrau de 0,28 abaixo do `STEP_UP`;
  - sacada no 2º e no 3º andar, virada para a rua.
- Maior:
  - a planta (`duplexLayout`) cresce cerca de 1,5× em cada lado;
  - em `packages/shared/src/city.ts:176-181`, a sede passa a ocupar o canto inteiro do tabuleiro: o lote e a rua de dentro viram pátio e estacionamento murado;
  - o portão de membros (`onlyTeam`) continua.
- Função de cada andar, para dar motivo de subir:
  - **térreo:** galpão, loja, garagem e nascimento;
  - **2º andar:** sala da bateria (instrumentos), bar e troféus, e a cura continua valendo;
  - **3º andar:** diretoria e depósito de faixas;
  - **terraço:** vista da cidade inteira e ponto de defesa contra invasão, mas sem dano extra para não virar ninho de sniper.
- Bots:
  - o grafo de navegação ganha nós por andar;
  - os bots de defesa sobem ao terraço quando a sede é invadida.
- Protocolo: sobe `PROTOCOL_VERSION`, porque o mapa muda e o servidor precisa ir junto.

**Definição [visual, só cliente, dentro do orçamento do `plano-visual.md`]:**
- **Silhueta e volume:**
  - beiral e laje saltada em cada andar, platibanda com recorte, pilares aparentes nos cantos e marquise sobre o portão;
  - caixa d'água, antenas, ar-condicionado na fachada e para-raios.
  - A silhueta recortada contra o céu é o que mais dá "definição".
- **Contraste de borda:**
  - frisos e rodapés escuros em toda quina;
  - sombra de ambiente falsa por vértice: mais escuro embaixo e nos cantos;
  - contorno toon nas peças grandes.
  - Nada de pós-processamento.
- **Identidade da torcida:**
  - mural pintado na parede lateral, com escudo grande e nome;
  - letreiro de neon falso em sprite somado, piscando no ritmo da batucada;
  - bandeiras penduradas nas sacadas e faixas "AQUI É ___" no muro;
  - pichações da torcida rival no muro de fora.
- **Interior:** bateria (surdos e caixas), bar com geladeira, sinuca, sofá velho, estante de troféus, quadro de avisos e mesa da diretoria. Cada peça tem uma malha só, com cor por vértice e instanciada.
- **Luz:** janelas acesas por andar (o `emissiveMap` que os prédios já usam) e luz da cor da torcida saindo do portão aberto.

**Como saber que deu certo:**
- `?shot=sede` antes e depois, de longe (100 m) e de perto, com draw calls e fps no print. A sede inteira cabe em até **+40 draw calls** e não derruba os 60 fps.
- Teste de colisão: sobe do térreo ao terraço andando, rival não passa do portão de membros e o bot chega ao terraço pelo grafo.
- Você olha os prints e aprova antes de seguir. A memória do projeto registra que você não gosta de arte chapada estilo clip-art.

**Decisões em aberto:**
1. **Tamanho:** só 1,5× a planta, ou o canto inteiro do tabuleiro com a rua dentro (recomendado: fica com cara de complexo da torcida)?
2. ~~Terraço jogável ou enfeite?~~ **Decidido em 2026-12-10: jogável.** Dá para subir e jogar bomba de cima. O guarda-corpo protege quem está lá, e a escada é o gargalo que o rival precisa forçar.

Impacto: alto (é a casa da torcida e o lugar onde todo mundo nasce) | Esforço: M no visual, M na estrutura

## Fase 7. Dominações retrabalhadas: cada uma é um lugar, um prêmio e uma arena (pedido do usuário)
Problema (feedback de 2026-12-10): as dominações estão **muito simples**.
- **Visual:** cada uma é uma caixa grande (`kind: 'marco'` ou `predio`), mais uma cobertura e uns carros. Ficam em `packages/shared/src/city.ts:190-311`. Em cima, o chão em shader, o mastro e a placa de `apps/web/src/game/points.ts`.
- **Jogo:** as 8 são iguais. Basta ficar 8 s dentro (`CONTROL`, `packages/shared/src/match.ts:24-35`), e todas dão o mesmo +1 e a mesma renda. Não há motivo para escolher uma em vez da outra, nem um jeito de lutar que seja próprio do lugar.

### 7a. Cada dominação dá um prêmio diferente [jogo]
É o que transforma "ficar parado no retângulo" em decisão de estratégia. Enquanto a sua torcida for dona:

| Dominação | Prêmio para o time dono | Por quê |
|---|---|---|
| Ferro-Velho | Arma que entra ali sai **consertada**, e as barras de ferro voltam à durabilidade cheia | sucata |
| Shopping Enguatemir | **Farmácia:** recarrega curativos e bandagens de quem passa lá | compras |
| Centro de Eventos | **Depósito de fogos:** recarrega bombas e gás | show |
| Balada Raute | Som alto: **fúria enche 2×** a até 30 m | adrenalina |
| Lagoa da Parangaba | Fôlego e estamina regeneram 2× | descanso na orla |
| Terminal da Parangaba e Estação João Felipe | **Bonde:** nascer ali e ir de ônibus ou trem entre as duas (é o teletransporte com cara de cidade) | transporte |
| Estacionamento do Castelão | **Vale 2 no placar**, e a cada 3 min aparece **uma caixa com arma de fogo** no meio | o prêmio grande, disputado por todos. Mantém a arma de fogo rara |

- Regra comum: o prêmio vale só para o dono e só **fora de disputa**. Rival dentro desliga.
- Onde muda:
  - `ControlPointDef` ganha `premio`;
  - a sim aplica o efeito no `step`, ainda em `packages/shared`;
  - o HUD mostra o ícone do prêmio no marcador e no minimapa.

### 7b. Nascer numa dominação (o teletransporte que faz sentido) [jogo]
- Ao renascer, escolha no mapa entre a sede e qualquer dominação do seu time que não esteja em disputa.
- Perder uma dominação também é perder uma porta de volta para a briga, o que dá mais tensão.
- `packages/shared/src/combat/sim.ts` (`respawn`/`spawnPoint`) recebe o ponto escolhido no input. O servidor valida a escolha.

### 7c. Captura com drama [jogo + visual]
- **Mais demorada (decisão de 2026-12-10):**
  - `CONTROL.captureTicks` passa de 480 (8 s) para **3600 (60 s) sozinho**. Com mais gente acelera até 2×, ou seja, 30 s com o bonde todo. Isso é `maxSpeedup`, que já existe.
  - Para 60 s não ficar chato:
    - **os estágios travam:** ao chegar a 33% ou 66%, a barra não volta abaixo disso se o time sair. Só o rival dentro faz a barra recuar;
    - **o progresso não some na hora:** sem ninguém dentro, a barra desce devagar até o último estágio travado;
    - o HUD mostra para a cidade "Lions tomando o Castelão: 66%", e isso chama a defesa.
  - Com o prêmio de cada lugar (7a) e o nascimento ali (7b), tomar uma dominação vira um **ataque organizado**, e quem defende tem tempo de chegar. É de onde vem a briga boa.
  - A neutralização (tirar do rival) leva metade do tempo da captura. Só se vence no lugar, com gente.
  - Ajustar no jogo: se 60 s parecer parado, testar 45 s. O número fica em `CONTROL`, num lugar só.
- **Três estágios:** a barra para em 33% e 66% com um "estalo" de som, e a bandeira sobe aos trancos. O rival que chega no meio **reverte** a barra, em vez de só travar.
- Os últimos 2 s têm um tom subindo, e a captura solta fogos com a cor do time. Isso conversa com a fase 6 do `plano-dopamina.md`.
- **Aviso para a cidade inteira:** "LIONS TOMARAM O CASTELÃO". Com a cidade global, todo mundo vê.

### 7d. Cada lugar é uma arena [jogo: colisão]
Cada dominação ganha **cobertura, altura e 2–3 entradas**, desenhadas para a briga, não só para enfeitar:
- **Ferro-Velho:** corredores de sucata e uma pilha alta que dá para subir.
- **Terminal:** plataformas, ônibus parados para pular por cima e catracas como gargalo.
- **Castelão:** rampa e bilheterias.
- **Raute:** fila com grade e palco elevado.
- O parkour que já existe (`plano-movimento-combate.md`) passa a ter onde brilhar.

### 7e. A torcida pinta o lugar [visual, só cliente]
O que mais dá dopamina e mais faz o lugar parecer vivo: **o dono marca o território.**
- Faixas e bandeiras da torcida dona aparecem penduradas.
- Fumaça colorida no mastro e o chão tingido na cor da torcida.
- Sinalizadores nos cantos, por sprite somado. Sem luz real.
- Cântico da torcida dona tocando de longe.

Tudo isso é instanciado e troca de cor quando o dono muda. Cada marco deixa de ser uma caixa e vira um conjunto de peças com silhueta própria:
- estação com relógio e arcos;
- shopping com letreiro e escada rolante;
- balada com neon e fila;
- castelão com o anel do estádio ao fundo.

O padrão de detalhe é o mesmo da fase 6: beirais, frisos, sombra falsa por vértice.

### Como saber que deu certo
- Testes no shared:
  - cada prêmio liga e desliga com dono e disputa;
  - o renascimento numa dominação em disputa é recusado;
  - o rival reverte a barra da captura;
  - a caixa de arma do Castelão aparece só para quem está lá.
- Prints com `?shot` de cada dominação, neutra e dominada, com draw calls.
- Meta: cada dominação com até **+25 draw calls**.
- No jogo: os times passam a escolher qual dominação atacar. A métrica da fase 5 mostra capturas **diferentes** entre as dominações, e não sempre a mais perto.

**Ordem dentro da fase:** 7a e 7b primeiro (mais diversão com pouco código), depois 7c, 7e e 7d (7d mexe na colisão e na navegação dos bots).

Impacto: alto | Esforço: M em 7a–7c, M em 7e, G em 7d

---

## Ordem recomendada

| # | O quê | Por quê |
|---|---|---|
| 1 | Fase 1 (progresso visível) + fase 6 do `plano-dopamina.md` | Mais dopamina com menos código, só no cliente |
| 2 | Fase 0 (cidade única: alocação, delta do snapshot e grade) | Decisão do usuário. A banda medida quebra antes da CPU |
| 3 | Passo 2 do `plano-visual.md` (cortar draw calls) | Abre espaço para o detalhe das fases 6 e 7 |
| 4 | Fase 7a–7c (prêmio por dominação, nascer nela, captura de 60 s) | Transforma as dominações em decisão de estratégia |
| 5 | Fase 2 (rodadas) | Pico e fim. Calibrar N com a captura nova |
| 6 | Fases 6 e 7d–7e (sede de 3 andares, arenas, torcida pinta o lugar) | Visual pesado: só com a folga do item 3 |
| 7 | Fases 3, 4 e 5 | Economia (depende de decisão), tutorial e ranking das torcidas |

## Decisões em aberto
1. **Economia (fase 3):** cobrar o dinheiro da partida por arma de fogo e veículo pesado (recomendado), ou tirar o "$" da tela e manter a loja grátis?
2. **Tamanho da sede (fase 6):** o canto inteiro do tabuleiro com a rua dentro (recomendado), ou só 1,5× maior?
3. **Bonde (fase 7b):** além de nascer na dominação, o ônibus/trem entre Terminal e Estação entra (recomendado), ou fica só o renascimento?
4. **"Aumentar a dominação":** era o **tempo** (já está em 60 s no plano) ou também o **tamanho da área** (hoje ~48 × 36 m)?

---

## Fora do plano (de propósito)
- **Estádio e polícia** (memória do projeto): é ótimo conteúdo, mas só depois de o loop básico ter pico e fim (fase 2).
- **Predição do carro para quem dirige**: incomoda pouco com ~50 ms no Fly e é cara (física do carro no cliente). Volta se as métricas mostrarem pouco uso de carro.
- **Quebrar `scene.ts`, `engine.ts` e `character.ts`**: faz só quando uma fase precisar mexer fundo nesses arquivos. Refatorar sem motivo não diverte ninguém.
- **Redis e vários servidores**: fora, por decisão. É uma cidade global só. Se um dia o tick estourar, o caminho é otimizar o processo (fase 0) antes de dividir o mundo.
- **Passe de temporada e loja de cosméticos pagos**: contra a regra de recompensa grátis. Fica para outra conversa.

## Não verificado
- **Jogar de verdade**: o web e o game não estavam rodando, e subir o banco exige Docker. A nota do combate (4) vem do código e dos planos, não da mão no controle.
- **fps em placa integrada:** os prints rodaram numa RX 9070 XT. O número em placa fraca é estimado pelo orçamento de draw calls, não foi medido.
- **Banda real com vários jogadores:** o `load` mede o snapshot de um observador só. Com muitos clientes, o custo de montar o snapshot de cada um não aparece no tick medido.
- **Se a cidade com 80 lutadores parece cheia ou vazia**, e quanto tempo se anda até achar briga. Só jogando.
- **Os prints de `orla.png` não foram abertos.** Os achados de visual vêm de `sede.png`, `centro.png` e `heli.png`.
