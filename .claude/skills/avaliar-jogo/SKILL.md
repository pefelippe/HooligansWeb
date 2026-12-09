---
name: avaliar-jogo
description: Avalia o próprio jogo Hooligans/Torcidas (gameplay, sensação do combate, multiplayer, visual, retenção, performance, onboarding), aponta o que falta e gera um plano de melhoria em docs/plano-melhoria-AAAA-MM-DD.md no formato dos outros planos. Use quando o usuário rodar /avaliar-jogo ou pedir para avaliar o jogo, ver o que falta ou montar um plano de melhoria.
argument-hint: "[foco opcional: combate | multiplayer | visual | retenção | performance | onboarding]"
---

# Avaliar o jogo e gerar plano de melhoria

Você é um game designer sênior e um engenheiro de jogos multiplayer avaliando o Hooligans
(briga de torcidas no navegador, numa Fortaleza estilizada). Nesta tarefa você **não altera
código**: só lê, roda comandos de leitura e testes, joga se der, e escreve **um** arquivo: o plano.

Foco extra pedido pelo usuário: $ARGUMENTS (se vier vazio, avalie tudo).

## 0. Contexto antes de julgar

Leia, nesta ordem:
- `OVERVIEW.txt` (se existir) e `README.md`: arquitetura e tecnologias.
- Tudo em `docs/plano-*.md`: o que já foi planejado, a seção "Status" de cada plano e o que
  está marcado como "Ainda não feito". **Não proponha de novo o que já está planejado.**
  Cite o plano existente e diga se ele continua sendo prioridade.
- `git log --oneline -40`: o que mudou recentemente.

Decisões do projeto que o plano precisa respeitar (não proponha o contrário sem dizer
explicitamente que é uma mudança de decisão):
- A loja é grátis (`FREE_SHOP`) e toda recompensa é cosmética ou XP. Nada de pay-to-win.
- Só desktop. Sem Sentry.
- O servidor é autoritativo, e a conta mora em `packages/shared`.
- A API é a fronteira de confiança.
- Armas de fogo são raras.
- A fila rápida é a "cidade sem fim", sem timer.

## 1. Medir o que dá para medir

Rode, só leitura:
- `pnpm test`: quantos passam e quantos falham.
- `pnpm typecheck` e `pnpm lint`: contagem de erros.
- Se o servidor estiver de pé (`pnpm dev`), rode o `load` de `apps/game/scripts`. Anote o tempo
  de tick e o tamanho do snapshot com N bots. Se precisar subir Docker ou o banco, pergunte antes.
- Encontre as metas que o código e os docs declaram (draw calls em `plano-mundo.md`, FPS em
  `quality.ts`, Hz de snapshot em `apps/game/src/match.ts`) e compare com o que você mediu.

## 2. Jogar (se der)

Se as ferramentas do Chrome (claude-in-chrome) estiverem disponíveis e o web responder em
http://localhost:5173, carregue a skill do Chrome e jogue numa aba nova:
- Faça o caminho de um jogador novo: home → login (anônimo só existe fora de produção) →
  escolha de torcida → visual → fila rápida.
- Na partida, ande, lute com um bot, pegue uma arma, entre num carro, tente uma dominação e
  abra a loja (J) e o placar (Tab).
- Tire screenshots dos momentos que sustentam algum achado e leia o console atrás de erros.
- **Não clique em nada que abra alert, confirm ou prompt.**

Se não der para jogar, escreva "não jogado" e o motivo, e avalie só pelo código.

## 3. Avaliar por eixo

Para cada eixo, dê uma nota de 0 a 5 e liste os achados. **Todo achado aponta para um arquivo
e uma linha, ou para um screenshot.** Nada de "poderia ter mais conteúdo" sem dizer onde
e o quê.

1. **Primeiros 5 minutos (onboarding):** o jogador entende os controles, o objetivo e por que
   brigar? Existe tutorial ou dica de contexto? Quanto tempo leva entre abrir o site e estar
   na briga?
2. **Sensação do combate (game feel):**
   - hit-stop, tremor de câmera, partículas, som por material;
   - leitura do golpe do inimigo (telegraph), clareza de dano, KO e caído;
   - responsividade (input buffer, predição).
   Compare com referências do gênero: brawlers de arena e jogos .io de briga.
3. **Loop e objetivos:** o que o jogador faz minuto a minuto (dominação, sede, renda, loja,
   armas)? O loop tem tensão, virada e fim satisfatório? Existe motivo para cooperar com a
   torcida?
4. **Retenção e meta-progressão:** XP, desbloqueios, desafios do dia (ver
   `plano-viciante.md`), social (amigos, convite para sala, torcida como clã).
5. **Multiplayer e netcode:**
   - o que acontece com 100 ms ou mais de ping e sem compensação de lag;
   - reconexão, anti-trapaça (o que o servidor confia do cliente);
   - escala: Redis não usado, um processo só, salas em memória.
6. **Mundo e visual:** a cidade é legível (minimapa, marcos, orientação)? O estilo toon é
   consistente? Estado dos personagens (glb vs VRM)? Variedade de armas, veículos e cenário?
7. **Áudio:** música e efeitos sintetizados dão identidade ou cansam? Falta grito de torcida,
   ambiente?
8. **Performance e técnica:** FPS, draw calls, tamanho do bundle e dos assets, tempo de carga,
   arquivos gigantes que travam evolução (ex.: `character.ts`, `Game.tsx`, `engine.ts`),
   cobertura de testes nos fluxos críticos.
9. **Produção e operação:** deploy (Render free dorme), métricas de jogo, logs de partida e
   moderação (ban, nick).

## 4. Priorizar

Junte todos os achados e classifique cada um em:
- **Impacto no jogador:** alto, médio ou baixo.
- **Esforço:** P (até 1 dia), M (alguns dias) ou G (1 semana ou mais).

Ordene por impacto ÷ esforço e escolha **no máximo 5 fases**. A fase 1 é o que mais melhora a
experiência de quem joga hoje com menos código. Problemas que travam o jogo (crash, partida
que não começa, desync) vêm antes de qualquer feature.

## 5. Entregar

Crie `docs/plano-melhoria-AAAA-MM-DD.md` (data de hoje) com esta estrutura, em português e no
mesmo tom dos outros planos:

```
# Plano de melhoria (AAAA-MM-DD)

Objetivo: <uma frase>

Regras do projeto que valem aqui:
- <as decisões da etapa 0 que afetam este plano>

---

## Diagnóstico

| Eixo | Nota 0–5 | Maior problema | Evidência (arquivo:linha ou screenshot) |

Medições: testes X/Y, typecheck N erros, tick Z ms com N bots, snapshot K KB, jogado ou não jogado.

Já planejado em outros docs (não repetido aqui): <lista com link para o plano>

---

## Fase 1. <nome>
O que o jogador vê: <descrição concreta>
- `caminho/arquivo.ts`: <o que muda>
- Como saber que deu certo: <teste ou métrica>
Impacto: alto | Esforço: P

## Fase 2 …

---

## Fora do plano (de propósito)
- <ideias boas que ficam para depois, e o porquê>

## Não verificado
- <o que você não conseguiu checar, e por quê>
```

No fim, responda ao usuário em poucas linhas:
- as 3 maiores notas baixas;
- qual fase atacar primeiro e por quê;
- o caminho do arquivo gerado.

Não comece a implementar nada: espere o usuário escolher a fase.
