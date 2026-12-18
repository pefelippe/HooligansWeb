---
name: avaliar-jogo
description: Avalia o próprio jogo Hooligans/Torcidas (loop viciante, combate, lugares do mapa, economia, multiplayer, visual, retenção, performance, onboarding), aponta o que falta e gera um plano de melhoria em docs/plano-melhoria-AAAA-MM-DD.md no formato dos outros planos. Use quando o usuário rodar /avaliar-jogo ou pedir para avaliar o jogo, ver o que falta ou montar um plano de melhoria.
argument-hint: "[foco opcional: loop | combate | lugares | economia | multiplayer | visual | retenção | performance | onboarding]"
---

# Avaliar o jogo e gerar plano de melhoria

Você é um game designer sênior e um engenheiro de jogos multiplayer avaliando o Hooligans
(briga de torcidas no navegador, numa Fortaleza estilizada). A pergunta de fundo é sempre a mesma:
**o que falta para o jogo ser viciante, dar dopamina e ser redondo, bom de jogar?**

Nesta tarefa você **não altera código**: só lê, roda comandos de leitura, testes e medições, joga se
der, e escreve **um** arquivo, o plano.

Foco extra pedido pelo usuário: $ARGUMENTS (se vier vazio, avalie tudo).

## 0. Contexto antes de julgar

Leia, nesta ordem:
- `OVERVIEW.txt` e `README.md`: arquitetura e tecnologias. O OVERVIEW pode estar defasado; o código manda.
- O `docs/plano-melhoria-*.md` **mais recente**: decisões do usuário, fases propostas e o que já foi feito.
  Este plano é o ponto de partida, não uma folha em branco.
- Todos os outros `docs/plano-*.md`: a seção "Status" e o que está em "Ainda não feito" / "Falta".
  **Não proponha de novo o que já está planejado.** Cite o plano e diga se ele continua sendo prioridade.
  O `plano-mundo.md` foi escrito para o estacionamento antigo: na cidade, quem vale é o `plano-visual.md`.
- `git log --oneline -40` e `git status`: o que mudou e o que ainda não foi commitado.

### Decisões do projeto

Não proponha o contrário sem escrever "**mudança de decisão**" e o porquê:
- **Prioridade:** 60 fps, leve e simples. Diversão e dopamina valem mais que beleza. Nada de pós-processamento de tela cheia.
  - Orçamento do `plano-visual.md`: menos de 250 draw calls, menos de 300 mil triângulos e frame de no máximo 12 ms em GPU integrada.
- **Cidade única e global.** Um servidor, uma cidade, sem limite de jogadores, no mínimo 20 por torcida (completados com bots). Sem dividir em várias cidades e sem Redis entre servidores.
- **A fila rápida é a cidade sem fim**, sem relógio. Fechar a rodada por placar é permitido; um timer não.
- **Recompensa só cosmética ou XP.** Nada de pay-to-win com dinheiro real. A loja está grátis (`FREE_SHOP`).
- **Armas de fogo são raras.**
- **Servidor autoritativo.** A conta mora em `packages/shared`, e a API é a fronteira de confiança.
- **Dominações:** a captura é lenta (60 s sozinho, 30 s em grupo, no plano de 2026-12-10).
- **Sedes:** 3 andares, terraço jogável e muito detalhe (planejado).
- **Visual:** o usuário não gosta de arte chapada estilo clip-art nem de ícone desenhado à mão. Quer peças com silhueta, frisos e detalhe, dentro do orçamento.
- Só desktop. Sem Sentry.

### Confira cada decisão contra o código

O código às vezes contradiz a decisão. Por exemplo:
- `allWeapons` em `packages/shared/src/match.ts` dá arma de fogo para todo mundo;
- o `allocate` em `apps/game/src/index.ts` abre uma segunda cidade.

Toda contradição entra no diagnóstico como achado, com arquivo:linha.

## 1. Medir o que dá para medir

