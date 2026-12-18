import { nextRandom } from './rng';

// Visual do personagem: só cosmético (não muda hitbox nem combate). Catálogo fixo de opções;
// a API valida, o ticket leva para o game server e o roster entrega para os clientes.

const CORES_CABELO = [
  { id: 'preto', nome: 'Preto', cor: '#1b1b1b' },
  { id: 'castanhoEscuro', nome: 'Castanho escuro', cor: '#3b2a20' },
  { id: 'castanho', nome: 'Castanho', cor: '#4a3426' },
  { id: 'castanhoClaro', nome: 'Castanho claro', cor: '#8b6a43' },
  { id: 'loiro', nome: 'Loiro', cor: '#c8a15a' },
  { id: 'platinado', nome: 'Loiro platinado', cor: '#e6cf8f' },
  { id: 'ruivo', nome: 'Ruivo', cor: '#8a3b1d' },
  { id: 'grisalho', nome: 'Grisalho', cor: '#9a9a9a' },
  { id: 'branco', nome: 'Branco', cor: '#e8e8e8' },
  { id: 'azul', nome: 'Azul', cor: '#2d5bd8' },
  { id: 'rosa', nome: 'Rosa', cor: '#e8559a' },
  { id: 'verde', nome: 'Verde', cor: '#2fa36b' },
] as const;

/** Paleta das peças de cor livre (calça, chapéu, luvas). */
const PALETA = [
  { id: 'preto', nome: 'Preto', cor: '#1a1a1a' },
  { id: 'branco', nome: 'Branco', cor: '#f2f2f2' },
  { id: 'cinza', nome: 'Cinza', cor: '#8a8f98' },
  { id: 'vermelho', nome: 'Vermelho', cor: '#c8302a' },
  { id: 'azul', nome: 'Azul', cor: '#2d4a8a' },
  { id: 'azulClaro', nome: 'Azul claro', cor: '#5ab0e8' },
  { id: 'amarelo', nome: 'Amarelo', cor: '#f2d230' },
  { id: 'verde', nome: 'Verde', cor: '#2fa36b' },
  { id: 'laranja', nome: 'Laranja', cor: '#f07f1e' },
  { id: 'roxo', nome: 'Roxo', cor: '#6a3bb0' },
  { id: 'rosa', nome: 'Rosa', cor: '#e8559a' },
  { id: 'marrom', nome: 'Marrom', cor: '#6b4428' },
] as const;
/** "Cor da torcida": o boneco resolve pela torcida; no editor, a amostra é meio a meio. */
const COR_TIME = { id: 'time', nome: 'Cor da torcida', cor: 'linear-gradient(135deg, #f5c542 50%, #1a1a1a 50%)' } as const;

