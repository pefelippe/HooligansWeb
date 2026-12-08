# Plano: de estacionamento para cidade

Objetivo: o mapa deixa de ser só o estacionamento do Castelão e vira **um pedaço de cidade**, com cerca de **5× a área atual** e vários bairros com cara própria. Nele brigam **várias torcidas**, cada uma com a sua sede no seu bairro.

Esta é uma virada em relação à decisão de nov/2026 ("mapa menor, ~150 × 80 m, para os 10 × 10 se encontrarem rápido"). O risco principal é o mesmo de antes: **mapa grande com pouca gente fica vazio**. Por isso tamanho, número de jogadores, carros e objetivos precisam crescer juntos. Fazer só o mapa maior deixaria o jogo pior.

---

## Números

| | Hoje | Cidade |
|---|---|---|
| Área | 150 × 80 m (12 mil m²) | ~350 × 175 m (60 mil m²) |
| Torcidas por partida | 2 | 3 ou 4 |
| Jogadores | 10 × 2 = 20 | 8 × 4 = 32 (bots completam) |
| m² por jogador | 600 | ~1.900 |
| Atravessar o mapa correndo | ~25 s | ~60 s a pé, ~15 s de carro |

Mesmo com 32 jogadores, cada um tem 3× mais espaço. O que compensa é:
- **carros com carona**, que viram o jeito de atravessar a cidade;
- **objetivos que juntam todo mundo**: a praça quente roda pelos bairros, e o assalto acontece entre as sedes;
- **spawn na sede**, com a sede perto da ação do próprio bairro.

## Bairros

Cada bairro tem um papel na briga, não só um visual:

1. **Castelão e estacionamento**: o mapa de hoje vira um bairro. Tem carros como cobertura e a esplanada aberta.
2. **Centro comercial**: avenida larga, camelôs, bancas, ponto de ônibus e viaduto com passagem por baixo. Fica a céu aberto, com briga em linha reta.
3. **Orla (Beira-Mar)**: calçadão, barracas de praia, feirinha e areia (onde se anda mais devagar, e daí também a decisão sobre isso no fim). Corredor longo com coqueiros.
4. **Bairro residencial**: casas baixas, becos estreitos, lajes para subir (parkour vertical) e um campinho de terra que serve de praça.
5. **Terminal de ônibus**: plataformas cobertas, ônibus parados e passarela. Muitas quinas, briga de perto.
6. **Posto e ferro-velho**: carros batidos empilhados e oficina. Labirinto de sucata.

Cada torcida tem a sede num bairro diferente. As praças da praça quente ficam espalhadas, uma ou duas por bairro.

**Recomendação: layout fixo, desenhado à mão no nível de quarteirões.** A seed só varia os detalhes (carros, barracas, adereços). O jogador aprende a cidade, os atalhos e os "points", e isso é parte da graça. Uma cidade inteira sorteada a cada partida não deixa isso acontecer.

## Torcidas

- O código já está preparado para N facções: `TeamSide`, `PerTeam` e `TEAM_COUNT` em `combat/types.ts`. O compilador aponta o que falta.
- Hoje existem 2 torcidas (fictícias). Para 4 por partida, precisamos de pelo menos mais 2. Elas devem ser **fictícias**, com cores e nomes próprios, sem copiar torcida real.
- Rivalidades entre pares (já existe o campo `rivais`) podem dar bônus de XP ao derrubar o rival principal.
- HUD com placar para N times, cor por torcida no minimapa e sem cores relativas "aliado/rival" fixas.

## Trabalho técnico (o que não aparece, mas sem ele não roda)

1. **Colisão com grade espacial.** Hoje cada passo testa todas as caixas do mapa. Com 5× mais peças, a simulação no servidor e a predição no cliente pesam. Uma grade de 8 m resolve.
2. **Render em pedaços (chunks de ~50 m).** Fundir o cenário por pedaço, não o mundo inteiro, para o culling descartar o que está fora da tela. Prédios longe viram caixa simples (LOD). A névoa esconde o fim.
3. **Sombra que segue a câmera.** Hoje a sombra cobre ±50 m fixos no centro. Numa cidade, ela precisa acompanhar o jogador.
4. **Navegação dos bots por grafo de ruas.** Os bots de hoje andam por corredores fixos (`lanes`) e portões. Numa cidade, eles precisam de um grafo de cruzamentos com A*.
5. **Rede só com o que está perto.** O snapshot passa a mandar os lutadores a até ~80 m, mais os aliados. Com 32 jogadores numa cidade, a maioria está longe.
6. **Minimapa com zoom e mapa grande na tecla M.**
7. **Carregamento.** A cidade não pode demorar a abrir: as geometrias são geradas por código e os modelos (carros, adereços) ficam compartilhados.

