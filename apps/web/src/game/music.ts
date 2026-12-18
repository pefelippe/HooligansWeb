import { audioOut } from './sfx';

/** Volume na partida (era 0,32; abaixado a pedido) e, mais baixo, no menu. */
const MUSIC_VOL = 0.14;
const MENU_VOL = 0.05;

// Música: funk carioca com batucada de torcida, sintetizado, em loop de 8 compassos, com agendamento
// à frente (lookahead) no relógio do WebAudio. A intensidade (0..1) acrescenta camadas quando a
// briga esquenta ou no último minuto; o menu toca só a base.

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

let timer: ReturnType<typeof setInterval> | null = null;
let gain: GainNode | null = null;
let nextTime = 0;
let stepIdx = 0;
let intensity = 0;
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

function schedule(ctx: AudioContext, out: AudioNode, t: number, i: number): void {
  const at = (p: string) => p[i % p.length] === 'x';
  const tt = t + (i % 2 === 1 ? STEP * 0.1 : 0); // balanço da batucada
  const hot = intensity;
  const bar = Math.floor(i / 16);
  const virada = bar === 7;
  // Funk: bumbo com grave, palma e baixo.
  if (at(BUMBO) && (!virada || i % 16 === 0)) {
    drum(ctx, out, t, 150, 45, 0.28, 0.9);
    pluck(ctx, out, t, BAIXO[bar]!, 0.4, 0.3);
  }
  if (at(PALMA)) {
    hiss(ctx, out, t, 'bandpass', 1500, 0.12, 0.5);
    drum(ctx, out, t, 330, 180, 0.09, 0.3);
  }
  if ((bar >= 4 || hot > 0.5) && GANCHO[i % 32]) pluck(ctx, out, t, GANCHO[i % 32]!, 0.12, 0.2);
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

export function setMusicIntensity(v: number): void {
  // Sobe rápido, desce devagar.
  intensity = v > intensity ? v : intensity * 0.97 + v * 0.03;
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
