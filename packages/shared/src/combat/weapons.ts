import type { CombatConstants, CombatData, MoveDef, WeaponDef } from './types';

// Valores iniciais para afinar no combat lab. Frames são ticks a 60 Hz.

type MoveOverrides = Partial<MoveDef> & Pick<MoveDef, 'id'>;

const LIGHT_BASE: Omit<MoveDef, 'id'> = {
  kind: 'light',
  startup: 5,
  active: 3,
  recovery: 10,
  damage: 6,
  staminaCost: 8,
  hitbox: { shape: 'arc', range: 1.1, halfAngleDeg: 50 },
  hitstun: 10, // o 2º golpe chega uns 8 ticks depois: emenda; quem para no 1º perde a vez
  blockstun: 10,
  knockback: 1.5,
  hitstop: 3,
  cancelWindow: [9, 16],
  canChainInto: [],
  armorTicks: 0,
  lunge: 0.2,
};

const HEAVY_BASE: Omit<MoveDef, 'id'> = {
  kind: 'heavy',
  startup: 14,
  active: 4,
  recovery: 22,
  damage: 16,
  staminaCost: 22,
  hitbox: { shape: 'arc', range: 1.3, halfAngleDeg: 45 },
  hitstun: 30, // +4 no acerto (26 deixava o pesado em +0: arriscar 14 ticks de startup sem ganhar nada)
  blockstun: 16,
  knockback: 4,
  hitstop: 6,
  cancelWindow: null,
  canChainInto: [],
  armorTicks: 12,
  lunge: 0.4,
  chargeTicks: 40,
  chargeDamageBonus: 0.6,
};

const move = (base: Omit<MoveDef, 'id'>, o: MoveOverrides): MoveDef => ({ ...base, ...o });
/** Leve sem janela explícita: encadeia da recuperação até o fim (acompanha os frames da arma, depois do acerto). */
const light = (o: MoveOverrides): MoveDef => {
  const m = move(LIGHT_BASE, o);
  return 'cancelWindow' in o ? m : { ...m, cancelWindow: [m.startup + m.active + 1, moveTotal(m)] };
};
const moveTotal = (m: MoveDef) => m.startup + m.active + m.recovery;
const heavy = (o: MoveOverrides) => move(HEAVY_BASE, o);

/**
 * Combo leve de 3 golpes: cada um encadeia no próximo dentro da janela de cancel. O 2º solta o alvo antes de o
 * 3º chegar (dá para bloquear ou sair); o 3º joga longe e deixa quem bateu exposto.
 */
function chain3(prefix: string, moves: [Partial<MoveDef>, Partial<MoveDef>, Partial<MoveDef>]): MoveDef[] {
  const ids = [`${prefix}.l1`, `${prefix}.l2`, `${prefix}.l3`] as const;
  return [
    light({ ...moves[0], id: ids[0], canChainInto: [ids[1]] }),
    light({ hitstun: 7, ...moves[1], id: ids[1], canChainInto: [ids[2]] }),
    light({ cancelWindow: null, hitstun: 22, knockback: 9, recovery: 22, ...moves[2], id: ids[2], canChainInto: [] }),
  ];
}

type BaseWeapon = Omit<WeaponDef, 'moves'> & { moves: Omit<WeaponDef['moves'], 'special'> };

