// Sons sintetizados com WebAudio: nada para baixar, tudo procedural.
// Cada som aceita volume e pan (posição na tela), calculados pelo engine a partir da distância.
// TODO(polimento): trocar por samples gravados mantendo esta mesma API.

export type HitMaterial = 'carne' | 'metal' | 'madeira' | 'vidro' | 'lamina';

export type SoundName =
  | 'sacar'
  | 'gunshotRevolver'
  | 'hit'
  | 'heavyHit'
  | 'block'
  | 'parry'
  | 'whoosh'
  | 'bigWhoosh'
  | 'perfectDodge'
  | 'guardbreak'
  | 'ko'
  | 'step'
  | 'jump'
  | 'land'
  | 'special'
  | 'shout'
  | 'heal'
  | 'sizzle'
  | 'buy'
  | 'deny'
  | 'weaponBreak'
  | 'gunshot'
  | 'explosion'
  | 'firework'
  | 'uiMove'
  | 'uiOk'
  | 'uiBack'
  | 'uiWhoosh'
  | 'healTick'
  | 'relief'
  | 'furyReady'
  | 'furyHit'
  | 'furyRush'
  | 'furyStinger1'
  | 'furyStinger2'
  | 'furyStinger3'
  | 'toma'
  | 'furyKo'
  | 'comboBreak';

export interface SoundOpts {
  volume?: number;
  pan?: number;
  material?: HitMaterial;
  /** Afinação (1 = normal, 2 = uma oitava acima). */
  pitch?: number;
}

/** Sons em loop controlados pelo engine (perigo, caído, fúria pronta). */
export type LoopName = 'alarm' | 'heartbeat' | 'furyHum';

/** Volumes separados das opções. */
export type VolumeKind = 'sfx' | 'music' | 'alert';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
/** Barramentos: mundo e música passam pelo abafador (ducking + passa-baixa) quando o alarme toca. */
let busWorld: GainNode | null = null;
let busUi: GainNode | null = null;
let busAlarm: GainNode | null = null;
let busMusic: GainNode | null = null;
let duck: GainNode | null = null;
let duckLp: BiquadFilterNode | null = null;
/** Afinação do som sendo montado agora (playSound); tone e burst multiplicam as frequências. */
let pk = 1;
const VOL_KEY = 'torcidas:vol-';
const readVol = (k: VolumeKind): number => {
  try {
    const v = Number(localStorage.getItem(VOL_KEY + k) ?? '1');
    return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 1;
  } catch {
    return 1;
  }
};
const vols: Record<VolumeKind, number> = { sfx: readVol('sfx'), music: readVol('music'), alert: readVol('alert') };
let noiseBuf: AudioBuffer | null = null;
/** Envio para o eco de rua (convolução com resposta ao impulso gerada). */
let reverb: AudioNode | null = null;
const MUTED_KEY = 'torcidas:sfx-off';
let muted = (() => {
  try {
    return localStorage.getItem(MUTED_KEY) === '1';
  } catch {
    return false;
  }
})();

