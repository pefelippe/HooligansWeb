import { enterState, type Fighter } from './fsm';
import { freshDurability, reserveOf, type SimState } from './sim';
import type { CombatData, WeaponDef } from './types';
import { DEFAULT_COMBAT_DATA } from './weapons';

// Loja da partida (tecla J): em qualquer lugar (menos caído no chão). Dinheiro só vale na partida.

/** true deixa tudo de graça e liberado (sem nível). Por enquanto o jogo é todo gratuito. */
export const FREE_SHOP = true;

export const CURATIVO = {
  id: 'curativo',
  nome: 'Curativo',
  // TODO(plano): preço não chegou no texto colado do plano. Provisório. Cura e canalização: constants.curativo.
  preco: 150,
  maxPorJogador: 3,
} as const;

/** Bandagens vêm em pacote. Cura e recarga: constants.bandagem. */
export const BANDAGEM = { id: 'bandagem', nome: 'Bandagens ×5', preco: 100, pacote: 5, max: 15 } as const;

/** Arremessáveis de controle de grupo (não matam, derrubam). Efeito: constants.throwables. */
export const BOMBA = { id: 'bomba', nome: 'Bombas caseiras ×5', preco: 250, pacote: 5, max: 20 } as const;
export const GAS = { id: 'gas', nome: 'Gás lacrimogêneo', preco: 300, max: 2 } as const;
/** Colete: compra enche os pontos dele (constants.colete). */
export const COLETE = { id: 'colete', nome: 'Colete', preco: 400 } as const;

/** Pentes para todas as armas de fogo de uma vez, até `max` pentes na mochila. */
export const MUNICAO = { id: 'municao', nome: 'Munição', preco: 150, pentes: 2, max: 4 } as const;

export type ShopCategory = 'branca' | 'arremessavel' | 'fogo' | 'equipamento';

export interface ShopItem {
  id: string;
  nome: string;
  preco: number;
  tipo: 'arma' | 'item';
  categoria: ShopCategory;
  /** Nível da conta para comprar (1 = livre). */
  nivelMin: number;
}

export function shopItems(data: CombatData = DEFAULT_COMBAT_DATA): ShopItem[] {
  const armas = Object.values(data.weapons)
    .filter((w): w is typeof w & { preco: number } => w.preco !== null)
    .map((w): ShopItem => ({ id: w.id, nome: w.nome, preco: FREE_SHOP ? 0 : w.preco, tipo: 'arma', categoria: w.municao ? 'fogo' : 'branca', nivelMin: FREE_SHOP ? 1 : (w.nivelMin ?? 1) }));
  const item = (i: { id: string; nome: string; preco: number }, categoria: ShopCategory): ShopItem => ({ id: i.id, nome: i.nome, preco: FREE_SHOP ? 0 : i.preco, tipo: 'item', categoria, nivelMin: 1 });
  const itens = [item(MUNICAO, 'fogo'), item(BOMBA, 'arremessavel'), item(GAS, 'arremessavel'), item(CURATIVO, 'equipamento'), item(BANDAGEM, 'equipamento'), item(COLETE, 'equipamento')];
  return [...armas, ...itens];
}

export type BuyResult =
  | { ok: true; item: ShopItem }
  | { ok: false; reason: 'item_inexistente' | 'morto' | 'saldo_insuficiente' | 'ja_possui' | 'limite' | 'nivel' | 'loja_fechada' };

const guns = (data: CombatData): (WeaponDef & { municao: number })[] => Object.values(data.weapons).filter((w): w is WeaponDef & { municao: number } => !!w.municao);
/** Mochila cheia de bala para todas as armas de fogo. */
export const ammoFull = (f: Fighter, data: CombatData = DEFAULT_COMBAT_DATA): boolean => guns(data).every((w) => reserveOf(f, w) >= w.municao * MUNICAO.max);

export function canBuy(f: Fighter, itemId: string, data: CombatData = DEFAULT_COMBAT_DATA): BuyResult {
  const item = shopItems(data).find((i) => i.id === itemId);
  if (!item) return { ok: false, reason: 'item_inexistente' };
  if (f.level < item.nivelMin) return { ok: false, reason: 'nivel' };
  if (f.money < item.preco) return { ok: false, reason: 'saldo_insuficiente' };
  if (item.tipo === 'arma' && (f.weapon === item.id || f.bag.some((w) => w.id === item.id))) return { ok: false, reason: 'ja_possui' };
  if (item.id === CURATIVO.id && f.curativos >= CURATIVO.maxPorJogador) return { ok: false, reason: 'limite' };
  if (item.id === BANDAGEM.id && f.bandagens >= BANDAGEM.max) return { ok: false, reason: 'limite' };
  if (item.id === BOMBA.id && f.bombas >= BOMBA.max) return { ok: false, reason: 'limite' };
  if (item.id === GAS.id && f.gases >= GAS.max) return { ok: false, reason: 'limite' };
  if (item.id === MUNICAO.id && ammoFull(f, data)) return { ok: false, reason: 'limite' };
  if (item.id === COLETE.id && f.colete >= data.constants.colete.hp) return { ok: false, reason: 'limite' };
  return { ok: true, item };
}

/** Valida e aplica a compra. A arma da mão vai para a mochila; a comprada fica até quebrar. */
export function buy(s: SimState, f: Fighter, itemId: string, data: CombatData = DEFAULT_COMBAT_DATA): BuyResult {
  const r = canBuy(f, itemId, data);
  if (!r.ok) return r;
  f.money -= r.item.preco;
  if (r.item.tipo === 'arma') {
    // A arma da mão vai para a mochila (roda do mouse troca).
    f.bag.push({ id: f.weapon, durability: f.durability });
    if (f.state === 'reloading') enterState(f, 'idle');
    f.weapon = r.item.id;
    f.inHand = null;
    f.durability = freshDurability(data.weapons[r.item.id]);
  } else if (r.item.id === MUNICAO.id) {
    for (const w of guns(data)) f.reserva[w.id] = Math.min(w.municao * MUNICAO.max, reserveOf(f, w) + w.municao * MUNICAO.pentes);
  } else if (r.item.id === BANDAGEM.id) {
    f.bandagens = Math.min(BANDAGEM.max, f.bandagens + BANDAGEM.pacote);
  } else if (r.item.id === BOMBA.id) {
    f.bombas = Math.min(BOMBA.max, f.bombas + BOMBA.pacote);
  } else if (r.item.id === GAS.id) {
    f.gases++;
  } else if (r.item.id === COLETE.id) {
    f.colete = data.constants.colete.hp;
  } else {
    f.curativos++;
  }
  return r;
}
