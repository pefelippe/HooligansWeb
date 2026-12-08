# Plano: personagens arcade estilo HQ

Objetivo: o torcedor tem cara de personagem de quadrinho. Tem traço de nanquim grosso, cor chapada, sombra colorida e proporções exageradas (cabeça, mãos e pés maiores). O rosto reage à luta. Dá para reconhecer qualquer um de longe, e a customização é ampla sem sair do estilo. O mundo acompanha o mesmo traço, para o boneco não parecer colado num cenário realista.

Tudo aqui é **só cliente** (`apps/web`) e cosmético. A hitbox, o sim e o snapshot não mudam. O visual viaja no ticket e no roster (`protocol.ts`, `match.ts`, revalidado em `apps/game/src/index.ts`), então opção nova não muda `PROTOCOL_VERSION`. Ela só precisa passar em `validateVisual`.

> O diagnóstico abaixo foi tirado do código, não de screenshot. A Fase 0 confirma cada hipótese antes de mexer.

## Status (2026-12-08)

Conferido em screenshots do Chrome headless (página de teste com 6 lutadores, close, rosto e distância de jogo), não numa partida de verdade.

- **Fase 1:** `game/toon.ts`. Sombra de 2 tons matizada (`SHADE`) no lugar da rampa cinza, aro de luz por time (`RIM_ALLY`/`RIM_ENEMY` em `character.ts`), contorno com espessura fixa na tela (`OUTLINE_SCREEN`), normais suavizadas para a casca do corpo (`smoothOutlineNormals`, calculadas ao carregar e não no `build-models.mjs`). Cabelo, barba e acessórios do boneco glTF agora também têm contorno. O traço do inimigo continua vinho, e o aro vermelho reforça o time.
- **Fase 2 (parcial):** ossos de cabeça, mãos e pés maiores (`CARTOON`). Sobrancelhas de nanquim no lugar da malha `Eyebrows` do modelo, com expressão por estado (brava atacando, levantada apanhando, caída no chão). Boca e olhos expressivos ainda não.
- **Fase 0:** decisão registrada: mantém o Superhero_Male e exagera por escala de ossos. A folha de estilo é a seção "Princípios" abaixo. Os screenshots de antes e depois saíram da página de teste, não ficaram no repo.
- **Fase 3:** cabelos e barba modelados do próprio pacote CC0 do Quaternius (`Hairstyles/Origin at 0`), exportados para `public/models/hair.glb` (94 KB) pelo `build-models.mjs`. Usados em `curto` (SimpleParted), `coque` (Buns), `longo` (Long) e barba `cheia` (Beard). Os outros cortes continuam procedurais (o pacote grátis só tem esses), e sem o glb tudo volta ao procedural.
- **Fase 4:** opções novas em `visual.ts`: camisa `mangaLonga` e `semCamisa`, `sobrancelha` (normal, grossa, fina, levantada, monocelha), `pintura` (listras, meio a meio, máscara, nas cores do time), `corTenis` (7 cores; antes era sorteado pelo id) e `extra` (cachecol, munhequeiras, bandeira nas costas). Editor em 4 abas (Corpo, Cabelo, Rosto, Roupa), com o enquadramento definido pela aba (`tabFraming`). Perfil antigo abre igual com os padrões novos (teste em `visual.test.ts`). Os bots também sorteiam as opções novas.
- **Fase 5 (parcial):** `toonifyScene` troca os materiais PBR do cenário por toon com a mesma cor e textura. O passe de pós (traço por borda e retícula) não foi feito.
- **Fase 6 (parcial):** squash & stretch no hitstop; estrelinhas girando na cabeça de quem está caído, no chão, nocauteado ou com a guarda quebrada. Linhas de velocidade e poeira não foram feitas.
- **Guarda-roupa zoeira (2026-12-08, segundo pedido):**
  - Em `visual.ts`, o `acessorio` foi dividido em `chapeu`, `oculos` e `pescoco`, e entraram as chaves `baixo`, `corBaixo`, `estampaBaixo`, `meia`, `calcado`, `mao`, `corMao` e `corChapeu`. Protocolo v15.
  - Novas camisas: jaqueta, aberta, cropped e abadá. Novos extras: mochila, pochete, boia e asas.
  - A peça de cima mantém a cor da torcida; as outras têm cor livre.
  - O perfil antigo converte `acessorio`. O `randomVisual` mantém os sorteios antigos (fixados em teste). O botão "Sortear zoeira" exagera.
  - O desbloqueio por nível está pronto, mas desligado: `UNLOCKS_PLANEJADOS` + `PECAS_NOVAS_POR_NIVEL = false`.
  - Roupas, estampas, meias e calçados são pintados no shader (`Outfit` em `fighterModel.ts`).
  - Peso alto vira obeso de verdade (`uFat`).
  - Chapéus, óculos, pescoço, mãos e costas estão em `game/wardrobe.ts`: cada peça é uma malha só, com cor por vértice e um material por lutador.
  - Medido com 40 lutadores com tudo equipado: 7,0 ms e 953 draw calls (sem peças: 6,1 ms e 673).
  - O editor tem 7 abas, com enquadramentos de chapéu, pernas e mãos.
  - Limites: o caminho VRM não tem acessórios, e o boneco provisório (sem glb) só ganha chapéu e óculos.