function audio(): AudioContext | null {
  try {
    if (!ctx) {
      ctx = new AudioContext();
      master = ctx.createGain();
      master.gain.value = 0.8;
      // Compressor para os golpes não estourarem quando muita coisa acontece junto.
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      master.connect(comp).connect(ctx.destination);
      duck = ctx.createGain();
      duckLp = ctx.createBiquadFilter();
      duckLp.type = 'lowpass';
      duckLp.frequency.value = 20000;
      duck.connect(duckLp).connect(master);
      busWorld = ctx.createGain();
      busWorld.connect(duck);
      busMusic = ctx.createGain();
      busMusic.connect(duck);
      busUi = ctx.createGain();
      busUi.connect(master);
      busAlarm = ctx.createGain();
      busAlarm.connect(master);
      applyVolumes();
      const conv = ctx.createConvolver();
      conv.buffer = impulse(ctx, 1.6);
      const wet = ctx.createGain();
      wet.gain.value = 0.5;
      conv.connect(wet).connect(busWorld);
      reverb = conv;
    }
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

/** Já houve gesto do jogador e o áudio está tocando (sem isso, o navegador bloqueia). */
export function audioUnlocked(): boolean {
  return ctx?.state === 'running';
}

/** Contexto e saída (barramento da música, abafado junto com o mundo pelo alarme). */
export function audioOut(): { ctx: AudioContext; out: AudioNode } | null {
  const a = audio();
  return a ? { ctx: a, out: busMusic ?? a.destination } : null;
}

function applyVolumes(): void {
  if (busWorld) busWorld.gain.value = vols.sfx;
  if (busUi) busUi.gain.value = vols.sfx;
  if (busMusic) busMusic.gain.value = vols.music;
  if (busAlarm) busAlarm.gain.value = vols.alert;
}

export function getVolume(k: VolumeKind): number {
  return vols[k];
}

/** Volume de Efeitos / Música / Alertas (0..1), guardado como o mudo. */
export function setVolume(k: VolumeKind, v: number): void {
  vols[k] = Math.max(0, Math.min(1, v));
  applyVolumes();
  try {
    localStorage.setItem(VOL_KEY + k, String(vols[k]));
  } catch {
    // sem storage: vale só nesta sessão
  }
}

/** Desliga só os efeitos (playSound confere a flag); a música tem o próprio liga/desliga. */
export function setMuted(m: boolean): void {
  muted = m;
  if (m) stopAllLoops();
  try {
    localStorage.setItem(MUTED_KEY, m ? '1' : '0');
  } catch {
    // sem storage: vale só nesta sessão
  }
}

export function isMuted(): boolean {
  return muted;
}

/** Ruído branco reutilizável (2 s), gerado com LCG determinístico. */
function noise(a: AudioContext): AudioBuffer {
  if (noiseBuf) return noiseBuf;
  noiseBuf = a.createBuffer(1, a.sampleRate * 2, a.sampleRate);
  const ch = noiseBuf.getChannelData(0);
  let seed = 1234567;
  for (let i = 0; i < ch.length; i++) {
    seed = (seed * 16807) % 2147483647;
    ch[i] = (seed / 2147483647) * 2 - 1;
  }
  return noiseBuf;
}

/** Resposta ao impulso de rua aberta: ruído com decaimento exponencial e ecos esparsos nas fachadas. */
function impulse(a: AudioContext, secs: number): AudioBuffer {
  const len = Math.floor(a.sampleRate * secs);
  const buf = a.createBuffer(2, len, a.sampleRate);
  for (let c = 0; c < 2; c++) {
    const ch = buf.getChannelData(c);
    for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.exp((-4.5 * i) / len) * 0.5;
    for (const ms of [70, 130, 210, 330]) {
      const at = Math.floor((ms + c * 9) * a.sampleRate / 1000);
      for (let i = 0; i < 300 && at + i < len; i++) ch[at + i]! += (Math.random() * 2 - 1) * 0.6 * Math.exp(-i / 60) * Math.exp(-ms / 250);
    }
  }
  return buf;
}

/** Saturação (tanh): dá o "rasgado" de estampido e explosão. */
function drive(a: AudioContext, dest: AudioNode, amount: number): AudioNode {
  const ws = a.createWaveShaper();
  const curve = new Float32Array(1024);
  for (let i = 0; i < curve.length; i++) curve[i] = Math.tanh(((i / 511.5) - 1) * amount) / Math.tanh(amount);
  ws.curve = curve;
  ws.connect(dest);
  return ws;
}

function out(a: AudioContext, o: SoundOpts, wet = 0.08, bus: AudioNode | null = busWorld): AudioNode {
  const g = a.createGain();
  g.gain.value = Math.max(0, Math.min(1.5, o.volume ?? 1));
  const p = a.createStereoPanner();
  p.pan.value = Math.max(-1, Math.min(1, o.pan ?? 0));
  g.connect(p).connect(bus ?? master ?? a.destination);
  if (reverb && wet > 0) {
    const send = a.createGain();
    // Longe soa mais "eco" que direto.
    send.gain.value = wet * (1 + (1 - Math.min(1, o.volume ?? 1)) * 2);
    p.connect(send).connect(reverb);
  }
  return g;
}

/** Rajada de ruído filtrada com envelope. */
function burst(a: AudioContext, dest: AudioNode, t: number, dur: number, type: BiquadFilterType, freq: number, gain: number, q = 1, freqEnd?: number): void {
  const src = a.createBufferSource();
  src.buffer = noise(a);
  const f = a.createBiquadFilter();
  f.type = type;
  f.frequency.setValueAtTime(freq * pk, t);
  if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd * pk, t + dur);
  f.Q.value = q;
  const g = a.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(dest);
  src.start(t, Math.random() * 1.5);
  src.stop(t + dur + 0.02);
}

/** Tom com envelope e glide de frequência. */
function tone(a: AudioContext, dest: AudioNode, t: number, dur: number, type: OscillatorType, f0: number, f1: number, gain: number, attack = 0.005): void {
  const o = a.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0 * pk, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(1, f1 * pk), t + dur);
  const g = a.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(dest);
  o.start(t);
  o.stop(t + dur + 0.02);
}

/** Objeto batido que soa: parciais [Hz, duração s, volume] com um desvio por pancada. */
function ring(a: AudioContext, d: AudioNode, t: number, partials: readonly (readonly [number, number, number])[], k = 1): void {
  const v = 0.95 + Math.random() * 0.1;
  for (const [f, dur, g] of partials) tone(a, d, t, dur, 'sine', f * v, f * v * 0.995, g * k, 0.001);
}

const shots = new Map<string, AudioBuffer>();
/**
 * Estampido desenhado amostra a amostra (uma vez por arma): estalo seco, corpo de ruído que vai fechando do
 * agudo para o grave, soco de ar, rebatidas no concreto e o mecanismo da arma no fim.
 */
