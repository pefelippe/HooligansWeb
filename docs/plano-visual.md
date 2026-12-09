# Plano: bonito, leve e DIVERTIDO

Prioridade do usuário (2026-12-09): **60 fps sempre, leve, simples, divertido, dopamina.** Beleza só entra se for barata e se ajudar a diversão: ler a briga, sentir o golpe, querer jogar de novo. Nada de efeito caro "porque é bonito".

## Princípios

1. **60 fps é regra, não meta.**
   - **Orçamento fixo:** menos de 250 draw calls, menos de 300 mil triângulos na tela e frame de no máximo 12 ms num notebook de placa integrada.
   - **Sem pós-processamento de tela cheia:** nem sombra de contato (AO), nem contorno por borda, nem blur. Brilho falso (sprite que soma luz) no lugar de bloom.
2. **Cor e clareza antes de detalhe.**
   - **Paleta forte, céu bonito e sombra limpa** valem mais que textura de alta resolução.
   - **Ler o jogo:** o jogador tem que enxergar inimigo, aliado, dominação e item a 40 m de primeira.
3. **Juice: todo golpe, nocaute e captura explode na tela**, ligado ao plano de som (`plano-dopamina.md`). É barato e é o que diverte.
4. **Simples de manter.**
   - **Kit de peças pequeno e reaproveitado:** tudo instanciado.
   - **Downloads:** poucos pacotes CC0, sempre com seu ok antes de cada um.

## Bibliotecas

- **`three`:** o que já temos, mais o `Sky` e o `InstancedMesh` que já vêm nele.
- **`@gltf-transform` + `meshoptimizer`:** já instalados; usados para comprimir o kit de modelos.
- **`lil-gui`:** só no modo de desenvolvimento, para acertar cor e luz ao vivo.
- **Não instalar:** `postprocessing`, `n8ao` ou KTX2. Ficam de fora enquanto não houver folga comprovada de fps.

---

## Os 12 passos

### A. Medir e garantir o fps (antes de qualquer enfeite)

**1. Prints e fps de 4 cenas fixas**
- **O quê:** um modo `?shot=orla|centro|sede|heli` com câmera fixa, que tira print e mede fps e draw calls no Chrome sem janela.
- **Onde:** `apps/web/src/game/engine.ts` e `apps/web/scripts/shots.mjs` (novo).
- **Pronto quando:** cada passo depois mostra antes e depois, com o custo junto.

**2. Cortar o que pesa hoje**
- **O quê:**
  - Medir draw calls e triângulos (`renderer.info`).
  - Juntar o que ainda está separado e instanciar postes, árvores, carros parados, barracas e bancos.
  - Sombra: o mapa de sombra segue o jogador num raio pequeno, e no helicóptero a sombra simplifica.
  - `pixelRatio` 2 só nas telas pequenas, para não virar supersampling caro em tela grande.
  - Tirar a profundidade logarítmica: o chão passa a ter camadas com folga de 2 cm, e o mapa continua sem piscar.
- **Onde:** `scene.ts` (`cityGround`, `decorPiece`, `mergeStatic`), `quality.ts` e o construtor do renderizador no `engine.ts`.
- **Pronto quando:** 60 fps estáveis na cena mais pesada, com o notebook de placa integrada no nível médio.

**3. Painel de ajuste ao vivo**
- **O quê:** `lil-gui` com `?dev` para hora do dia, cores, névoa e exposição, mais o contador de fps e draw calls.
- **Onde:** `apps/web/src/game/devPanel.ts` (novo).
- **Pronto quando:** dá para acertar o visual em minutos, sem recompilar.

### B. Cor e luz: o salto grátis

**4. Cor de cinema**
- **O quê:** tone mapping ACES, saída em sRGB e texturas de cor marcadas como sRGB. Não custa um frame e tira o aspecto lavado.
- **Onde:** o renderizador no `engine.ts` e as funções de textura do `scene.ts` e do `carViews.ts`.
- **Pronto quando:** o print fica com mais contraste e mais cor sem mexer em nenhum material.

**5. Céu e hora do dia**
- **O quê:**
  - `Sky` do three com **fim de tarde** como padrão: sol baixo alaranjado, sombra longa e névoa quente.
  - A **noite de jogo** continua como opção, com estádio e postes acesos.
  - Um **reflexo do céu** gerado uma vez só, no carregamento, para lataria e vidro brilharem sem custo por frame.
- **Onde:** `apps/web/src/game/sky.ts` (novo) e `buildScene` no `scene.ts`.
- **Pronto quando:** o print da orla no pôr do sol vira imagem de divulgação, e o fps não muda.

**6. Paleta de Fortaleza e leitura da briga**
- **Paleta:** fachadas em cores fortes de Fortaleza (amarelo, azul piscina, verde água, rosa, terracota) e chão em tons neutros, para os lutadores saltarem na tela.
- **Leitura da briga:**
  - cada torcida com cor bem distinta na roupa e no contorno do boneco;
  - aliado com contorno da cor do time, inimigo em vermelho.
- **Dominações:** um anel de luz no chão, visível de longe.
- **Onde:** `scene.ts` (paleta de `predioMat`, `lojaMat`, `CASA_CORES` no shared só se for cor), `fighterModel.ts`/`toon.ts` (contorno pelo time) e o marcador das dominações.
- **Pronto quando:** num print com 10 bots brigando dá para dizer em 1 segundo quem é de qual time.