// Novas opções entram sempre no FIM da lista: o sorteio antigo usa os índices (ver SORTEIO_ANTIGO).
export const VISUAL_OPTIONS = {
  /** Corpo inteiro (modelo próprio). O Gei é da Cearalove: ver `personagemDaTorcida`. */
  personagem: [
    { id: 'barbudo', nome: 'Barbudo' },
    { id: 'gei', nome: 'Gei' },
    { id: 'trancas', nome: 'Mina de tranças' },
  ],
  pele: [
    { id: 'p0', nome: 'Porcelana', cor: '#fbe3cf' },
    { id: 'p1', nome: 'Muito clara', cor: '#f6d2b0' },
    { id: 'p2', nome: 'Clara', cor: '#f1c27d' },
    { id: 'p7', nome: 'Bege', cor: '#e5b48a' },
    { id: 'p3', nome: 'Média', cor: '#d9a066' },
    { id: 'p4', nome: 'Morena', cor: '#c68642' },
    { id: 'p8', nome: 'Morena escura', cor: '#a8683a' },
    { id: 'p5', nome: 'Escura', cor: '#8d5524' },
    { id: 'p6', nome: 'Muito escura', cor: '#5e3a1f' },
    { id: 'p9', nome: 'Retinta', cor: '#4a2c17' },
  ],
  cabelo: [
    { id: 'careca', nome: 'Careca' },
    { id: 'raspado', nome: 'Raspado' },
    { id: 'militar', nome: 'Militar' },
    { id: 'curto', nome: 'Curto' },
    { id: 'topete', nome: 'Topete' },
    { id: 'moicano', nome: 'Moicano' },
    { id: 'black', nome: 'Black power' },
    { id: 'cacheado', nome: 'Cacheado' },
    { id: 'coque', nome: 'Coque' },
    { id: 'rabo', nome: 'Rabo de cavalo' },
    { id: 'trancas', nome: 'Tranças' },
    { id: 'dreads', nome: 'Dreads' },
    { id: 'longo', nome: 'Longo' },
    { id: 'mullet', nome: 'Mullet' },
    { id: 'calvo', nome: 'Calvo' },
  ],
  corCabelo: CORES_CABELO,
  barba: [
    { id: 'nenhuma', nome: 'Sem barba' },
    { id: 'rala', nome: 'Por fazer' },
    { id: 'bigode', nome: 'Bigode' },
    { id: 'bigodao', nome: 'Bigodão' },
    { id: 'cavanhaque', nome: 'Cavanhaque' },
    { id: 'contorno', nome: 'Contorno' },
    { id: 'costeleta', nome: 'Costeletas' },
    { id: 'curta', nome: 'Barba curta' },
    { id: 'cheia', nome: 'Barba cheia' },
    { id: 'lenhador', nome: 'Lenhador' },
  ],
  corBarba: [{ id: 'igual', nome: 'Igual ao cabelo' }, ...CORES_CABELO],
  camisa: [
    { id: 'lisa', nome: 'Lisa' },
    { id: 'listrada', nome: 'Listrada' },
    { id: 'regata', nome: 'Regata' },
    { id: 'mangaLonga', nome: 'Manga longa' },
    { id: 'semCamisa', nome: 'Sem camisa' },
    { id: 'jaqueta', nome: 'Jaqueta' },
    { id: 'aberta', nome: 'Camisa aberta' },
    { id: 'cropped', nome: 'Cropped' },
    { id: 'abada', nome: 'Abadá rasgado' },
  ],
  chapeu: [
    { id: 'nenhum', nome: 'Nada' },
    { id: 'bone', nome: 'Boné' },
    { id: 'bandana', nome: 'Bandana' },
    { id: 'touca', nome: 'Touca' },
    { id: 'bonePraTras', nome: 'Boné pra trás' },
    { id: 'palha', nome: 'Chapéu de palha' },
    { id: 'cangaceiro', nome: 'Chapéu de cangaceiro' },
    { id: 'cartola', nome: 'Cartola' },
    { id: 'capacete', nome: 'Capacete de obra' },
    { id: 'sombrero', nome: 'Sombrero' },
    { id: 'coroa', nome: 'Coroa' },
    { id: 'cone', nome: 'Cone de trânsito' },
    { id: 'festa', nome: 'Chapéu de festa' },
    { id: 'chifre', nome: 'Chifrinho de diabo' },
  ],
  corChapeu: [COR_TIME, ...PALETA],
  oculos: [
    { id: 'nenhum', nome: 'Nada' },
    { id: 'escuro', nome: 'Óculos escuros' },
    { id: 'juliet', nome: 'Juliet espelhado' },
    { id: 'aviador', nome: 'Aviador' },
    { id: 'grau', nome: 'Redondo de grau' },
    { id: 'tresD', nome: 'Óculos 3D' },
    { id: 'coracao', nome: 'Coração' },
    { id: 'estrela', nome: 'Estrela' },
    { id: 'bigode', nome: 'Óculos com bigode' },
  ],
  pescoco: [
    { id: 'nenhum', nome: 'Nada' },
    { id: 'corrente', nome: 'Corrente' },
    { id: 'cordaoOuro', nome: 'Cordão de ouro' },
    { id: 'colarHavaiano', nome: 'Colar havaiano' },
    { id: 'gravata', nome: 'Gravata' },
    { id: 'apito', nome: 'Apito' },
  ],
  sobrancelha: [
    { id: 'normal', nome: 'Normal' },
    { id: 'grossa', nome: 'Grossa' },
    { id: 'fina', nome: 'Fina' },
    { id: 'levantada', nome: 'Levantada' },
    { id: 'monocelha', nome: 'Monocelha' },
  ],
  pintura: [
    { id: 'nenhuma', nome: 'Sem pintura' },
    { id: 'listras', nome: 'Listras' },
    { id: 'metade', nome: 'Meio a meio' },
    { id: 'mascara', nome: 'Máscara' },
  ],
  corTenis: [
    { id: 'branco', nome: 'Branco', cor: '#f2f2f2' },
    { id: 'preto', nome: 'Preto', cor: '#1a1a1a' },
    { id: 'azul', nome: 'Azul', cor: '#2d4a8a' },
    { id: 'vermelho', nome: 'Vermelho', cor: '#b5352b' },
    { id: 'amarelo', nome: 'Amarelo neon', cor: '#e8e337' },
    { id: 'verde', nome: 'Verde', cor: '#2fa36b' },
    { id: 'rosa', nome: 'Rosa', cor: '#e8559a' },
  ],
  extra: [
    { id: 'nenhum', nome: 'Nenhum' },
    { id: 'cachecol', nome: 'Cachecol' },
    { id: 'munhequeira', nome: 'Munhequeiras' },
    { id: 'capa', nome: 'Bandeira nas costas' },
    { id: 'mochila', nome: 'Mochila' },
    { id: 'pochete', nome: 'Pochete' },
    { id: 'boia', nome: 'Boia de patinho' },
    { id: 'asas', nome: 'Asas de anjo' },
  ],
  baixo: [
    { id: 'short', nome: 'Short' },
    { id: 'bermuda', nome: 'Bermuda' },
    { id: 'calca', nome: 'Calça' },
    { id: 'cueca', nome: 'Cueca' },
    { id: 'sambaCancao', nome: 'Samba-canção' },
    { id: 'sunga', nome: 'Sunga' },
    { id: 'fralda', nome: 'Fralda' },
  ],
  corBaixo: [COR_TIME, ...PALETA],
  estampaBaixo: [
    { id: 'lisa', nome: 'Lisa' },
    { id: 'listras', nome: 'Listras' },
    { id: 'coracao', nome: 'Coração' },
    { id: 'oncinha', nome: 'Oncinha' },
    { id: 'xadrez', nome: 'Xadrez' },
    { id: 'bolinha', nome: 'Bolinha' },
  ],
  meia: [
    { id: 'meiao', nome: 'Meião' },
    { id: 'curta', nome: 'Curta' },
    { id: 'semMeia', nome: 'Sem meia' },
    { id: 'listrada', nome: 'Listrada' },
  ],
  calcado: [
    { id: 'tenis', nome: 'Tênis' },
    { id: 'chinelo', nome: 'Chinelo de dedo' },
    { id: 'bota', nome: 'Bota' },
    { id: 'descalco', nome: 'Descalço' },
  ],
  mao: [
    { id: 'nenhum', nome: 'Nada' },
    { id: 'bandagem', nome: 'Bandagem' },
    { id: 'luvaSemDedo', nome: 'Luva sem dedo' },
    { id: 'luva', nome: 'Luva' },
    { id: 'boxe', nome: 'Luva de boxe gigante' },
  ],
  corMao: PALETA,
} as const;