const BASE_WEAPONS: BaseWeapon[] = [
  {
    id: 'punhos',
    nome: 'Punhos',
    tipo: 'nenhum',
    material: 'carne',
    preco: null,
    durabilidade: null,
    blockAbsorb: 0.5,
    blockStability: 1,
    moves: {
      light: chain3('punhos', [
        {},
        { damage: 7, recovery: 11 },
        { startup: 7, active: 4, damage: 10, hitstop: 5 },
      ]),
      heavy: heavy({ id: 'punhos.h' }),
    },
  },
  {
    id: 'soqueira',
    nome: 'Soqueira',
    tipo: 'contundente',
    material: 'metal',
    // TODO(plano): preço não chegou no texto colado do plano. Valor provisório.
    preco: 200,
    durabilidade: null,
    blockAbsorb: 0.55,
    blockStability: 1,
    moves: {
      light: chain3('soqueira', [
        { damage: 9 },
        { damage: 10, recovery: 11 },
        { startup: 7, active: 4, damage: 16, hitstop: 5 },
      ]),
      heavy: heavy({ id: 'soqueira.h', damage: 26 }),
    },
  },
  {
    id: 'garrafa',
    nome: 'Garrafa',
    tipo: 'contundente',
    material: 'vidro',
    preco: 100, // TODO(plano): preço provisório
    durabilidade: 1,
    quebraEm: 'caco',
    blockAbsorb: 0.45,
    blockStability: 0.9,
    moves: {
      light: [light({ id: 'garrafa.l1', startup: 7, active: 3, recovery: 14, damage: 18, hitstun: 24, knockback: 2.5, hitstop: 6, cancelWindow: null, hitbox: { shape: 'arc', range: 1.3, halfAngleDeg: 55 } })],
      heavy: heavy({ id: 'garrafa.h', damage: 26, hitbox: { shape: 'arc', range: 1.4, halfAngleDeg: 50 } }),
    },
  },
  {
    id: 'caco',
    nome: 'Caco de garrafa',
    tipo: 'cortante',
    material: 'vidro',
    preco: null,
    durabilidade: 6,
    blockAbsorb: 0.3,
    blockStability: 0.8,
    moves: {
      light: chain3('caco', [
        { damage: 5, bleed: true },
        { damage: 5, bleed: true },
        { startup: 6, damage: 7, bleed: true },
      ]),
      heavy: heavy({ id: 'caco.h', damage: 12, bleed: true, startup: 12 }),
    },
  },
  {
    id: 'faca',
    nome: 'Faca',
    tipo: 'cortante',
    material: 'metal',
    preco: 400, // TODO(plano): preço provisório
    durabilidade: 30,
    blockAbsorb: 0.35,
    blockStability: 0.9,
    moves: {
      light: chain3('faca', [
        { startup: 4, damage: 6, bleed: true, recovery: 9 },
        { startup: 4, damage: 6, bleed: true, recovery: 9 },
        { startup: 6, active: 3, damage: 9, bleed: true },
      ]),
      heavy: heavy({ id: 'faca.h', startup: 12, damage: 18, bleed: true, hitbox: { shape: 'capsule', from: 0.2, to: 1.3, radius: 0.2 } }),
    },
  },
  {
    id: 'punhal',
    nome: 'Punhal',
    tipo: 'perfurante',
    material: 'metal',
    preco: 500, // TODO(plano): preço provisório
    durabilidade: 25,
    blockAbsorb: 0.35,
    blockStability: 0.9,
    moves: {
      light: chain3('punhal', [
        { startup: 6, damage: 8, backstabMultiplier: 2.5, hitbox: { shape: 'capsule', from: 0.2, to: 1.2, radius: 0.18 } },
        { startup: 6, damage: 8, backstabMultiplier: 2.5, hitbox: { shape: 'capsule', from: 0.2, to: 1.2, radius: 0.18 } },
        { startup: 8, damage: 12, backstabMultiplier: 2.5, hitbox: { shape: 'capsule', from: 0.2, to: 1.3, radius: 0.18 } },
      ]),
      heavy: heavy({ id: 'punhal.h', damage: 24, backstabMultiplier: 3, hitbox: { shape: 'capsule', from: 0.2, to: 1.4, radius: 0.2 } }),
    },
  },
  {
    id: 'cassetete',
    nome: 'Cassetete',
    tipo: 'contundente',
    material: 'madeira',
    preco: 350, // TODO(plano): preço provisório
    durabilidade: 40,
    blockAbsorb: 0.85,
    blockStability: 1.6,
    moves: {
      light: chain3('cassetete', [
        { startup: 6, damage: 9, hitbox: { shape: 'arc', range: 1.5, halfAngleDeg: 55 } },
        { startup: 6, damage: 9, hitbox: { shape: 'arc', range: 1.5, halfAngleDeg: 55 } },
        { startup: 8, active: 4, damage: 13, hitstop: 5, hitbox: { shape: 'arc', range: 1.6, halfAngleDeg: 50 } },
      ]),
      heavy: heavy({ id: 'cassetete.h', damage: 22, hitbox: { shape: 'arc', range: 1.6, halfAngleDeg: 45 } }),
    },
  },
  {
    id: 'taco',
    nome: 'Taco de beisebol',
    tipo: 'contundente',
    material: 'madeira',
    preco: 600, // TODO(plano): preço provisório
    durabilidade: 30,
    blockAbsorb: 0.7,
    blockStability: 1.3,
    moves: {
      light: [
        light({ id: 'taco.l1', startup: 11, active: 4, recovery: 18, damage: 14, staminaCost: 14, hitstun: 12, knockback: 3, hitstop: 5, cancelWindow: [16, 26], canChainInto: ['taco.l2'], lunge: 0.3, hitbox: { shape: 'arc', range: 1.85, halfAngleDeg: 55 } }),
        light({ id: 'taco.l2', startup: 11, active: 4, recovery: 22, damage: 16, staminaCost: 14, hitstun: 24, knockback: 4, hitstop: 6, cancelWindow: null, lunge: 0.3, hitbox: { shape: 'arc', range: 1.85, halfAngleDeg: 55 } }),
      ],
      heavy: heavy({ id: 'taco.h', startup: 20, active: 5, recovery: 28, damage: 30, staminaCost: 30, knockback: 6, knockdown: true, armorTicks: 16, hitbox: { shape: 'arc', range: 2.0, halfAngleDeg: 50 } }),
    },
  },
  {
    id: 'barra',
    nome: 'Barra de ferro',
    tipo: 'contundente',
    material: 'metal',
    preco: 700, // TODO(plano): preço provisório
    durabilidade: 50,
    blockAbsorb: 0.75,
    blockStability: 1.4,
    moves: {
      light: [
        light({ id: 'barra.l1', startup: 13, active: 4, recovery: 20, damage: 16, staminaCost: 16, hitstun: 14, knockback: 3.5, hitstop: 6, guardDamage: 1.8, cancelWindow: [18, 30], canChainInto: ['barra.l2'], lunge: 0.3, hitbox: { shape: 'arc', range: 1.7, halfAngleDeg: 50 } }),
        light({ id: 'barra.l2', startup: 13, active: 4, recovery: 24, damage: 18, staminaCost: 16, hitstun: 26, knockback: 4, hitstop: 6, guardDamage: 1.8, cancelWindow: null, lunge: 0.3, hitbox: { shape: 'arc', range: 1.7, halfAngleDeg: 50 } }),
      ],
      heavy: heavy({ id: 'barra.h', startup: 22, active: 5, recovery: 30, damage: 32, staminaCost: 32, knockback: 5, guardDamage: 3, armorTicks: 18, hitbox: { shape: 'arc', range: 1.8, halfAngleDeg: 45 } }),
    },
  },
  {
    // Tiro em linha reta (clique), uns 4 por segundo, dano baixo. O hitstun é menor que o intervalo: não prende ninguém.
    // Pesado e especial são coronhadas.
    // Pente vazio: recarrega da mochila. Mochila vazia: só coronhada, até comprar munição.
    id: 'pistola',
    nome: 'Pistola',
    tipo: 'perfurante',
    material: 'metal',
    preco: 1500,
    durabilidade: null,
    municao: 20,
    reserva: 40,
    recarga: 75,
    nivelMin: 3,
    blockAbsorb: 0.4,
    blockStability: 0.9,
    cooldown: 16,
    moves: {
      light: [light({ id: 'pistola.l1', startup: 4, active: 2, recovery: 8, damage: 12, staminaCost: 2, hitstun: 8, blockstun: 6, knockback: 0.8, hitstop: 2, cancelWindow: null, lunge: 0, shot: { fullRange: 15, minScale: 0.4 }, hitbox: { shape: 'capsule', from: 0.4, to: 50, radius: 0.5 } })],
      heavy: heavy({ id: 'pistola.h', damage: 14, hitbox: { shape: 'arc', range: 1.2, halfAngleDeg: 45 } }),
    },
  },
  {
    // Quase mata num tiro, mas são só 8 balas e 1,8 s entre um tiro e outro.
    id: 'revolver',
    nome: 'Revólver',
    tipo: 'perfurante',
    material: 'metal',
    preco: 2200,
    durabilidade: null,
    municao: 8,
    reserva: 16,
    recarga: 135,
    nivelMin: 6,
    blockAbsorb: 0.4,
    blockStability: 0.9,
    cooldown: 110,
    moves: {
      light: [light({ id: 'revolver.l1', startup: 8, active: 2, recovery: 16, damage: 90, staminaCost: 4, hitstun: 32, blockstun: 20, knockback: 5, hitstop: 6, cancelWindow: null, lunge: 0, shot: { fullRange: 22, minScale: 0.6 }, hitbox: { shape: 'capsule', from: 0.4, to: 70, radius: 0.45 } })],
      heavy: heavy({ id: 'revolver.h', damage: 14, hitbox: { shape: 'arc', range: 1.2, halfAngleDeg: 45 } }),
    },
  },
];

