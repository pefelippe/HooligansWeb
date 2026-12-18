# Plano: polícia, primeira pessoa e chat (2026-12-11)

Objetivo: pôr na cidade um **terceiro lado, a polícia**, que bate em todo mundo, prende e escala com o caos. Junto entra uma **primeira pessoa opcional a pé**. O chat de texto já existe (ver fase 0).

Decisões do usuário (2026-12-11):
- **Quem joga:** humanos com vagas limitadas, completados com bots, igual às torcidas.
- **Objetivo:** prender e dispersar. Algema quem está caído e leva para o camburão. Ganha dinheiro e XP por prisão e por acabar briga ou dominação.
- **Presença:** sempre tem um pouco de polícia, e mais viaturas e cavalaria vão para onde o caos está maior.
- **Primeira pessoa:** opção a pé (tecla), com braços próprios. KO, caído, carro e cavalo voltam para a 3ª pessoa.

Regras do projeto que valem aqui:
- 60 fps, leve e simples. Diversão antes de beleza (`plano-visual.md`).
- Servidor autoritativo, e a conta mora em `packages/shared`.
- Uma cidade global, com no mínimo 20 por torcida. **A polícia não entra nessa conta de 20.**
- Medido em 2026-12-10: o tick estoura o orçamento com 240 lutadores (p99 29 ms). **A polícia precisa de teto.**
- Armas de fogo são raras. As armas de borracha são da polícia e não vão para a loja das torcidas.

---

## Fase 0: chat (já existe, só faltam detalhes) · ~meio dia

Está pronto de ponta a ponta e entrou no último commit (`d3b2fa3`):
- servidor: `apps/game/src/index.ts:268` e `match.ts:361-371`, com limite de 3 mensagens a cada 5 s, envio só para a torcida e `cleanChat` (`protocol.ts:212`);
- cliente: `net.ts:112` e `engine.ts:371`;
- UI: Enter abre, Tab troca entre todos e torcida, Esc cancela (`ui/Game.tsx:307` e `:517-560`).

Se você não viu funcionando, o mais provável é que o deploy do game server (Fly) e do web esteja numa versão anterior a esse commit.

Faltam:
1. Comentário velho em `Game.tsx:517` ("Por enquanto só o sistema fala"). Apagar.
2. Silenciar jogador: clicar no nick ou digitar `/mute nick`. Só no cliente, guardado em `localStorage`.
3. Filtro de palavrão leve no `cleanChat`, com troca por `***`. Opcional, você decide.
4. Canal "polícia" quando a fase 2 existir. O `toTeam` já resolve, porque a polícia vira um time.

## Fase 1: primeira pessoa a pé · ~1 a 2 semanas

Toda a câmera está em `apps/web/src/game/engine.ts:1885-1936`. O servidor não muda.

1. **Câmera:** tecla `F5` (ou `C`) alterna entre 1ª e 3ª pessoa, e a escolha fica salva. Em 1ª pessoa: `dist = 0`, `SHOULDER = 0`, pivô na altura dos olhos (`1.6 + camY`). A colisão com parede e o clamp do mapa saem.
2. **Pitch:** hoje o pitch vai de `-0.35` a `1.1`, no sentido de órbita (`engine.ts:1599`). Em 1ª pessoa o sinal inverte e a faixa vira cerca de ±1.3. O `lookAt` passa a usar o pitch.
3. **Mira:** `assistAim` desloca o tiro pelo `SHOULDER` (`engine.ts:1689`). Em 1ª pessoa o deslocamento é 0, senão o tiro sai de lado. A assistência do soco continua.
4. **Mira só horizontal (decisão):** a simulação mira em 2D, só com yaw. Em 1ª pessoa o jogador vai querer mirar para cima: lajes, e a sede de 3 andares que está planejada. **Proposta:** por enquanto continua só horizontal, e o tiro acerta em qualquer altura dentro do arco. Pôr pitch no `PlayerInput` fica para depois, se fizer falta.
5. **Esconder o próprio corpo:** some a cabeça, o tronco e os braços do modelo de 3ª pessoa. As pernas e a sombra ficam.
6. **Braços na tela:** um modelo separado, só com antebraços, mão e arma, numa cena própria desenhada por cima (com o depth limpo). Animações curtas: soco leve, pesado, chute (o pé aparece embaixo), bloqueio, agarrão, tiro, arremesso, bebida e curativo. **É a maior parte do custo.** Reaproveita as curvas de tempo dos golpes (`MoveDef`: startup, ativo e recovery) para sincronizar.
7. **Volta para a 3ª pessoa sozinha** em KO, caído, preso, no carro, no cavalo e no helicóptero. A transição de 0,25 s reaproveita o `aimT`.
8. **Compensações do corpo a corpo:** indicador de dano direcional maior (`onHitFrom`), um som "chegando por trás" quando um inimigo ataca de fora do campo de visão, e FOV de 75 em 1ª pessoa.

