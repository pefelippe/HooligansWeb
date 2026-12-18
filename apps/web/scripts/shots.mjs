/* global process, fetch, setTimeout, WebSocket, console, Buffer */
// Prints das 4 cenas fixas (?shot=...) no Chrome sem janela, com fps, draw calls e triângulos.
// Uso: node scripts/shots.mjs <rótulo> [url-do-dev-server]   SHOTS=orla,sede-30,centro&hora=noite escolhe as cenas.
//   (ex.: node scripts/shots.mjs antes http://localhost:5173)
// Sem URL, sobe o `vite` numa porta livre e derruba no fim. PNGs em shots/<rótulo>/ (na raiz do repo).
// Headless pode renderizar por software: o fps é só comparativo; draw calls e triângulos são o orçamento real.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const label = process.argv[2] ?? 'atual';
let base = process.argv[3];
const SCENES = (process.env.SHOTS ?? 'orla,centro,sede,heli').split(',');
const W = 1600;
const H = 900;
const out = resolve(here, '../../../shots', label);
mkdirSync(out, { recursive: true });

const CHROME = [
  process.env.CHROME,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find((p) => p && existsSync(p));
if (!CHROME) throw new Error('Chrome não encontrado (defina CHROME=caminho)');

const kids = [];
const bye = () => kids.forEach((k) => k.kill());
process.on('exit', bye);

async function startVite() {
  const port = 5300 + Math.floor(Math.random() * 400);
  const vite = spawn(process.execPath, [resolve(here, '../node_modules/vite/bin/vite.js'), '--port', String(port), '--strictPort'], { cwd: resolve(here, '..'), stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, NO_COLOR: '1' } });
  kids.push(vite);
  await new Promise((ok, fail) => {
    vite.stdout.on('data', (d) => String(d).includes(`:${port}`) && ok());
    vite.on('exit', (c) => fail(new Error(`vite saiu (${c})`)));
  });
  return `http://localhost:${port}`;
}

async function startChrome() {
  const port = 9300 + Math.floor(Math.random() * 400);
  const profile = join(tmpdir(), `shots-chrome-${port}`);
  const args = [`--remote-debugging-port=${port}`, '--headless=new', `--user-data-dir=${profile}`, `--window-size=${W},${H}`, '--hide-scrollbars', '--ignore-gpu-blocklist', '--enable-gpu', '--no-first-run', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', 'about:blank'];
  const chrome = spawn(CHROME, args, { stdio: 'ignore' });
  kids.push(chrome);
  process.on('exit', () => {
    try {
      rmSync(profile, { recursive: true, force: true });
    } catch {
      /* o Chrome ainda segura a pasta: fica no temp */
    }
  });
  for (let i = 0; i < 100; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch {
      /* ainda subindo */
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Chrome não abriu a porta de depuração');
}

function cdp(url) {
  const ws = new WebSocket(url);
  let id = 0;
  const wait = new Map();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    // Erros da página (shader que não compila, exceção) aparecem no log do script.
    if (m.method === 'Runtime.exceptionThrown') console.log('  erro na página:', m.params.exceptionDetails?.exception?.description ?? m.params.exceptionDetails?.text);
    if (m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'error' || m.params.type === 'warning')) console.log(`  console.${m.params.type}:`, m.params.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 300));
    if (m.id && wait.has(m.id)) {
      const [ok, fail] = wait.get(m.id);
      wait.delete(m.id);
      if (m.error) fail(new Error(m.error.message));
      else ok(m.result);
    }
  };
  const open = new Promise((ok) => (ws.onopen = ok));
  return {
    open,
    send: (method, params = {}) => new Promise((ok, fail) => {
      wait.set(++id, [ok, fail]);
      ws.send(JSON.stringify({ id, method, params }));
    }),
    close: () => ws.close(),
  };
}

base ??= await startVite();
const page = cdp(await startChrome());
await page.open;
await page.send('Page.enable');
await page.send('Runtime.enable');
await page.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
const gpu = await page.send('Runtime.evaluate', {
  expression: `(() => { const g = document.createElement('canvas').getContext('webgl2'); const d = g && g.getExtension('WEBGL_debug_renderer_info'); return d ? g.getParameter(d.UNMASKED_RENDERER_WEBGL) : 'desconhecida'; })()`,
  returnByValue: true,
});
console.log(`GPU: ${gpu.result.value}`);
const rows = [];
for (const name of SCENES) {
  await page.send('Page.navigate', { url: `${base}/?shot=${name}` });
  let res = null;
  for (let i = 0; i < 600 && !res; i++) {
    await new Promise((r) => setTimeout(r, 250));
    const r = await page.send('Runtime.evaluate', { expression: 'window.__shot ?? null', returnByValue: true }).catch(() => null);
    res = r?.result?.value ?? null;
  }
  if (!res) {
    console.log(`${name}: sem resultado (timeout)`);
    continue;
  }
  if (res.png) {
    // Imagem pronta da própria página (com fundo transparente).
    writeFileSync(join(out, `${name}.png`), Buffer.from(res.png.split(',')[1], 'base64'));
    console.log(name, JSON.stringify(res.secs));
    continue;
  }
  const png = await page.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(out, `${name.replace(/[^\w-]+/g, '-')}.png`), Buffer.from(png.data, 'base64'));
  rows.push(res);
  console.log(`${name.padEnd(7)} fps ${String(res.fps).padStart(4)}  ${String(res.ms).padStart(6)} ms  calls ${String(res.calls).padStart(4)} (sem sombra ${String(res.mainCalls).padStart(4)})  tris ${String(res.tris).padStart(7)}`);
}
writeFileSync(join(out, 'medidas.json'), JSON.stringify({ gpu: gpu.result.value, rows }, null, 2));
page.close();
bye();
process.exit(0);
