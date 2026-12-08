import { type CharacterVisual, clampVisual, randomVisual, unlockLevel, VISUAL_OPTIONS, VISUAL_RANGES, type VisualKey, type VisualRangeKey } from '@torcidas/shared';
import { api } from '../api';
import type { Framing } from './CharacterPreview';
import { useRef } from 'react';

const LABELS: Record<VisualKey, string> = {
  pele: 'Pele',
  cabelo: 'Corte',
  corCabelo: 'Cor do cabelo',
  barba: 'Barba',
  corBarba: 'Cor da barba',
  camisa: 'Camisa (cor da torcida)',
  chapeu: 'Chapéu',
  corChapeu: 'Cor do chapéu',
  oculos: 'Óculos',
  pescoco: 'No pescoço',
  sobrancelha: 'Sobrancelha',
  pintura: 'Pintura de torcida',
  corTenis: 'Cor do calçado',
  extra: 'Costas e cintura',
  baixo: 'Parte de baixo',
  corBaixo: 'Cor',
  estampaBaixo: 'Estampa',
  meia: 'Meia',
  calcado: 'Calçado',
  mao: 'Nas mãos',
  corMao: 'Cor',
};

const metros = (cm: number) => `${(cm / 100).toFixed(2).replace('.', ',')} m`;
const faixa = (n: number, nomes: string[]) => nomes[Math.min(nomes.length - 1, Math.floor((n / 101) * nomes.length))]!;

const RANGES: Record<VisualRangeKey, { nome: string; valor: (n: number) => string; ends: [string, string] }> = {
  altura: { nome: 'Altura', valor: metros, ends: ['Anão', 'Gigante'] },
  peso: { nome: 'Peso', valor: (n) => faixa(n, ['Magro', 'Normal', 'Fortinho', 'Gordo', 'Obeso']), ends: ['Magro', 'Obeso'] },
  musculo: { nome: 'Músculos', valor: (n) => faixa(n, ['Pouco', 'Médio', 'Forte', 'Marombado']), ends: ['Nenhum', 'Marombado'] },
  volume: { nome: 'Volume', valor: (n) => faixa(n, ['Discreto', 'Normal', 'Avantajado', 'Lendário']), ends: ['Discreto', 'Lendário'] },
};
const ALTURA_PRESETS = [115, 150, 170, 185, 200];

/** Abas do editor; a prévia aproxima no rosto fora da aba do corpo. */
export const VISUAL_TABS = [
  { id: 'corpo', nome: 'Corpo', ranges: ['altura', 'peso', 'musculo'], keys: ['pele'], frame: 'body' },
  { id: 'cabelo', nome: 'Cabelo', ranges: [], keys: ['cabelo', 'corCabelo'], frame: 'head' },
  { id: 'rosto', nome: 'Rosto', ranges: [], keys: ['barba', 'corBarba', 'sobrancelha', 'pintura', 'oculos'], frame: 'head' },
  { id: 'cabeca', nome: 'Cabeça', ranges: [], keys: ['chapeu', 'corChapeu'], frame: 'hat' },
  { id: 'cima', nome: 'Cima', ranges: [], keys: ['camisa', 'pescoco', 'extra'], frame: 'body' },
  { id: 'baixo', nome: 'Baixo', ranges: ['volume'], keys: ['baixo', 'corBaixo', 'estampaBaixo', 'meia', 'calcado', 'corTenis'], frame: 'legs' },
  { id: 'maos', nome: 'Mãos', ranges: [], keys: ['mao', 'corMao'], frame: 'hands' },
] as const satisfies readonly { id: string; nome: string; ranges: readonly VisualRangeKey[]; keys: readonly VisualKey[]; frame: Framing }[];
export type VisualTab = (typeof VISUAL_TABS)[number]['id'];
/**
 * Visual da prévia do editor: tira o que cobre a peça que se está mexendo (chapéu no cabelo, camisa na
 * parte de baixo, calçado na meia). Só na prévia; o que se salva é o visual inteiro.
 */
export function usePreviewVisual(visual: CharacterVisual, tab: VisualTab): CharacterVisual {
  const prev = useRef(visual);
  const touched = useRef<string | null>(null);
  if (prev.current !== visual) {
    const changed = (Object.keys(visual) as (keyof CharacterVisual)[]).filter((k) => visual[k] !== prev.current[k]);
    // Sortear muda tudo de uma vez: aí não esconde nada.
    touched.current = changed.length === 1 ? changed[0]! : null;
    prev.current = visual;
  }
  const lastTab = useRef(tab);
  if (lastTab.current !== tab) {
    lastTab.current = tab;
    touched.current = null;
  }
  const k = touched.current;
  const out = { ...visual };
  if (tab === 'cabelo') out.chapeu = 'nenhum';
  if (tab === 'baixo' && (k === 'baixo' || k === 'corBaixo' || k === 'estampaBaixo' || k === 'volume')) out.camisa = 'semCamisa';
  if (k === 'meia') out.calcado = 'descalco';
  return out;
}