const KICK: MoveDef = {
  id: 'chute',
  kind: 'kick',
  startup: 9,
  active: 3,
  recovery: 20,
  damage: 8,
  staminaCost: 18,
  hitbox: { shape: 'capsule', from: 0.2, to: 1.0, radius: 0.3 },
  hitstun: 0,
  blockstun: 14,
  knockback: 4,
  hitstop: 5,
  cancelWindow: null,
  canChainInto: [],
  armorTicks: 0,
  lunge: 0.2,
  knockdown: true,
  low: true,
};

const SPECIAL_BASE: Omit<MoveDef, 'id'> = {
  kind: 'special',
  startup: 10,
  active: 5,
  recovery: 24,
  damage: 20,
  staminaCost: 10,
  hitbox: { shape: 'arc', range: 1.4, halfAngleDeg: 50 },
  hitstun: 30,
  blockstun: 18,
  knockback: 4,
  hitstop: 6,
  cancelWindow: null,
  canChainInto: [],
  armorTicks: 10,
  lunge: 0.4,
};
const special = (o: MoveOverrides) => move(SPECIAL_BASE, o);

/**
 * Combo de cada arma (tecla R, gasta Raça): golpes encadeados com armadura; o último derruba.
 * O efeito da arma (sangrar, atordoar, não bloqueável) vale em cada golpe da sequência.
 */