export function shotSamples(rate: number, revolver: boolean): Float32Array<ArrayBuffer> {
  const out = new Float32Array(Math.floor(rate * 1.3));
  const [punch, body, cut] = revolver ? [0.075, 0.07, 7000] : [0.045, 0.042, 9500];
  let lp = 0;
  let lp2 = 0;
  let phase = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    const n = Math.random() * 2 - 1;
    const fc = 350 + cut * Math.exp(-t / (body * 0.6));
    const k = 1 - Math.exp((-2 * Math.PI * fc) / rate);
    lp += k * (n - lp);
    lp2 += k * (lp - lp2);
    phase += (2 * Math.PI * ((revolver ? 42 : 55) + (revolver ? 130 : 190) * Math.exp(-t / 0.018))) / rate;
    const crack = n * Math.exp(-t / 0.0012) * 1.6;
    const air = lp2 * (Math.exp(-t / body) * 3.2 + Math.exp(-t / 0.28) * (revolver ? 0.5 : 0.34));
    out[i] = Math.tanh((crack + air + Math.sin(phase) * Math.exp(-t / punch) * 1.5) * 1.7) * 0.9;
  }
  // Rebatidas: parede perto e parede longe, cada vez mais abafadas.
  for (const [ms, g, soft] of [[61, 0.3, 0.25], [137, 0.2, 0.12], [248, 0.12, 0.07]] as const) {
    const off = Math.floor((ms / 1000) * rate);
    let y = 0;
    for (let i = out.length - 1; i >= off; i--) {
      y += soft * (out[i - off]! - y);
      out[i]! += y * g * 2;
    }
  }
  // Mecanismo: ferrolho (dois cliques) ou tambor (um, mais grave).
  for (const [ms, f, g] of revolver ? ([[210, 1700, 0.16]] as const) : ([[58, 3900, 0.2], [92, 2900, 0.16]] as const)) {
    const off = Math.floor((ms / 1000) * rate);
    for (let i = 0; i < rate * 0.02; i++) out[off + i]! += (Math.sin((2 * Math.PI * f * i) / rate) * 0.6 + (Math.random() * 2 - 1) * 0.4) * Math.exp(-i / (rate * 0.004)) * g;
  }
  let peak = 0;
  for (const x of out) peak = Math.max(peak, Math.abs(x));
  const fade = rate * 0.15;
  for (let i = 0; i < out.length; i++) out[i]! *= (0.95 / peak) * Math.min(1, (out.length - 1 - i) / fade);
  return out;
}

function gunshot(a: AudioContext, d: AudioNode, t: number, revolver: boolean, v: number): void {
  const key = revolver ? 'revolver' : 'pistola';
  let buf = shots.get(key);
  if (!buf) {
    const s = shotSamples(a.sampleRate, revolver);
    buf = a.createBuffer(1, s.length, a.sampleRate);
    buf.copyToChannel(s, 0);
    shots.set(key, buf);
  }
  const src = a.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = v;
  src.connect(d);
  src.start(t);
}

function impact(a: AudioContext, d: AudioNode, t: number, m: HitMaterial, heavy: boolean): void {
  const k = heavy ? 1.4 : 1;
  // Corpo: thump grave sempre presente.
  tone(a, d, t, 0.12 * k, 'sine', 140 * (heavy ? 0.8 : 1), 45, 0.6 * k);
  switch (m) {
    case 'carne':
      burst(a, d, t, 0.07 * k, 'bandpass', 1400, 0.5 * k, 0.8);
      break;
    case 'metal':
      // Ferro em osso: batida seca e o "tém" desafinado da barra.
      burst(a, d, t, 0.015, 'highpass', 3500, 0.5);
      burst(a, d, t, 0.06, 'bandpass', 1100, 0.45, 0.9);
      ring(a, d, t, [[612, 0.5, 0.1], [1687, 0.38, 0.09], [3305, 0.24, 0.06], [5460, 0.13, 0.04]], k);
      break;
    case 'madeira':
      // Taco: "tóc" oco e curto, com o estalo da madeira na frente.
      burst(a, d, t, 0.012, 'bandpass', 3200, 0.7, 0.8);
      burst(a, d, t, 0.05, 'bandpass', 800, 0.6, 1.5);
      ring(a, d, t, [[395, 0.11, 0.34], [905, 0.07, 0.24], [1640, 0.045, 0.14]], k);
      break;
    case 'vidro':
      // Estouro da garrafa e os cacos caindo, cada um numa hora e num tom.
      burst(a, d, t, 0.03, 'highpass', 2500, 0.8);
      burst(a, d, t, 0.22, 'highpass', 5200, 0.3, 0.8);
      for (let i = 0; i < 12; i++) ring(a, d, t + 0.01 + Math.random() ** 1.6 * 0.4, [[2600 + Math.random() * 4800, 0.05 + Math.random() * 0.09, 0.07 * (1 - i / 16)]]);
      break;
    case 'lamina':
      // Corte: risco fino descendo e a carne logo atrás.
      burst(a, d, t, 0.09, 'bandpass', 7200, 0.55, 1.6, 2600);
      burst(a, d, t + 0.025, 0.11, 'bandpass', 950, 0.5, 1.2, 380);
      ring(a, d, t, [[4150, 0.12, 0.025], [6230, 0.08, 0.018]]);
      break;
  }
}