## Fases

| # | Fase | Esforço | Entrega |
|---|------|---------|---------|
| 1 | Fundação | 1–1,5 sem | Grade de colisão, render por pedaços, sombra que segue, rede por proximidade, minimapa com zoom. **Nada muda para o jogador ainda**, mas o mapa grande passa a caber. |
| 2 | Cidade em blocos (greybox) | 1,5–2 sem | Ruas, quarteirões e os 6 bairros em caixas simples, sedes, praças espalhadas, grafo de ruas para os bots. Jogável e feio, para testar distâncias e diversão antes de enfeitar. |
| 3 | Várias torcidas | 1 sem | 3–4 times por partida, placar N, fila e salas com tamanho novo, 2 torcidas novas. |
| 4 | Carros com carona | 1,5–2 sem | Van da torcida (ou carros pela cidade), entrar e sair, atropelar sem nocautear, destruir. |
| 5 | Objetivos da cidade | 1 sem | Praça quente rodando pelos bairros, assalto entre sedes, aviso de "a briga está no bairro X". |
| 6 | Arte por bairro | contínuo | O `plano-mundo.md` aplicado a cada bairro, começando pelos que mais aparecem nas partidas. |

A fase 2 é o ponto de decisão. Se a cidade em blocos não estiver divertida com bots e alguns amigos, o tamanho ou os bairros são ajustados **antes** de gastar com arte.

O assalto e a arte do estacionamento (`plano-mundo.md`) continuam valendo e entram nas fases 5 e 6.

## Riscos

- **Vazio**: mitigado por mais jogadores, carros e objetivos móveis. Medir na fase 2 quanto tempo cada jogador passa sem brigar.
- **Desempenho em GPU integrada**: mitigado na fase 1. A meta de 60 FPS no nível 2 de qualidade continua.
- **Servidor**: 32 lutadores com bots e colisão em grade cabem num tick de 60 Hz, mas isso precisa ser medido na fase 1.
- **Escopo**: é o maior bloco de trabalho até agora (6–9 semanas até a arte). Cortar bairros (começar com 4) é a alavanca mais fácil.

## Decisões em aberto

1. Quantas torcidas e quantos jogadores por partida (proposta: 4 × 8)?
2. Cidade fixa desenhada ou sorteada a cada partida (proposta: fixa)?
3. Bairros inspirados em lugares reais de Fortaleza (Beira-Mar, Centro, Parangaba...) ou fictícios?
4. Areia da orla deixa mais lento?

---

## Status

