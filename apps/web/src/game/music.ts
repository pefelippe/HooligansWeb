import { MORRO, type Rect, type TeamSide } from '@torcidas/shared';
import { audioOut, FORMANTS } from './sfx';

/** Volume na partida (era 0,32; abaixado a pedido) e, mais baixo, no menu. */
const MUSIC_VOL = 0.14;
const MENU_VOL = 0.05;

// Música: funk carioca com batucada de torcida, sintetizado, em loop de 8 compassos, com agendamento
// à frente (lookahead) no relógio do WebAudio. A intensidade (0..1) acrescenta camadas quando a
// briga esquenta ou no último minuto; o menu toca só a base. A cena da partida (2/3, invasão) troca o baixo e o
// gancho no começo do compasso, e cada torcida tem o seu canto, sem letra (só as vogais do nome).

const BPM = 130;
const STEP = 60 / BPM / 4; // semicolcheia
const LOOKAHEAD = 0.12;
const STEPS = 128;

// Padrões de 16 passos (1 compasso 4/4) ou 32 (2 compassos).
const BUMBO = 'x.......x.x.....'; // "tum, tchá tchá, tum tum, tchá"
const PALMA = '...x..x.....x...';
const SURDO = '....x.......x.x.'; // resposta da torcida
const CAIXA = 'x.xxx.xxx.xxx.xx';
const CAIXA_ACC = 'x..x..x...x..x..';
const TAMBORIM = 'x.x.xx.x.x.x.xx.x.x.xx.x.x.x.xx.';
const AGOGO = 'x.x..x.x..x.x.x.x.x..x.x..x.x.x.';
const AGOGO_HI = 'x....x....x.....x....x....x.....';
const REPIQUE = '..............xx..............x.';
/** Último compasso: o bumbo sai e o repique chama a volta. */
const VIRADA = 'x..x..x.x.x.xxxx';
// Lá menor, um baixo por compasso; o gancho (passo de 32 → Hz) entra nos 4 compassos finais ou na briga.
const BAIXO = [110, 110, 87.31, 98, 110, 110, 87.31, 82.41];
const GANCHO: Record<number, number> = { 0: 440, 3: 440, 6: 523.25, 10: 493.88, 12: 440, 16: 440, 19: 440, 22: 392, 26: 415.3, 28: 440 };

/** Véspera: alguém está a uma dominação de invadir. */
export type Cena = 'base' | 'vespera' | 'ataque' | 'defesa';
/** Baixo de cada cena: sobe na véspera, anda no ataque e fica preso em meio-tom na defesa. */
const BAIXOS: Record<Cena, readonly number[]> = {
  base: BAIXO,
  vespera: [110, 110, 116.54, 116.54, 130.81, 130.81, 146.83, 164.81],
  ataque: [110, 130.81, 87.31, 98, 110, 130.81, 146.83, 164.81],
  defesa: [110, 116.54, 110, 103.83, 110, 116.54, 110, 82.41],
};
const PULSO = 'x.x.x.x.x.x.x.x.';
const SIRENE = 'x.....x.....x...';

type Silaba = readonly [hz: number, passos: number, vogal: keyof typeof FORMANTS | 'ih'];
/** Cantos de 4 compassos (passo de 64 → sílaba), em lá menor como a base. Os números são os times. */
export const CANTOS: Partial<Record<TeamSide, Record<number, Silaba>>> = {
  // "Ce-a-ra-lo-ve", subindo, e o "ôôô" de resposta.
  0: {
    0: [220, 3, 'eh'], 3: [220, 3, 'ah'], 6: [261.63, 4, 'ah'], 10: [246.94, 4, 'oh'], 14: [220, 5, 'eh'],
    32: [220, 6, 'oh'], 38: [246.94, 2, 'oh'], 40: [261.63, 6, 'oh'], 46: [220, 2, 'oh'], 48: [246.94, 4, 'oh'], 52: [196, 9, 'oh'],
  },
  // "Li-ons do Pi-ci", descendo e mais marcado, e o "ah ah ah".
  1: {
    0: [329.63, 4, 'ih'], 4: [293.66, 3, 'oh'], 8: [261.63, 2, 'oh'], 10: [261.63, 3, 'ih'], 13: [220, 6, 'ih'],
    32: [261.63, 3, 'ah'], 36: [261.63, 3, 'ah'], 40: [349.23, 7, 'ah'], 48: [293.66, 3, 'ah'], 52: [246.94, 9, 'ah'],
  },
};

