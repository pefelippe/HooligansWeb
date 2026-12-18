# Prompt para o Claude Design: redesign do app (2026-12-12)

Cole o bloco abaixo no Claude Design e anexe um print da tela atual (Home/Jogar).

---

## Contexto

Hooligans é um jogo de navegador, só desktop (teclado e mouse), de briga de rua multiplayer entre torcidas organizadas brasileiras. O jogador escolhe uma torcida (escudos como "CL" e "LP"), entra na partida e disputa território no soco. Os personagens são 3D low-poly com shader toon. O tom é zoeira e arcade: o jogo é divertido, não violento-realista.

## Objetivo

Redesenhar **todas as telas do app** (fora da partida). O visual atual é preto, com vidro escuro e verde-limão, e parece um painel de admin. O novo tem que parecer um **jogo cartoon de navegador**, alegre, gordinho e com cara de "clica e joga".

## Direção visual (referência de estilo: shellshock.io, sem copiar marca, mascote nem logo)

- **Fundo:** céu claro em degradê (azul-céu para azul mais forte) ou cenário de rua ilustrado e desfocado atrás. Nada de fundo preto.
- **Painéis:** cartões brancos ou azul-claro com **cantos bem arredondados** (16–24 px), **contorno grosso escuro** (3–4 px, azul-marinho) e uma sombra sólida deslocada para baixo, sem blur, com cara de adesivo.
- **Botões:** gordos, com contorno grosso, sombra sólida embaixo que "afunda" no hover/clique e texto em caixa alta. O botão principal (JOGAR) é **enorme**, amarelo/laranja e impossível de não ver.
- **Tipografia:** display arredondada e pesada para títulos e botões (estilo Lilita One, Luckiest Guy ou Baloo, escolha uma grátis do Google Fonts) e uma sans arredondada legível para o texto (Nunito). Os títulos levam contorno escuro (text-stroke).
- **Paleta:** azul-céu, amarelo-ouro, laranja e branco como base. As cores da torcida do jogador entram como acento (faixas, escudo, fundo do personagem). Vermelho só para perigo ou ação de briga.
- **Personagem:** o boneco 3D da torcida fica grande no centro, sobre um pedestal/plataforma ilustrado, e não sobre um disco preto.
- **Movimento:** botões com bounce leve, cartões que entram com pop e brilho no XP ganho. Tudo leve: o jogo precisa rodar a 60 fps.

## Telas a desenhar

1. **Home / Jogar (a principal):** logo HOOLIGANS no topo com cara de jogo, personagem no centro, botão gigante **JOGAR** e, abaixo dele, "Com amigos" e "Trocar de torcida". De um lado o modo em destaque (escudo × escudo, "CLÁSSICO"), do outro os desafios do dia com barras de progresso cartoon, nível/XP e o bônus da 1ª vitória do dia. O topo tem as abas Jogar / Visual / Perfil (atalhos Q e E) e o perfil (escudo, nick, nível) à direita.
2. **Como jogar:** cartões ilustrados, um por mecânica (mover, soco, fúria, dominar território, carro), cada um com ícone grande, a tecla em "tecla de teclado" desenhada e uma frase curta.
3. **Escolha de torcida:** grade de escudos grandes estilo figurinha, com a selecionada pulando.
4. **Visual (guarda-roupa):** personagem no centro, categorias em abas gordas e itens em cartões com raridade por cor.
5. **Fim de partida:** banner de vitória/derrota cartoon, XP subindo, desafios completados e um botão "JOGAR DE NOVO" grande.

## Regras

- Desktop 1920×1080 primeiro, e que funcione também em 1366×768.
- Os atalhos de teclado continuam visíveis (Enter para jogar, Q/E para as abas, Esc), desenhados como teclas cartoon.
- Textos em português do Brasil.
- Contraste legível (AA) mesmo com fundo claro.
- Entregue um **mini design system**: cores (tokens), fontes, botão (primário, secundário, desabilitado), cartão, aba, barra de progresso, tecla e escudo. Assim o redesign vira CSS no `apps/web/src/ui/screens.css`.
