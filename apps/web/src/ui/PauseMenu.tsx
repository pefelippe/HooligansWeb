import { type CSSProperties, type ReactNode, useState } from 'react';
import type { GameEngine } from '../game/engine';
import { reduceFlashes, setReduceFlashes } from '../game/feedback';
import { getVolume, setVolume, type VolumeKind } from '../game/sfx';
import { ControlsList } from './controls';
import { Key } from './kit';

type Page = 'inicio' | 'ajustes' | 'controles';
const TITLE: Record<Page, string> = { inicio: 'Pausa', ajustes: 'Ajustes', controles: 'Controles' };

const ICONS = {
  play: 'M7 4.5v15l12-7.500z',
  ajustes: 'M4 7h9M18 7h2M4 17h2M11 17h9M15.500 4.500a2.500 2.500 0 1 0 .1 0M8.500 14.500a2.500 2.500 0 1 0 .1 0',
  teclado: 'M3 6h18v12H3zM7 10h.1M11 10h.1M15 10h.1M8 14h8',
  sair: 'M14 4H5v16h9M10 12h11M17 8l4 4-4 4',
  voltar: 'M15 5l-7 7 7 7',
  som: 'M4 9v6h4l5 4V5L8 9zM16.500 9a4.500 4.500 0 0 1 0 6M19 6.500a8 8 0 0 1 0 11',
  mudo: 'M4 9v6h4l5 4V5L8 9zM16.500 9.500l5 5M21.500 9.500l-5 5',
  musica: 'M9 18V5l11-2v13M9 18a2.700 2.700 0 1 1-.1-1M20 16a2.700 2.700 0 1 1-.1-1',
  alerta: 'M12 3l10 17.500H2zM12 10v4M12 17.300v.1',
  mouse: 'M12 3a6 6 0 0 1 6 6v6a6 6 0 0 1-12 0V9a6 6 0 0 1 6-6zM12 7v3',
  raio: 'M13 2L5 13.500h6L10 22l9-12h-6.500z',
} as const;

function Icon({ id }: { id: keyof typeof ICONS }) {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICONS[id]} />
    </svg>
  );
}

/** Uma linha de ajuste: ícone, nome, barra e valor. Com `onToggle`, o ícone liga/desliga. */
function Slider({ icon, label, value, min = 0, max = 1, step = 0.05, text, off, onChange, onToggle }: { icon: ReactNode; label: string; value: number; min?: number; max?: number; step?: number; text: string; off?: boolean; onChange: (v: number) => void; onToggle?: () => void }) {
  return (
    <div className={`pm-row${off ? ' off' : ''}`}>
      {onToggle ? (
        <button className="pm-ico" aria-pressed={!off} aria-label={`${label}: ${off ? 'ligar' : 'desligar'}`} title={off ? 'Ligar' : 'Desligar'} onClick={onToggle}>
          {icon}
        </button>
      ) : (
        <span className="pm-ico">{icon}</span>
      )}
      <label>
        <span>{label}</span>
        <input type="range" min={min} max={max} step={step} value={value} style={{ '--v': `${((value - min) / (max - min)) * 100}%` } as CSSProperties} onChange={(e) => onChange(Number(e.target.value))} />
      </label>
      <b>{off ? 'desligado' : text}</b>
    </div>
  );
}

/** Menu do Esc: quatro botões; som, mouse e flashes ficam em Ajustes. */
export function PauseMenu({ engine, muted, musicOn, onClose, onExit }: { engine: GameEngine | null; muted: boolean; musicOn: boolean; onClose: () => void; onExit: () => void }) {
  const [page, setPage] = useState<Page>('inicio');
  const [vols, setVols] = useState(() => ({ sfx: getVolume('sfx'), music: getVolume('music'), alert: getVolume('alert') }));
  const [sens, setSens] = useState(engine?.sensitivity ?? 1);
  const [lessFlash, setLessFlash] = useState(reduceFlashes);
  const volume = (k: VolumeKind, off = false, toggle?: () => void) => ({
    value: vols[k],
    text: `${Math.round(vols[k] * 100)}%`,
    off,
    onToggle: toggle,
    onChange: (v: number) => {
      if (off) toggle?.(); // mexeu na barra: quer ouvir
      setVolume(k, v);
      setVols((o) => ({ ...o, [k]: v }));
    },
  });
  return (
    <div className="overlay h-pause">
      <div className={`h-menu pm ${page}`} role="dialog" aria-labelledby="h-menu-title">
        <header>
          {page !== 'inicio' && (
            <button className="pm-ico" aria-label="Voltar à pausa" onClick={() => setPage('inicio')}>
              <Icon id="voltar" />
            </button>
          )}
          <h2 id="h-menu-title">{TITLE[page]}</h2>
          <small>o jogo continua rolando</small>
        </header>
        <div className="pm-page" key={page}>
          {page === 'inicio' && (
            <nav className="pm-nav">
              <button className="go" autoFocus onClick={onClose}>
                <Icon id="play" /> Voltar ao jogo <Key>Esc</Key>
              </button>
              <button onClick={() => setPage('ajustes')}>
                <Icon id="ajustes" /> Ajustes
              </button>
              <button onClick={() => setPage('controles')}>
                <Icon id="teclado" /> Controles
              </button>
              <button className="exit" onClick={onExit}>
                <Icon id="sair" /> Sair da partida
              </button>
            </nav>
          )}
          {page === 'ajustes' && (
            <>
              <Slider icon={<Icon id={muted ? 'mudo' : 'som'} />} label="Efeitos" {...volume('sfx', muted, () => engine?.toggleMute())} />
              <Slider icon={<Icon id="musica" />} label="Música" {...volume('music', !musicOn, () => engine?.switchMusic())} />
              <Slider icon={<Icon id="alerta" />} label="Alertas de vida e fúria" {...volume('alert')} />
              <Slider
                icon={<Icon id="mouse" />}
                label="Velocidade do mouse"
                value={sens}
                min={0.3}
                max={2.5}
                step={0.1}
                text={`${sens.toFixed(1).replace('.', ',')}×`}
                onChange={(v) => {
                  setSens(v);
                  if (engine) engine.sensitivity = v;
                }}
              />
              <div className="pm-row">
                <span className="pm-ico">
                  <Icon id="raio" />
                </span>
                <label htmlFor="pm-flash">Menos flashes na tela</label>
                <button
                  id="pm-flash"
                  className={`h-switch${lessFlash ? ' on' : ''}`}
                  aria-pressed={lessFlash}
                  onClick={() => {
                    setReduceFlashes(!lessFlash);
                    setLessFlash(!lessFlash);
                  }}
                >
                  <i />
                </button>
              </div>
            </>
          )}
          {page === 'controles' && <ControlsList />}
        </div>
      </div>
    </div>
  );
}
