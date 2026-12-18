import type { Box, Circle, ControlPointDef, Decor, GameMap } from './map';

// Mapa do Rei do Morro (200 × 80 m), espelhado em x: as duas torcidas correm a mesma distância.
//
//   norte   feirinha da sede │ parque · BILHETERIA · parque │ feirinha da sede      (Castelão atrás)
//           ═ sede ═         │ food trucks   │   food trucks│         ═ sede ═
//   meio    portão ──────────┼── avenida · PRAÇA DA ARENA · avenida ──┼────────── portão
//           ═ sede ═         │ contêineres   │  contêineres │         ═ sede ═
//   sul     campinho         │ paredão · FEIRINHA · paredão │ campinho
//
// Livres de ponta a ponta para os bots: z = 0, z = ±22 (lanes) e o eixo x = 0.

/** Três lugares com cara própria, à mesma distância das duas sedes. */
export const DOMINACOES_MORRO: ControlPointDef[] = [
  { id: 'bilheteria', nome: 'Bilheteria do Castelão', curto: 'Bilheteria', area: [{ x: 0, z: 30.5, hw: 12, hd: 6.5 }], label: { x: 0, z: 30.5 } },
  { id: 'praca', nome: 'Praça da Arena', curto: 'Praça', area: [{ x: 0, z: 0, hw: 12, hd: 7 }], label: { x: 0, z: 0 } },
  { id: 'feirinha', nome: 'Feirinha do Espetinho', curto: 'Feirinha', area: [{ x: 0, z: -29.5, hw: 20, hd: 6 }], label: { x: 0, z: -29.5 } },
];

/** Centro (|x|) das faixas ao lado das sedes e meia-largura delas. */
const LADO = { x: 70, hw: 28 };
const TOLDOS = ['#e94f37', '#f6c445', '#2a9d8f', '#f77f00', '#8ac926'];

