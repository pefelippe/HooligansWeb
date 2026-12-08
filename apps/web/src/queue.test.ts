import { expect, test } from 'vitest';
import { joinQueue } from './queue';

const down = () => Promise.reject(new Error('servidor_de_jogo_indisponivel'));
const opts = (live = () => true) => ({ live, onWait: () => {}, sleep: async () => {}, waits: [0, 1, 1] });

test('servidor volta no meio: entra na terceira tentativa', async () => {
  let n = 0;
  await expect(joinQueue(() => (++n < 3 ? down() : Promise.resolve('ok')), opts())).resolves.toBe('ok');
  expect(n).toBe(3);
});

test('erro definitivo (banido) não tenta de novo', async () => {
  let n = 0;
  await expect(joinQueue(() => (n++, Promise.reject(new Error('banido'))), opts())).rejects.toThrow('banido');
  expect(n).toBe(1);
});

test('rede caída (TypeError) tenta todas e lança no fim', async () => {
  let n = 0;
  await expect(joinQueue(() => (n++, Promise.reject(new TypeError('Failed to fetch'))), opts())).rejects.toThrow(TypeError);
  expect(n).toBe(3);
});

test('cancelado no meio: devolve null e para de tentar', async () => {
  let n = 0;
  let alive = true;
  const r = await joinQueue(() => (n++, (alive = false), down()), opts(() => alive));
  expect(r).toBeNull();
  expect(n).toBe(1);
});