interface Partida {
  conquistas?: Partial<Record<TeamSide, number>> | undefined;
}

/** Cena da partida para quem é do `time`; `sede` é a base que está aberta. */
export function cenaDaPartida(m: Partida, time: TeamSide, sede: TeamSide | undefined): Cena {
  if (sede !== undefined) return sede === time ? 'defesa' : 'ataque';
  return Object.values(m.conquistas ?? {}).some((n) => n >= MORRO.dominacoesParaInvadir - 1) ? 'vespera' : 'base';
}

/** Quem canta e quão alto (0..1): na invasão, a sua torcida; fora dela, a dona da base mais perto. */
export function cantoDe(sedes: readonly { team: TeamSide; area: Rect }[], pos: { x: number; z: number }, time: TeamSide, cena: Cena): { time: TeamSide; vol: number } {
  if (cena === 'ataque' || cena === 'defesa') return { time, vol: 1 };
  return sedes.map(({ team, area }) => ({ time: team, vol: Math.max(0, 1 - Math.hypot(pos.x - area.x, pos.z - area.z) / 60) * 0.7 })).reduce((a, b) => (b.vol > a.vol ? b : a));
}

let timer: ReturnType<typeof setInterval> | null = null;
let gain: GainNode | null = null;
let nextTime = 0;
let stepIdx = 0;
let intensity = 0;
let cena: Cena = 'base';
let canto: { time: TeamSide; vol: number } = { time: 0, vol: 0 };
/** O que o motor pediu; vale a partir do próximo compasso. */
let pedido: { cena: Cena; canto: typeof canto } = { cena, canto };
let mode: 'jogo' | 'menu' = 'jogo';
const MUSIC_KEY = 'torcidas:music-off';
let on = (() => {
  try {
    return localStorage.getItem(MUSIC_KEY) !== '1';
  } catch {
    return true;
  }
})();
let noise: AudioBuffer | null = null;

function noiseBuf(ctx: AudioContext): AudioBuffer {
  if (noise) return noise;
  noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const ch = noise.getChannelData(0);
  let seed = 987654;
  for (let i = 0; i < ch.length; i++) {
    seed = (seed * 16807) % 2147483647;
    ch[i] = (seed / 2147483647) * 2 - 1;
  }
  return noise;
}

function drum(ctx: AudioContext, out: AudioNode, t: number, f0: number, f1: number, dur: number, vol: number): void {
  const o = ctx.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function hiss(ctx: AudioContext, out: AudioNode, t: number, type: BiquadFilterType, freq: number, dur: number, vol: number): void {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf(ctx);
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(out);
  src.start(t, (stepIdx * 0.037) % 0.8);
  src.stop(t + dur + 0.02);
}

function bell(ctx: AudioContext, out: AudioNode, t: number, freq: number, vol: number): void {
  for (const [mult, v] of [
    [1, 1],
    [2.76, 0.4],
  ] as const) {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = freq * mult;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol * v, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + 0.2);
  }
}