/** Máximo de cópias tocando juntas por som (20 bots batendo não viram ruído). Padrão: 3. */
const LIMIT: Partial<Record<SoundName, number>> = { hit: 6, heavyHit: 4, step: 4, whoosh: 4, firework: 6, gunshot: 4, gunshotRevolver: 3, ko: 2, explosion: 3, furyHit: 4, furyRush: 2, toma: 2, furyKo: 1, healTick: 2 };
/** Duração aproximada de cada som (s) para o limite; padrão 0,35 s. */
const LEN: Partial<Record<SoundName, number>> = { gunshot: 0.6, gunshotRevolver: 0.8, ko: 1.7, shout: 2.2, explosion: 1.8, firework: 1.6, furyReady: 1.4, furyKo: 1.6, relief: 0.9, toma: 0.35, furyStinger3: 0.9 };
/** Fim de cada cópia tocando, por som (os arrays crescem só até o limite e são reaproveitados). */
const live: Partial<Record<SoundName, number[]>> = {};

function admit(name: SoundName, now: number): boolean {
  const ends = (live[name] ??= []);
  const end = now + (LEN[name] ?? 0.35);
  for (let i = 0; i < ends.length; i++) {
    if (ends[i]! <= now) {
      ends[i] = end;
      return true;
    }
  }
  if (ends.length >= (LIMIT[name] ?? 3)) return false;
  ends.push(end);
  return true;
}

/** Socos da rajada: intervalos encurtando (acelera). */
const RUSH = [0, 0.075, 0.14, 0.19];

/** Sons de retorno do próprio jogador e de menu: não são abafados pelo alarme. */
const UI_SOUNDS = new Set<SoundName>(['uiMove', 'uiOk', 'uiBack', 'uiWhoosh', 'buy', 'deny', 'heal', 'healTick', 'relief', 'furyReady']);

export function playSound(name: SoundName, o: SoundOpts = {}): void {
  const a = audio();
  if (!a || muted) return;
  const vol = o.volume ?? 1;
  if (vol < 0.02) return;
  const t = a.currentTime;
  if (!admit(name, t)) return;
  const big = name === 'gunshot' || name === 'gunshotRevolver' || name === 'explosion' || name === 'firework';
  const d = out(a, o, big ? 0.35 : 0.08, UI_SOUNDS.has(name) ? busUi : busWorld);
  pk = o.pitch ?? 1;
  try {
    build(a, name, o, d, t);
  } finally {
    pk = 1;
  }
}

