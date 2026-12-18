# Plano: segurança, moderação e admin

Objetivo: você é o **único admin**. Bane, expulsa, silencia e renomeia de dentro do jogo ou de um painel, e só você tem o arsenal completo. Quem é malicioso não consegue derrubar a cidade, trapacear pelo cliente nem voltar com outra conta em 10 segundos.

Regras do projeto que valem aqui:
- **A API é a fronteira de confiança.** Quem decide se alguém é admin ou está banido é a API, e o game server só confia no que vem **assinado** por ela (o ticket JWT) ou pelo segredo interno.
- **O servidor é autoritativo**, e a conta mora em `packages/shared`. O cliente nunca diz "sou admin" nem "tenho tal arma".
- **Cidade única e global:** um banido precisa sair da cidade **na hora**, não na próxima partida.
- **O tom do jogo é zoeira** ("SE FUDEU"). O filtro bloqueia ofensa de ódio e golpe, não palavrão.
- **Reusar o que já existe.** O `better-auth` 1.7.7 instalado já traz os plugins `admin` (papel, banimento, revogar sessão) e `captcha`. Nada de biblioteca nova sem o seu ok.

---

## Onde estamos (levantamento)

| O que | Onde | Situação |
|---|---|---|
| Papel de admin | — | **Não existe.** Ninguém tem poder especial. |
| Banimento | `apps/api/src/db/schema.ts:67` (`profile.bannedUntil`) | A coluna existe, mas **só dá para preencher por SQL**. É conferida só ao entrar na fila (`routes/profile.ts:94`) e ao entrar em sala (`routes/rooms.ts:29`). **Quem já está na cidade continua jogando**, e o ticket vale 2 min. |
| Expulsar | `apps/game/src/rooms.ts:39-127` | Só o líder de **sala privada** expulsa, e a lista de expulsos vive na memória da sala. Na cidade da fila ninguém expulsa ninguém. |
| Visitante (sessão anônima) | `apps/api/src/auth.ts:17` (`anonymous()`, também em produção desde `58536ab`) | **Driblar o ban é trivial**: o banido limpa o cookie e volta como visitante novo. |
| Chat | `apps/game/src/match.ts:361-372`, `packages/shared/src/protocol.ts:212` | Tem limite de 3 mensagens a cada 5 s e tira caracteres invisíveis. Não tem mute nem filtro de ódio, e nada é guardado para revisar depois. |
| Nick | `packages/shared/src/nick.ts:5` | Só a regra de caracteres. Não bloqueia nick ofensivo nem dá para renomear à força. |
| Input do cliente | `packages/shared/src/combat/input.ts:47` (`sanitizeInput`), `apps/game/src/match.ts:349-354` | **Bom:** o input é corrigido no servidor, a fila descarta duplicados e o payload do WebSocket vai até 4 KB (`apps/game/src/index.ts:194`). **Falha:** o `view` da compensação de lag é o cliente quem diz, limitado a `MAX_REWIND`. Um trapaceiro manda sempre o máximo e ganha vantagem no tiro. |
| Limite de taxa | — | **Nenhum na API**: nick, fila, perfil e criação de visitante não têm limite. No game, só o chat tem limite: input, compra, emote e garagem podem ser mandados à vontade. Também não há limite de conexões por IP. |
| Arsenal | `packages/shared/src/match.ts:174` (`allWeapons: true`) | **Todo mundo** nasce com todas as armas. |
| Rotas internas | `apps/game/src/index.ts:164-169` | Protegidas por `x-internal-secret`. Ok, mas expostas na internet do Fly. |

---

## Fase 1. Você é o admin, e o arsenal é seu [jogo]
O que você vê:
- entra no jogo e nasce com todas as armas, e os outros nascem com o kit normal;
- **selo visível** (decisão de 2026-12-10) no nome em cima da cabeça, no placar (Tab), no chat e no feed: **DONO** em dourado para você e **ADM** em prata para quem você promover.