const SPECIALS: Record<string, MoveDef> = {
  // Sequência de rua: socos alternados e o último (um chute, no desenho) derruba.
  punhos: special({ id: 'punhos.esp', startup: 6, active: 25, recovery: 22, damage: 5, hitstun: 14, knockback: 1, hitstop: 2, armorTicks: 31, lunge: 1.2, multiHit: { interval: 5, finalKnockdown: true }, hitbox: { shape: 'arc', range: 1.15, halfAngleDeg: 50 } }),
  soqueira: special({ id: 'soqueira.esp', startup: 6, active: 25, recovery: 22, damage: 7, hitstun: 14, knockback: 1, hitstop: 2, armorTicks: 31, lunge: 1.2, multiHit: { interval: 5, finalKnockdown: true }, hitbox: { shape: 'arc', range: 1.15, halfAngleDeg: 50 } }),
  // Garrafadas: cada uma atordoa um pouco; a garrafa quebra no primeiro acerto (durabilidade 1).
  garrafa: special({ id: 'garrafa.esp', startup: 8, active: 24, recovery: 24, multiHit: { interval: 8, finalKnockdown: true }, damage: 11, stunTicks: 30, armorTicks: 32, hitstun: 18, knockback: 1, hitbox: { shape: 'arc', range: 1.3, halfAngleDeg: 45 } }),
  caco: special({ id: 'caco.esp', startup: 8, active: 24, recovery: 24, multiHit: { interval: 8, finalKnockdown: true }, damage: 7, stunTicks: 24, bleed: true, armorTicks: 32, hitstun: 18, knockback: 1, hitbox: { shape: 'arc', range: 1.2, halfAngleDeg: 45 } }),
  // Facadas rápidas: cada uma abre um sangramento.
  faca: special({ id: 'faca.esp', startup: 6, active: 24, recovery: 24, multiHit: { interval: 8, finalKnockdown: true }, damage: 6, bleed: true, armorTicks: 30, hitstun: 18, knockback: 1, hitbox: { shape: 'arc', range: 1.25, halfAngleDeg: 70 } }),
  // Estocadas: sempre contam como pelas costas.
  punhal: special({ id: 'punhal.esp', startup: 10, active: 24, recovery: 24, multiHit: { interval: 8, finalKnockdown: true }, damage: 6, backstabMultiplier: 2.5, alwaysBackstab: true, lunge: 0.9, armorTicks: 34, hitstun: 18, knockback: 1, hitbox: { shape: 'capsule', from: 0.2, to: 1.5, radius: 0.22 } }),
  // Cacetadas em arco largo.
  cassetete: special({ id: 'cassetete.esp', startup: 10, active: 24, recovery: 24, multiHit: { interval: 8, finalKnockdown: true }, damage: 8, armorTicks: 34, hitstun: 18, knockback: 1.5, hitbox: { shape: 'arc', range: 1.8, halfAngleDeg: 75 } }),
  // Rodadas: giros de 360°.
  taco: special({ id: 'taco.esp', startup: 14, active: 30, recovery: 30, multiHit: { interval: 10, finalKnockdown: true }, damage: 8, knockback: 3, armorTicks: 44, hitstun: 20, hitbox: { shape: 'arc', range: 2.0, halfAngleDeg: 180 } }),
  // Coronhadas.
  pistola: special({ id: 'pistola.esp', startup: 8, active: 24, recovery: 24, multiHit: { interval: 8, finalKnockdown: true }, damage: 8, armorTicks: 32, hitstun: 18, knockback: 1, hitbox: { shape: 'arc', range: 1.3, halfAngleDeg: 50 } }),
  revolver: special({ id: 'revolver.esp', startup: 8, active: 24, recovery: 24, multiHit: { interval: 8, finalKnockdown: true }, damage: 8, armorTicks: 32, hitstun: 18, knockback: 1, hitbox: { shape: 'arc', range: 1.3, halfAngleDeg: 50 } }),
  // Marretadas lentas que não dá para bloquear.
  barra: special({ id: 'barra.esp', startup: 20, active: 30, recovery: 36, multiHit: { interval: 10, finalKnockdown: true }, damage: 13, knockback: 2, unblockable: true, armorTicks: 50, hitstun: 22, hitbox: { shape: 'arc', range: 2, halfAngleDeg: 35 } }),
};