export function morroLayout(out: { boxes: Box[]; circles: Circle[]; decor: Decor[]; ground: NonNullable<GameMap['ground']> }): void {
  const box = (x: number, z: number, hw: number, hd: number, h: number, kind: Box['kind'], color: string, extra: Partial<Box> = {}) => out.boxes.push({ x, z, hw, hd, h, kind, color, ...extra });
  const piso = (kind: NonNullable<GameMap['ground']>[number]['kind'], x: number, z: number, hw: number, hd: number) => out.ground.push({ kind, x, z, hw, hd });
  const arvore = (x: number, z: number) => out.decor.push({ kind: 'arvore', x, z, w: 4, d: 4, h: 6 });
  const poste = (x: number, z: number) => out.circles.push({ x, z, r: 0.25, kind: 'poste' });
  let n = 0;
  const barraca = (x: number, z: number) => box(x, z, 1.4, 1.4, 2.5, 'barraca', TOLDOS[n++ % TOLDOS.length]!);
  /** Mesa com guarda-sol. */
  const mesa = (x: number, z: number) => {
    box(x, z, 0.8, 0.8, 0.8, 'movel', '#555', { movel: 'mesa' });
    out.decor.push({ kind: 'guarda-sol', x, z, w: 2.8, d: 2.8, h: 2.6, color: TOLDOS[n++ % TOLDOS.length]! });
  };
  const canteiro = (x: number, z: number, hw: number, hd: number) => box(x, z, hw, hd, 0.9, 'canteiro', '#b9b2a4');

  // ---------------------------------------------------------------- pisos: cada lugar tem o seu
  piso('calcada', 0, 0, 15.5, 9.5);
  piso('praca', 0, 0, 12, 7);
  piso('calcada', 0, 31, 15.5, 9);
  piso('praca', 0, 30.5, 12, 6.5);
  piso('calcada', 0, -31.5, 23, 8.5);
  piso('praca', 0, -29.5, 20, 6);
  for (const s of [-1, 1]) {
    piso('concreto', s * 28, 14, 10.5, 5);
    piso('concreto', s * 28, -14, 10.5, 5);
    piso('grama', s * 28.5, 32, 11, 8);
    piso('grama', s * 32.5, -32, 7.5, 8);
    piso('calcada', s * LADO.x, 31.5, LADO.hw, 8.5);
    piso('grama', s * LADO.x, -31.5, LADO.hw, 8.5);
  }

  // ---------------------------------------------------------------- bilheteria (norte)
  box(0, 38.6, 10, 1.2, 3.2, 'bilheteria', '#f2efe6');
  for (const s of [-1, 1]) {
    for (const z of [27.5, 33]) box(s * 6.5, z, 2.5, 0.12, 1.1, 'barreira', '#aab2bd');
    canteiro(s * 13.8, 30.5, 0.7, 3);
  }

  // ---------------------------------------------------------------- feirinha (sul): barracas no fundo, mesas na frente
  for (const x of [0, -6, 6, -12, 12, -18, 18]) barraca(x, -37.4);

  for (const s of [-1, 1]) {
    for (const [x, z] of [[7, -32.5], [13, -28], [17.5, -32.5]] as const) mesa(s * x, z);
    // Praça: canteiros nos cantos dão cobertura sem tapar a bandeira.
    for (const z of [-5.6, 5.6]) canteiro(s * 8.5, z, 2, 0.6);

    // -------------------------------------------------------------- food trucks (norte do meio)
    box(s * 22, 15.5, 3, 1.3, 2.9, 'foodtruck', s < 0 ? '#2a9d8f' : '#f77f00');
    box(s * 33.5, 15.5, 3, 1.3, 2.9, 'foodtruck', '#f6c445');
    for (const x of [22, 27.8, 33.5]) mesa(s * x, 11);

    // -------------------------------------------------------------- contêineres e os únicos carros parados (sul do meio)
    box(s * 21, -15, 3, 1.25, 2.6, 'container', '#1d7874');
    box(s * 34, -12.5, 3, 1.25, 2.6, 'container', '#c8553d');
    for (const [x, color] of [[26.2, '#f2f2f2'], [29, '#8b1e2d']] as const) box(s * x, -14, 0.95, 2.2, 1.45, 'carro', color);

    // -------------------------------------------------------------- parque (norte) e paredão de som (sul)
    for (const [x, z] of [[20, 37], [27, 36.5], [35, 37], [22, 27], [35.5, 27.5]] as const) arvore(s * x, z);
    for (const x of [24.5, 31]) box(s * x, 33, 1, 0.3, 0.45, 'banco', '#8a6b45');
    box(s * 29, 28, 1.6, 1.2, 2.6, 'quiosque', '#2a9d8f');
    box(s * 33, -38, 3.4, 0.8, 2.8, 'som', '#17181c');
    for (const [x, z] of [[28, -27], [38, -27.5]] as const) arvore(s * x, z);
    box(s * 33, -29, 1, 0.3, 0.45, 'banco', '#8a6b45');

    // -------------------------------------------------------------- ao lado da sede, sul: campinho com arquibancada
    const cx = s * LADO.x;
    out.decor.push({ kind: 'campinho', x: cx, z: -31, w: 34, d: 14, h: 0 });
    for (const g of [-1, 1]) {
      box(cx + g * 16.5, -31, 0.5, 2, 2, 'movel', '#555', { movel: 'gol' });
      for (let i = 0; i < 3; i++) box(cx + g * (19.4 + i * 0.8), -31, 0.4, 5, 0.45 * (i + 1), 'banco', i % 2 ? '#c9c2b4' : '#e2dccf');
      arvore(cx + g * 25.5, -27);
      arvore(cx + g * 25.5, -36);
    }
    // -------------------------------------------------------------- ao lado da sede, norte: quermesse
    for (const dx of [-21, -14, -7, 7, 14, 21]) barraca(cx + dx, 37.4);
    for (const dx of [-17.5, -10.5, 10.5, 17.5]) mesa(cx + dx, 31.5);
    box(cx, 37, 3, 1.3, 2.9, 'foodtruck', '#e94f37');
    for (const dx of [-25, 0, 25]) arvore(cx + dx, 29);

    // -------------------------------------------------------------- avenida e postes
    for (const [x, z] of [[18, 5], [28, -5], [38, 5]] as const) poste(s * x, z);
    for (const x of [23, 33]) for (const z of [-5, 5]) out.circles.push({ x: s * x, z, r: 0.35, kind: 'coqueiro' });
    for (const x of [9, 24.5, 41]) poste(s * x, -39.2);
    for (const [x, z] of [[14.5, 8.6], [14.5, -8.6], [21.8, -24.5], [14.5, 24]] as const) out.circles.push({ x: s * x, z, r: 0.45, kind: 'lixeira' });
  }
}