- `apps/api/src/auth.ts`: liga o plugin `admin()` do better-auth. Ele acrescenta `role`, `banned`, `banReason` e `banExpires` na tabela `user` (uma migração drizzle).
- **Dois papéis (decisão de 2026-12-10):**
  - **`dono`**: você. Vem da env `OWNER_EMAILS` na API, só com o seu e-mail, e é aplicado no login. Não dá para tirar pelo jogo nem pelo painel.
  - **`admin`**: quem **você** promover. Modera (kick, ban, mute, renomear), mas **não** promove nem rebaixa ninguém, e **não** age contra o dono nem contra outro admin.
  - Só o dono promove e rebaixa: `/admin nick` e `/desadmin nick` no chat, ou o botão no painel (fase 3). Tudo vai para o `mod_action`.
  - Visitante nunca vira admin, porque a conta é descartável. A promoção exige conta Google.
  - O papel mora em `user.role`, gravado pela API. O game recebe `role` assinado no ticket. Ao promover ou rebaixar, a API avisa o game (`/internal/role`), e o efeito é na hora, sem reconectar.
- `packages/shared/src/protocol.ts`:
  - `MatchTicketClaims` ganha `role?: 'dono' | 'admin'`, assinado pela API em `apps/api/src/tickets.ts`;
  - o `RosterEntry` ganha o mesmo campo para o selo, que vai no roster e não no snapshot de cada tick.
- `packages/shared/src/match.ts:174` e `:221`:
  - `allWeapons` deixa de ser regra da partida e vira **por lutador**: `giveAllWeapons` só para o **dono** (ver decisão 2: arsenal para admins);
  - os outros recebem o kit normal. Isso já volta à regra de **armas de fogo raras**, e conversa com a fase 3 do `plano-melhoria-2026-12-10.md`.
- Como saber que deu certo:
  - teste em `packages/shared/test`: o lutador admin renasce com o arsenal, e o comum não tem pistola nem revólver;
  - teste da API: um e-mail fora da lista nunca vira dono;
  - teste da API: um admin que tenta promover alguém, ou banir o dono ou outro admin, recebe 403;
  - teste da API: visitante não pode ser promovido.

Impacto: alto | Esforço: P

## Fase 2. Banir de verdade, inclusive quem já está jogando [jogo]
O que você vê: bane alguém e ele cai da cidade na hora, com a mensagem "Você foi banido até 12/12 (motivo: ...)". Se tentar entrar de novo, recebe a mesma tela.

- Uma fonte só para o banimento: `user.banned` + `banExpires` do plugin admin. O `profile.bannedUntil` migra para lá e é apagado. O `banUser` do plugin **revoga todas as sessões**, então o banido não consegue nem logar.
- `apps/api`: uma função `ban(userId, até, motivo)`. Ela:
  1. grava no banco;
  2. revoga as sessões;
  3. chama `POST /internal/kick` no game.
- `apps/game/src/index.ts`, a rota `/internal/kick { userId, reason }`:
  - fecha o WebSocket com o código `4010 'banido'`;
  - tira o jogador do roster e põe um bot no lugar;
  - guarda o `userId` num conjunto de recusados até o ticket vencer (2 min).
- `apps/web`: o código 4010 mostra a tela de banido, e não a de "reconectando".
- **Driblar o ban como visitante:**
  - visitante banido tem a sessão anônima revogada;
  - a criação de visitantes passa a ter limite por IP (fase 4);
  - no caso grave, ban por IP com hash. O Fly manda o `Fly-Client-IP`, e o IP fica guardado só como hash, nunca em claro. Sai sozinho em 7 dias, porque IP muda de dono.
- Como saber que deu certo:
  - teste no game: `/internal/kick` derruba a conexão, e o mesmo ticket é recusado depois;
  - teste da API: banido recebe 403 em `/queue`, `/rooms` e `/profile`.

Impacto: alto | Esforço: M

## Fase 3. Ferramentas de moderação: comandos no jogo e painel [jogo + web]
O que você vê:
- **Comandos no chat da partida** (decisão de 2026-12-10: você quer poderes). O resultado aparece só para quem mandou. `/ajuda` lista os comandos que o seu papel pode usar.

