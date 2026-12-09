import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './style.css';

const shot = new URLSearchParams(location.search).get('shot');
if (shot) {
  // Cena fixa para prints e medição (scripts/shots.mjs): sem app, sem servidor.
  void import('./game/shot').then((m) => m.runShot(shot));
} else {
  const root = document.getElementById('root');
  if (!root) throw new Error('#root ausente');
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
