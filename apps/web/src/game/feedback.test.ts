import { describe, expect, it } from 'vitest';
import { comboPitch, heartBpm, perigo, pesadoVindo } from './feedback';

describe('pesado vindo', () => {
  // Rival na origem virado para +z; você 2 m à frente dele.
  const rival = { state: 'charging' as const, stateTick: 3, move: 'taco.h', pos: { x: 0, z: 0 }, facing: 0 };
  const eu = { x: 0, z: 2 };
  it('avisa carregando ou no começo do golpe, perto e de frente', () => {
    expect(pesadoVindo(rival, eu)).toBe(true);
    expect(pesadoVindo({ ...rival, state: 'attack' }, eu)).toBe(true);
  });
  it('não avisa golpe leve, já solto, de costas ou longe', () => {
    expect(pesadoVindo({ ...rival, state: 'attack', move: 'taco.l1' }, eu)).toBe(false);
    expect(pesadoVindo({ ...rival, state: 'attack', stateTick: 40 }, eu)).toBe(false);
    expect(pesadoVindo({ ...rival, facing: Math.PI }, eu)).toBe(false);
    expect(pesadoVindo(rival, { x: 0, z: 6 })).toBe(false);
  });
});

describe('perigo (você está morrendo)', () => {
  it('entra abaixo de 30% e só sai acima de 35%', () => {
    expect(perigo(31, 100, 0)).toBe(0);
    expect(perigo(29, 100, 0)).toBe(1);
    expect(perigo(33, 100, 1)).toBe(1);
    expect(perigo(35, 100, 1)).toBe(1);
    expect(perigo(36, 100, 1)).toBe(0);
  });

  it('crítico abaixo de 15%, e volta para perigo sem sair', () => {
    expect(perigo(14, 100, 0)).toBe(2);
    expect(perigo(20, 100, 2)).toBe(1);
    expect(perigo(40, 100, 2)).toBe(0);
  });

  it('coração de 70 a 150 bpm', () => {
    expect(heartBpm(30, 100)).toBe(70);
    expect(heartBpm(5, 100)).toBe(150);
    expect(heartBpm(0, 100)).toBe(150);
    expect(heartBpm(17.5, 100)).toBeCloseTo(110);
  });

  it('combo sobe meio tom por acerto até o 8º', () => {
    expect(comboPitch(1)).toBe(1);
    expect(comboPitch(13)).toBeCloseTo(2 ** (7 / 12));
    expect(comboPitch(2)).toBeCloseTo(2 ** (1 / 12));
  });
});