/** Voadora: Q no ar. */
const VOADORA: MoveDef = {
  id: 'voadora',
  kind: 'context',
  startup: 4,
  active: 10,
  recovery: 18,
  damage: 14,
  staminaCost: 16,
  hitbox: { shape: 'capsule', from: 0.2, to: 1.1, radius: 0.35 },
  hitstun: 0,
  blockstun: 22,
  knockback: 6,
  hitstop: 6,
  cancelWindow: null,
  canChainInto: [],
  armorTicks: 0,
  lunge: 2.5,
  knockdown: true,
};

/** Cabeçada: E com inimigo atordoado na frente. */
const CABECADA: MoveDef = {
  id: 'cabecada',
  kind: 'context',
  startup: 6,
  active: 3,
  recovery: 18,
  damage: 15,
  staminaCost: 10,
  hitbox: { shape: 'arc', range: 1.0, halfAngleDeg: 40 },
  hitstun: 0,
  blockstun: 10,
  knockback: 3,
  hitstop: 7,
  cancelWindow: null,
  canChainInto: [],
  armorTicks: 0,
  lunge: 0.3,
  knockdown: true,
};

const SHOVE: MoveDef = {
  id: 'empurrao',
  kind: 'shove',
  startup: 8,
  active: 3,
  recovery: 18,
  damage: 2,
  staminaCost: 18,
  hitbox: { shape: 'capsule', from: 0.1, to: 0.9, radius: 0.35 },
  hitstun: 14,
  blockstun: 0,
  // Forte o bastante para esmagar contra o carro (splat) a até ~0,8 m da lataria.
  knockback: 8,
  hitstop: 4,
  cancelWindow: null,
  canChainInto: [],
  armorTicks: 0,
  lunge: 0.25,
  breaksGuard: true,
};

/** Pisão: chute/pesado caindo do alto (de cima do carro). Segura no ar e explode na aterrissagem. */
const PISAO: MoveDef = {
  id: 'pisao',
  kind: 'context',
  startup: 6,
  active: 4,
  recovery: 22,
  damage: 18,
  staminaCost: 16,
  hitbox: { shape: 'arc', range: 1.6, halfAngleDeg: 180 },
  hitstun: 0,
  blockstun: 20,
  knockback: 6,
  hitstop: 7,
  cancelWindow: null,
  canChainInto: [],
  armorTicks: 0,
  lunge: 0,
  cleave: { targets: Infinity, scale: 1 },
  knockdown: true,
  guardDamage: 2.5,
  plunge: true,
  // A carga vira o bônus da altura da queda (até +50%).
  chargeDamageBonus: 0.5,
};

/** Carrinho: Q correndo. Baixo, derruba, e o corpo rente ao chão passa por baixo de golpe alto. */
const CARRINHO: MoveDef = {
  id: 'carrinho',
  kind: 'kick',
  startup: 8,
  active: 12,
  recovery: 24,
  damage: 10,
  staminaCost: 22,
  hitbox: { shape: 'capsule', from: 0.2, to: 1.1, radius: 0.35 },
  hitstun: 0,
  blockstun: 16,
  knockback: 4,
  hitstop: 5,
  cancelWindow: null,
  canChainInto: [],
  armorTicks: 0,
  lunge: 1.2,
  knockdown: true,
  low: true,
  lowProfile: [4, 20],
};