| Comando | O que faz | Dono | Admin |
|---|---|---|---|
| `/kick nick [motivo]` | Tira da cidade agora. Pode voltar | ✔ | ✔ |
| `/ban nick 1h\|1d\|7d\|perma motivo` | Bane, derruba e recusa a volta | ✔ | ✔ (até 7d) |
| `/unban nick` | Desbane | ✔ | ✔ (só os bans que ele mesmo deu) |
| `/mute nick 10m` / `/unmute nick` | Silencia no chat | ✔ | ✔ |
| `/nick nick NovoNome` | Renomeia à força (nick ofensivo) | ✔ | ✔ |
| `/aviso texto` | Banner para a cidade inteira ("Servidor reinicia em 5 min") | ✔ | ✔ |
| `/ir nick` | Teletransporta você até o jogador | ✔ | ✔ |
| `/trazer nick` | Traz o jogador até você (tirar de bug na parede) | ✔ | ✔ |
| `/espectar [nick]` | Vira câmera livre ou segue o jogador, invisível e sem colisão. `/espectar` de novo volta | ✔ | ✔ |
| `/admin nick` / `/desadmin nick` | Promove e rebaixa | ✔ | — |
| `/arsenal` | Liga ou desliga o arsenal completo para você | ✔ | — |
| `/imortal` | Não leva dano. **Liga o selo "IMORTAL" para todos verem**, para ninguém achar que é bug | ✔ | — |
| `/bots torcida N` | Ajusta o mínimo de bots de uma torcida na cidade | ✔ | — |
| `/kickall motivo` | Derruba todo mundo (manutenção) | ✔ | — |

  - Regra comum: nenhum comando age contra o dono, e o admin não age contra outro admin.
  - Teletransporte, espectador e imortal são **[jogo]**. Moram na sim (`packages/shared`), aplicados pelo servidor quando o comando chega, e entram no `mod_action`.
  - O espectador não aparece no snapshot dos outros nem conta para o filtro de interesse.
- **Um painel `/admin` no site**, que só abre para `role = admin`:
  - quem está online agora, por torcida, com nick, nível, ping e há quanto tempo está na cidade;
  - busca por nick, com histórico (bans, mutes, renomeações e denúncias);
  - lista de banidos, com prazo e motivo, e um botão para desbanir;
  - o log do chat dos últimos 30 min.
  - **O painel não tem botão de apagar conta**, de propósito: isso é irreversível e fica por SQL.

O que muda:
- `apps/game/src/match.ts` (`chat`):
  - mensagem começando com `/` vinda de quem tem `admin` no roster é comando, e nunca vai para os outros;
  - de quem não é admin, o comando é ignorado em silêncio.
- **O game não decide sozinho:** cada comando vira uma chamada à API (`/internal/mod`), que grava e devolve. Ban e renomeação persistem; mute e kick podem ser só da cidade.
- `apps/api/src/db/schema.ts`: tabela `mod_action` (quem, em quem, o quê, até quando, motivo, quando). É o registro de auditoria: toda ação de moderação fica gravada.
- `apps/api/src/routes/admin.ts` (nova), com `requireAdmin` ao lado do `requireUser` que já existe:
  - `GET /admin/online` (que o game responde por `/internal/online`);
  - `GET /admin/users?nick=`, `POST /admin/ban`, `POST /admin/unban`, `POST /admin/mute`, `POST /admin/rename`;
  - **só o dono** (`requireOwner`): `POST /admin/role { userId, role: 'admin' | null }` e a aba "Equipe" do painel, com a lista de admins, quem promoveu e quando, e o botão de rebaixar;
  - toda rota recusa ação contra o dono, e contra outro admin quando quem pede não é o dono.
- `apps/web/src/ui/Admin.tsx` (nova): tela com o estilo vidro escuro das outras telas.
- Mute: o roster ganha `mutedUntil`. O chat de quem está mudo some para os outros, e ele vê "você está silenciado até 21:40".
- Como saber que deu certo:
  - teste da rota: quem não é admin recebe 403 em todo `/admin/*`, e cada ação grava em `mod_action`;
  - teste do match: `/ban` de quem não é admin não faz nada e não aparece no chat.

Impacto: alto | Esforço: M

## Fase 4. Fechar as portas de abuso [jogo + API]
O que o jogador vê: nada, e esse é o objetivo. O trapaceiro e o spammer batem em parede.

- **API:**
  - limite de taxa por IP e por usuário: criação de visitante, `/nick/check`, `/queue`, `PUT /profile` e `/rooms*`;
  - **decidido em 2026-12-10: só por janela de tempo**, com um contador em memória de ~20 linhas (N pedidos por minuto por IP e por usuário) e sem dependência nova. Como a API é um processo só, isso basta. `shortcut:` vale até a API ter mais de uma instância.
