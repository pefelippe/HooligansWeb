import { describe, expect, it } from 'vitest';
import { CHAVES, horaEm } from './sky';

const em = (t: number) => horaEm(t, { ...CHAVES[0]!, sunColor: CHAVES[0]!.sunColor.clone(), hemiSky: CHAVES[0]!.hemiSky.clone(), hemiGround: CHAVES[0]!.hemiGround.clone(), fog: CHAVES[0]!.fog.clone(), zenite: CHAVES[0]!.zenite.clone(), horizonte: CHAVES[0]!.horizonte.clone(), brilho: CHAVES[0]!.brilho.clone(), nuvem: CHAVES[0]!.nuvem.clone() });

describe('ciclo de dia e noite', () => {
  it('dá a volta: o fim do ciclo emenda no começo', () => {
    expect(em(0.99999).sunIntensity).toBeCloseTo(em(0).sunIntensity, 2);
    expect(em(3.7).noite).toBe(1);
    expect(em(0.2).noite).toBe(0);
  });

  it('a luz direta está em zero quando a sombra troca de lado (sol e lua)', () => {
    for (const t of [0.555, 0.915]) {
      const h = em(t);
      expect(h.sunIntensity).toBe(0);
      expect(h.brilho.r).toBe(0);
    }
  });

  it('nada dá salto de um segundo para o outro', () => {
    for (let s = 0; s < 600; s++) {
      const [a, b] = [em(s / 600), em((s + 1) / 600)];
      expect(Math.abs(a.sunIntensity - b.sunIntensity)).toBeLessThan(0.15);
      expect(Math.abs(a.hemiIntensity - b.hemiIntensity)).toBeLessThan(0.05);
      expect(Math.abs(a.fog.r - b.fog.r)).toBeLessThan(0.05);
    }
  });
});