/** Armas longas alcançam quem está em cima do carro e pegam até 3 de uma vez (o primeiro leva o dano cheio). */
const LONG_REACH = new Set(['taco', 'barra', 'cassetete']);

const WEAPON_LIST: WeaponDef[] = BASE_WEAPONS.map((w) => {
  const sp = SPECIALS[w.id];
  if (!sp) throw new Error(`arma ${w.id} sem especial`);
  const reach = (m: MoveDef): MoveDef => (LONG_REACH.has(w.id) ? { ...m, vReach: 1.6, cleave: { targets: 3, scale: 0.6 } } : m);
  return { ...w, moves: { light: w.moves.light.map(reach), heavy: reach(w.moves.heavy), special: reach(sp) } };
});

export const DEFAULT_CONSTANTS: CombatConstants = {
  // 150 de vida: brigas duram mais (playtest com 100: KO em ~3 s do primeiro dano).
  maxHp: 150,
  // Fôlego muito grande: correr e brigar por bastante tempo antes de cansar.
  maxStamina: 500,
  // Volta a recuperar em 0,25 s e enche em ~2 s.
  staminaRegenDelay: 15,
  staminaRegenPerTick: 4,
  staminaRegenPerTickBlocking: 0.4,
  walkSpeed: 4,
  runSpeed: 7,
  // ~3,5 min de corrida com o fôlego cheio.
  runStaminaPerTick: 0.04,
  jumpVelocity: 6.5,
  gravity: 24,
  jumpStaminaCost: 12,
  aimWalkSpeed: 2.6,
  jumpCooldownTicks: 60, // 1 s: o pulo dura ~0,55 s
  coyoteTicks: 6,
  // Números iniciais: afinar no lab (cenário com carro e grade).
  traverse: {
    probe: 1.0,
    vaultMaxHeight: 1.2,
    vaultMaxDepth: 0.8,
    vaultTicks: 20,
    vaultRunTicks: 16,
    hoodMaxDepth: 2.2,
    hoodTicks: 22,
    climbBaseTicks: 18,
    climbTicksPerMeter: 10,
    airMantleReach: 0.9,
    airMantleTicks: 12,
    cost: 12,
    carrierTicksMultiplier: 1.5,
  },
  landing: { rollMinFall: 1.5, lagMinFall: 1.5, lagSlowTicks: 20 },
  fall: { minHeight: 1.2, damage: 5 },
  vReachUp: 0.9,
  vReachDown: 1.0,
  magnet: { range: 2.2, coneDeg: 35, maxExtraLunge: 0.4 },
  splat: { minSpeed: 2.5, damage: 6, stunTicks: 35 },
  plunge: { minHeight: 1.0, bonusPerMeter: 0.25 },
  kickMaxTargetHeight: 0.35,
  blockWalkSpeed: 1.5,
  chargeWalkSpeed: 1.2,
  hurtRadius: 0.35,
  blockHalfAngleDeg: 75,
  parryWindow: 9,
  parryLockout: 24,
  blockEnterCost: 4,
  parryStagger: 45,
  parryHitstop: 6,
  parryStaminaRefund: 10,
  // Proporcional ao fôlego maior: o guard break continua possível.
  blockStaminaPerDamage: 4,
  guardBreakTicks: 60,
  dodge: {
    // Recarga do C: conta do começo da esquiva (passo 0,75 s; rolamento 2 s).
    step: { staminaCost: 14, duration: 12, distance: 1.4, iframes: [2, 7], cooldownTicks: 45 },
    roll: { staminaCost: 30, duration: 24, distance: 3, iframes: [2, 14], cooldownTicks: 120 },
    // Rolamento de aterrissagem: grátis e sem i-frames (só não perde o embalo).
    land: { staminaCost: 0, duration: 20, distance: 2.6, iframes: [0, 0], cooldownTicks: 0 },
    perfectWindow: 8,
    perfectStaminaRefund: 15,
  },
  counter: { window: 40, damageMultiplier: 1.6, minHitstun: 30 },
  blockCounterCost: 12,
  bareHandCutChipMultiplier: 1.5,
  raca: { max: 100, perDamageDealt: 0.3, perDamageTaken: 0.2, parry: 15, perfectDodge: 10, block: 2, specialCost: 70, shoutCost: 100, keepOnKo: 0.5 },
  shout: { duration: 40, radius: 8, buffTicks: 480, damageBonus: 0.2, staminaRegenMultiplier: 2 },
  headbuttRange: 1.2,
  curativo: { ticks: 120, interval: 30, amount: 15, walkSpeed: 1.2 },
  bandagem: { amount: 8, cooldown: 20, start: 3 },
  colete: { hp: 80, absorb: 0.5 },
  throwables: {
    cooldown: 40,
    range: 10,
    flightTicks: 36,
    bomba: { radius: 3.5, knockback: 10 },
    gas: { radius: 3.2, ticks: 360, staminaPerTick: 0.4, coughEvery: 90, coughTicks: 36 },
  },
  breath: { delay: 360, perTick: 0.15, cap: 90 },
  // Ar: 18 s nadando (9 s de braçada forte), volta cheio em ~3 s fora do fundo; sem ar, 10 de vida a cada meio segundo.
  agua: { rasoSpeedMultiplier: 0.6, swimSpeed: 2.2, strokeSpeed: 3.4, ar: 100, arPerTick: 100 / (18 * 60), strokeArMultiplier: 2, arRefillPerTick: 100 / (3 * 60), drownEvery: 30, drownDamage: 10 },

  knockdownTicks: 45,
  getUpTicks: 20,
  armorDamageMultiplier: 0.75,
  backstabMinAngleDeg: 120,
  bleed: { duration: 180, interval: 30, damagePerInterval: 1, maxStacks: 5 },
  gankWindow: 90,
  gankMultipliers: [1, 0.7, 0.5, 0.35, 0.3],
  hitSlow: { ticks: 24, speedMultiplier: 0.55 },
  escape: { afterHits: 2, staminaCost: 60 },
  stunBreak: { hits: 3, window: 45, protectTicks: 30 },
  fury: { max: 100, perDamage: 1.5, perDamageSolo: 0.6, perDamageDealt: 0.3, radius: 3.2, knockback: 9, ticks: 360, damageBonus: 0.15, hitstopBonus: 3, comboWindow: 72, decayDelay: 240, decayPerTick: 0.15 },
  assistWindow: 600,
  koFallTicks: 60,
  // Respawn cresce com a partida: 5 s no começo, 20 s no fim.
  respawnTicks: 300,
  respawnTicksEnd: 1200,
  spawnProtectionTicks: 180,
  inputBufferTicks: 12,
  attackTurnRate: 0.15,
  lockOnRange: 18,
  lockOnConeDeg: 40,
  attackMoveSpeed: 2.4,
  runAttack: { momentum: 0.85, decay: 0.92 },
  knockbackFriction: 0.85,
  sedeRadius: 6,
  sedeCoreRadius: 4.5,
  flag: { carrierSpeed: 0.88, pickupRange: 1.6, returnTicks: 1800, capturesToWin: 3, carrierDamageTaken: 0.65, pickupProtection: 60 },
  startCurativos: 2,
  sedeEnemyDamagePerTick: 0.5,
  sedeHealPerTick: 0.08,
};

export function createCombatData(): CombatData {
  return structuredClone({
    constants: DEFAULT_CONSTANTS,
    weapons: Object.fromEntries(WEAPON_LIST.map((w) => [w.id, w])),
    common: { kick: KICK, shove: SHOVE, voadora: VOADORA, cabecada: CABECADA, pisao: PISAO, carrinho: CARRINHO },
  });
}

/** Dados padrão. O combat lab usa createCombatData() para ter uma cópia editável. */
export const DEFAULT_COMBAT_DATA: CombatData = createCombatData();

export const WEAPON_IDS = WEAPON_LIST.map((w) => w.id);

/** Acha a definição de um golpe pelo id (o snapshot de rede só manda o id). */
export function findMove(data: CombatData, id: string | null): MoveDef | undefined {
  if (!id) return undefined;
  for (const m of Object.values(data.common)) if (m.id === id) return m;
  for (const w of Object.values(data.weapons)) {
    if (w.moves.heavy.id === id) return w.moves.heavy;
    if (w.moves.special.id === id) return w.moves.special;
    const m = w.moves.light.find((x) => x.id === id);
    if (m) return m;
  }
  return undefined;
}