/** Enquadramento da prévia para a aba (perto da peça que se está trocando). */
export const tabFraming = (tab: VisualTab): Framing => VISUAL_TABS.find((x) => x.id === tab)?.frame ?? 'body';

/** Grava o visual no perfil; devolve a mensagem de erro, ou null se deu certo. */
export async function saveVisual(visual: CharacterVisual): Promise<string | null> {
  try {
    await api('/profile/visual', { method: 'PUT', body: JSON.stringify({ visual }) });
    return null;
  } catch (e) {
    const code = (e as Error).message;
    return code === 'visual_invalido' ? 'Visual inválido' : code === 'visual_bloqueado' ? 'Tem item bloqueado: suba de nível para usar' : code;
  }
}

interface Props {
  visual: CharacterVisual;
  onChange: (v: CharacterVisual) => void;
  tab: VisualTab;
  onTab: (t: VisualTab) => void;
  /** Nível do jogador: opção acima fica com cadeado; a recém-liberada ganha selo NOVO. */
  level: number;
}

/** Opções do visual em abas, com sorteio. Controlado: quem usa guarda o rascunho e salva. */
export function VisualEditor({ visual, onChange, tab, onTab, level }: Props) {
  const t = VISUAL_TABS.find((x) => x.id === tab)!;
  return (
    <div className="ve">
      <div className="ve-tabs" role="tablist" aria-label="Partes do visual" aria-orientation="vertical">
        {VISUAL_TABS.map((x) => (
          <button key={x.id} type="button" role="tab" aria-selected={x.id === tab} className={`slant ${x.id === tab ? 'on' : ''}`} onClick={() => onTab(x.id)}>
            {x.nome}
          </button>
        ))}
      </div>
      <div className="ve-main">
        <div className="ve-head">
          <h2>{t.nome}</h2>
          <div className="ve-rand">
            <button type="button" className="slant" onClick={() => onChange(clampVisual(randomVisual(Math.floor(Math.random() * 2 ** 31)), level))}>
              Sortear
            </button>
            <button type="button" className="slant" onClick={() => onChange(clampVisual(randomVisual(Math.floor(Math.random() * 2 ** 31), { zoeira: true }), level))}>
              Sortear zoeira
            </button>
          </div>
        </div>
      <div className="ve-scroll">
        {t.ranges.map((k) => {
          const r = RANGES[k];
          const id = `ve-${k}`;
          return (
            <div key={k} className="vopt">
              <label className="vrange-label" htmlFor={id}>
                {r.nome} <b>{r.valor(visual[k])}</b>
              </label>
              <input
                id={id}
                className="vrange"
                type="range"
                min={VISUAL_RANGES[k].min}
                max={VISUAL_RANGES[k].max}
                step={1}
                value={visual[k]}
                aria-valuetext={r.valor(visual[k])}
                onChange={(e) => onChange({ ...visual, [k]: Number(e.target.value) })}
              />
              <div className="vrange-ends">
                <span>{r.ends[0]}</span>
                <span>{r.ends[1]}</span>
              </div>
              {k === 'altura' && (
                <div className="vchoices">
                  {ALTURA_PRESETS.map((cm) => (
                    <button key={cm} type="button" aria-pressed={visual.altura === cm} className={`chip ${visual.altura === cm ? 'on' : ''}`} onClick={() => onChange({ ...visual, altura: cm })}>
                      {metros(cm)}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
        {t.keys.map((k) => (
          <fieldset key={k} className="vopt">
            <legend>{LABELS[k]}</legend>
            <div className={`vchoices ${VISUAL_OPTIONS[k].every((o) => 'cor' in o) ? 'colors' : ''}`}>
              {VISUAL_OPTIONS[k].map((o) => {
                const on = visual[k] === o.id;
                const need = unlockLevel(k, o.id);
                // A opção já salva continua escolhível mesmo acima do nível (a API aceita).
                const locked = need > level && !on;
                const fresh = need > 1 && need <= level && need >= level - 1;
                const pick = () => onChange({ ...visual, [k]: o.id });
                const tag = locked ? <em className="vlock">NV {need}</em> : fresh ? <em className="vnew">NOVO</em> : null;
                return 'cor' in o ? (
                  <button key={o.id} type="button" aria-pressed={on} aria-label={locked ? `${o.nome}, libera no nível ${need}` : o.nome} title={o.nome} className={`swatch ${on ? 'on' : ''}`} style={{ background: o.cor }} disabled={locked} onClick={pick}>
                    {tag}
                  </button>
                ) : (
                  <button key={o.id} type="button" aria-pressed={on} className={`chip ${on ? 'on' : ''}`} disabled={locked} onClick={pick}>
                    {o.nome}
                    {tag}
                  </button>
                );
              })}
            </div>
          </fieldset>
        ))}
      </div>
        <p className="vnote">Só visual: altura e peso não mudam alcance, velocidade nem área de acerto.</p>
      </div>
    </div>
  );
}