Teste: protótipo dos itens 1 a 5 primeiro, sem braços, por 1 a 2 dias. Se a briga ficar boa, faz os itens 6 a 8.

## Fase 2: polícia, o núcleo · ~2 a 3 semanas

### 2.1 Polícia como time 4

`TeamSide = 0 | 1 | 2 | 3` (`combat/types.ts:21`) vira `0 | 1 | 2 | 3 | 4`, com `POLICIA = 4`. Como as checagens de aliado são `f.team === me.team`, "inimigo de todo mundo" vem de graça.

Onde muda (grep de `TORCIDAS[` e laços de 4):
- `TORCIDAS[team]` em `engine.ts:718` e `:1423`, `scene.ts:81`, `:1006`, `:1221`, `:1242`, `:1312`, `:1494` e `:1652`, e `carViews.ts:105` e `:251`. Trocar por um `factionOf(team)` em `shared/torcidas.ts` que devolve cores e nome também para a polícia (azul-marinho e cinza, "PM").
- `torcidaOfTeam`: é usada no chat e no HUD (`Game.tsx`), e passa a cobrir a polícia.
- **Fill de bots** com mínimo de 20 por torcida: só nos times 0 a 3. A polícia tem regra própria (2.4).
- **Dominação, captura e placar:** a polícia não captura e não soma placar de torcida. Ela **neutraliza**: um policial dentro da área congela a captura e, com 2 ou mais, a área volta a ficar neutra.
- **Spawn:** a polícia não usa `allWeapons: true` (`match.ts:174`). Usa um kit próprio (2.2).
- **Sede:** `CITY_SEDES` só tem 4 cantos. A polícia ganha um **Batalhão** num lote do tabuleiro. **Proposta:** o lote central de uma das bordas. **Precisa do seu ok.**
- **Escolha de lado:** na tela `EscolhaTorcida`, "Polícia" aparece como 5ª opção, com o contador de vagas.
- **Vagas humanas:** 1 policial humano para cada 8 humanos de torcida, no mínimo 2. Fila cheia mostra "Batalhão lotado".
- `PROTOCOL_VERSION` sobe.

### 2.2 Kit da polícia (tudo como dado em `combat/weapons.ts`)

| Item | Como se faz com o que já existe | Efeito |
|---|---|---|
| **Cassetete** | `WeaponDef` corpo a corpo, como o pedaço de pau | Dano médio, golpe pesado com mais hitstun |
| **Escudo** | `WeaponDef` com `blockAbsorb` cerca de 0,9, `blockStability` alto e `blockHalfAngleDeg` largo, mais um golpe "empurrão de escudo" com knockback | Bloqueio frontal quase total. O **agarrão das torcidas já dá guard break** (`types.ts:67`), e isso é o contra. Anda mais devagar bloqueando |
| **Spray de pimenta** | Nuvem de gás pequena e curta, reaproveitando `GasCloud`, em cone na frente | Cega (vinheta na tela) e deixa lento por 2 s |
| **Bala de borracha** | Arma de fogo com `municao` e `cooldown`, dano baixo e knockback e hitstun altos | Derruba quem está correndo e não mata direto (dano 8) |
| **Taser** | Arma de fogo de alcance curto (6 m), 1 disparo e depois recarga lenta | Atordoa por 1,5 s (estado `stun`, que já existe). Não funciona em quem está de colete |

