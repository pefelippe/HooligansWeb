# Plano: deixar o jogo viciante

Objetivo: dar a cada partida uma razão para jogar a próxima. Hoje a partida termina com um número de XP e volta para a home. Queremos que o jogador sempre tenha uma meta curta à vista (o desafio do dia, o próximo item), sinta o progresso na hora (barra enchendo, "subiu de nível", "desbloqueou") e volte no dia seguinte (desafios novos, bônus da primeira vitória).

Regras do projeto que valem aqui:
- A loja continua grátis (`FREE_SHOP`). **Toda recompensa é cosmética** ou XP; nada que dê vantagem na briga.
- A conta mora no código compartilhado (`packages/shared`): o servidor grava e o cliente mostra o mesmo número.
- A API é a fronteira de confiança: valida desbloqueio ao salvar o visual e é a única que grava progresso.

---

## Status (2026-12-08)

Implementado: fases 1 a 4.
- 1: tabela de desbloqueio, cadeado "NV n" e selo NOVO no editor, API recusa opção bloqueada (menos a já salva), "Próximos desbloqueios" no Perfil.
- 2 e 3: tabela `daily` (migração 0003), desafios e 1ª vitória contados no `match-result` só na partida rápida, uma vez por partida; painel na home.
- 4: ganhos linha a linha, barra de XP enchendo, "subiu de nível" com o que liberou, botão Jogar de novo.

Feito diferente do plano: sem desafio de "dominar praças" (o resultado da partida só conta capturas de bandeirão, não praças por jogador).

Ainda não feito: fase 5; teste ponta a ponta de uma partida inteira no navegador (a parte do servidor foi testada mandando um resultado direto para a API).

---

## 1. Desbloqueios de visual por nível

O que o jogador vê: no editor de visual, opções com cadeado "NÍVEL 8" e selo "NOVO" nas que acabou de liberar. No Perfil, a lista "Próximos desbloqueios". Na home, "Próximo: capa no nível 8".

- `packages/shared/src/visual.ts`: `VISUAL_UNLOCKS` (chave → opção → nível) e funções puras:
  - `unlockLevel(key, id)`: nível que libera a opção (1 se livre);
  - `lockedKeys(visual, level)`: o que está acima do nível;
  - `clampVisual(visual, level)`: troca o que está bloqueado pelo padrão;
  - `nextUnlocks(level, n)`: os próximos n desbloqueios, em ordem.
- O sorteio inicial (`randomVisual`) e o botão Sortear passam pelo `clampVisual`, senão um jogador nível 1 não consegue salvar o primeiro visual.
- API (`PUT /profile/visual`): recusa opção acima do nível (`visual_bloqueado`), **a não ser que seja a mesma que já está salva** (quem escolheu antes da regra não perde).
- Bots continuam sorteando tudo: servem de vitrine do que dá para liberar.
- "NOVO": opção liberada no nível atual ou no anterior.

## 2. Desafios do dia

O que o jogador vê: na home, painel "Desafios do dia" com 3 metas ("Derrube 5 rivais", "Domine 2 praças", "Vença 1 partida"), barra de progresso, XP de cada uma e "renova em 14h".

- Dia de jogo: meia-noite em Fortaleza (UTC−3 fixo, sem horário de verão). `gameDay(date)` e `msToNextDay(date)` no shared.
- Sorteio: `dailyChallenges(day, userId)` escolhe 3 de um catálogo (`DAILY_POOL`) com semente (dia, usuário). Função pura: servidor e cliente chegam à mesma lista sem guardar a escolha.
- Progresso: `applyResult(progress, challenges, result)` soma o resultado de uma partida e diz quais desafios completaram agora. O servidor usa para gravar; o cliente pode usar para prever.
- Banco: tabela `daily` com chave (user_id, day), `progress` (jsonb, um número por desafio), `done` (jsonb) e `first_win` (bool). Migração drizzle.
- `/internal/match-result`: numa transação, lê o dia, aplica o resultado, soma o XP dos desafios completados **uma vez só** e grava. O `matchId` já vem no corpo: guardamos os últimos ids para não contar a mesma partida duas vezes.
- `/me` devolve `daily: { day, renewInMs, list: [{ id, texto, meta, progresso, xp, feito }] }`.
- Anti-farm: desafios e bônus só contam em **partida rápida**. Sala de amigos continua dando o XP normal, mas sala só com bots não vira fábrica de desafio.

Catálogo inicial (metas com estatísticas que o servidor já recebe): nocautes, assistências, praças/capturas, vitórias, partidas jogadas, MVP.

## 3. Bônus da primeira vitória do dia

- +150 XP na primeira vitória de cada dia de jogo (só partida rápida).
- Fica na mesma linha `daily` (`first_win`) e na mesma conta compartilhada de XP (`XP.firstWin`), para a tela de fim de partida mostrar o número certo.
- Na home: selo "1ª vitória do dia: +150 XP" enquanto não usou.

## 4. Momento de progresso no fim da partida

O que o jogador vê: a barra de XP enche do valor de antes até o novo, os ganhos aparecem em linhas ("Partida +50", "Vitória +100", "3 nocautes +60", "Desafio: Derrube 5 rivais +150"), "SUBIU PARA O NÍVEL 8" com o item liberado, e um botão grande **Jogar de novo** (Enter) que já entra na fila.

- O `Game` recebe opcional `progress` vindo do App: XP antes da partida, nível, desafios do dia e se ainda tem a 1ª vitória. Partida de sala não recebe (mostra só o XP da partida, como hoje).
- O resultado vem do servidor de jogo, que não sabe dos desafios. O cliente **prevê** os bônus com as mesmas funções do shared (`applyResult`, `XP.firstWin`). Ao voltar para a home, o `/me` traz o número oficial.
- "Jogar de novo" chama o mesmo `play()` da home.

## 5. Depois (não entra agora)

- **Sequência de dias**: dias seguidos jogando, com selo na home e cosmético no 7º dia.
- **Ranking semanal de torcidas**: soma de vitórias por torcida na semana; "Cearalove venceu a semana" na home e faixa no visual de quem jogou.
- **Passe da temporada cosmético**: trilha de itens com XP, sem pagamento por vantagem.
- **Chamar de volta**: no lobby, convite rápido para quem jogou com você na última partida.
- **Sensação do golpe** (plano de combate): o vício também vem de a briga ser gostosa.

---

## Testes

- Shared: sorteio determinístico por (dia, usuário), virada do dia em UTC−3, `applyResult` (soma, completa uma vez, não passa da meta), `clampVisual` e `nextUnlocks`.
- API: migração aplicada e smoke test da partida passando pelo `match-result`.
- Navegador: editor com cadeado, painel de desafios, tela de fim de partida.