- Nome, vida e seta sobem para quem passa de 1,75 m (a cabeça maior cobria a barra).
- A bandeira nas costas cai 60% pela gravidade a cada quadro (presa rígida ao peito, abria um vão quando a guarda inclinava o tronco).
- **Falta:** boca e olhos expressivos, passe de pós do cenário, linhas de velocidade e poeira, cortes modelados para o resto, teste numa partida real e medição de FPS com o máximo de lutadores.
- Visto no teste: kit preto (time 0) com traço preto quase some no próprio corpo; o aro claro ajuda, mas vale um traço interno mais claro ou camisa com mais detalhe.

Números para afinar olhando a tela: `SHADE`, limiar `0.52` e `OUTLINE_SCREEN` em `toon.ts`; `RIM_*`, `CARTOON` e `BROW` em `character.ts`.

---

## Como está hoje

- **Corpo:** um único `Superhero_Male` do Quaternius (`scripts/build-models.mjs` → `public/models/fighter.glb`). Texturas e UVs saem, e a roupa é pintada no shader por faixas de altura da pose de ligação (`OUTFIT`, `COLLAR` em `fighterModel.ts`). Os sliders de altura, peso e músculo moldam a malha no vertex shader (`SHAPE_GLSL`).
- **Barba e cabelo raspado** são pintados na pele por máscaras medidas no Superhero_Male (`FACE_GLSL`). Volumes de cabelo, barba e acessórios são montados com esferas, toros e caixas em `character.ts` (linhas ~550–940).
- **Toon:** `MeshToonMaterial` com rampa cinza de 3 tons `[95,175,255]`.
- **Contorno:** casca invertida empurrada 0,012 m pela normal (`OUTLINE_WIDTH`), escura para aliado e vinho para inimigo.
- **Mundo:** `MeshStandardMaterial` (PBR), sombra PCF suave e neblina.
- **HQ que já existe:** onomatopeias "POW!" e números de dano (`fx.ts`). Não refazer.
- **Customização:** 10 tons de pele, 15 cabelos, 10 barbas, 3 camisas, 6 acessórios e 3 sliders, em 3 abas (`VISUAL_TABS`).

## Por que provavelmente está feio (hipóteses)

1. **Contorno some na câmera do jogo.** 0,012 m no mundo dá menos de 1 px de longe. Sem linha de tinta não existe HQ. Além disso, a casca invertida racha onde a normal é dura.
2. **A sombra é cinza e escura.** A rampa multiplica a cor por ~37%, e na pele isso vira barro. HQ usa sombra matizada (pele → tom avermelhado/roxo), não preta.
3. **Toon dentro de um mundo PBR.** Dois estilos brigando: o boneco parece adesivo.
4. **Peças primitivas.** Cabelo de esfera e barba de casca leem como "programador fez", não como "artista desenhou".
5. **Rosto sem expressão.** Num estilo quadrinho, metade do carisma está no olho, na sobrancelha e na boca.
6. **Proporção realista.** O corpo de super-herói tem cabeça pequena para arcade e lê mal de cima.

## Princípios de estilo (folha de estilo)

- **Tinta:** contorno preto de espessura constante na tela (2–3 px a 1080p), um pouco mais grosso na silhueta do que nas linhas internas.
- **Cor:** chapada, saturada, com 2 tons por material (luz/sombra) e sombra matizada. Brilho especular só como "pincelada" no cabelo e no tênis.
- **Proporção:** cabeça ~1,3×, mãos e pés ~1,25×, ombros largos e cintura fina. Os sliders continuam valendo por cima disso.
- **Leitura de time:** a cor do time domina a camisa. O inimigo mantém o sinal vinho (aro/rim) mesmo com o traço global preto.
- **Paletas curadas:** cada slot de cor é uma lista fechada (enum), não RGB livre. Isso mantém tudo bonito junto e facilita validar.
- Vocabulário de HQ genérico (nanquim, retícula, cor chapada, onomatopeia), sem copiar o visual de nenhum jogo específico.