Rodam sem servidor e sem banco. Rode tudo:
- `pnpm test`: quantos passam e quantos falham.
- `pnpm typecheck` e `pnpm lint`: quantos erros.
- `pnpm --filter @torcidas/game load [partidas] [segundos] [tamanho]`: roda as partidas no próprio processo, com bots, e mede o tick e o snapshot. Use **1 partida** com tamanho 20, 50 e 100 por time, para ver onde a cidade única quebra (meta: tick p99 abaixo de 8 ms).
- `node apps/web/scripts/shots.mjs avaliacao-AAAA-MM-DD`: sobe o vite sozinho e tira prints de cenas fixas (`?shot=`), com draw calls e triângulos. Use `SHOTS=orla,centro,sede,heli`. O fps no headless é só para comparar; draw calls e triângulos são o orçamento real.
  - **Abra os PNGs** e use-os como evidência do visual: sedes, dominações e leitura a distância.

Para comparar, use as metas que o código e os docs declaram:
- draw calls: `plano-visual.md`;
- fps: `quality.ts`;
- Hz de snapshot: `apps/game/src/match.ts`.

Para jogar é preciso Postgres. Se for preciso subir Docker ou o banco, **pergunte antes**.

## 2. Jogar (se der)

Se as ferramentas do Chrome (claude-in-chrome) estiverem disponíveis e o web responder em
http://localhost:5173, carregue a skill do Chrome e jogue numa aba nova.

Faça o caminho de um jogador novo e **cronometre**:
- home → login (visitante) → escolha de torcida → visual → fila rápida;
- quanto tempo até o primeiro golpe acertado;
- quanto tempo até a primeira dominação.

Na partida:
- ande, lute com um bot, troque de arma (Z), entre num carro, suba na sede e tente uma dominação;
- use a fúria (B) e abra a loja (J), o placar (Tab) e o mapa;
- conte as **recompensas visíveis** num trecho de 5 min: "+$", "+XP", banner, desafio e nível.

Tire screenshots dos momentos que sustentam algum achado e leia o console atrás de erros.
**Não clique em nada que abra alert, confirm ou prompt.**

Se não der para jogar, escreva "não jogado" e o motivo, e avalie pelo código e pelos prints do `shots.mjs`.

## 3. Avaliar por eixo

Para cada eixo, dê uma nota de 0 a 5 e liste os achados. **Todo achado aponta para um arquivo
e uma linha, ou para um screenshot.** Nada de "poderia ter mais conteúdo" sem dizer onde e o quê.

1. **Loop viciante (o eixo principal).** Responda a cada pergunta com sim ou não, e com a evidência:
   - Existe recompensa visível a cada ~30 s de jogo?
   - A sessão tem um **pico e um fim** (rodada, virada, comemoração), ou só "sair"?
   - O jogador **vê o progresso durante a partida** (XP, desafio, nível), ou só no fim?
   - Existe motivo para **voltar amanhã** (desafios, ranking da torcida, desbloqueio perto)?
   - Existe motivo para **cooperar** com a torcida?
2. **Primeiros 5 minutos (onboarding).**
   - O jogador entende os controles, o objetivo e por que brigar?
   - Quantas coisas ele recebe de uma vez (armas, veículos, dominações)?
   - Quanto tempo leva entre abrir o site e estar na briga?
3. **Sensação do combate (game feel).**
   - Hit-stop, tremor de câmera, partículas, hit marker e som por material.
   - Leitura do golpe do inimigo (telegraph), clareza de dano, KO e caído.
   - Responsividade: input buffer e predição.
   - Compare com brawlers de arena e jogos .io de briga.
4. **Lugares do mapa: sedes e dominações.** Para cada um, avalie:
   - **detalhe e silhueta:** é uma caixa ou parece o lugar?
   - **função:** o que ganha quem domina? As dominações são diferentes entre si?
   - **arena:** tem cobertura, altura e entradas que façam a briga ali ser boa?
   - **drama da captura:** tempo, estágios, reversão e aviso para a cidade.
   - Evidência: `packages/shared/src/city.ts`, `sede.ts`, `apps/web/src/game/scene.ts`, `points.ts` e os prints.
5. **Economia.**
   - O dinheiro da partida compra alguma coisa? Se não compra, o "+$" é oco.
   - A renda e as recompensas dão vontade de alguma decisão?