/** Medidas contínuas (sliders), inteiras: altura em cm; peso e músculos de 0 a 100. */
export const VISUAL_RANGES = {
  altura: { min: 110, max: 200 },
  peso: { min: 0, max: 100 },
  musculo: { min: 0, max: 100 },
  /** Volume na parte de baixo (só o tecido estufa; não mostra nada). */
  volume: { min: 0, max: 100 },
} as const;

export type VisualKey = keyof typeof VISUAL_OPTIONS;
export type VisualRangeKey = keyof typeof VISUAL_RANGES;
export type CharacterVisual = { [K in VisualKey]: (typeof VISUAL_OPTIONS)[K][number]['id'] } & { [K in VisualRangeKey]: number };

export const VISUAL_KEYS = Object.keys(VISUAL_OPTIONS) as VisualKey[];
export const VISUAL_RANGE_KEYS = Object.keys(VISUAL_RANGES) as VisualRangeKey[];

export const DEFAULT_VISUAL: CharacterVisual = {
  personagem: 'barbudo',
  pele: 'p3',
  cabelo: 'curto',
  corCabelo: 'preto',
  barba: 'nenhuma',
  corBarba: 'igual',
  camisa: 'lisa',
  chapeu: 'nenhum',
  corChapeu: 'time',
  oculos: 'nenhum',
  pescoco: 'nenhum',
  sobrancelha: 'normal',
  pintura: 'nenhuma',
  corTenis: 'branco',
  extra: 'nenhum',
  baixo: 'short',
  corBaixo: 'time',
  estampaBaixo: 'lisa',
  meia: 'meiao',
  calcado: 'tenis',
  mao: 'nenhum',
  corMao: 'branco',
  altura: 175,
  peso: 40,
  musculo: 35,
  volume: 20,
};