function build(a: AudioContext, name: SoundName, o: SoundOpts, d: AudioNode, t: number): void {
  // Variação: o mesmo som repetido não soa como máquina.
  const v = 0.92 + Math.random() * 0.16;
  switch (name) {
    case 'hit':
      impact(a, d, t, o.material ?? 'carne', false);
      break;
    case 'heavyHit':
      impact(a, d, t, o.material ?? 'carne', true);
      burst(a, d, t + 0.02, 0.2, 'lowpass', 400, 0.4);
      break;
    case 'block':
      tone(a, d, t, 0.09, 'sine', 220, 90, 0.45);
      burst(a, d, t, 0.06, 'bandpass', 2200, 0.3, 1.5);
      break;
    case 'parry':
      tone(a, d, t, 0.45, 'triangle', 1600, 1500, 0.22);
      tone(a, d, t, 0.4, 'sine', 2400, 2300, 0.12);
      burst(a, d, t, 0.05, 'highpass', 4000, 0.3);
      break;
    case 'whoosh':
      // Faca corta o ar fino e rápido; o resto é o sopro do braço.
      if (o.material === 'lamina') burst(a, d, t, 0.11, 'bandpass', 2600, 0.3, 2.2, 6800);
      else burst(a, d, t, 0.14, 'bandpass', 600, 0.25, 1.2, 2200);
      break;
    case 'bigWhoosh':
      burst(a, d, t, 0.3, 'bandpass', 300, 0.35, 1, 1600);
      // Barra e taco pesados: um "vum" grave por baixo; a barra ainda zune.
      if (o.material === 'madeira' || o.material === 'metal') burst(a, d, t + 0.03, 0.26, 'bandpass', 170, 0.6, 2, 520);
      if (o.material === 'metal') tone(a, d, t + 0.05, 0.2, 'sine', 610, 700, 0.02, 0.06);
      break;
    case 'sacar':
      // Arma na mão: cliques do ferrolho, lâmina saindo, ou a pegada no cabo. Sem material: arma de fogo.
      if (!o.material) {
        burst(a, d, t, 0.018, 'bandpass', 2600, 0.5, 3);
        burst(a, d, t + 0.09, 0.025, 'bandpass', 1900, 0.6, 3);
        ring(a, d, t + 0.09, [[2380, 0.05, 0.05], [3910, 0.035, 0.03]]);
      } else if (o.material === 'lamina') {
        burst(a, d, t, 0.16, 'bandpass', 3400, 0.2, 3, 7600);
        ring(a, d, t + 0.08, [[4320, 0.4, 0.035], [6510, 0.28, 0.02]]);
      } else {
        burst(a, d, t, 0.06, 'bandpass', 700, 0.4, 1.2);
        if (o.material === 'metal') ring(a, d, t, [[612, 0.25, 0.05], [1687, 0.18, 0.04]]);
        if (o.material === 'vidro') ring(a, d, t, [[2950, 0.12, 0.05]]);
      }
      break;
    case 'perfectDodge':
      burst(a, d, t, 0.2, 'bandpass', 2500, 0.25, 1, 600);
      tone(a, d, t + 0.05, 0.4, 'sine', 880, 1760, 0.15, 0.02);
      tone(a, d, t + 0.12, 0.4, 'sine', 1320, 2640, 0.1, 0.02);
      break;
    case 'guardbreak':
      tone(a, d, t, 0.35, 'sawtooth', 300, 60, 0.25);
      burst(a, d, t, 0.2, 'lowpass', 900, 0.5);
      break;
    case 'ko':
      tone(a, d, t, 0.5, 'sine', 90, 35, 0.8);
      burst(a, d, t, 0.4, 'lowpass', 500, 0.5);
      crowd(a, d, t + 0.1, 1.6, 0.35, 'oh');
      break;
    case 'step':
      burst(a, d, t, 0.05, 'lowpass', 700, 0.12);
      break;
    case 'jump':
      burst(a, d, t, 0.08, 'lowpass', 900, 0.15);
      tone(a, d, t, 0.1, 'sine', 180, 260, 0.06);
      break;
    case 'land':
      burst(a, d, t, 0.1, 'lowpass', 500, 0.3);
      tone(a, d, t, 0.1, 'sine', 110, 50, 0.3);
      break;
    case 'special':
      tone(a, d, t, 0.5, 'sawtooth', 110, 440, 0.12, 0.1);
      tone(a, d, t, 0.5, 'sawtooth', 165, 660, 0.08, 0.1);
      burst(a, d, t, 0.4, 'bandpass', 400, 0.3, 1, 3000);
      break;
    case 'shout':
      crowd(a, d, t, 2.2, 0.7, 'ah');
      tone(a, d, t, 0.8, 'sawtooth', 196, 196, 0.08, 0.05);
      tone(a, d, t + 0.4, 0.8, 'sawtooth', 262, 262, 0.08, 0.05);
      break;
    case 'heal':
      // "Ahh": arpejo maior subindo (dó-mi-sol) + brilho de cristal por cima.
      for (let i = 0; i < 3; i++) {
        const f = 523 * [1, 1.26, 1.5][i]!;
        tone(a, d, t + i * 0.08, 0.45, 'triangle', f, f, 0.12, 0.015);
        tone(a, d, t + i * 0.08, 0.3, 'sine', f * 2, f * 2, 0.04, 0.015);
      }
      burst(a, d, t + 0.12, 0.5, 'highpass', 6000, 0.05, 0.7);
      for (let i = 0; i < 4; i++) tone(a, d, t + 0.18 + i * 0.05, 0.25, 'sine', 2093 * 2 ** (i / 4), 2093 * 2 ** (i / 4), 0.025, 0.01);
      break;
    case 'healTick':
      tone(a, d, t, 0.1, 'sine', 1320, 1420, 0.05, 0.005);
      tone(a, d, t, 0.08, 'triangle', 2640, 2640, 0.015, 0.005);
      break;
    case 'relief':
      // Alívio: acorde que abre devagar e um "ah" baixinho da torcida.
      tone(a, d, t, 0.9, 'sine', 330, 392, 0.1, 0.15);
      tone(a, d, t + 0.05, 0.85, 'triangle', 494, 494, 0.05, 0.2);
      crowd(a, d, t, 0.9, 0.08, 'ah');
      break;
    case 'furyReady':
      // Riser de ruído (0,6 s) que termina num impacto grave e num rugido curto da torcida.
      burst(a, d, t, 0.6, 'bandpass', 250, 0.3, 1.5, 3200);
      tone(a, d, t, 0.6, 'sawtooth', 70, 230, 0.07, 0.5);
      tone(a, d, t + 0.6, 0.5, 'sine', 75, 30, 0.9, 0.003);
      burst(a, d, t + 0.6, 0.3, 'lowpass', 900, 0.5);
      crowd(a, d, t + 0.62, 0.8, 0.35, 'ah');
      break;
    case 'furyHit': {
      // Golpe + distorção + sub-grave; o tom sobe com o combo (pitch).
      const x = drive(a, d, 3);
      tone(a, d, t, 0.22, 'sine', 62, 34, 0.8, 0.002);
      tone(a, x, t, 0.12, 'square', 190, 70, 0.22);
      burst(a, x, t, 0.08, 'bandpass', 1300, 0.6, 0.8);
      break;
    }
    case 'furyRush':
      // Rajada: socos curtos acelerando por cima do golpe.
      for (const dt of RUSH) {
        tone(a, d, t + dt, 0.05, 'sine', 150, 60, 0.35, 0.002);
        burst(a, d, t + dt, 0.035, 'bandpass', 1600, 0.3, 1);
      }
      break;
    case 'furyStinger1':
      // "UH!" curto da torcida.
      crowd(a, d, t, 0.35, 0.5, 'uh');
      tone(a, d, t, 0.3, 'sawtooth', 147, 130, 0.05, 0.02);
      break;
    case 'furyStinger2':
      // "UUH!" maior, duas levas.
      crowd(a, d, t, 0.6, 0.6, 'uh');
      crowd(a, d, t + 0.05, 0.6, 0.4, 'oh');
      tone(a, d, t, 0.55, 'sawtooth', 165, 140, 0.06, 0.04);
      break;
    case 'furyStinger3':
      // "O-LÉ": duas sílabas de torcida subindo.
      crowd(a, d, t, 0.3, 0.55, 'oh');
      crowd(a, d, t + 0.28, 0.6, 0.6, 'eh');
      tone(a, d, t, 0.28, 'sawtooth', 196, 196, 0.05, 0.03);
      tone(a, d, t + 0.28, 0.6, 'sawtooth', 262, 262, 0.06, 0.03);
      break;
    case 'toma':
      voiceToma(a, d, t, 125, 0.13, 0.5);
      break;
    case 'furyKo': {
      // 150 ms de silêncio total (é o silêncio que dá o soco), depois o grito longo e a explosão de grave.
      silence(a, t, 0.15);
      const at = t + 0.15;
      const x = drive(a, d, 5);
      voiceToma(a, d, at, 118, 0.7, 0.65);
      tone(a, x, at, 1.1, 'sine', 64, 24, 1.1, 0.003);
      burst(a, x, at, 1.2, 'lowpass', 2200, 0.8, 0.8, 80);
      burst(a, d, at, 0.02, 'highpass', 1800, 1);
      crowd(a, d, at + 0.1, 1.5, 0.45, 'ah');
      break;
    }
    case 'comboBreak':
      // "Desliga": serra descendo atrás de um passa-baixa.
      tone(a, d, t, 0.45, 'sawtooth', 420, 70, 0.09, 0.01);
      tone(a, d, t, 0.45, 'sine', 210, 50, 0.2, 0.01);
      break;
    case 'sizzle':
      burst(a, d, t, 0.6, 'highpass', 3500, 0.12, 0.5);
      break;
    case 'buy':
      tone(a, d, t, 0.08, 'square', 1200, 1200, 0.08);
      tone(a, d, t + 0.08, 0.15, 'square', 1800, 1800, 0.08);
      break;
    case 'uiMove':
      // Menu: tique seco ao passar por uma opção.
      burst(a, d, t, 0.025, 'bandpass', 3200, 0.12, 3);
      tone(a, d, t, 0.03, 'square', 1500, 1300, 0.025);
      break;
    case 'uiOk':
      // Confirmar: estalo com batida grave, como pisão na arquibancada.
      tone(a, d, t, 0.09, 'sine', 180, 70, 0.4);
      burst(a, d, t, 0.05, 'bandpass', 1800, 0.35, 1.2);
      tone(a, d, t + 0.03, 0.08, 'square', 900, 1400, 0.05);
      break;
    case 'uiBack':
      tone(a, d, t, 0.08, 'triangle', 700, 380, 0.1);
      burst(a, d, t, 0.03, 'bandpass', 2000, 0.1, 2);
      break;
    case 'uiWhoosh': {
      // Painel abrindo: sopro de ar subindo (ruído com filtro varrendo e volume que cresce e some).
      const dur = 0.3;
      const src = a.createBufferSource();
      src.buffer = noise(a);
      const f = a.createBiquadFilter();
      f.type = 'bandpass';
      f.Q.value = 1.4;
      f.frequency.setValueAtTime(420, t);
      f.frequency.exponentialRampToValueAtTime(2600, t + dur * 0.7);
      f.frequency.exponentialRampToValueAtTime(1600, t + dur);
      const g = a.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.32, t + dur * 0.4);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(f).connect(g).connect(d);
      src.start(t, Math.random() * 1.5);
      src.stop(t + dur + 0.02);
      break;
    }
    case 'deny':
      tone(a, d, t, 0.2, 'square', 200, 150, 0.08);
      break;
    case 'weaponBreak':
      burst(a, d, t, 0.3, 'highpass', 3000, 0.3);
      tone(a, d, t, 0.2, 'triangle', 900, 300, 0.1);
      break;
    case 'gunshot':
    case 'gunshotRevolver':
      gunshot(a, d, t, name === 'gunshotRevolver', v);
      break;
    case 'explosion': {
      const x = drive(a, d, 6);
      // Frente de choque.
      burst(a, d, t, 0.02, 'highpass', 1500, 1.4);
      burst(a, x, t, 0.25, 'bandpass', 900 * v, 1.2, 0.6, 200);
      // Bum grave e ronco longo descendo.
      tone(a, x, t, 1.1, 'sine', 70 * v, 22, 1.2, 0.003);
      tone(a, x, t, 0.5, 'triangle', 110 * v, 30, 0.5, 0.003);
      burst(a, x, t, 1.8, 'lowpass', 2500, 1.0, 0.8, 90);
      // Detritos caindo.
      for (let i = 0; i < 14; i++) {
        const dt = 0.25 + Math.random() * 1.1;
        burst(a, d, t + dt, 0.015 + Math.random() * 0.03, 'bandpass', 1500 + Math.random() * 3500, 0.08 + Math.random() * 0.1, 3);
      }
      break;
    }
    case 'firework': {
      // Estouro seco no céu + crepitar (o assobio de subida é do engine, longe).
      const x = drive(a, d, 3);
      burst(a, d, t, 0.015, 'highpass', 2000, 0.9);
      tone(a, x, t, 0.5, 'sine', 90 * v, 30, 0.7, 0.002);
      burst(a, x, t, 0.4, 'lowpass', 1800, 0.6, 0.7, 150);
      for (let i = 0; i < 26; i++) {
        const dt = 0.35 + Math.random() * 1.2;
        burst(a, d, t + dt, 0.008 + Math.random() * 0.012, 'highpass', 3000 + Math.random() * 4000, 0.06 + Math.random() * 0.12);
      }
      break;
    }
  }
}

