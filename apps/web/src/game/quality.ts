// Qualidade automática: se o FPS ficar baixo por um tempo, desce um nível. Só desce, nunca volta
// (ligar/desligar sombra recompila os shaders; ficar alternando seria pior que o FPS baixo).
// shortcut: não sobe de volta; se jogadores reclamarem de qualidade presa, adicionar subida com histerese longa.

// pixelRatio é a escala de render, mesmo acima da tela: 2 numa tela comum é supersampling (antisserrilhado
// também dentro das peças, onde o MSAA não chega: faixas do toon, bordas pintadas de camisa e barba).
export const QUALITY_LEVELS = [
  { pixelRatio: 2, shadows: true },
  { pixelRatio: 1.5, shadows: true },
  { pixelRatio: 1, shadows: true },
  { pixelRatio: 1, shadows: false },
] as const;

export const LOW_FPS = 50;
/** Segundos seguidos abaixo de LOW_FPS antes de descer um nível. */
export const LOW_FOR_S = 3;

export interface QualityState {
  level: number;
  lowFor: number;
}

export function stepQuality(s: QualityState, fps: number, dt: number): QualityState {
  if (fps >= LOW_FPS) return { level: s.level, lowFor: 0 };
  const lowFor = s.lowFor + dt;
  if (lowFor < LOW_FOR_S || s.level >= QUALITY_LEVELS.length - 1) return { level: s.level, lowFor };
  return { level: s.level + 1, lowFor: 0 };
}

/** Teto de pixels renderizados (~2560 × 1440): acima disso o supersampling custa caro e quase não se vê. */
export const MAX_PIXELS = 2560 * 1440;

/** pixelRatio do nível, limitado pelo tamanho da tela: 2 só em tela pequena; em tela grande cai até 1 (nunca abaixo). */
export function pixelRatioFor(level: number, cssW: number, cssH: number): number {
  const want = QUALITY_LEVELS[Math.min(level, QUALITY_LEVELS.length - 1)]!.pixelRatio;
  const cap = Math.sqrt(MAX_PIXELS / Math.max(1, cssW * cssH));
  return Math.min(want, Math.max(1, Math.round(cap * 4) / 4));
}