- **Game:**
  - limite por conexão, com o excesso descartado e, se persistir, a conexão fechada: `input` até 120/s (o cliente manda 60), `buy`/`equip`/`emote`/`garage` até 5/s e `ping` até 2/s;
  - **conexões por IP** na cidade: até 4 (casa com várias pessoas). Acima disso, recusa.
- **Compensação de lag:** o `view` que o cliente manda passa a ser limitado pelo **ping medido pelo servidor** (o `ping` já existe) + 2 ticks, e não só pelo `MAX_REWIND`. Quem diz que está com mais lag do que tem não ganha nada.
- **Chat para todos, visitante incluído (decisão de 2026-12-10).** O chat já existe na partida (Enter abre, Tab troca entre todos e torcida, `apps/web/src/ui/Game.tsx:307` e `:517-552`), mas **ninguém sabe**: a caixa só aparece quando chega mensagem, e o comentário no código diz "por enquanto só o sistema fala". Ficou parecendo que não existe. Para virar chat de verdade:
  - **Descoberta:**
    - caixa sempre visível e discreta no canto, com "Enter para falar";
    - histórico das últimas 50 mensagens ao abrir;
    - a dica "Enter: chat" na primeira sessão.
  - **Canais:** cidade (todos) e torcida, como hoje. Chat no lobby e na home fica para depois.
  - **Proteção, já que visitante também fala:**
    - o limite atual de 3 mensagens a cada 5 s continua;
    - visitante com conta de menos de 10 min: 1 mensagem a cada 5 s;
    - link e convite (`http`, `.com`, `discord.gg`) bloqueados para todos;
    - a lista de termos de ódio, a mesma do nick, troca por `***`. Palavrão continua liberado;
    - mute automático por spam (fase 5) e `/mute` (fase 3).
  - O chat fica guardado 24 h (tabela `chat_log`, ou só na memória do game se for suficiente) para você revisar denúncias no painel.
- **Nick:** uma lista curta de termos de ódio, de golpe ("admin", "moderador", "suporte") e de impersonação, em `packages/shared/src/nick.ts`. Vale para a API (quem decide) e para a validação do site. Palavrão continua liberado, porque faz parte da zoeira.
- **Captcha** (plugin `captcha` do better-auth, com Cloudflare Turnstile) na criação de visitante, **só se** a fase 2 mostrar abuso de contas descartáveis. É um serviço externo: pedir ok antes.
- Como saber que deu certo:
  - teste no game: 1000 mensagens de `buy` em 1 s fecham a conexão, e o tick não sobe;
  - teste da API: a 31ª criação de visitante no mesmo minuto, do mesmo IP, recebe 429;
  - teste do `view`: com ping de 50 ms, um `view` antigo é limitado a ~5 ticks.

Impacto: médio-alto | Esforço: M

## Fase 5. Denúncia e sinais automáticos [jogo + web]
O que o jogador vê: no placar (Tab), um botão "Denunciar" ao lado de cada nick, com o motivo (ofensa, trapaça, anti-jogo ou nick) e um "obrigado, vamos olhar".

O que você vê:
- denúncias agrupadas no painel, "Fulano: 4 denúncias hoje (trapaça)", com o trecho do chat e as estatísticas da sessão;
- alertas automáticos (só alerta, sem punição): KOs por minuto muito acima da média, taxa de input fora do normal ou muitas reconexões.

O que muda:
- `apps/api/src/db/schema.ts`: tabela `report` (quem denunciou, quem, motivo, sessão e um trecho do chat).
- Cada usuário pode denunciar o mesmo jogador uma vez por sessão, até 10 por dia, para ninguém usar a denúncia para atacar.
- **Mute automático por spam:** quem bate o limite do chat 3 vezes em 1 min fica mudo por 5 min, sozinho. É a única punição automática; ban continua sendo decisão sua.

Como saber que deu certo:
- teste da rota: a 2ª denúncia do mesmo par na mesma sessão é ignorada;
- o painel mostra a denúncia com o chat junto.

Impacto: médio | Esforço: M

---

## Fase 6. Hackers: o que já está fechado, o que falta e o que não tem cura [jogo + API]