/** Torcida cantando uma nota: três vozes desafinadas, uma oitava abaixo por baixo, pelos formantes da vogal. */
function coro(ctx: AudioContext, out: AudioNode, t: number, [hz, passos, vogal]: Silaba, vol: number): void {
  const dur = passos * STEP * 0.95;
  const src = ctx.createGain();
  src.gain.value = 0.3;
  for (const k of [0.991, 1, 1.011, 0.5]) {
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    // Voz de arquibancada chega na nota por baixo.
    o.frequency.setValueAtTime(hz * k * 0.94, t);
    o.frequency.linearRampToValueAtTime(hz * k, t + 0.06);
    o.connect(src);
    o.start(t);
    o.stop(t + dur + 0.05);
  }
  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, t);
  env.gain.linearRampToValueAtTime(vol, t + 0.04);
  env.gain.setValueAtTime(vol, t + dur * 0.7);
  env.gain.linearRampToValueAtTime(0.0001, t + dur);
  env.connect(out);
  for (const f of vogal === 'ih' ? [320, 2200] : FORMANTS[vogal]) {
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = f;
    bp.Q.value = 3;
    src.connect(bp).connect(env);
  }
}

function schedule(ctx: AudioContext, out: AudioNode, t: number, i: number): void {
  const at = (p: string) => p[i % p.length] === 'x';
  const tt = t + (i % 2 === 1 ? STEP * 0.1 : 0); // balanço da batucada
  if (i % 16 === 0) ({ cena, canto } = pedido);
  const hot = cena === 'ataque' || cena === 'defesa' ? Math.max(intensity, 0.6) : intensity;
  const bar = Math.floor(i / 16);
  const virada = bar === 7;
  // Funk: bumbo com grave, palma e baixo.
  if (at(BUMBO) && (!virada || i % 16 === 0)) {
    drum(ctx, out, t, 150, 45, 0.28, 0.9);
    pluck(ctx, out, t, BAIXOS[cena][bar]!, 0.4, 0.3);
  }
  if (at(PALMA)) {
    hiss(ctx, out, t, 'bandpass', 1500, 0.12, 0.5);
    drum(ctx, out, t, 330, 180, 0.09, 0.3);
  }
  // O gancho dá lugar ao canto, e não combina com o baixo da véspera nem da defesa.
  const silaba = canto.vol > 0.05 ? CANTOS[canto.time]?.[i % 64] : undefined;
  if (silaba) coro(ctx, out, t, silaba, canto.vol);
  if ((cena === 'base' || cena === 'ataque') && canto.vol < 0.3 && (bar >= 4 || hot > 0.5) && GANCHO[i % 32]) pluck(ctx, out, t, GANCHO[i % 32]!, 0.12, 0.2);
  if (cena !== 'base' && at(PULSO)) pluck(ctx, out, t, BAIXOS[cena][bar]!, 0.22, 0.1);
  if (cena === 'ataque' && i % 4 === 0) drum(ctx, out, t, 95, 50, 0.3, 0.5);
  if (cena === 'defesa' && at(SIRENE)) pluck(ctx, out, t, i % 32 < 16 ? 659.26 : 698.46, 0.12, 0.16);
  // Batucada por cima.
  if (at(SURDO)) drum(ctx, out, t, 110, 60, 0.25, 0.4);
  if (at(CAIXA)) hiss(ctx, out, tt, 'highpass', 2500, 0.05, (at(CAIXA_ACC) ? 0.14 : 0.05) * (1 + hot));
  if (at(TAMBORIM)) drum(ctx, out, tt, 900, 700, 0.04, 0.1 + hot * 0.1);
  if (hot > 0.15 && at(AGOGO)) bell(ctx, out, tt, at(AGOGO_HI) ? 1180 : 880, 0.05);
  if (virada ? at(VIRADA) : hot > 0.5 && at(REPIQUE)) drum(ctx, out, tt, 420, 300, 0.07, 0.3);
}

function pluck(ctx: AudioContext, out: AudioNode, t: number, freq: number, vol: number, dur: number): void {
  const o = ctx.createOscillator();
  o.type = 'triangle';
  o.frequency.value = freq;
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = 1800;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(f).connect(g).connect(out);
  o.start(t);
  o.stop(t + dur + 0.02);
}

