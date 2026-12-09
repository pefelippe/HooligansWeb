# Plano: som e tela que dão DOPAMINA

Objetivo: cada momento forte da briga tem uma resposta que se sente no corpo — som, tela e HUD juntos, na hora. O jogador tem que **ouvir** que está morrendo, que se curou, que a fúria está pronta e que está massacrando alguém na fúria, mesmo sem olhar para a barra.

Regras do projeto que valem aqui:
- Som 100% sintetizado no `apps/web/src/game/sfx.ts` (WebAudio, nada para baixar). Os sons novos entram na mesma API `playSound(name, opts)`; trocar por samples gravados depois não muda quem chama.
- O efeito é **só do cliente**: nada disso muda a simulação, a não ser a fúria manual (fase 4), que é regra do jogo e mora no `packages/shared`.
- Tudo que pisca respeita a opção de acessibilidade "reduzir flashes" (nova, em Controles/Opções): troca piscar por borda fixa.
- O que já existe e vamos reaproveitar: `.vignette` (vermelho pulsando com vida < 30%), `hitstop`, sons `heal`, `ko`, `downed`, `special`, `shout`, o evento `fury` da sim (explosão anti-cerco) e a música adaptativa em `music.ts`.

---

## Os 4 momentos que o usuário pediu

| Momento | Som | Tela / HUD | Quando dispara |
|---|---|---|---|
| **Morrendo** | Alarme de emergência: dois tons alternando (tipo sirene de UTI), batida de coração grave por baixo que acelera conforme a vida cai. Abafa a música e os sons do mundo (filtro passa-baixa no master). | Borda vermelha pulsando no ritmo do coração, mais forte e mais rápida quanto menor a vida; leve dessaturação do resto da tela; barra de vida piscando. | Vida < 30% (entra), < 15% (modo crítico: alarme mais rápido). Sai com histerese em 35% para não ficar ligando e desligando. Caído (`downed`): o alarme vira um bip contínuo lento até levantar ou morrer. |
| **Cura** | "Ahh" ascendente: arpejo de 3 notas subindo (maior) + brilho tipo cristal; um "tick" suave a cada pedaço de vida que entra durante a regeneração da sede. | Flash verde suave da borda pra dentro, partículas verdes subindo no personagem, número `+25` verde flutuando, barra de vida enche com brilho. | Evento `heal` (curativo/bandagem) e regeneração na sede (tick a cada 10 de vida). Se sair do "morrendo", toca junto um "alívio" (o alarme corta com um fade e a música volta). |
| **Fúria pronta** | Riser (ruído subindo de 0,6 s) que termina num impacto grave + rugido de torcida curto. Depois, um zumbido grave baixinho em loop enquanto estiver pronta, para lembrar. | Ícone da fúria no HUD acende e pulsa vermelho/dourado; texto grande "FÚRIA PRONTA · B" por 1,5 s; aura vermelha fraca no personagem. | Barra de fúria cheia (ver fase 4: a fúria vira manual). |
| **Combo na fúria** | Cada golpe acertado na fúria toca um "impacto de fúria" (golpe + distorção + sub-grave) com o tom **subindo meio tom a cada acerto do combo** (escala, sobe até 8 acertos). No 3º, 5º e 8º acerto, um "stinger" extra (coro de torcida "UH!", depois "UUH!", depois "OLÉ" sintetizado). Nocaute na fúria: explosão de grave + silêncio de 150 ms antes (o silêncio é o que dá o soco). | Tela inteira com tinta vermelha (overlay multiply) enquanto a fúria dura; a cada acerto, um "pulso" de zoom de 2% na câmera + tremida curta; contador de combo grande no canto ("×5") que cresce e treme; hitstop um pouco maior nos golpes da fúria. | Evento `hit` em que o atacante é você e você está com a fúria ativa. O combo zera se passar 1,2 s sem acertar. |

---

## Fase 1 — base de áudio para feedback (só cliente)

