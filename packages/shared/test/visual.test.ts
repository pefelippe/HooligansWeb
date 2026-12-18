import { describe, expect, it } from 'vitest';
import { ALL_UNLOCKS, type CharacterVisual, clampVisual, DEFAULT_VISUAL, lockedKeys, nextUnlocks, personagemDaTorcida, randomVisual, UNLOCKS_PLANEJADOS, unlockTable, validateVisual, VISUAL_KEYS, VISUAL_OPTIONS, VISUAL_UNLOCKS, ZOEIRA } from '../src';

describe('visual do personagem', () => {
  it('aceita um visual completo e completa o parcial com o padrão', () => {
    expect(validateVisual({ ...DEFAULT_VISUAL, cabelo: 'black' })).toEqual({ ...DEFAULT_VISUAL, cabelo: 'black' });
    expect(validateVisual({ chapeu: 'cartola', baixo: 'cueca', estampaBaixo: 'coracao' })).toEqual({ ...DEFAULT_VISUAL, chapeu: 'cartola', baixo: 'cueca', estampaBaixo: 'coracao' });
    expect(validateVisual({})).toEqual(DEFAULT_VISUAL);
  });

  it('recusa chave ou opção desconhecida e formatos inválidos', () => {
    expect(validateVisual({ cabelo: 'arco-iris' })).toBeNull();
    expect(validateVisual({ chapeu: 'helicoptero' })).toBeNull();
    expect(validateVisual({ acessorio: 'jetpack' })).toBeNull();
    expect(validateVisual({ corBaixo: 'arco-iris' })).toBeNull();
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
    const { acessorio: _a, ...resto } = antigo;
    expect(validateVisual(antigo)).toEqual({ ...DEFAULT_VISUAL, ...resto, chapeu: 'bone' });
    expect(validateVisual({ pintura: 'listras', extra: 'capa', corTenis: 'rosa', camisa: 'semCamisa' })).toEqual({ ...DEFAULT_VISUAL, pintura: 'listras', extra: 'capa', corTenis: 'rosa', camisa: 'semCamisa' });
    expect(validateVisual({ extra: 'jetpack' })).toBeNull();
  });

  it('converte o acessório antigo para chapéu, óculos ou pescoço', () => {
    expect(validateVisual({ acessorio: 'bone' })).toEqual({ ...DEFAULT_VISUAL, chapeu: 'bone' });
    expect(validateVisual({ acessorio: 'touca' })).toEqual({ ...DEFAULT_VISUAL, chapeu: 'touca' });
    expect(validateVisual({ acessorio: 'bandana' })).toEqual({ ...DEFAULT_VISUAL, chapeu: 'bandana' });
    expect(validateVisual({ acessorio: 'oculos' })).toEqual({ ...DEFAULT_VISUAL, oculos: 'escuro' });
    expect(validateVisual({ acessorio: 'corrente' })).toEqual({ ...DEFAULT_VISUAL, pescoco: 'corrente' });
    expect(validateVisual({ acessorio: 'nenhum' })).toEqual(DEFAULT_VISUAL);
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
    for (const k of VISUAL_KEYS.filter((k) => k !== 'personagem')) {
      const seen = new Set(Array.from({ length: 200 }, (_, i) => randomVisual(i)[k]));
      expect(seen.size).toBeGreaterThan(Math.min(2, VISUAL_OPTIONS[k].length - 1));
    }
  });
});

describe('personagens', () => {
  it('Gei só vale na Cearalove e nunca sai no sorteio', () => {
    expect(personagemDaTorcida('gei', 'cearalove')).toBe('gei');
    expect(personagemDaTorcida('gei', 'lions-do-pici')).toBe('barbudo');
    expect(personagemDaTorcida('trancas', 'lions-do-pici')).toBe('trancas');
    const seen = new Set(Array.from({ length: 200 }, (_, i) => randomVisual(i).personagem));
    expect([...seen].sort()).toEqual(['barbudo', 'trancas']);
  });
});

describe('sorteio estável depois do guarda-roupa novo', () => {
  // Capturado antes das peças novas: bots e perfis sem visual salvo não podem mudar de cara.
  const ANTES: Record<string, Record<string, string | number>> = {"1": {"pele": "p8", "cabelo": "careca", "corCabelo": "ruivo", "barba": "lenhador", "corBarba": "igual", "camisa": "listrada", "acessorio": "nenhum", "sobrancelha": "normal", "pintura": "nenhuma", "corTenis": "rosa", "extra": "cachecol", "altura": 161, "peso": 40, "musculo": 25}, "42": {"pele": "p8", "cabelo": "black", "corCabelo": "rosa", "barba": "costeleta", "corBarba": "igual", "camisa": "regata", "acessorio": "bone", "sobrancelha": "levantada", "pintura": "nenhuma", "corTenis": "vermelho", "extra": "nenhum", "altura": 187, "peso": 31, "musculo": 20}, "12345": {"pele": "p9", "cabelo": "topete", "corCabelo": "platinado", "barba": "cheia", "corBarba": "igual", "camisa": "listrada", "acessorio": "nenhum", "sobrancelha": "levantada", "pintura": "mascara", "corTenis": "verde", "extra": "cachecol", "altura": 193, "peso": 97, "musculo": 63}};
  const ACESSORIO: Record<string, Partial<CharacterVisual>> = { nenhum: {}, bone: { chapeu: 'bone' }, bandana: { chapeu: 'bandana' }, touca: { chapeu: 'touca' }, oculos: { oculos: 'escuro' }, corrente: { pescoco: 'corrente' } };
  it.each(Object.keys(ANTES))('seed %s: corpo, rosto, camisa e acessórios iguais aos de antes', (seed) => {
    const { acessorio, extra, ...antigas } = ANTES[seed]!;
    const v = randomVisual(Number(seed));
    expect(v).toMatchObject(antigas);
    expect(v).toMatchObject(ACESSORIO[acessorio as string]!);
    if (extra !== 'nenhum') expect(v.extra).toBe(extra);
  });

  it('zoeira traz peça exagerada quase sempre', () => {
    let crazy = 0;
    for (let s = 1; s <= 100; s++) {
      const v = randomVisual(s, { zoeira: true });
      expect(validateVisual(v)).toEqual(v);
      if ((ZOEIRA.chapeu as readonly string[]).includes(v.chapeu) || (ZOEIRA.baixo as readonly string[]).includes(v.baixo)) crazy++;
    }
    expect(crazy).toBeGreaterThan(80);
  });
});

describe('desbloqueio por nível', () => {
  it('peças novas livres por enquanto; a tabela planejada existe e vale quando ligada', () => {
    expect(unlockTable()).toBe(VISUAL_UNLOCKS);
    expect(lockedKeys({ ...DEFAULT_VISUAL, chapeu: 'coroa', baixo: 'fralda', mao: 'boxe' }, 1)).toEqual([]);
    const on = unlockTable(true);
    expect(on.chapeu?.coroa).toBe(15);
    expect(on.camisa?.semCamisa).toBe(5); // as antigas continuam
    for (const [k, t] of Object.entries(UNLOCKS_PLANEJADOS)) for (const id of Object.keys(t)) expect(VISUAL_OPTIONS[k as keyof typeof VISUAL_OPTIONS].some((o) => o.id === id), `${k}.${id}`).toBe(true);
    for (const [k, list] of Object.entries(ZOEIRA)) for (const id of list) expect(VISUAL_OPTIONS[k as keyof typeof VISUAL_OPTIONS].some((o) => o.id === id), `${k}.${id}`).toBe(true);
  });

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
