import { DEFAULT_COMBAT_DATA, type FighterSnapshot, findMove, type Vec2, yawTo } from '@torcidas/shared';

// Regras puras do feedback de vida e fúria (testadas sem navegador) e a opção "reduzir flashes".

/** "Você está morrendo": 0 = ok, 1 = perigo, 2 = crítico. */
export type Perigo = 0 | 1 | 2;

/** Histerese: entra abaixo de 30% e só sai acima de 35% (não fica ligando e desligando); crítico abaixo de 15%. */
export function perigo(hp: number, max: number, prev: Perigo): Perigo {
  const f = hp / max;
  if (prev > 0 ? f > 0.35 : f >= 0.3) return 0;
  return f < 0.15 ? 2 : 1;
}

/** Ritmo do coração: 70 bpm com 30% de vida até 150 bpm com 5%. */
export function heartBpm(hp: number, max: number): number {
  const k = Math.max(0, Math.min(1, (0.3 - hp / max) / 0.25));
  return 70 + 80 * k;
}

/** Combo da fúria: sobe meio tom por acerto (o 1º no tom normal), até o 8º. */
export function comboPitch(combo: number): number {
  return 2 ** ((Math.max(1, Math.min(8, combo)) - 1) / 12);
}

/** Pesado de um rival vindo em você (carregando ou no começo do golpe, perto e de frente): dá tempo de bloquear ou esquivar. */
export function pesadoVindo(f: Pick<FighterSnapshot, 'state' | 'stateTick' | 'move' | 'pos' | 'facing'>, me: Vec2): boolean {
  const def = findMove(DEFAULT_COMBAT_DATA, f.move);
  if (f.state !== 'charging' && !(f.state === 'attack' && def?.kind === 'heavy' && f.stateTick <= def.startup)) return false;
  if (Math.hypot(me.x - f.pos.x, me.z - f.pos.z) > 4) return false;
  const a = yawTo(f.pos, me) - f.facing;
  return Math.cos(a) > 0.5; // até 60° para cada lado
}

const FLASH_KEY = 'torcidas:menos-flash';
let menosFlash = (() => {
  try {
    return localStorage.getItem(FLASH_KEY) === '1';
  } catch {
    return false;
  }
})();

/** Acessibilidade: troca piscar e pulsos de tela por bordas fixas. */
export function reduceFlashes(): boolean {
  return menosFlash;
}

export function setReduceFlashes(v: boolean): void {
  menosFlash = v;
  try {
    localStorage.setItem(FLASH_KEY, v ? '1' : '0');
  } catch {
    // sem storage: vale só nesta sessão
  }
}