// Perfis salvos antes dos sliders: corpo e altura eram opções.
const LEGACY_ALTURA: Record<string, number> = { baixo: 154, medio: 175, alto: 198 };
const LEGACY_CORPO: Record<string, { peso: number; musculo: number }> = {
  magro: { peso: 10, musculo: 15 },
  normal: { peso: 40, musculo: 35 },
  forte: { peso: 55, musculo: 85 },
};

// Perfis salvos antes de dividir o "acessorio" em chapéu, óculos e pescoço.
const LEGACY_ACESSORIO: Record<string, Partial<Record<VisualKey, string>>> = {
  nenhum: {},
  bone: { chapeu: 'bone' },
  bandana: { chapeu: 'bandana' },
  touca: { chapeu: 'touca' },
  oculos: { oculos: 'escuro' },
  corrente: { pescoco: 'corrente' },
};

function isOption(key: VisualKey, id: unknown): boolean {
  return typeof id === 'string' && VISUAL_OPTIONS[key].some((o) => o.id === id);
}

/** Visual vindo de fora (API, ticket): só chaves e valores conhecidos. Faltando chave, usa o padrão. */
export function validateVisual(v: unknown): CharacterVisual | null {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
  const out: Record<string, string | number> = { ...DEFAULT_VISUAL };
  for (const [k, val] of Object.entries(v)) {
    if (k === 'altura' && typeof val === 'string' && val in LEGACY_ALTURA) out.altura = LEGACY_ALTURA[val]!;
    else if (k === 'corpo' && typeof val === 'string' && val in LEGACY_CORPO) Object.assign(out, LEGACY_CORPO[val]);
    else if (k === 'acessorio' && typeof val === 'string' && val in LEGACY_ACESSORIO) Object.assign(out, LEGACY_ACESSORIO[val]);
    else if (k in VISUAL_RANGES) {
      const r = VISUAL_RANGES[k as VisualRangeKey];
      if (typeof val !== 'number' || !Number.isInteger(val) || val < r.min || val > r.max) return null;
      out[k] = val;
    } else if (k in VISUAL_OPTIONS && isOption(k as VisualKey, val)) out[k] = val as string;
    else return null;
  }
  return out as CharacterVisual;
}

