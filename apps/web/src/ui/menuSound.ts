import { useEffect } from 'react';
import { startMusic, stopMusic } from '../game/music';
import { audioUnlocked, playSound } from '../game/sfx';

/** Controles das telas fora da partida que fazem som. */
const TARGET = '.screen button:not(:disabled), .screen a[href], .screen input[type="checkbox"]';

/**
 * Sons de menu em todas as telas fora da partida: tique ao passar (mouse ou Tab) por um controle,
 * estalo ao confirmar. Botão com data-sound="back" toca o som de voltar.
 */
export function useMenuSounds(): void {
  useEffect(() => {
    let last: Element | null = null;
    const move = (e: Event) => {
      const el = (e.target as Element | null)?.closest?.(TARGET) ?? null;
      if (el && el !== last) playSound('uiMove', { volume: 0.7 });
      last = el;
    };
    const click = (e: MouseEvent) => {
      const el = (e.target as Element | null)?.closest?.(TARGET);
      if (el) playSound((el as HTMLElement).dataset.sound === 'back' ? 'uiBack' : 'uiOk');
    };
    document.addEventListener('pointerover', move);
    document.addEventListener('focusin', move);
    document.addEventListener('click', click);
    return () => {
      document.removeEventListener('pointerover', move);
      document.removeEventListener('focusin', move);
      document.removeEventListener('click', click);
    };
  }, []);
}

/**
 * Trilha leve do menu. O navegador só libera áudio depois de um gesto: começa no primeiro clique
 * ou tecla (ou na hora, se o áudio já estiver liberado, como ao voltar de uma partida).
 */
export function useMenuMusic(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    const start = () => startMusic('menu');
    if (audioUnlocked()) start();
    window.addEventListener('pointerdown', start, { once: true });
    window.addEventListener('keydown', start, { once: true });
    return () => {
      window.removeEventListener('pointerdown', start);
      window.removeEventListener('keydown', start);
      stopMusic();
    };
  }, [active]);
}