/** Torcida: muitas vozes de ruído com formantes (vogal "a" ou "o"). */
function crowd(a: AudioContext, dest: AudioNode, t: number, dur: number, gain: number, vowel: 'ah' | 'oh' | 'uh' | 'eh'): void {
  for (const f of FORMANTS[vowel]) {
    const src = a.createBufferSource();
    src.buffer = noise(a);
    const bp = a.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = f;
    bp.Q.value = 4;
    const g = a.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + dur * 0.25);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(bp).connect(g).connect(dest);
    src.start(t, Math.random());
    src.stop(t + dur + 0.05);
  }
}

/** Formantes (F1, F2) das vogais da torcida e do grito. */
const FORMANTS = { ah: [750, 1200], oh: [450, 800], uh: [330, 700], eh: [530, 1850] } as const;

/**
 * Grito "TOMA!" sintetizado (nosso, de torcida): estalo do T, vogal "o", nasal do M e o "a" segurando
 * `aLen` s. Fonte de serra saturada passando por dois formantes que andam de vogal em vogal.
 */
function voiceToma(a: AudioContext, d: AudioNode, t: number, f0: number, aLen: number, gain: number): void {
  const f = f0 * pk;
  const end = t + 0.13 + aLen;
  burst(a, d, t, 0.018, 'highpass', 3500 / pk, 0.35);
  const src = a.createGain();
  src.gain.value = 0.5;
  for (const k of [1, 1.012]) {
    const o = a.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(f * k, t);
    // Grito: sobe na tônica e cai no fim.
    o.frequency.linearRampToValueAtTime(f * k * 1.25, t + 0.13 + aLen * 0.4);
    o.frequency.linearRampToValueAtTime(f * k * 0.92, end);
    o.connect(src);
    o.start(t);
    o.stop(end + 0.03);
  }
  const env = a.createGain();
  env.gain.setValueAtTime(0.0001, t);
  env.gain.exponentialRampToValueAtTime(gain, t + 0.02);
  env.gain.setValueAtTime(gain, t + 0.085);
  env.gain.linearRampToValueAtTime(gain * 0.3, t + 0.105);
  env.gain.linearRampToValueAtTime(gain, t + 0.14);
  env.gain.setValueAtTime(gain, end - Math.min(0.08, aLen * 0.4));
  env.gain.exponentialRampToValueAtTime(0.0001, end);
  env.connect(d);
  const x = drive(a, env, 2.5);
  //            o     m     a
  const vf = [[500, 250, 800], [900, 300, 1250]] as const;
  for (const [fo, fm, fa] of vf) {
    const bp = a.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 5;
    bp.frequency.setValueAtTime(fo, t);
    bp.frequency.setValueAtTime(fo, t + 0.085);
    bp.frequency.linearRampToValueAtTime(fm, t + 0.1);
    bp.frequency.setValueAtTime(fm, t + 0.12);
    bp.frequency.linearRampToValueAtTime(fa, t + 0.14);
    src.connect(bp).connect(x);
  }
}