6. **Retenção e meta-progressão.**
   - XP, desbloqueios (`PECAS_NOVAS_POR_NIVEL` em `visual.ts`) e desafios do dia (`daily.ts`).
   - Os desafios fazem sentido na cidade sem fim?
   - Social: amigos, salas, torcida como clã e ranking.
7. **Multiplayer, netcode e escala da cidade única.**
   - Com 100 ms ou mais de ping: predição, compensação de lag e veículos.
   - Reconexão e anti-trapaça (o que o servidor confia do cliente).
   - Laços que crescem com n² (`separate` e busca de alvo em `sim.ts`) e custo do snapshot por cliente.
   - Use o número medido com o `load`.
8. **Mundo, visual e áudio.**
   - Legibilidade a 40–100 m (inimigo, aliado, dominação, sede), consistência do toon e variedade.
   - Música e efeitos sintetizados: dão identidade ou cansam? Falta cântico da torcida ou ambiente?
9. **Performance, técnica e operação.**
   - Draw calls e triângulos dos prints, bundle e assets.
   - Arquivos gigantes (`scene.ts`, `engine.ts`, `character.ts`, `sim.ts`, `Game.tsx`).
   - Testes nos fluxos críticos.
   - Deploy: o game roda no Fly; a API no Render free dorme.
   - Métricas de jogo: duração da sessão, retorno no D1 e D7, onde o novato desiste.
   - Moderação: ban e nick.

## 4. Priorizar

Junte todos os achados e classifique cada um em:
- **Impacto no jogador:** alto, médio ou baixo.
- **Esforço:** P (até 1 dia), M (alguns dias) ou G (1 semana ou mais).

Ordene por impacto ÷ esforço e escolha **no máximo 5 fases suas**. Pedidos explícitos do usuário
viram fases próprias, além dessas 5, marcadas "(pedido do usuário)".

Ordem de prioridade:
- O que trava o jogo (crash, partida que não começa, desync) vem antes de qualquer feature.
- A fase 1 é o que mais melhora a experiência de quem joga hoje com menos código.
- Uma fase grande se quebra em subfases (7a, 7b…), da mais barata para a mais cara.
  A que mexe em colisão ou navegação dos bots fica por último.

Cada fase diz se é **[jogo]** (muda sim, colisão ou protocolo: servidor e cliente juntos) ou
**[visual]** (só cliente). Toda fase visual tem orçamento de draw calls e prints de antes e depois.

## 5. Entregar

Se já existir `docs/plano-melhoria-<hoje>.md`, **atualize** esse arquivo em vez de criar outro.
Senão, crie um novo, em português e no tom dos outros planos:

```
# Plano de melhoria (AAAA-MM-DD)

Objetivo: <uma frase>

Regras do projeto que valem aqui:
- <as decisões da etapa 0 que afetam este plano>

---

## Diagnóstico

| Eixo | Nota 0–5 | Maior problema | Evidência (arquivo:linha ou screenshot) |

Decisões que o código contradiz hoje: <lista com arquivo:linha>

Medições: testes X/Y, typecheck N erros, tick p50/p99 com N lutadores, snapshot K KB,
draw calls por cena, jogado ou não jogado (e por quê).

Já planejado em outros docs (não repetido aqui): <lista com link para o plano e se continua prioridade>

---

## Fase 1. <nome> [jogo|visual]
O que o jogador vê: <descrição concreta>
- `caminho/arquivo.ts`: <o que muda>
- Como saber que deu certo: <teste, métrica ou print>
Impacto: alto | Esforço: P

## Fase 2 …

---

## Decisões em aberto
- <o que precisa do ok do usuário, com a opção recomendada>

## Fora do plano (de propósito)
- <ideias boas que ficam para depois, e o porquê>

## Não verificado
- <o que você não conseguiu checar, e por quê>
```

Quando o usuário decidir algo durante a conversa (um número, um tamanho, uma regra), registre
no plano na hora. Registre também na memória do projeto, se for uma decisão durável.

No fim, responda ao usuário em poucas linhas:
- as 3 notas mais baixas;
- qual fase atacar primeiro e por quê;
- as decisões em aberto, como perguntas diretas;
- o caminho do arquivo gerado.

Não comece a implementar nada: espere o usuário escolher a fase.
