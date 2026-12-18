/** Junta a malha inteira de um documento glTF (uma textura só) em metros do mundo. */
export function lerMalha(doc) {
  const [pos, nor, uv, idx] = [[], [], [], []];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const m = node.getWorldMatrix();
    for (const p of mesh.listPrimitives()) {
      const base = pos.length / 3;
      const [P, N, T] = ['POSITION', 'NORMAL', 'TEXCOORD_0'].map((k) => p.getAttribute(k));
      for (let i = 0; i < P.getCount(); i++) {
        const [x, y, z] = P.getElement(i, []);
        pos.push(m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]);
        const [a, b, c] = N ? N.getElement(i, []) : [0, 1, 0];
        const n = [m[0] * a + m[4] * b + m[8] * c, m[1] * a + m[5] * b + m[9] * c, m[2] * a + m[6] * b + m[10] * c];
        const l = Math.hypot(...n) || 1;
        nor.push(n[0] / l, n[1] / l, n[2] / l);
        uv.push(...(T ? T.getElement(i, []) : [0, 0]));
      }
      const I = p.getIndices();
      for (let i = 0; i < I.getCount(); i++) idx.push(base + I.getScalar(i));
    }
  }
  const min = [0, 1, 2].map((k) => pos.reduce((a, v, i) => (i % 3 === k ? Math.min(a, v) : a), Infinity));
  const max = [0, 1, 2].map((k) => pos.reduce((a, v, i) => (i % 3 === k ? Math.max(a, v) : a), -Infinity));
  return { pos, nor, uv, idx, min, max };
}

/** Pedaços soltos (triângulos ligados por posição), do maior para o menor: { tris, centro, tam, min, max }. */
export function ilhas(pos, idx) {
  const pai = new Map();
  const raiz = (k) => {
    while (pai.get(k) !== k) {
      pai.set(k, pai.get(pai.get(k)));
      k = pai.get(k);
    }
    return k;
  };
  const chave = (v) => `${Math.round(pos[v * 3] * 1e4)},${Math.round(pos[v * 3 + 1] * 1e4)},${Math.round(pos[v * 3 + 2] * 1e4)}`;
  for (let t = 0; t < idx.length; t += 3) {
    const ks = [0, 1, 2].map((j) => chave(idx[t + j]));
    for (const k of ks) if (!pai.has(k)) pai.set(k, k);
    pai.set(raiz(ks[1]), raiz(ks[0]));
    pai.set(raiz(ks[2]), raiz(ks[0]));
  }
  const grupos = new Map();
  for (let t = 0; t < idx.length; t += 3) {
    const r = raiz(chave(idx[t]));
    const g = grupos.get(r) ?? grupos.set(r, { tris: [], min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }).get(r);
    g.tris.push(t / 3);
    for (let j = 0; j < 3; j++)
      for (let k = 0; k < 3; k++) {
        const v = pos[idx[t + j] * 3 + k];
        g.min[k] = Math.min(g.min[k], v);
        g.max[k] = Math.max(g.max[k], v);
      }
  }
  return [...grupos.values()].map((g) => ({ ...g, centro: g.min.map((v, k) => (v + g.max[k]) / 2), tam: g.min.map((v, k) => g.max[k] - v) })).sort((a, b) => b.tris.length - a.tris.length);
}