---

## Fase 0 — Linha de base e decisão do corpo

- Screenshots padronizados: lobby/editor (`CharacterPreview`), jogo a 1080p na câmera normal, 8 bonecos no lab (`tools/combat-lab`). Servem de antes e depois para cada fase.
- Folha de estilo de uma página: paleta, rampa, espessura de traço, proporções e 3 bonecos de referência desenhados ou montados.
- **Decisão do corpo**, que bloqueia o resto. Muita coisa está presa à malha exata do Superhero_Male: `OUTFIT`, `COLLAR`, `FACE_GLSL`, `HEAD_FIT`, `SKINNED_GRIP` e a sonda de impacto em `hand_l/hand_r/spine_03`.
  - **Recomendado:** manter a malha e exagerar a proporção **escalando ossos** (cabeça, mãos, pés) no esqueleto. As máscaras usam `vBind` (pose de ligação), então sobrevivem. O cabelo está no osso da cabeça e cresce junto.
  - Opcional depois: `Superhero_Female` (já em `assets-src`, mesmo esqueleto UE) como segundo corpo. Exige medir `OUTFIT`/`FACE` de novo para ela.
  - Malha nova feita do zero fica fora deste plano.

**Pronto quando:** screenshots de antes salvos, folha de estilo aprovada e decisão do corpo registrada aqui.

## Fase 1 — Traço e sombra

Esta fase tem o maior ganho visual pelo menor custo.

- **Contorno em espaço de tela:** empurra a casca pela normal no clip space (ou escala pela profundidade), com espessura em pixels. Fica constante perto e longe.
- **Normais suavizadas para o contorno:** gera no `build-models.mjs` um atributo de normal média por posição (welded), usado só pela casca, para ela não rachar.
- Contorno nas peças de cabelo e acessório também (hoje só peças com raio > `OUTLINE_MIN_RADIUS`).
- **Rampa nova:** 2 degraus com borda nítida e cor de sombra por material (uniform `uShadeTint`), sem multiplicar por cinza.
- **Rim light** (Fresnel) fino: claro nos aliados e vinho nos inimigos. Substitui o contorno vinho como sinal de time.
- Tudo via `onBeforeCompile` que já existe em `bodyMaterial` e em `mat()`.

**Pronto quando:** traço visível de 2–3 px a 1080p em toda distância de jogo; pele sem tom de barro; aliado e inimigo distinguíveis em screenshot P&B; mesmas draw calls por lutador de hoje.

## Fase 2 — Proporção e rosto expressivo

- Escala de ossos (cabeça, mãos, pés, leve alargamento de ombro) aplicada uma vez no clone, por cima de `bodyShape`. O `head` atual (cabeção para baixinhos) passa a somar com isso.
- Verificar e reajustar `HEAD_FIT`, `SKINNED_GRIP` (arma na mão maior) e o `impact` medido em `prepare()`.
- **Rosto em atlas:** olhos, sobrancelhas e boca desenhados num atlas pequeno (canvas ou PNG) e aplicados num decal/plano no osso da cabeça, ou no shader do rosto. O traço é de tinta e as expressões trocam pelo estado do lutador:
  - neutro/guarda, ataque (dente cerrado), apanhando (olho fechado/"X"), KO (espiral/"X X"), vitória (sorriso), correndo (determinado).
- Piscar aleatório no neutro.
- Opções de olho e sobrancelha entram na customização (Fase 4).

**Pronto quando:** o boneco lê como personagem a 15 m; a expressão muda visivelmente ao bater, apanhar e cair; armas continuam encaixadas na mão.

## Fase 3 — Cabelo, barba e acessórios de verdade

- Modelar peças low-poly (Blender) num `accessories.glb` separado, presas ao osso da cabeça, com forma estilizada de HQ (mechas em bloco, topete pontudo, black com contorno recortado).
- **Mesmos IDs** de `VISUAL_OPTIONS` (`topete`, `black`, `dreads`…), então perfis salvos continuam válidos.
- A cor continua por material (`corCabelo`), com 2 tons e uma faixa de brilho pintada.
- Barbas cheias como volume modelado; barba rala e raspado continuam pintados (`FACE_GLSL`).
- Fallback: se o glb não carregar, o código procedural atual fica de reserva, como o boneco procedural já é para o corpo.
- Orçamento: até ~1,5k triângulos por peça e 1 draw call por peça (mesclar cabelo + acessório quando der).

**Pronto quando:** todos os 15 cabelos, 10 barbas e 6 acessórios existem como malha; nenhuma peça atravessa a cabeça em idle, soco ou rolamento; o fallback funciona com o glb ausente.