- `sfx.ts`:
  - **Barramentos**: `master` → `music`, `world` (golpes, passos), `ui`, `alarm`. Permite **ducking**: quando o alarme toca, abaixa `world` e `music` e passa-baixa nelas.
  - **Sons em loop controláveis**: `startLoop(name)` / `stopLoop(name, fade)` / `setLoopParam(name, rate)`. Precisa para o alarme, coração e zumbido da fúria (hoje só existe som de disparo único).
  - **Afinação**: `playSound(name, { pitch })` para o combo subindo de tom.
  - **Limite por som**: no máximo N cópias do mesmo som ao mesmo tempo, para 20 bots batendo não virarem ruído.
- Sons novos (todos sintetizados): `alarm`, `heartbeat`, `heal` (refeito), `healTick`, `relief`, `furyRiser`, `furyReady`, `furyHum` (loop), `furyHit`, `furyStinger` (3 variações), `furyKo`, `comboBreak`.
- Opções: volume separado de Efeitos / Música / Alertas; "reduzir flashes".

## Fase 2 — "você está morrendo"

- `engine.ts`: a cada frame, olha a vida prevista do jogador e chama `startLoop('alarm')`/`stopLoop` com histerese (entra < 30%, sai > 35%); `setLoopParam('heartbeat', ritmo)` vai de 70 bpm (30%) a 150 bpm (5%).
- `Game.tsx` / `hud.css`: a `.vignette` atual vira dirigida por variáveis CSS (`--perigo` 0..1, `--bpm`), pulsando no ritmo do coração. Dessaturação via `filter` no canvas (já usamos `filter` na roda de armas).
- Caído: o alarme vira bip lento; os aliados perto ouvem um "chamado" curto posicional (ajuda a pedir resgate).
- Teste: função pura `perigo(hp, max, estadoAnterior)` com histerese, em `fighterAnim.test.ts` ou um `feedback.test.ts` novo.

## Fase 3 — cura que dá alívio

- Evento `heal` já existe: troca o som e soma o flash verde, o número flutuante e as partículas no `fx`.
- Regeneração na sede: o cliente compara a vida prevista entre frames; a cada +10 toca `healTick` (com pitch subindo de leve).
- Se a cura tirou do "morrendo": `relief` + fade do alarme em 400 ms + música volta.

## Fase 4 — fúria manual (muda regra: precisa da decisão abaixo)

Hoje a fúria é **automática**: enche só quando 2+ inimigos batem em você (anti-cerco) e explode sozinha quando enche. Para ter "fúria disponível" e "combar na fúria", ela precisa virar algo que o jogador **ativa**:

- Enche ao **apanhar** (como hoje, mas também 1×1, com taxa menor) e ao **bater** (pouco). No cerco, enche mais rápido (mantém o espírito anti-gank).
- Cheia: fica **pronta** (evento novo `furyReady`), sem expirar.
- Tecla **B** (livre hoje; F é bloquear) ativa: a explosão atual (`furyBurst`, derruba quem está perto) + **modo fúria por 6 s**: armadura que já existe, +15% de dano, golpes com hitstop maior. Evento `furyStart` / `furyEnd`.
- Contador de combo na sim (`furyCombo`, zera com 1,2 s sem acertar) para o cliente saber o número exato, também no snapshot (`codec.ts`, sobe `PROTOCOL_VERSION`).
- Bots: usam a fúria quando estão cercados ou com vida baixa e um alvo perto (em `bots.ts`).
- Testes na sim: enche, fica pronta, ativa só cheia, dura 6 s, combo conta e zera, explosão derruba quem está perto.

**Decisão para o Pedro:** manter a explosão automática no cerco (como hoje) **e** adicionar a ativação manual, ou trocar tudo para manual? Recomendo **trocar para manual**: um botão só, fácil de entender, e o momento "FÚRIA PRONTA" vira a recompensa.

## Fase 5 — combo na fúria (o pico de dopamina)

