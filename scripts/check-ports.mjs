// Antes do `pnpm dev`: se uma porta já tem alguém ouvindo, para aqui com o nome do serviço.
// Sem isso o turbo sobe metade (ex.: o game morre com EADDRINUSE e a fila da API vira 503 sem fim).
import { readFileSync } from 'node:fs';
import net from 'node:net';

// Mesmo .env que a API e o game leem (--env-file-if-exists=../../.env).
const env = { ...process.env };
try {
  for (const line of readFileSync(new URL('../.env', import.meta.url), 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && env[m[1]] === undefined) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
} catch {
  // sem .env: portas padrão
}

const PORTS = [
  ['API', Number(env.PORT ?? 3000)],
  ['game server', Number(env.GAME_PORT ?? 4000)],
  ['web (vite)', 5173],
  ['combat lab', 5174],
];

/** Alguém aceita conexão na porta (IPv4 ou IPv6 local)? */
const busy = (port) =>
  Promise.all(
    ['127.0.0.1', '::1'].map(
      (host) =>
        new Promise((resolve) => {
          const s = net.connect({ host, port });
          s.setTimeout(500);
          s.once('connect', () => (s.destroy(), resolve(true)));
          s.once('timeout', () => (s.destroy(), resolve(false)));
          s.once('error', () => resolve(false));
        }),
    ),
  ).then((r) => r.some(Boolean));

const taken = [];
for (const [name, port] of PORTS) if (await busy(port)) taken.push(`  :${port}  ${name}`);
if (taken.length) {
  console.error(`Portas já em uso (outro "pnpm dev" aberto, ou outro projeto na mesma porta):\n${taken.join('\n')}`);
  console.error(process.platform === 'win32' ? 'Quem está usando: netstat -ano | findstr :<porta>' : 'Quem está usando: lsof -i :<porta>');
  process.exit(1);
}