## Fase 4 — Customização ampla

Mais opções, todas dentro da folha de estilo:

- **Camisa:** cortes (lisa, listrada, regata, gola polo, manga longa, sem camisa) e estampas (faixa diagonal, xadrez, número grande), sempre nas cores da torcida.
- **Calção/calça, meião, tênis:** modelo e cor de paleta curada.
- **Rosto:** formato de olho, sobrancelha, nariz (escala), cicatriz/curativo, pintura de torcida no rosto.
- **Acessórios por slot:** cabeça, rosto, pescoço e pulso, deixando combinar (hoje é um só). Exemplos: bandeira nas costas, cachecol, pochete, munhequeira.
- **Corpo:** segundo corpo (feminino), se a Fase 0 aprovar.
- **Editor:** mais abas (Rosto, Roupa, Acessórios), botão de aleatório que respeita a paleta e preview girando com a expressão trocando.

Pontos que cada opção nova precisa alcançar:

- `VISUAL_OPTIONS`, `DEFAULT_VISUAL` e a migração legada em `visual.ts`
- `validateVisual` (API em `/profile/visual` e servidor do jogo)
- `randomVisual`/`visualSeed` (bots)
- `VISUAL_TABS` e `VisualEditor.tsx`, `CharacterPreview`
- `character.ts`/`fighterModel.ts` (render)
- Teste no shared: todo visual aleatório valida, todo ID antigo continua válido e acessório em slot novo migra do campo `acessorio` antigo.

**Pronto quando:** cada opção nova aparece no editor e no jogo; perfis antigos abrem iguais; testes do shared passam.

## Fase 5 — Mundo no mesmo traço

- Trocar `MeshStandardMaterial` do cenário por toon com a mesma rampa matizada (ou Lambert com degrau), mantendo as texturas (asfalto, lataria).
- **Passe de pós (opcional, por qualidade):** traço por borda de profundidade/normal para o cenário e retícula (halftone) nas sombras. Entra como nível novo em `QUALITY_LEVELS`; no nível baixo fica só o contorno de casca.
- Neblina e luzes ajustadas para paleta noturna saturada (roxo/azul com amarelo dos postes).

**Pronto quando:** boneco e cenário parecem do mesmo jogo nos screenshots; FPS no nível 0 não cai mais que 10% no lab com 8 lutadores.

## Fase 6 — Suco arcade

- Squash & stretch no impacto (escala rápida no osso do tronco por 3–4 frames).
- Impact frame: 1–2 frames do alvo em silhueta chapada (branca/preta) no golpe pesado, usando o `HitMaterial` existente.
- Linhas de velocidade no sprint e no dash; poeira em desenho chapado no pouso.
- Pose de KO exagerada com estrelinhas/passarinhos girando.
- Integrar com as onomatopeias que já existem em `fx.ts` (não duplicar).

**Pronto quando:** golpe pesado, KO e pouso têm cada um um efeito visual próprio, sem aumentar o tick nem o p95 de frame.

---

## Orçamento e checagens

- Draw calls por lutador: hoje corpo + peças + contorno. Meta: no máximo +2 depois de todas as fases.
- FPS do cliente com o máximo de lutadores na tela, em cada `QUALITY_LEVELS`, medido no lab antes e depois de cada fase.
- Peso de download: `fighter.glb` (~1 MB hoje) + `accessories.glb` + atlas, no total abaixo de 3 MB.
- Leitura de time: screenshot P&B, aliado e inimigo distinguíveis.

## Riscos

- **Escalar ossos** pode desalinhar arma, `HEAD_FIT` e o `impact` medido. Medir de novo em `prepare()` depois da escala.
- **Contorno em clip space** engrossa demais em close (editor). Limitar a espessura por distância.
- **Pós-processamento** custa caro em máquina fraca. Por isso fica só no nível alto, com o auto-downgrade que já existe.
- **Modelar peças** é trabalho de arte, não de código. Se não houver artista, a Fase 3 pode usar pacotes CC0 estilizados e adaptar, ou melhorar as primitivas (mais segmentos, contorno, formas recortadas) como paliativo.
- Opções novas com perfis antigos: toda chave nova precisa de default e migração.

## Fora do escopo

- Corpo novo modelado do zero.
- Loja de cosméticos e desbloqueio por nível (o `FREE_SHOP` está ligado). Vem depois da Fase 4, reaproveitando `nivelMin`.
- Animações novas além das do Quaternius que já estão no `fighter.glb`.
- Mudanças de hitbox ou de gameplay por visual.