A regra de ouro de jogo no navegador: **o cliente é do hacker.** Ele pode ler e mudar todo o JavaScript, ler cada byte que chega e mandar qualquer mensagem. Esconder código não adianta. A defesa é o servidor não acreditar no cliente e **não mandar o que o jogador não deveria saber**.

### O que o servidor autoritativo já bloqueia (manter assim)
| Trapaça | Por que não funciona hoje |
|---|---|
| Speed hack, teleporte, voar e atravessar parede | O cliente só manda botões e direção. A posição é do servidor, e `sanitizeInput` (`packages/shared/src/combat/input.ts:47`) corta valores fora do intervalo |
| Imortal, dano infinito, munição infinita e golpe sem recarga | Vida, dano, frame data e munição moram na sim do servidor (`packages/shared/src/combat`) |
| Comprar sem dinheiro e pegar arma bloqueada | `buy`/`equip` são validados no servidor (`apps/game/src/match.ts:356`) |
| Forjar XP, vitória ou nível | O resultado sai do game para a API com `x-internal-secret`, e é idempotente por `matchId` (`apps/api/src/routes/profile.ts:131`). O cliente não manda resultado |
| Nick, visual ou time falso | Vêm do ticket JWT assinado pela API |
| XSS pelo chat ou pelo nick | O React escapa o texto, e não há `innerHTML` em `apps/web/src`. **Manter assim:** qualquer HTML vindo de jogador é proibido |

### O que falta fechar
1. **Wallhack / ESP (ver inimigo atrás da parede).** O servidor manda todo inimigo a até 80 m, mesmo atrás de prédio, e **todos os aliados do mapa** (`apps/game/src/match.ts:37-39`). Um hack desenha todo mundo através das paredes.
   - **Correção:** o inimigo sem linha de visão e a mais de ~25 m sai do snapshot. A conta de linha de visão já existe no mapa (`segmentBoxHit` na grade). Conferir a cada 6 ticks, não a cada tick, para não pesar.
   - Aliados longe vão só como ponto no minimapa, a 2 Hz. Isso coincide com a correção de banda da fase 0 do `plano-melhoria-2026-12-10.md`.
2. **Abuso da compensação de lag.** Já está na fase 4: o `view` é limitado pelo ping medido.
3. **Farm de XP.**
   - Hoje 60 s parado na cidade já contam como sessão (`SESSION_MIN_TICKS`, `apps/game/src/match.ts:71`). Um script entra, fica parado, sai e repete: XP grátis sem jogar.
   - **Correção:** a sessão só conta com atividade mínima (andou, golpeou ou dominou).
   - **AFK** sem input por 3 min vira bot e é tirado da cidade com "você ficou parado".
   - Limite de XP por hora, para ninguém subir 30 níveis numa madrugada de script.
4. **Bot de jogo (script que joga sozinho), macro e auto-parry.** Não dá para impedir, só para **detectar**. Sinais que o servidor já vê, sem custo:
   - parry e esquiva perfeita acima do humanamente possível (ex.: mais de 80% de acerto em 50 tentativas);
   - tempo de reação ao golpe sempre abaixo de ~100 ms;
   - input perfeitamente regular, sem nenhuma variação entre os quadros;
   - KOs por minuto muito acima da média;
   - sessões de 8 h seguidas.
   - Isso vira **alerta no painel** (fase 5), e não ban automático. Ban automático pune inocente.
5. **Derrubar o servidor (DoS).**
   - Já há o limite de payload de 4 KB. Na fase 4: limite por mensagem, conexões por IP e limite de taxa na API.
   - Contra ataque de rede de verdade, o Fly e a Vercel já filtram o grosso. Não vale construir nada próprio.
   - **Uma falha que derruba todos:** se uma mensagem malformada lançar erro dentro do `step`, a cidade única cai inteira. Cada handler do WebSocket fica dentro de `try/catch` e fecha **só aquela conexão**. Teste com mensagens aleatórias (fuzz) no `apps/game/test`.
6. **Roubo de conta e segredos.**
   - Cookie de sessão `HttpOnly` + `Secure` + `SameSite` em produção (conferir a configuração do better-auth).
   - `MATCH_TICKET_SECRET`, `INTERNAL_SECRET` e `BETTER_AUTH_SECRET` com 32+ bytes aleatórios, diferentes entre si e fora do git.
   - Comparar o `x-internal-secret` em tempo constante (`timingSafeEqual`).
   - Rodar `/security-review` antes de abrir para o público.

