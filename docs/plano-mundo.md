# Plano: refinar o mundo

Objetivo: o estacionamento do Castelão tem que parecer um **dia de clássico em Fortaleza à noite**, não uma maquete. Quem entra precisa entender em 2 segundos onde está a sua sede, onde está a do rival e onde a briga acontece. Hoje o mundo é feito de caixas procedurais (`apps/web/src/game/scene.ts`), com poucos detalhes, e destoa dos lutadores anime (VRoid).

Regras do projeto que valem aqui:
- **Só desktop**, mas com orçamento. O mundo parado é fundido por material (`mergeStatic`) e a qualidade desce sozinha abaixo de 50 FPS (`quality.ts`). Meta: mundo com **≤ 150 draw calls** e **60 FPS no nível 2** (pixelRatio 1, com sombra) numa GPU integrada.
- **A colisão mora no `packages/shared/src/map.ts`**: cliente e servidor geram o mesmo mapa pela seed. Peça que bloqueia passagem muda o jogo e exige deploy do servidor junto. Por isso cada item abaixo é marcado **[visual]** (só cliente) ou **[jogo]** (muda colisão ou layout).
- O layout de 150 × 80 m, as 3 praças e as 2 sedes ficam como estão. Este plano é de acabamento, não de mapa novo.
- **Sem marcas reais**: nada de carro com modelo reconhecível, patrocinador ou escudo oficial. Tudo genérico, mas com cara de Fortaleza.

---

## 0. Direção de arte (antes de tudo, 1 dia)

Fechar a cara do mundo para casar com os lutadores anime:
- **Estilo**: cel-shading igual ao MToon dos lutadores, com cor chapada, sombra em duas faixas e contorno escuro nas peças grandes. O `toonifyScene` já existe; o trabalho é ajustar as rampas para combinar com o MToon.
- **Paleta**: céu azul-marinho, asfalto quase preto azulado, luz de poste âmbar (sódio), refletor do estádio branco-frio. As cores dos times são as únicas saturadas da cena, para a torcida "pintar" o mapa.
- **Referência**: uma prancha no Claude Design com 6 a 8 quadros (estacionamento, fachada da sede, interior, barraca de espetinho, fileira de carros, Castelão ao fundo). Ela serve de alvo para todas as fases.

## 1. Luz e atmosfera (maior ganho por esforço) [visual]

O mundo parece maquete principalmente por causa da luz chapada.
- **Poças de luz dos postes**: um decal radial no chão embaixo de cada poste, aditivo e âmbar, em vez de luz real (custo quase zero, instanciado). O cone de luz atual fica mais sutil.
- **Brilho do Castelão**: refletores com halo (sprite aditivo) e névoa clara subindo atrás da arquibancada. O céu ganha o gradiente do estádio.
- **Janelas e letreiros emissivos**: quiosques, barracas e a fachada das sedes com faixas que acendem. Sem luz real; só material emissivo, que já sai bem com o toon.
- **Asfalto molhado nas poças**: manchas com roughness baixo que refletem o céu e as poças de luz (fake, por textura e envMap pequeno).
- **Bloom leve** (opcional, só nos níveis 0 e 1 de qualidade): faróis, letreiros e sinalizadores "estouram". É o único item que mexe no pipeline de render; medir o custo antes de manter.
- **Sombra**: o raio da sombra hoje cobre ±50 m. Avaliar se uma cascata segue a câmera (mais nítida perto do jogador).

## 2. Carros [visual + jogo pequeno]

Hoje: 4 tipos extrudados (carroceria, vidro, teto, rodas), com cor sorteada.
- **Kit de modelos low-poly CC0** (mesmo pipeline do `fighter.glb`: `scripts/build-models.mjs`, meshopt), com 6 silhuetas genéricas brasileiras: hatch popular, sedã, picape pequena, van tipo lotação, SUV e mototáxi (moto parada). Uma geometria por tipo, instanciada, com a cor por instância. **[visual]**
- **Detalhe que conta história**: placa (textura com letras sorteadas), bandeirinha do time no retrovisor de alguns carros, adesivo de torcida no vidro traseiro, um ou outro amassado, carro com porta-malas aberto e isopor. **[visual]**
- **Ônibus das torcidas**: pintura nas cores do time com faixa "CARAVANA", em vez da cor lisa. **[visual]**
- **Juice**: quem é arremessado contra um carro dispara o alarme (pisca-alerta + sirene curta) e o carro balança. O evento de impacto já existe no FX; aqui é só reação visual e sonora. **[visual]**
- Colisão: os tipos novos precisam caber nas caixas atuais (`hw 0.95 × hd 2.2`). A moto e a van ganham caixa própria. **[jogo]**

## 3. Sedes [visual]