- **2026-12-08 · Dominações (feito).** Praça quente e praças frias removidas. Os pontos viraram **dominações**: lugares com nome e a forma do lugar em retângulos (`ControlPointDef { id, nome, curto, area, label }`), todas valendo ao mesmo tempo (+1 a cada 10 s). No estacionamento: Estacionamento Norte, Bilheteria do Castelão, Avenida Alberto Craveiro, Barracas do Espetinho, Estacionamento Sul (pequeno: 3). Sem luz própria por dominação. Sem vitória antecipada: a briga vai até o fim do tempo. Protocolo v11.
- **2026-12-08 · Fase 1, fundação (feito).** Grade espacial de 8 m nas consultas de caixa (colisão, chão, linha de visão, travessia), com teste de equivalência contra a busca linear; tick com 40 bots no mapa grande caiu de 0,65 para 0,33 ms. Cenário fundido em pedaços de 50 m (culling por pedaço). Sombra presa à grade de texels. Servidor manda só aliados, alvo travado e quem está a até 80 m (sai a 95 m); o cliente esconde o boneco de quem saiu do snapshot em vez de descartar. B segurado mostra o mapa inteiro. v1: o `renderer.info` da cidade só dá para medir com a cidade pronta (fase 2).
- **2026-12-08 · Fase 2, cidade greybox (feito).** Mapa `cidade` (350 × 180 m, `packages/shared/src/city.ts`): três avenidas (Beira-Mar, Domingos Olímpio, Alberto Craveiro), cinco ruas, quarteirões de prédios (centro) e casas (bairro) com becos até o miolo, orla com areia e mar ao norte, Castelão ao sul fora do mapa. Lugares de Fortaleza: Praça do Ferreira (Coluna da Hora), Catedral e Mercado Central, Posto 24h, Dragão do Mar, Praça da Gentilândia, Ferro-Velho, Campinho do Bairro, Terminal da Parangaba, Lagoa da Parangaba, Estacionamento do Castelão, Ponte dos Ingleses, Feirinha da Beira-Mar, Estátua de Iracema. **Dominações (8):** Praça do Ferreira, Posto 24h, Ferro-Velho, Campinho, Terminal, Castelão, Ponte dos Ingleses, Feirinha. Sedes viradas para a rua (`SedeDef.side`), com vaga para mais duas (`CITY_SEDES`). Bots andam pelas ruas: grafo de navegação (cruzamentos, meio de quadra, entradas dos lugares, portões) com menor caminho pré-calculado; `navWaypoint` escolhe o nó visível de menor custo total. Partidas da fila usam a cidade; salas continuam com o mapa do tamanho da sala. Protocolo v12. Cliente: pisos por tipo (UV em metros, uma textura de asfalto), mar, árvores, coberturas, guarda-sóis, píer, faixas de pedestre; minimapa com pisos e prédios. Arte dos marcos fica para a fase 6 (hoje são caixas).
- **2026-12-08 · Pausado e retomado.** Ficou parado depois da fase 2; ao voltar, o mapa passou para 20× o original.
- **2026-12-08 · Cidade 20× (feito).** 700 × 360 m (20× o estacionamento médio): 12 colunas × 6 linhas de quarteirões de 50 × 44 m, seis avenidas (Beira-Mar, Monsenhor Tabosa, Santos Dumont, Domingos Olímpio, 13 de Maio, Alberto Craveiro), onze ruas. **13 dominações:** Estação João Felipe, Praça do Ferreira, Posto 24h, Praça Portugal, Parque do Cocó, Campinho, Ferro-Velho, Terminal da Parangaba, Estacionamento do Castelão, Ponte dos Ingleses, Aterro da Praia de Iracema, Feirinha da Beira-Mar, Mercado dos Peixes. Novos marcos: Theatro José de Alencar, Estação, chafariz da Praça Portugal, palco do Aterro. Sedes nos cantos (0: Parangaba, SO; 1: Aldeota, NE; vagas para Jacarecanga e Messejana). Posição no snapshot passou a unidades de 2 cm (int16 vai a ±655 m). Bots espalham por 5 dominações mais perto de casa (eram 3). Geração: 89 ms, 1101 caixas, 226 nós no grafo. A pé, atravessar o mapa leva ~100 s: os carros (fase 4) são o próximo passo.
- **2026-12-08 · Fase 4, carros v1 (feito).** Carros dirigíveis na partida (`packages/shared/src/cars.ts`), fora do mapa estático: 2 no pátio de cada sede e 15 parados nas avenidas. **T** entra (o motorista é o primeiro a entrar; os outros pegam carona, 4 lugares) e sai pelo lado. WASD aponta para onde ir: o carro vira para lá e acelera (até 18 m/s, ~2,5× a corrida); apontar para trás dá ré. Bate nas caixas e postes (batida forte amassa). Encostar num rival andando a mais de 5 m/s derruba, sem dano e sem nocaute, e amassa o carro. Golpe a pé na lataria também amassa. 200 de vida; destruído, joga todo mundo para fora derrubado e volta para a vaga em 20 s. Quem está dentro sai da briga (`Fighter.vehicle`): não bate, não apanha, não domina. Botão `CAR` (1 << 20). Protocolo v13 (`match.cars` no JSON do snapshot). **Limites do v1:** só o servidor simula (sem predição para quem dirige: sente a latência); carro parado ou de aliado não bloqueia quem está a pé; carro não bate em carro; bots não dirigem; bomba e gás não amassam carro.
- **2026-12-08 · Fase 3, 4 torcidas (feito).** `TeamSide` = 0..3, `PerTeam` com 4 casas, `map.sedes` virou lista (índice = time) e cada partida guarda os times presentes (`MatchState.teams`, um por sede do mapa). A cidade tem as 4 sedes (Parangaba, Aldeota, Jacarecanga, Messejana); a fila joga sempre lá, com 10 por torcida (40 lutadores, ~1 ms por tick com 40 bots). Duas torcidas novas, fictícias: **Bonde da Jacarecanga** (verde e amarelo) e **Galera de Messejana** (laranja e roxo), rivais entre si. Nocaute sem autor só pontua para o rival quando a partida tem 2 times. Placar do topo com 4: duas de cada lado do relógio; placar do Tab e resultado listam todas. Protocolo v14. **Limites:** salas continuam Cearalove × Lions nos mapas de 2 sedes (as torcidas novas recebem `torcida_fora_da_sala` e jogam a fila); bandeirão também é só 0 × 1.