### C. Juice: dopamina na tela (barato e o que mais diverte)

**7. Golpe que se sente**
- **O quê:**
  - faísca e poeira instanciadas no impacto;
  - número de dano saltando (amarelo comum, vermelho na fúria);
  - tremida de câmera proporcional ao golpe;
  - pausa curta no impacto (hitstop, que já existe) também na câmera;
  - lutador piscando branco 1 frame ao apanhar;
  - rastro do golpe pesado.

  Tudo com pool de partículas, sem criar objeto por golpe.
- **Onde:** `apps/web/src/game/fx.ts` (o que já existe) e `engine.ts` (eventos `hit`).
- **Pronto quando:** bater em alguém é gostoso, e 20 bots brigando não derrubam o fps.

**8. Nocaute, sequência e captura viram festa**
- **Nocaute:** câmera lenta de 0,3 s só no cliente, onomatopeia de HQ grande ("KABUM!") e o boneco voando com rastro.
- **Sequência de nocautes:** letreiro crescendo ("DUPLO!", "TRIPLO!", "IMPARÁVEL!") com a torcida gritando.
- **Dominação:**
  - a barra enche com o tom do som subindo;
  - ao capturar, explodem fogos e confete da cor do time (os fogos já existem);
  - o letreiro "ESTAÇÃO É NOSSA!" aparece.
- **Dinheiro:** `+$` voando até o contador.
- **Onde:** `fx.ts`, `engine.ts` e `Game.tsx` / `hud.css`. Os letreiros são CSS, de custo quase zero.
- **Pronto quando:** dá vontade de nocautear só para ver o efeito.

**9. Veículos divertidos**
- **O quê:**
  - fumaça e poeira na arrancada e na derrapagem;
  - marca de pneu que some com o tempo;
  - faísca ao raspar em parede;
  - explosão com peças voando quando destrói;
  - helicóptero levantando poeira e folhas do chão;
  - tanque com coice e fumaça no tiro.
- **Onde:** `carViews.ts` e `fx.ts`.
- **Pronto quando:** dirigir mal fica divertido de ver.

### D. Cidade bonita e leve

**10. Prédios com cara de Fortaleza, sem pesar**
- **O quê:** um kit pequeno de peças instanciadas:
  - **térreo:** toldo, porta de enrolar e letreiro desenhado em canvas com nome inventado;
  - **fachada:** ar-condicionado, grade, varal;
  - **topo:** caixa d'água azul.

  As janelas ficam na textura (zero geometria) e uma janela acesa brilha à noite. Ao todo, no máximo +40 draw calls para a cidade inteira.
- **Onde:** `apps/web/src/game/facades.ts` (novo), chamado do `scene.ts`. As peças são feitas no código ou vêm do Kenney City Kit (CC0, com seu ok).
- **Pronto quando:** a rua parece Fortaleza, e o fps não muda.

**11. Veículos com modelo de verdade**
- **O quê:** modelos low-poly CC0 (Kenney Car Kit ou Quaternius), com no máximo 3 mil triângulos cada. A faixa e o escudo da torcida são pintados por cima, como hoje. Os faróis brilham com sprite, sem luz real.
- **Onde:** `apps/web/scripts/build-vehicles.mjs` (novo), `public/models/vehicles.glb` e `carViews.ts`. Se o modelo não carregar, continua a geometria atual.
- **Pronto quando:** cada veículo tem menos de 200 KB e o fps não muda.

**12. Orla, árvores e um pouco de vida**
- **O quê:**
  - coqueiros e árvores instanciados, balançando no vertex shader (custo quase zero);
  - mar com ondinha e espuma na areia, também no shader;
  - pipas no céu e jangadas balançando.

  Nada de multidão de pedestres (pesado e pouco divertido).
- **Onde:** `apps/web/src/game/vegetation.ts` e `water.ts` (novos), substituindo `coqueiro` e as árvores do `scene.ts`.
- **Pronto quando:** a orla no fim de tarde fica bonita a 60 fps.

---

## Ordem

| Bloco | Passos | Por quê |
|---|---|---|
| A | 1–3 | Garante os 60 fps e dá como medir tudo depois |
| B | 4–6 | Maior salto visual, custo zero |
| C | 7–9 | **O que mais diverte**, e é barato |
| D | 10–12 | Beleza da cidade, só com o fps sobrando |

**Recomendação:** A → B → C, olhando prints e fps no fim de cada bloco. O bloco D só depois de jogar um pouco com o C.

## Fora do plano (de propósito)

- **Efeitos de tela cheia:** pós-processamento, AO e contorno por detecção de borda; custam fps.
- **Texturas e modelos realistas:** texturas com relevo em alta resolução e prédios modelados um a um.
- **Pedestres** e um **ciclo de dia completo**.
- **Marcos modelados no Blender.** Ficam para quando sobrar fps e tempo.

## Decisões em aberto

1. **Horário padrão:** fim de tarde (recomendado) ou noite de jogo.
2. **Contorno pelo time no boneco** (aliado com a cor do time, inimigo em vermelho): sim (recomendado) ou não.
3. **Downloads:** Kenney City Kit e Kenney Car Kit (CC0), pedidos um a um, com nome e tamanho antes.