Exclusividade: a loja filtra por time. Policial não compra arma de torcida, e torcida não compra arma de polícia. Arma de borracha caída no chão some, para não virar arma rara das torcidas.

### 2.3 Prisão

Reaproveita o reviver (`sim.ts:735`):
- O policial segura **USE** em cima de um torcedor `downed` por 2 s. `enemyNear` bloqueia: se tiver torcedor do preso por perto, não dá para algemar.
- **Preso:** novo estado `preso`. Some do mapa e fica 30 s numa tela de "Na viatura…", sem perder a arma comprada. Depois renasce na sede.
- Policial ganha `+$` e XP por prisão. Bônus se o preso estava na liderança do combo ou carregando bandeira.
- A torcida pode **resgatar**: bater no policial que está algemando cancela a prisão.
- Policial derrubado fica `downed` como todo mundo. Torcedor que **nocauteia policial** ganha um "procurado" e fica marcado no minimapa da polícia por 60 s. É risco e recompensa, dá dopamina.

### 2.4 Bots de polícia e escala com o caos

- **Calor por bairro:** um número por bairro, que sobe com dano causado ali e com dominação em disputa, e desce sozinho com o tempo. É barato: soma no evento de dano que já existe, sem laço novo O(n²).
- **Quantidade:** base de 6 policiais na cidade, mais 2 por bairro "quente", com **teto de 20** (humanos e bots). Respeita o orçamento do tick.
- **Comportamento do bot** (`shared/bots.ts`, novo papel `policial`): vai para o bairro mais quente, ataca quem está brigando, algema quem está caído e foge (`recuar`) se estiver em minoria muito grande. Reaproveita `perseguir`, `atacar` e `recuar`.
- Humanos substituem bots, como nas torcidas.

## Fase 3: cavalaria e canhão d'água · ~1 a 2 semanas

- **Cavalo:** novo `VehicleKind = 'cavalo'` em `shared/cars.ts`, com 1 assento e só para a polícia (`VEHICLE_RULES`). Rápido, vira fácil, **atropelar derruba** (já existe o dano por veículo) e o policial montado pode bater de cassetete dos dois lados. Cavalo não explode: com dano, ele foge e o policial cai. O modelo é low-poly, com galope em 4 tempos feito por código, como os bonecos.
- **Caminhão d'água (canhão):** variante de `van`, só da polícia. O atirador (2º assento) solta um jato: cone de 12 m que **empurra** (knockback contínuo), derruba quem está parado e apaga a fúria. Visual com partículas baratas, reaproveitando `fx.ts` e `water.ts`. Sem dano, ou com dano mínimo.
- Os dois saem do Batalhão. Os bots só usam quando o calor do bairro passa de um limite.

## Fase 4: acabamento · ~1 semana

- Sirene e giroflex nas viaturas, e o aviso "A POLÍCIA TÁ CHEGANDO" quando o calor do seu bairro sobe (dopamina e tensão).
- Uniforme da polícia como variante do guarda-roupa (já é por dados), com capacete e viseira.
- Ranking separado da polícia: prisões e brigas desfeitas.
- Futuro (memória de 2026-11-16): brigas dentro do estádio, com a polícia fazendo o cordão.

---

## Ordem e custo

| Fase | O quê | Estimativa |
|---|---|---|
| 0 | Detalhes do chat e conferir o deploy | meio dia |
| 1a | Protótipo de 1ª pessoa sem braços | 1 a 2 dias |
| 2 | Núcleo da polícia: time, kit, prisão e bots | 2 a 3 semanas |
| 1b | Braços na tela e compensações | 1 a 2 semanas |
| 3 | Cavalaria e caminhão d'água | 1 a 2 semanas |
| 4 | Sirene, uniforme e ranking | ~1 semana |

O 1b vem depois da polícia de propósito: os braços precisam cobrir as armas novas (escudo, taser e bala de borracha).

## Em aberto (precisa do seu ok)

1. Onde fica o **Batalhão** (proposta: lote central de uma borda).
2. Proporção de vagas humanas (proposta: 1 policial para cada 8 torcedores, mínimo 2).
3. Mira em 1ª pessoa só horizontal por enquanto (proposta: sim).
4. Filtro de palavrão no chat (sim ou não).