/** Silêncio total por `dur` s (antes do impacto final da fúria). */
function silence(a: AudioContext, t: number, dur: number): void {
  if (!master) return;
  const g = master.gain;
  g.cancelScheduledValues(t);
  g.setValueAtTime(0.8, t);
  g.linearRampToValueAtTime(0.0001, t + 0.012);
  g.setValueAtTime(0.0001, t + dur - 0.006);
  g.linearRampToValueAtTime(0.8, t + dur);
}

// ---------------------------------------------------------------- loops

interface Loop {
  g: GainNode;
  /** Ritmo: bpm no coração, multiplicador de velocidade nos outros. */
  rate: number;
  next: number;
  i: number;
  oscs: OscillatorNode[] | null;
}

const loops: Partial<Record<LoopName, Loop>> = {};
let loopTimer: ReturnType<typeof setInterval> | null = null;

/** Liga um loop (se já está tocando, não faz nada: dá para chamar todo frame). */
export function startLoop(name: LoopName, rate = name === 'heartbeat' ? 70 : 1): void {
  if (loops[name] || muted) return;
  const a = audio();
  if (!a || !busAlarm) return;
  const t = a.currentTime;
  const g = a.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(1, t + 0.15);
  g.connect(busAlarm);
  let oscs: OscillatorNode[] | null = null;
  if (name === 'furyHum') {
    // Zumbido grave baixinho: duas serras desafinadas atrás de um passa-baixa.
    const lp = a.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 170;
    const hg = a.createGain();
    hg.gain.value = 0.06;
    lp.connect(hg).connect(g);
    oscs = [55, 55.6].map((f) => {
      const o = a.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.connect(lp);
      o.start(t);
      return o;
    });
  }
  loops[name] = { g, rate, next: t + 0.02, i: 0, oscs };
  if (name === 'alarm') updateDuck();
  loopTimer ??= setInterval(tickLoops, 25);
}

