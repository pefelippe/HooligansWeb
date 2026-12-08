import { describe, expect, it } from 'vitest';
import { ALL_UNLOCKS, type CharacterVisual, clampVisual, DEFAULT_VISUAL, lockedKeys, nextUnlocks, randomVisual, validateVisual, VISUAL_KEYS, VISUAL_OPTIONS } from '../src';

describe('visual do personagem', () => {
  it('aceita um visual completo e completa o parcial com o padrão', () => {
    expect(validateVisual({ ...DEFAULT_VISUAL, cabelo: 'black' })).toEqual({ ...DEFAULT_VISUAL, cabelo: 'black' });
    expect(validateVisual({ acessorio: 'bone' })).toEqual({ ...DEFAULT_VISUAL, acessorio: 'bone' });
    expect(validateVisual({})).toEqual(DEFAULT_VISUAL);
  });

  it('recusa chave ou opção desconhecida e formatos inválidos', () => {
    expect(validateVisual({ cabelo: 'arco-iris' })).toBeNull();
    expect(validateVisual({ chapeu: 'bone' })).toBeNull();
    expect(validateVisual({ pele: 3 })).toBeNull();
    expect(validateVisual(null)).toBeNull();
    expect(validateVisual('p1')).toBeNull();
    expect(validateVisual([])).toBeNull();
  });

  it('altura, peso e músculos: inteiros dentro da faixa', () => {
    expect(validateVisual({ altura: 110, peso: 100, musculo: 0 })).toEqual({ ...DEFAULT_VISUAL, altura: 110, peso: 100, musculo: 0 });
    expect(validateVisual({ altura: 109 })).toBeNull();
    expect(validateVisual({ altura: 201 })).toBeNull();
    expect(validateVisual({ peso: 50.5 })).toBeNull();
    expect(validateVisual({ musculo: '50' })).toBeNull();
    expect(validateVisual({ peso: Number.NaN })).toBeNull();
  });

  it('perfil salvo antes das opções novas abre igual, com o padrão nelas', () => {
    const antigo = { pele: 'p4', cabelo: 'black', corCabelo: 'preto', barba: 'nenhuma', corBarba: 'igual', camisa: 'regata', acessorio: 'bone', altura: 180, peso: 30, musculo: 60 };
    expect(validateVisual(antigo)).toEqual({ ...antigo, sobrancelha: 'normal', pintura: 'nenhuma', corTenis: 'branco', extra: 'nenhum' });
    expect(validateVisual({ pintura: 'listras', extra: 'capa', corTenis: 'rosa', camisa: 'semCamisa' })).toEqual({ ...DEFAULT_VISUAL, pintura: 'listras', extra: 'capa', corTenis: 'rosa', camisa: 'semCamisa' });
    expect(validateVisual({ extra: 'jetpack' })).toBeNull();
  });

  it('converte perfis antigos (corpo e altura como opção)', () => {
    expect(validateVisual({ altura: 'alto', corpo: 'forte' })).toEqual({ ...DEFAULT_VISUAL, altura: 198, peso: 55, musculo: 85 });
    expect(validateVisual({ corpo: 'gigante' })).toBeNull();
  });

  it('aleatório é sempre válido e determinístico pelo seed', () => {
    for (let seed = 0; seed < 200; seed++) {
      const v = randomVisual(seed);
      expect(validateVisual(v)).toEqual(v);
      expect(randomVisual(seed)).toEqual(v);
    }
    // E varia: com 200 seeds aparecem várias opções de cada item.
    for (const k of VISUAL_KEYS) {
      const seen = new Set(Array.from({ length: 200 }, (_, i) => randomVisual(i)[k]));
      expect(seen.size).toBeGreaterThan(Math.min(2, VISUAL_OPTIONS[k].length - 1));
    }
  });
});

describe('desbloqueio por nível', () => {
  it('toda opção da tabela existe no catálogo', () => {
    for (const u of ALL_UNLOCKS) expect(VISUAL_OPTIONS[u.key].some((o) => o.id === u.id)).toBe(true);
  });
  it('clamp troca o bloqueado pelo padrão e mantém o resto', () => {
    const v = { ...DEFAULT_VISUAL, extra: 'capa', cabelo: 'black' } as CharacterVisual;
    const c = clampVisual(v, 1);
    expect(c.extra).toBe(DEFAULT_VISUAL.extra);
    expect(c.cabelo).toBe('black');
    expect(clampVisual(v, 12).extra).toBe('capa');
    expect(lockedKeys(c, 1)).toEqual([]);
  });
  it('sorteio passado pelo clamp sempre salva no nível 1', () => {
    for (let s = 1; s < 200; s++) expect(lockedKeys(clampVisual(randomVisual(s), 1), 1)).toEqual([]);
  });
  it('próximos desbloqueios em ordem e acima do nível', () => {
    const n = nextUnlocks(4, 3);
    expect(n.length).toBe(3);
    expect(n.every((u) => u.level > 4)).toBe(true);
    expect(n.map((u) => u.level)).toEqual([...n.map((u) => u.level)].sort((a, b) => a - b));
  });
});