### O que não tem cura (e tudo bem)
- **Aimbot e mira assistida** num jogo de briga corpo a corpo com magnetismo já pesam pouco. O tiro é raro de propósito.
- **Ler o próprio snapshot:** tudo que chega ao cliente pode ser lido. Por isso o item 1 é **não mandar**.
- **Hacker determinado volta com outra conta.** O objetivo é que custe mais a ele do que a você: ban em 1 comando, conta nova sem chat livre no começo, limite de visitantes por IP e alerta automático.

### Como saber que deu certo
- Teste: inimigo atrás de prédio, a 40 m, não aparece no snapshot. Na linha de visão, aparece.
- Teste: sessão sem input não grava XP, e o AFK de 3 min sai da cidade.
- Fuzz: 10 mil mensagens aleatórias não derrubam a partida, e só a conexão culpada cai.
- `/security-review` sem achado alto.

Impacto: alto (a cidade única é um alvo só: se cai, cai para todos) | Esforço: M

---

## Ordem recomendada

| # | Fase | Por quê |
|---|---|---|
| 1 | Fase 1 | Pequena: você vira admin e o arsenal completo passa a ser só seu |
| 2 | Fase 2 | Sem ela, ban não tira ninguém da cidade |
| 3 | Fase 4 (limites no game e `view`) + fase 6 itens 5 e 6 (`try/catch` por conexão, fuzz, segredos) | Protege a cidade única de quem tenta derrubá-la |
| 4 | Fase 3 | Moderar sem abrir SQL |
| 5 | Fase 6 itens 1 e 3 (wallhack e farm de XP) | O wallhack fecha junto com a correção de banda da fase 0 do plano de melhoria |
| 6 | Fase 4 (resto), fase 5 e fase 6 item 4 | Detecção de bot e denúncias, quando houver jogadores de verdade |

## Decisões em aberto
1. ~~Selo visível?~~ **Decidido em 2026-12-10: sim.** DONO em dourado e ADM em prata.
1b. ~~Promover outros?~~ **Decidido em 2026-12-10: sim, só o dono promove.** Admins moderam, mas não promovem nem agem contra o dono ou outros admins.
2. **Arsenal completo para os admins também, ou só para o dono?** Recomendo só o dono, como você pediu ("só eu deveria ter acesso a todas as armas"). Os admins jogam com o kit normal e moderam.
2b. ~~Outros poderes?~~ **Decidido em 2026-12-10: sim.** A tabela de comandos está na fase 3. O imortal é só do dono e mostra selo para todos.
3. ~~Visitante e chat?~~ **Decidido em 2026-12-10: chat para todos**, visitante incluído, com as proteções da fase 4.
4. ~~Limite de taxa?~~ **Decidido em 2026-12-10: só por janela de tempo**, com contador em memória.
5. **Ban permanente pelo admin:** o admin bane até 7 dias, e `perma` só o dono. Confirmar.

## Fora do plano (de propósito)
- **Anti-cheat no cliente** (ofuscar o código, detectar ferramentas de desenvolvedor): no navegador não segura ninguém. A defesa real é o servidor autoritativo, que já existe.
- **Vários moderadores com níveis de permissão:** você é o único admin. O plugin já suporta mais papéis quando precisar.
- **Ban por impressão digital do navegador:** é invasivo e fácil de driblar. O ban por hash de IP, temporário, cobre o caso grave.
- **Apagar conta pelo painel:** irreversível. Fica por SQL, com backup.

## Não verificado
- **Se o plugin `admin` do better-auth 1.7.7 conversa bem com o plugin `anonymous`** (banir um visitante e o vínculo quando ele cria conta Google). Conferir na documentação da versão instalada antes da fase 2.
- **Se o Render e o Fly entregam o IP real do cliente** (`x-forwarded-for` e `Fly-Client-IP`) do jeito esperado. Conferir em produção.
- **CORS, cookies (`SameSite`, `Secure`) e os segredos de produção:** não foram auditados aqui. Para uma revisão completa, rode `/security-review`.
