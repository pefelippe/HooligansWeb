# Plano: tudo o que falta modelar (2026-12-16)

Uma fase por vez. Cada uma termina com prints e com o usuário jogando; só depois vem a próxima.

## Regras

- **O Tripo faz o que se olha. O código faz onde se pisa.** Prédio, chão, muro, escada e estádio continuam em blocos: a colisão e os bots dependem deles.
- **Leve:** objeto até 1.500 triângulos e 60 KB; personagem até 600 KB, como o atual. Objeto repetido é instanciado.
- **60 fps:** medir as draw calls antes e depois, na mesma cena. Hoje: Rei do Morro 238, centro da cidade 334.
- **Primeiro um, depois o resto:** a primeira peça de cada fase vai até o fim, dentro do jogo, antes de gerar as outras.
- **Créditos:** o Tripo não mostra o saldo por aqui. A conta usa 70 por modelo, o mesmo valor do plano anterior, e é estimativa. Cada fase tem teto e só começa com o ok do usuário.

## Já modelado

- **Tripo:** torcedor, 2 árvores, busto, estante, luneta, churrasqueira e totó.
- **Código (mapa do Rei do Morro):** barraca de comida, food truck, contêiner, canteiro, bilheteria, paredão de som, Castelão com treliças e a fachada da Cearalove.

## Fase 1: personagens (7 novos)

| # | Personagem | Corpo |
|---|---|---|
| 1 | Barbudo de boné (atual) | Forte |
| 2 | Magrelo de moicano (**piloto**) | Magro |
| 3 | Gordão sem barba | Largo |
| 4 | Coroa grisalho de bigode | Médio |
| 5 | Mulher de tranças | Média |
| 6 | Mulher forte de rabo de cavalo | Forte |
| 7 | Novinho de cabelo descolorido | Magro |
| 8 | Negão de black power | Forte |

1. Gerar o piloto em pose T, com camisa azul lisa, calção escuro e tênis branco: o jogo recolore essas faixas com as cores da torcida.
2. Colocar o esqueleto e testar com as animações que já temos. Se os ossos não baterem, parar aqui.
3. Conferir soco, chute, queda, arma na mão, moto e as peças do editor (cordão, mochila, óculos).
4. Criar a escolha de personagem no editor e sortear entre os 8 para os bots.
5. Gerar os outros 6.

**Teto:** 490 créditos em modelos, mais o custo do esqueleto, que só dá para saber fazendo o piloto.
**Pronto quando:** 8 silhuetas diferentes são reconhecidas de longe, numa briga, sem perder fps.

## Fase 2: armas na mão (12)

Soqueira, garrafa, caco, faca, punhal, cassetete, taco, barra, pistola, revólver, bomba e gás.

Ficam perto da câmera o tempo todo. Cada uma precisa de ajuste de pegada e de tamanho, para o alcance visto continuar igual ao do golpe. Piloto: o taco.

**Teto:** 840 créditos.

## Fase 3: dentro da sede (8)

Sofá, mesa com cadeiras, sinuca, bateria, TV, engradados, sacos de mantimentos e balcão da loja. Piloto: a sinuca.

**Teto:** 560 créditos.

## Fase 4: rua (5)

Poste, lixeira, banco de praça, barreira e carrinho de churrasquinho. Piloto: a lixeira.

**Teto:** 350 créditos.

## Fase 5: marcos da cidade (8)

Coluna, catedral, estátua de Iracema, Dragão do Mar, teatro, estação, fonte e palco. Só a casca: a colisão continua a mesma. Piloto: a Iracema, que ninguém escala.

Mercado, loja, bomba de gasolina e trave ficam em código: são simples e já se leem bem.

**Teto:** 560 créditos.

## Fase 6: veículos (7)

Carro, moto, bicicleta, van, tanque, helicóptero e ônibus. Por último porque dão mais trabalho: roda, guidão, torre e hélice se mexem, então o Tripo faz só a carroceria. Piloto: o carro.

**Teto:** 490 créditos.

## Resumo

| Fase | Modelos | Teto (estimativa) |
|---|---|---|
| 1. Personagens | 7 | 490 + esqueleto |
| 2. Armas | 12 | 840 |
| 3. Sede | 8 | 560 |
| 4. Rua | 5 | 350 |
| 5. Marcos | 8 | 560 |
| 6. Veículos | 7 | 490 |
| **Total** | **47** | **3.290 + esqueleto** |

Peça refeita conta de novo.

## Fora do plano

Prédios, casas, chão, muros, Castelão, polícia e mascote.