- Cliente, no evento `hit` com atacante = você e fúria ativa:
  - `furyHit` com `pitch = 2^(combo/12)` (sobe meio tom por acerto, até 8);
  - stinger no 3º, 5º e 8º;
  - pulso de câmera (zoom 2% + tremida 80 ms), contador "×N" no HUD que cresce e treme;
  - overlay vermelho na tela inteira durante a fúria (o vermelho do "morrendo" fica só nas bordas, para não confundir).
- Nocaute na fúria: 150 ms de silêncio (ducking total) → `furyKo` + câmera lenta de 300 ms só no cliente (escala do tempo de animação, não da sim).
- Fim da fúria: `comboBreak` (som que "desliga") + overlay sai em fade.

### Rajada da fúria ("muda muda" à nossa moda)

Pedido do usuário: no combo da fúria, aquele efeito de rajada de socos com grito repetido, estilo anime. Não copiamos o áudio nem o bordão de nenhuma obra; fazemos um **original nosso**, de torcida:
- A partir do **4º acerto seguido** na fúria, os golpes viram **rajada**: o som de cada soco encurta e acelera (até ~12 por segundo), com um grito sintetizado em cima repetindo uma sílaba curta da casa, tipo **"TOMA! TOMA! TOMA!"** (ou "VAI! VAI! VAI!"), voz grave com distorção, cada repetição um pouco mais aguda.
- Fecha com um grito final longo (**"TOMAAAA!"**) + o golpe que joga o alvo longe, e o silêncio de 150 ms antes do impacto.
- Visual junto: várias "sombras" de punho (rastro) na frente do personagem, linhas de velocidade nas bordas e onomatopeia grande na tela ("POW POW POW") no estilo HQ que o jogo já usa.
- Voz: primeiro sintetizada (formantes no WebAudio, como o `shout` atual); se ficar fraca, gravar a nossa própria voz/torcida e trocar o sample sem mudar a API.

## Fase 6 — os outros picos (mesma base, baixo custo)

- **Nocaute que você deu**: "ding" de recompensa + ícone de caveira no centro por 0,6 s + dinheiro `+$` com som de caixa (já existe `buy`).
- **Sequência de nocautes** (2, 3, 5 sem morrer): anúncio por voz sintetizada / cântico de torcida cada vez maior ("DOIS!", "TRÊS!", "IMPARÁVEL").
- **Esquiva perfeita / parry**: já têm som; somar câmera lenta de 120 ms e um flash branco nas bordas.
- **Dominação**: barra enchendo com tom subindo; capturada = estádio explodindo (torcida + fogos que já temos).
- **Hit marker** no centro da mira a cada acerto (X branco; vermelho se foi crítico/fúria).
- **Música adaptativa** (`music.ts`): camada de percussão entra quando há briga perto, camada pesada na fúria, tudo cai quando está morrendo (só o coração).

---

## Ordem e tamanho

| Fase | O que entrega | Tamanho |
|---|---|---|
| 1 | Base de áudio (barramentos, loops, pitch, limite, opções) | médio |
| 2 | Morrendo (alarme, coração, tela) | pequeno |
| 3 | Cura (alívio) | pequeno |
| 4 | Fúria manual na sim + bots + rede | médio/grande — **precisa da decisão** |
| 5 | Combo na fúria (som subindo, tela vermelha, contador) | médio |
| 6 | Outros picos (nocaute, sequência, hit marker, música) | médio |

Fases 1–3 não dependem da decisão e podem começar já. A 5 depende da 4.

## Como testar

- Testes puros: histerese do "morrendo", cálculo do pitch do combo, regras da fúria na sim (`packages/shared/test`).
- No navegador: cena de teste com bots (perder vida até o alarme, curar, encher a fúria, combar), gravando um GIF para conferir sincronia de som e tela.
- Desempenho: 20 bots brigando com tudo ligado continua acima de 60 fps; nenhum som passa do limite de cópias.