A sede é onde o jogador nasce, cura e compra; tem que ter orgulho de torcida.
- **Fachada**: escudo genérico do time pintado grande na parede (com `initialsOf` e as cores, como no Login), portão de enrolar com grafite, faixa "SEDE" iluminada, bandeiras penduradas em varal na entrada.
- **Interior**:
  - bandeirão do teto até o chão no fundo;
  - mural de grafite;
  - estante de troféus (genéricos);
  - churrasqueira de tambor, com brasa emissiva e fumaça leve;
  - freezer de bebida (emissivo);
  - TV de tubo ligada (tela piscando);
  - faixas de "desde 19xx".
  Os móveis atuais (`sofa`, `mesa`, `engradados`) ganham versão modelada.
- **Leitura das zonas**: loja, cura e ponto de captura do bandeirão marcados no chão com pintura e luz da cor do time. Assim fica claro onde ficar sem ler o HUD.
- **Arredores**: pichações do time nos muros perto da própria sede; a 20 m da sede, o chão já começa a ter fitas e copos da cor do time.

## 4. Rua e adereços [visual, alguns jogo]

Kit de adereços instanciados, espalhados pela seed. O mesmo layout para todos; não precisa ir para o servidor se não colidir.
- **Comércio de jogo**:
  - carrinho de espetinho com fumaça e brasa;
  - isopor de ambulante;
  - barraca de camisa pirata (cabide com camisas genéricas);
  - pipoqueiro.
  Os quiosques atuais ganham toldo de lona listrado e letreiro pintado à mão ("ESPETINHO DO ZÉ", "CERVEJA GELADA"). **[jogo** quando substituir uma barraca, **visual** quando for decoração encostada na parede**]**
- **Chão**: meio-fio e calçada nas bordas, canteiros com grama nos coqueiros, faixas de pedestre, manchas, tampas de bueiro, copos, latas, papel picado. Tudo em decal ou instância, sem colisão. **[visual]**
- **Sinalização**: placas de trânsito genéricas, cones, cavaletes da PM e grade de contenção (já existe a `barreira`; ganha modelo e listras). **[visual]**
- **Fiação**: postes ligados por fios (linha com catenária). É um detalhe barato que dá muita "cidade brasileira". **[visual]**
- **Outdoor**: dois painéis com anúncios genéricos fictícios iluminados, virados para a esplanada. **[visual]**

## 5. Castelão e horizonte [visual]

- Silhueta do estádio com arcos, refletores nos mastros e a torcida como faixa de pontos coloridos animados na borda (textura com ruído, sem geometria).
- Fogos e sinalizadores de vez em quando atrás da grade: partícula simples, nas cores dos dois times.
- Prédios baixos e coqueiros recortados no horizonte leste-oeste (cartões 2D com a névoa), para não parecer que o mundo acaba no muro.
- Som ambiente: cântico distante do estádio, que sobe quando alguém captura bandeirão. O `music.ts` e o `sfx.ts` já existem.

## 6. Vida no mapa [visual]

- **Torcedores NPC atrás da grade e nas sedes**: low-poly ou cartões instanciados, pulando e agitando bandeira. Não entram na briga.
- **Fumaça colorida** de sinalizador saindo da sede de quem está com mais praças (mostra o placar no mundo).
- **Cachorro de rua e urubus no poste**: easter egg barato, só animação de idle.

## 7. Desempenho e verificação (vale para todas as fases)

- Antes e depois de cada fase, a mesma tomada `world` da cena de teste: 20 lutadores e câmera de jogo. Registrar FPS, draw calls (`renderer.info`) e memória de textura.
- Tudo o que é parado passa pelo `mergeStatic` ou vira `InstancedMesh`. Texturas em atlas por kit (carros, adereços, sedes).
- **LOD**: carros e adereços a mais de 40 m viram caixa colorida (ou somem, se forem pequenos).
- O nível 3 de qualidade (sem sombra) também desliga decais de luz, bloom e fumaça.

---

## Ordem sugerida

| # | Fase | Esforço | Por quê |
|---|------|---------|---------|
| 1 | 0. Direção de arte | 1 dia | Evita refazer modelos depois |
| 2 | 1. Luz e atmosfera | 2–3 dias | Maior salto visual sem modelar nada |
| 3 | 3. Sedes | 3–4 dias | Identidade da torcida; onde o jogador passa mais tempo parado |
| 4 | 2. Carros | 3 dias | O objeto que mais se repete no mapa |
| 5 | 4. Rua e adereços | 3–5 dias | Densidade e "cara de Fortaleza" |
| 6 | 5. Castelão | 2 dias | Moldura do horizonte |
| 7 | 6. Vida no mapa | 2 dias | Polimento final |

## Decisões em aberto

1. **De onde vêm os modelos**:
   - kits CC0 (Kenney, Quaternius, Poly Pizza): rápido, mas genérico;
   - modelados por encomenda: coerente, mas custa;
   - procedural melhorado: sem asset, mas com teto baixo.
   Recomendação: CC0 para carros e adereços, e sede feita aqui mesmo com peças procedurais e texturas pintadas (é o que tem mais identidade).
2. **Bloom**: aceitar um passe de pós-processamento (mais bonito, ~1–2 ms) ou ficar só no emissivo.
3. **Adereços que colidem**: entram na fase 4 ou ficam todos sem colisão para não mexer no servidor agora.