/** Liga a trilha do modo pedido (troca na hora se outra estiver tocando). */
export function startMusic(m: 'jogo' | 'menu' = 'jogo'): void {
  if (timer && mode === m) return;
  const a = audioOut();
  if (!a) return;
  stopMusic();
  mode = m;
  const { ctx, out } = a;
  const vol = m === 'menu' ? MENU_VOL : MUSIC_VOL;
  const g = ctx.createGain();
  gain = g;
  // Entra em fade (1,5 s) para não assustar.
  g.gain.setValueAtTime(0.0001, ctx.currentTime);
  g.gain.linearRampToValueAtTime(on ? vol : 0, ctx.currentTime + 1.5);
  g.connect(out);
  nextTime = ctx.currentTime + 0.1;
  stepIdx = 0;
  intensity = 0;
  pedido = { cena: 'base', canto: { time: 0, vol: 0 } };
  timer = setInterval(() => {
    if (gain !== g) return;
    while (nextTime < ctx.currentTime + LOOKAHEAD) {
      schedule(ctx, g, nextTime, stepIdx);
      nextTime += STEP;
      stepIdx = (stepIdx + 1) % STEPS;
    }
  }, 25);
}

export function stopMusic(): void {
  if (timer) clearInterval(timer);
  timer = null;
  gain?.disconnect();
  gain = null;
}

/** Estado da partida para a trilha; a cena e o canto entram no próximo compasso. */
export function setMusica(v: number, c: Cena, quem: typeof canto): void {
  pedido = { cena: c, canto: quem };
  // Sobe rápido, desce devagar.
  intensity = v > intensity ? v : intensity * 0.97 + v * 0.03;
}

/** Fim de partida: para a trilha e toca o fecho (~4 s), com o canto do vencedor. `ganhou` null é empate. */
export function fimDaMusica(ganhou: boolean | null, vencedor: TeamSide | null): void {
  const a = audioOut();
  stopMusic();
  if (!a) return;
  const { ctx, out } = a;
  const g = ctx.createGain();
  gain = g;
  mode = 'jogo';
  g.gain.value = on ? MUSIC_VOL : 0;
  g.connect(out);
  const t = ctx.currentTime + 0.05;
  const passo = (n: number) => t + n * STEP;
  // Vitória sobe em lá maior; derrota desce em lá menor, na metade da velocidade; empate fica numa nota só.
  const notas = ganhou === null ? [220, 220, 220] : ganhou ? [440, 554.37, 659.26, 880] : [329.63, 293.66, 261.63, 220];
  const cada = ganhou ? 2 : 4;
  notas.forEach((hz, i) => {
    const ultima = i === notas.length - 1;
    for (const k of [1, 0.5]) pluck(ctx, g, passo(i * cada), hz * k, 0.35, ultima ? 1.6 : 0.3);
    drum(ctx, g, passo(i * cada), 110, 50, ultima ? 0.6 : 0.25, 0.8);
  });
  if (ganhou) for (let i = 0; i < 24; i++) hiss(ctx, g, passo(8 + i), 'highpass', 2500, 0.05, i % 4 ? 0.12 : 0.3);
  if (vencedor === null) return;
  for (const [i, s] of Object.entries(CANTOS[vencedor] ?? {})) if (+i < 32) coro(ctx, g, passo(8 + +i), s, ganhou ? 1 : 0.3);
}

export function toggleMusic(): void {
  on = !on;
  try {
    localStorage.setItem(MUSIC_KEY, on ? '0' : '1');
  } catch {
    // sem storage: vale só nesta sessão
  }
  if (gain) {
    gain.gain.cancelScheduledValues(0);
    gain.gain.value = on ? (mode === 'menu' ? MENU_VOL : MUSIC_VOL) : 0;
  }
}

export function isMusicOn(): boolean {
  return on;
}