/** Seed do visual sorteado a partir do id (bots e perfis sem visual): cliente e editor chegam no mesmo. */
export function visualSeed(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/**
 * Sorteio de antes do guarda-roupa novo: chaves, ordem e quantidade de opções de cada uma. Não mexer:
 * bots e perfis sem visual salvo (sorteados pelo id) mudariam de cara. Peças novas são sorteadas depois.
 */
const SORTEIO_ANTIGO: [VisualKey | 'acessorio', number][] = [
  ['pele', 10],
  ['cabelo', 15],
  ['corCabelo', 12],
  ['barba', 10],
  ['corBarba', 13],
  ['camisa', 5],
  ['acessorio', 6],
  ['sobrancelha', 5],
  ['pintura', 4],
  ['corTenis', 7],
  ['extra', 4],
];
const ACESSORIO_ANTIGO = ['nenhum', 'bone', 'bandana', 'touca', 'oculos', 'corrente'];

/** Peças exageradas: "Sortear zoeira" puxa para elas; bots usam com moderação. */
export const ZOEIRA: { [K in VisualKey]?: readonly CharacterVisual[K][] } = {
  camisa: ['cropped', 'abada', 'aberta', 'semCamisa'],
  chapeu: ['cangaceiro', 'cartola', 'sombrero', 'coroa', 'cone', 'festa', 'chifre', 'capacete', 'palha'],
  oculos: ['tresD', 'coracao', 'estrela', 'bigode', 'juliet'],
  pescoco: ['cordaoOuro', 'colarHavaiano', 'gravata'],
  baixo: ['cueca', 'sambaCancao', 'sunga', 'fralda'],
  estampaBaixo: ['coracao', 'oncinha', 'bolinha'],
  calcado: ['chinelo', 'descalco'],
  mao: ['boxe'],
  extra: ['boia', 'asas', 'pochete'],
};

/** Visual aleatório e determinístico pelo seed (bots, botão "Sortear"; zoeira puxa para as peças exageradas). */
export function randomVisual(seed: number, opts: { zoeira?: boolean } = {}): CharacterVisual {
  const rng = { seed: (seed | 0) || 1 };
  const out: Record<string, string | number> = { ...DEFAULT_VISUAL };
  const pickIdx = (n: number) => Math.floor(nextRandom(rng) * n);
  for (const [k, n] of SORTEIO_ANTIGO) {
    const i = pickIdx(n);
    if (k === 'acessorio') Object.assign(out, LEGACY_ACESSORIO[ACESSORIO_ANTIGO[i]!]);
    else out[k] = VISUAL_OPTIONS[k][i]!.id;
  }
  // Altura: quase todo mundo entre 1,55 e 1,98 m; de vez em quando um baixinho.
  const r = nextRandom(rng);
  out.altura = Math.round(r < 0.08 ? 110 + (r / 0.08) * 40 : 155 + nextRandom(rng) * 43);
  out.peso = Math.round(nextRandom(rng) * 100);
  out.musculo = Math.round(nextRandom(rng) * 100);
  // Acessório, barba e barba de outra cor são mais raros nos bots.
  if (nextRandom(rng) < 0.5) Object.assign(out, { chapeu: 'nenhum', oculos: 'nenhum', pescoco: 'nenhum' });
  if (nextRandom(rng) < 0.4) out.barba = 'nenhuma';
  if (nextRandom(rng) < 0.8) out.corBarba = 'igual';
  if (nextRandom(rng) < 0.7) out.pintura = 'nenhuma';
  if (nextRandom(rng) < 0.5) out.extra = 'nenhum';
  if (nextRandom(rng) < 0.6) out.sobrancelha = 'normal';

  // ---- Guarda-roupa novo (sempre depois do sorteio antigo).
  const any = <K extends VisualKey>(k: K) => VISUAL_OPTIONS[k][pickIdx(VISUAL_OPTIONS[k].length)]!.id;
  const chance = (p: number) => nextRandom(rng) < p;
  // Na zoeira quase tudo vem exagerado; no normal (bots), de vez em quando.
  const z = opts.zoeira ? 0.85 : 0.12;
  const crazy = <K extends VisualKey>(k: K) => {
    const list = ZOEIRA[k]!;
    return list[pickIdx(list.length)]!;
  };
  out.baixo = chance(z) ? crazy('baixo') : chance(0.3) ? any('baixo') : 'short';
  out.corBaixo = chance(0.5) ? 'time' : any('corBaixo');
  out.estampaBaixo = chance(z) ? crazy('estampaBaixo') : chance(0.15) ? any('estampaBaixo') : 'lisa';
  out.meia = chance(0.3) ? any('meia') : 'meiao';
  out.calcado = chance(z) ? crazy('calcado') : chance(0.15) ? any('calcado') : 'tenis';
  out.corChapeu = chance(0.5) ? 'time' : any('corChapeu');
  out.mao = chance(z * 0.6) ? crazy('mao') : chance(0.25) ? any('mao') : 'nenhum';
  out.corMao = any('corMao');
  // Fora da zoeira, peça nova só ocupa o que o sorteio antigo deixou vazio (quem já existia não muda de roupa).
  const free = (k: 'chapeu' | 'oculos' | 'pescoco' | 'extra') => opts.zoeira || out[k] === 'nenhum';
  const hat = chance(z) ? crazy('chapeu') : chance(0.08) ? any('chapeu') : null;
  if (hat && free('chapeu')) out.chapeu = hat;
  const glasses = chance(z) ? crazy('oculos') : chance(0.06) ? any('oculos') : null;
  if (glasses && free('oculos')) out.oculos = glasses;
  const neck = chance(z * 0.7) ? crazy('pescoco') : null;
  if (neck && free('pescoco')) out.pescoco = neck;
  const shirt = chance(0.7) ? crazy('camisa') : any('camisa');
  if (opts.zoeira) out.camisa = shirt;
  const back = chance(z * 0.6) ? crazy('extra') : null;
  if (back && free('extra')) out.extra = back;
  if (opts.zoeira && chance(0.5)) out.peso = 80 + pickIdx(21); // zoeira gosta de barriga
  // O Gei não entra no sorteio: só aparece para quem escolhe.
  out.personagem = chance(0.45) ? 'trancas' : 'barbudo';
  return out as CharacterVisual;
}

/** Personagem que vale nesta torcida: o Gei é diretoria da Cearalove, nas outras vira o padrão. */
export function personagemDaTorcida(id: CharacterVisual['personagem'], torcida: string): CharacterVisual['personagem'] {
  return id === 'gei' && torcida !== 'cearalove' ? DEFAULT_VISUAL.personagem : id;
}

/** Cor (hex) de uma opção com cor (pele, cabelo, tênis). */
export function visualColor(key: 'pele' | 'corCabelo' | 'corTenis', id: string): string {
  const opt = VISUAL_OPTIONS[key].find((o) => o.id === id) ?? VISUAL_OPTIONS[key][0];
  return opt.cor;
}

/** Cor (hex) das peças de cor livre; null = "cor da torcida" (o boneco resolve pelo time). */
export function paletteColor(key: 'corBaixo' | 'corChapeu' | 'corMao', id: string): string | null {
  if (id === 'time') return key === 'corMao' ? '#f2f2f2' : null;
  const opt = (VISUAL_OPTIONS[key] as readonly { id: string; cor: string }[]).find((o) => o.id === id);
  return opt && !opt.cor.startsWith('linear') ? opt.cor : null;
}

/** Cor da barba: a própria ou a do cabelo. */
export function beardColor(v: CharacterVisual): string {
  return visualColor('corCabelo', v.corBarba === 'igual' ? v.corCabelo : v.corBarba);
}

// ---- Desbloqueio por nível (só cosmético). Opção fora da tabela é livre desde o nível 1.

export const VISUAL_UNLOCKS: { [K in VisualKey]?: Partial<Record<CharacterVisual[K], number>> } = {
  camisa: { mangaLonga: 2, semCamisa: 5 },
  pintura: { listras: 2, metade: 4, mascara: 10 },
  extra: { munhequeira: 3, cachecol: 5, capa: 12 },
  corCabelo: { azul: 3, platinado: 4, rosa: 5, verde: 7 },
  oculos: { escuro: 3 },
  pescoco: { corrente: 7 },
  cabelo: { moicano: 4, trancas: 5, dreads: 6, mullet: 8 },
  barba: { bigodao: 4, lenhador: 6 },
  corTenis: { amarelo: 6, rosa: 8 },
  sobrancelha: { monocelha: 9 },
};

/**
 * Níveis pensados para as peças do guarda-roupa novo. Por enquanto tudo livre: ligar
 * PECAS_NOVAS_POR_NIVEL passa a valer esta tabela (editor, API e sorteio já respeitam).
 */
export const UNLOCKS_PLANEJADOS: { [K in VisualKey]?: Partial<Record<CharacterVisual[K], number>> } = {
  camisa: { jaqueta: 3, aberta: 4, cropped: 6, abada: 9 },
  chapeu: { bonePraTras: 2, palha: 3, capacete: 4, festa: 5, cone: 6, cangaceiro: 7, sombrero: 8, cartola: 10, chifre: 11, coroa: 15 },
  oculos: { aviador: 2, grau: 2, juliet: 4, tresD: 5, estrela: 6, coracao: 7, bigode: 9 },
  pescoco: { apito: 2, gravata: 4, colarHavaiano: 5, cordaoOuro: 11 },
  baixo: { bermuda: 2, calca: 2, sambaCancao: 3, cueca: 5, sunga: 6, fralda: 13 },
  estampaBaixo: { listras: 2, xadrez: 3, bolinha: 4, coracao: 6, oncinha: 8 },
  calcado: { chinelo: 2, bota: 3, descalco: 4 },
  mao: { bandagem: 2, luvaSemDedo: 3, luva: 4, boxe: 10 },
  extra: { mochila: 3, pochete: 4, boia: 9, asas: 14 },
};
export const PECAS_NOVAS_POR_NIVEL = false;

/** Tabela de desbloqueio em vigor (com ou sem as peças novas). */
export function unlockTable(novas = PECAS_NOVAS_POR_NIVEL): typeof VISUAL_UNLOCKS {
  if (!novas) return VISUAL_UNLOCKS;
  const out: Record<string, Record<string, number>> = {};
  for (const k of VISUAL_KEYS) {
    const a = { ...(VISUAL_UNLOCKS[k] as Record<string, number> | undefined), ...(UNLOCKS_PLANEJADOS[k] as Record<string, number> | undefined) };
    if (Object.keys(a).length) out[k] = a;
  }
  return out as typeof VISUAL_UNLOCKS;
}

/** Nível que libera a opção (1 = livre). */
export function unlockLevel(key: VisualKey, id: string): number {
  return (unlockTable()[key] as Record<string, number> | undefined)?.[id] ?? 1;
}

/** Chaves do visual com opção acima do nível. */
export function lockedKeys(v: CharacterVisual, level: number): VisualKey[] {
  return VISUAL_KEYS.filter((k) => unlockLevel(k, v[k]) > level);
}

/** Troca o que está bloqueado pelo padrão (sorteio e visual inicial de quem ainda não pode usar tudo). */
export function clampVisual(v: CharacterVisual, level: number): CharacterVisual {
  const out: Record<string, string | number> = { ...v };
  for (const k of lockedKeys(v, level)) out[k] = DEFAULT_VISUAL[k];
  return out as CharacterVisual;
}

export interface VisualUnlock {
  key: VisualKey;
  id: string;
  nome: string;
  level: number;
}

/** Todos os desbloqueios, do menor nível para o maior. */
export const ALL_UNLOCKS: VisualUnlock[] = VISUAL_KEYS.flatMap((key) =>
  Object.entries((unlockTable()[key] ?? {}) as Record<string, number>).map(([id, level]) => ({
    key,
    id,
    level,
    nome: VISUAL_OPTIONS[key].find((o) => o.id === id)!.nome,
  })),
).sort((a, b) => a.level - b.level);

/** Os próximos `n` desbloqueios acima do nível. */
export function nextUnlocks(level: number, n: number): VisualUnlock[] {
  return ALL_UNLOCKS.filter((u) => u.level > level).slice(0, n);
}

/** O que o nível `level` libera (para "subiu de nível" e o selo NOVO). */
export function unlocksAt(level: number): VisualUnlock[] {
  return ALL_UNLOCKS.filter((u) => u.level === level);
}
