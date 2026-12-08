import { audioOut } from './sfx';

/** Volume do batuque (era 0,32; abaixado a pedido). */
const MUSIC_VOL = 0.2;

// Música: bateria de torcida (batucada) sintetizada, em loop, com agendamento à frente
// (lookahead) no relógio do WebAudio. A intensidade (0..1) acrescenta camadas quando a
// briga esquenta ou no último minuto.

const BPM = 104;
const STEP = 60 / BPM / 4; // semicolcheia
/** Menu: mais lento e baixinho, um violão de acordes com percussão leve por cima. */
const MENU_VOL = 0.13;
const MENU_STEP = 60 / 84 / 4;
const LOOKAHEAD = 0.12;

// Padrões de 16 passos (1 compasso 2/4 em semicolcheias = 8; usamos 2 compassos).
const SURDO_1 = 'x...............x...............'; // marcação
const SURDO_2 = '........x...............x.......'; // resposta
const SURDO_3 = '..x...x.....x.x...x...x.....x...'; // cortador (intensidade)
const CAIXA = 'x.xxx.xxx.xxx.xxx.xxx.xxx.xxx.xx';
const CAIXA_ACC = 'x...x...x...x...x...x...x...x...';
const TAMBORIM = 'x.x.xx.x.x.x.xx.x.x.xx.x.x.x.xx.';
const AGOGO = 'x.x..x.x..x.x.x.x.x..x.x..x.x.x.';
const AGOGO_HI = 'x....x....x.....x....x....x.....';
const CHOCALHO = 'xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx';
const REPIQUE = '..............xx..............x.';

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
  const swing = i % 2 === 1 ? STEP * 0.12 : 0; // balanço do samba
  const tt = t + swing;
  const hot = intensity;
  if (at(SURDO_1)) drum(ctx, out, t, 95, 42, 0.45, 0.9);
  if (at(SURDO_2)) drum(ctx, out, t, 120, 55, 0.35, 0.7);
  if (hot > 0.3 && at(SURDO_3)) drum(ctx, out, t, 150, 70, 0.18, 0.35);
  if (at(CAIXA)) hiss(ctx, out, tt, 'highpass', 2500, 0.05, at(CAIXA_ACC) ? 0.18 : 0.07);
  if (at(CHOCALHO)) hiss(ctx, out, tt, 'highpass', 7000, 0.03, 0.025 + hot * 0.02);
  if (at(TAMBORIM)) drum(ctx, out, tt, 900, 700, 0.04, 0.12 + hot * 0.08);
  if (hot > 0.15 && at(AGOGO)) bell(ctx, out, tt, at(AGOGO_HI) ? 1180 : 880, 0.05);
  if (hot > 0.5 && at(REPIQUE)) drum(ctx, out, tt, 420, 300, 0.07, 0.3);
}

// Menu: Am7 – D9 – Fmaj7 – E7, um compasso cada (16 semicolcheias), em 64 passos.
const MENU_CHORDS = [
  [220, 261.63, 329.63, 392],
  [146.83, 220, 293.66, 329.63],
  [174.61, 220, 261.63, 329.63],
  [164.81, 207.65, 293.66, 329.63],
];
// Batida de bossa no violão (acentos do acorde dentro do compasso) e uma melodia rala por cima.
const MENU_STRUM = 'x..x..x...x..x..';
const MENU_MELODY: Record<number, number> = { 6: 659.25, 14: 587.33, 22: 523.25, 30: 493.88, 38: 523.25, 46: 440, 54: 493.88, 62: 415.3 };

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

function scheduleMenu(ctx: AudioContext, out: AudioNode, t: number, i: number): void {
  const chord = MENU_CHORDS[Math.floor(i / 16) % MENU_CHORDS.length]!;
  const s = i % 16;
  const swing = i % 2 === 1 ? MENU_STEP * 0.1 : 0;
  if (s === 0) pluck(ctx, out, t, chord[0]! / 2, 0.22, 1.4); // baixo
  if (s === 8) pluck(ctx, out, t, chord[2]! / 2, 0.16, 1.0);
  if (MENU_STRUM[s] === 'x') chord.slice(1).forEach((f, k) => pluck(ctx, out, t + swing + k * 0.012, f, 0.05, 0.6));
  const mel = MENU_MELODY[i];
  if (mel) pluck(ctx, out, t + swing, mel, 0.07, 0.9);
  if (s % 4 === 0) drum(ctx, out, t, 80, 45, 0.3, s === 0 ? 0.25 : 0.12); // surdo bem baixo
  if (i % 2 === 0) hiss(ctx, out, t + swing, 'highpass', 8000, 0.03, 0.012); // ganzá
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
  const step = m === 'menu' ? MENU_STEP : STEP;
  const steps = m === 'menu' ? 64 : 32;
  const g = ctx.createGain();
  gain = g;
  // Entra em fade (1,5 s) para não assustar.
  g.gain.setValueAtTime(0.0001, ctx.currentTime);
  g.gain.linearRampToValueAtTime(on ? vol : 0, ctx.currentTime + 1.5);
  g.connect(out);
  nextTime = ctx.currentTime + 0.1;
  stepIdx = 0;
  timer = setInterval(() => {
    if (gain !== g) return;
    while (nextTime < ctx.currentTime + LOOKAHEAD) {
      (m === 'menu' ? scheduleMenu : schedule)(ctx, g, nextTime, stepIdx);
      nextTime += step;
      stepIdx = (stepIdx + 1) % steps;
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