/** Desliga um loop com fade (s). */
export function stopLoop(name: LoopName, fade = 0.3): void {
  const l = loops[name];
  if (!l || !ctx) return;
  delete loops[name];
  const t = ctx.currentTime;
  l.g.gain.cancelScheduledValues(t);
  l.g.gain.setValueAtTime(Math.max(0.0001, l.g.gain.value), t);
  l.g.gain.exponentialRampToValueAtTime(0.0001, t + fade);
  if (l.oscs) for (const o of l.oscs) o.stop(t + fade + 0.05);
  setTimeout(() => l.g.disconnect(), (fade + 0.2) * 1000);
  if (name === 'alarm') updateDuck();
}

/** Muda o ritmo do loop (bpm do coração; velocidade do alarme). Só guarda o número. */
export function setLoopParam(name: LoopName, rate: number): void {
  const l = loops[name];
  if (l) l.rate = rate;
}

export function stopAllLoops(): void {
  let k: LoopName;
  for (k in loops) stopLoop(k, 0.1);
}

/** Alarme tocando: abaixa e abafa o mundo e a música. */
function updateDuck(): void {
  if (!ctx || !duck || !duckLp) return;
  const on = !!loops.alarm;
  const t = ctx.currentTime;
  duck.gain.setTargetAtTime(on ? 0.45 : 1, t, 0.12);
  duckLp.frequency.setTargetAtTime(on ? 900 : 20000, t, 0.12);
}

function tickLoops(): void {
  const a = ctx;
  let any = false;
  let k: LoopName;
  for (k in loops) {
    const l = loops[k]!;
    any = true;
    if (!a || k === 'furyHum') continue;
    // Aba em segundo plano: não recupera as batidas perdidas.
    if (l.next < a.currentTime) l.next = a.currentTime;
    while (l.next < a.currentTime + 0.1) {
      l.next += beat(a, k, l, l.next);
      l.i++;
    }
  }
  if (!any && loopTimer) {
    clearInterval(loopTimer);
    loopTimer = null;
  }
}

/** Toca uma batida do loop em `t`; devolve o tempo até a próxima. */
function beat(a: AudioContext, name: LoopName, l: Loop, t: number): number {
  const d = l.g;
  switch (name) {
    case 'alarm': {
      // Sirene de UTI: dois tons alternando.
      const hi = l.i % 2 === 0;
      const step = 0.26 / l.rate;
      tone(a, d, t, step * 0.85, 'triangle', hi ? 988 : 784, hi ? 988 : 784, 0.11, 0.01);
      tone(a, d, t, step * 0.85, 'square', hi ? 988 : 784, hi ? 988 : 784, 0.02, 0.01);
      return step;
    }
    case 'heartbeat':
      // Tum-tum grave.
      tone(a, d, t, 0.13, 'sine', 68, 40, 0.9, 0.004);
      tone(a, d, t + 0.15, 0.11, 'sine', 58, 36, 0.6, 0.004);
      return 60 / Math.max(30, l.rate);
    default:
      return 1;
  }
}
