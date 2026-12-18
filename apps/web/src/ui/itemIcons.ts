import type { VisualKey } from '@torcidas/shared';

/**
 * Desenho a traço de cada item do visual (viewBox 48×48, só contorno), para a miniatura do editor.
 * shortcut: desenhos feitos à mão; trocar por miniaturas renderizadas do próprio item 3D quando der.
 */
const HEAD = 'M14 26a10 12 0 1 0 20 0a10 12 0 1 0-20 0';
const HAIR = 'M14 22c2-8 6-10 10-10s8 2 10 10';
const SHIRT = 'M16 8 8 14l4 7 4-2v21h16V19l4 2 4-7-8-6c-2 4-14 4-16 0z';
const NONE = 'M24 8a16 16 0 1 0 .1 0M13 13l22 22';

export const ITEM_ICONS: Partial<Record<VisualKey, Record<string, string>>> = {
  cabelo: {
    careca: HEAD + 'M20 16c2-1 6-1 8 0',
    raspado: HEAD + 'M15 20h2M20 16h2M26 16h2M31 20h2',
    militar: HEAD + 'M15 20c3-5 15-5 18 0',
    curto: HEAD + 'M14 24c0-10 5-14 10-14s10 4 10 14c-3-5-7-6-10-6s-7 1-10 6',
    topete: HEAD + 'M14 22c2-6 4-8 8-8M18 14c2-8 14-8 16 2-4-2-8-2-12 0',
    moicano: HEAD + 'M22 16V4h4v12',
    black: HEAD + 'M10 26a14 16 0 1 1 28 0c-2-8-8-10-14-10s-12 2-14 10',
    cacheado: HEAD + 'M12 22a4 4 0 0 1 4-8a4 4 0 0 1 8-3a4 4 0 0 1 8 3a4 4 0 0 1 4 8',
    coque: HEAD + HAIR + 'M24 12a4 4 0 1 0 .1-8',
    rabo: HEAD + HAIR + 'M34 18c6 2 8 10 4 18',
    trancas: HEAD + HAIR + 'M14 24v18M34 24v18M12 30h4M12 36h4M32 30h4M32 36h4',
    dreads: HEAD + 'M14 20c2-6 6-8 10-8s8 2 10 8M14 20l-3 18M18 14l-2 8M30 14l2 8M34 20l3 18',
    longo: HEAD + HAIR + 'M14 22v20M34 22v20',
    mullet: HEAD + HAIR + 'M15 32c-1 6 0 10 3 12M33 32c1 6 0 10-3 12',
    calvo: HEAD + 'M14 22v6M34 22v6',
  },
  barba: {
    nenhuma: HEAD + 'M20 31c2 2 6 2 8 0',
    rala: HEAD + 'M18 31h1M22 33h1M26 33h1M30 31h1M24 36h1',
    bigode: HEAD + 'M18 29c3-2 5-1 6 0 1-1 3-2 6 0',
    bigodao: HEAD + 'M14 30c4-4 8-3 10-1 2-2 6-3 10 1-3 1-6 0-10-1-4 1-7 2-10 1',
    cavanhaque: HEAD + 'M20 30h8M22 33c0 4 1 6 2 7 1-1 2-3 2-7',
    contorno: HEAD + 'M14 26c1 8 5 12 10 12s9-4 10-12',
    costeleta: HEAD + 'M14 22v10M34 22v10',
    curta: HEAD + 'M14 28c2 6 5 9 10 9s8-3 10-9c-3 2-6 3-10 3s-7-1-10-3',
    cheia: HEAD + 'M14 26c0 10 5 14 10 14s10-4 10-14c-3 4-6 5-10 5s-7-1-10-5',
    lenhador: HEAD + 'M14 26c0 14 5 18 10 18s10-4 10-18c-3 4-6 5-10 5s-7-1-10-5M20 36l4 4 4-4',
  },
  oculos: {
    nenhum: NONE,
    escuro: 'M6 20h36M8 20c0 8 3 10 7 10s7-2 7-10M26 20c0 8 3 10 7 10s7-2 7-10',
    juliet: 'M6 18c6-2 30-2 36 0-2 10-8 14-18 8-10 6-16 2-18-8zM14 20l4 4M30 20l4 4',
    aviador: 'M6 18h36M22 18c0 10-3 12-8 12s-7-4-7-12M26 18c0 10 3 12 8 12s7-4 7-12M20 14h8',
    grau: 'M10 24a6 6 0 1 0 12 0a6 6 0 1 0-12 0M26 24a6 6 0 1 0 12 0a6 6 0 1 0-12 0M22 24h4M4 22h6M38 22h6',
    tresD: 'M6 18h36v12H6zM24 18v12M10 22h10M28 22h10',
    coracao: 'M15 32c-8-6-9-12-5-15 3-2 5 0 5 2 0-2 2-4 5-2 4 3 3 9-5 15M33 32c-8-6-9-12-5-15 3-2 5 0 5 2 0-2 2-4 5-2 4 3 3 9-5 15',
    estrela: 'M15 14l2 5h5l-4 3 2 5-5-3-5 3 2-5-4-3h5zM33 14l2 5h5l-4 3 2 5-5-3-5 3 2-5-4-3h5z',
    bigode: 'M6 18h36M8 18c0 6 2 8 6 8s6-2 6-8M28 18c0 6 2 8 6 8s6-2 6-8M14 34c4-4 8-3 10-1 2-2 6-3 10 1',
  },
  chapeu: {
    nenhum: NONE,
    bone: 'M10 30a14 14 0 0 1 28 0zM38 30h8M24 16v-2',
    bandana: 'M8 26c6-8 26-8 32 0l-4 4c-6-4-18-4-24 0zM36 28l6 8-8-2',
    touca: 'M10 32a14 16 0 0 1 28 0zM8 32h32v6H8zM24 13a3 3 0 1 0 .1-6',
    bonePraTras: 'M10 30a14 14 0 0 1 28 0zM10 30H2M24 16v-2',
    palha: 'M4 32c10 4 30 4 40 0M14 31c0-10 4-14 10-14s10 4 10 14M15 26h18',
    cangaceiro: 'M4 30c8-14 32-14 40 0l-4 2c-8-8-24-8-32 0zM20 24l4-6 4 6',
    cartola: 'M14 34V12h20v22M6 34h36M14 28h20',
    capacete: 'M8 32a16 16 0 0 1 32 0zM4 32h40v4H4zM24 16v8',
    sombrero: 'M2 34c8 6 36 6 44 0M16 34c0-14 4-20 8-20s8 6 8 20M17 28h14',
    coroa: 'M8 36V16l9 9 7-13 7 13 9-9v20zM8 30h32',
    cone: 'M18 38 24 8l6 30zM20 28h8M22 18h4M12 38h24',
    festa: 'M14 38 24 6l10 32zM18 26l10-4M16 32l14-5M24 6a2 2 0 1 0 .1 0',
    chifre: 'M12 30c-3-8-1-16 4-18 0 6 2 10 6 12M36 30c3-8 1-16-4-18 0 6-2 10-6 12',
  },
  camisa: {
    lisa: SHIRT,
    listrada: SHIRT + 'M16 24h16M16 30h16M16 36h16',
    regata: 'M18 8v6c0 4 12 4 12 0V8M18 8c-2 6-4 8-4 12v20h20V20c0-4-2-6-4-12',
    mangaLonga: 'M16 8 6 16l2 22h5l3-16v18h16V22l3 16h5l2-22-10-8c-2 4-14 4-16 0z',
    semCamisa: 'M16 10c-4 4-4 10-2 14v16h20V24c2-4 2-10-2-14M19 24a3 3 0 1 0 .1 0M29 24a3 3 0 1 0 .1 0',
    jaqueta: SHIRT + 'M24 12v28M20 22h2M26 22h2',
    aberta: SHIRT + 'M20 10l4 30M28 10l-4 30',
    cropped: 'M16 8 8 14l4 7 4-2v9h16v-9l4 2 4-7-8-6c-2 4-14 4-16 0z',
    abada: 'M16 8 8 14l4 7 4-2v21l4-4 4 4 4-4 4 4V19l4 2 4-7-8-6c-2 4-14 4-16 0z',
  },
  pescoco: {
    nenhum: NONE,
    corrente: 'M14 10c0 16 4 22 10 22s10-6 10-22M24 32v6M21 38h6v6h-6z',
    cordaoOuro: 'M12 10c0 18 5 26 12 26s12-8 12-26M16 26l2 2M30 26l-2 2M24 36v4',
    colarHavaiano: 'M12 12c0 14 5 22 12 22s12-8 12-22M14 22a3 3 0 1 0 .1 0M20 31a3 3 0 1 0 .1 0M28 31a3 3 0 1 0 .1 0M34 22a3 3 0 1 0 .1 0',
    gravata: 'M20 8h8l-2 6h-4zM22 14l-4 22 6 6 6-6-4-22',
    apito: 'M10 22h18a8 8 0 1 1-8 8H10zM28 22v-4h6M12 8c4 4 10 6 16 6',
  },
  baixo: {
    short: 'M12 14h24l3 14H27l-3-8-3 8H9z',
    bermuda: 'M12 10h24l4 26H28l-4-16-4 16H8z',
    calca: 'M14 6h20l2 38h-8l-4-28-4 28h-8z',
    cueca: 'M10 16h28l-6 14c-4 2-12 2-16 0zM10 20h28',
    sambaCancao: 'M10 12h28l2 20H28l-4-8-4 8H8zM10 16h28M16 22h2M30 26h2',
    sunga: 'M12 18h24l-8 10h-8zM12 18v2M36 18v2',
    fralda: 'M8 14h32c0 14-6 22-16 22S8 28 8 14zM8 18h6M34 18h6',
  },
  mao: {
    nenhum: 'M14 42V20a4 4 0 0 1 8 0v-6a4 4 0 0 1 8 0v8a4 4 0 0 1 6 2v18',
    bandagem: 'M14 42V20a4 4 0 0 1 8 0v-6a4 4 0 0 1 8 0v8a4 4 0 0 1 6 2v18M14 28h22M14 34h22',
    luvaSemDedo: 'M12 42V22c0-4 3-6 6-6h14c4 0 6 3 6 7v19zM18 16v-4M24 16v-6M30 16v-4M12 34h26',
    luva: 'M12 42V22c0-4 3-6 6-6h14c4 0 6 3 6 7v19zM18 16v-6M24 16V8M30 16v-6M12 34h26',
    boxe: 'M10 24a14 14 0 0 1 28 0v8c0 6-4 10-10 10h-8c-6 0-10-4-10-10zM10 26c4 0 8 2 8 6M14 42v4h20v-4',
  },
  calcado: {
    tenis: 'M6 34V24l10-4 6 6h10c6 0 10 3 10 8zM6 38h36v-4H6zM18 26l2-2M22 28l2-2',
    chinelo: 'M10 38c0-8 4-24 14-24s14 16 14 24zM24 14v10M18 24l6 0 6 0',
    bota: 'M14 6h12v24l12 4v6H14zM14 36h24',
    descalco: 'M14 38c-4 0-6-4-6-10 0-8 4-16 10-16s8 6 8 12-4 14-12 14zM30 10a2 2 0 1 0 .1 0M35 13a2 2 0 1 0 .1 0',
  },
};
