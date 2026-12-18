import type { ReactNode } from 'react';

// Desenhos coloridos (64×64, contorno grosso) dos itens na roda do Z. Na diagonal, cabo embaixo à esquerda.
const diag = (kids: ReactNode) => <g transform="rotate(45 32 32)">{kids}</g>;

const ART: Record<string, ReactNode> = {
  punhos: (
    <>
      <path d="M13 30q0-9 7-9 1-6 8-6 4 0 6 3 2-3 7-2 5 1 6 6 6 1 6 8v9q0 14-15 14H27q-14 0-14-14z" fill="#e2a36f" />
      <path d="M13 34q3 6 12 6h9q5 0 5-5t-5-5h-6" fill="#f0bb8a" />
      <path d="M22 21v9M34 18v11M46 22v9" fill="none" />
      <path d="M22 49h22v9H22z" fill="#f4f4f4" />
    </>
  ),
  soqueira: (
    <>
      <path d="M8 27a8 8 0 0 1 13-6 8 8 0 0 1 11 0 8 8 0 0 1 11 0 8 8 0 0 1 13 6v8q0 4-4 5l-5 2v4q0 5-5 5H22q-5 0-5-5v-4l-5-2q-4-1-4-5z" fill="#f2c230" />
      <path d="M15 24a4 4 0 1 0 .1 0M26.500 24a4 4 0 1 0 .1 0M38 24a4 4 0 1 0 .1 0M49 24a4 4 0 1 0 .1 0" fill="#1b1e27" />
      <path d="M22 44h20" stroke="#fff1a8" />
    </>
  ),
  garrafa: diag(
    <>
      <path d="M28 4h8v14q8 5 8 14v24q0 4-4 4H24q-4 0-4-4V32q0-9 8-14z" fill="#3f9b4b" />
      <path d="M20 35h24v13H20z" fill="#fff3cf" />
      <path d="M26 41.500h12" stroke="#d93636" />
      <path d="M27 4h10v6H27z" fill="#f2c230" />
      <path d="M25 27v5" stroke="#b9efbf" />
    </>,
  ),
  caco: diag(
    <>
      <path d="M27 60h10V44q7-4 7-13l1-17-7 9-4-13-5 12-6-8-4 9 1 8q0 9 7 13z" fill="#4fb35c" />
      <path d="M27 50h10v10H27z" fill="#f2c230" />
      <path d="M26 27v7" stroke="#c9f5ce" />
    </>,
  ),
  faca: diag(
    <>
      <path d="M28 38V10q0-6 4-7 8 9 8 22v13z" fill="#dfe6ee" />
      <path d="M33 10v26" stroke="#9aa7b5" />
      <path d="M25 38h17v5H25z" fill="#59616e" />
      <path d="M28 43h10v15q0 3-5 3t-5-3z" fill="#7c4a26" />
      <path d="M33 48v.1M33 54v.1" stroke="#f2d9a0" strokeWidth="3" />
    </>,
  ),
  punhal: diag(
    <>
      <path d="M32 1l7 12v25H25V13z" fill="#e8eef5" />
      <path d="M32 6v30" stroke="#93a1b1" />
      <path d="M17 38h30v6H17z" fill="#f2c230" />
      <path d="M28 44h8v12h-8z" fill="#30343f" />
      <path d="M32 55a4 4 0 1 0 .1 0" fill="#f2c230" />
    </>,
  ),
  cassetete: diag(
    <>
      <path d="M27 6q0-4 5-4t5 4v52q0 4-5 4t-5-4z" fill="#3a3f4c" />
      <path d="M37 41h12q3 0 3 3.500T49 48H37z" fill="#3a3f4c" />
      <path d="M27 50h10M27 55h10" stroke="#8a93a3" />
      <path d="M30 8v28" stroke="#7a8496" />
    </>,
  ),
  taco: diag(
    <>
      <path d="M25 8q0-7 7-7t7 7q0 16-4 32v17h-6V40q-4-16-4-32z" fill="#d89a52" />
      <path d="M29 42h6v15h-6z" fill="#d93636" />
      <path d="M26 57h12v5H26z" fill="#a86c30" />
      <path d="M30 7v17" stroke="#f3cf98" />
    </>,
  ),
  barra: diag(
    <>
      <path d="M28 2h8v60h-8z" fill="#a9b4c2" />
      <path d="M28 14l8-5M28 24l8-5M28 34l8-5M28 44l8-5" stroke="#6d7887" />
      <path d="M28 48h8v14h-8z" fill="#c3542c" />
    </>,
  ),
  pistola: (
    <>
      <path d="M6 17h50q3 0 3 3v10H34l-2 5H22l-4 19q-1 3-4 3H8q-4 0-3-4l5-23q-4-1-4-6z" fill="#4a5160" />
      <path d="M6 17h50q3 0 3 3v5H6z" fill="#828d9e" />
      <path d="M22 35h9q4 0 4-5" fill="none" />
      <path d="M12 20v3M16 20v3M20 20v3" />
      <path d="M11 36l8 1-3 14-8-1z" fill="#2b2f39" />
    </>
  ),
  revolver: (
    <>
      <path d="M22 18h38v8H22z" fill="#c9d2dd" />
      <path d="M9 14l7 4h14v15H19l-5 20q-1 4-5 3l-5-1q-3-1-2-4l7-21z" fill="#a9b4c2" />
      <path d="M12 33l7 1-5 19q-1 4-5 3l-5-1q-3-1-2-4z" fill="#8a4f26" />
      <path d="M20 17h14v16H20z" fill="#e3e9f0" />
      <path d="M20 22h14M20 28h14" stroke="#7a8694" />
      <path d="M21 33q0 8 6 8t6-8" fill="none" />
    </>
  ),
  municao: (
    <>
      <path d="M6 28h52v26q0 4-4 4H10q-4 0-4-4z" fill="#5d7a3a" />
      <path d="M6 36h52v8H6z" fill="#f2c230" />
      <path d="M12 28V15q0-7 5-9 5 2 5 9v13zM27 28V15q0-7 5-9 5 2 5 9v13zM42 28V15q0-7 5-9 5 2 5 9v13z" fill="#e0a63a" />
      <path d="M12 16q0-8 5-10 5 2 5 10zM27 16q0-8 5-10 5 2 5 10zM42 16q0-8 5-10 5 2 5 10z" fill="#c9683a" />
    </>
  ),
  curativo: (
    <>
      <path d="M22 14V9q0-3 3-3h14q3 0 3 3v5" fill="none" strokeWidth={5} />
      <path d="M8 14h48q4 0 4 4v34q0 4-4 4H8q-4 0-4-4V18q0-4 4-4z" fill="#f4f4f4" />
      <path d="M4 46h56v6q0 4-4 4H8q-4 0-4-4z" fill="#cfd5de" />
      <path d="M27 22h10v8h8v10h-8v8H27v-8h-8V30h8z" fill="#e23b3b" />
    </>
  ),
  bandagem: (
    <>
      <path d="M30 14h22q8 0 8 18t-8 18H30z" fill="#f3e7cf" />
      <path d="M28 14a11 18 0 1 0 .1 0" fill="#fff8e8" />
      <path d="M28 24a5 8 0 1 0 .1 0" fill="#c9b48c" />
      <path d="M30 50h30v8H24" fill="#e6d5b3" />
      <path d="M42 24v16M34.500 32h15" stroke="#e23b3b" strokeWidth={5} />
    </>
  ),
  colete: (
    <>
      <path d="M14 6h9q1 10 9 10t9-10h9v14q2 8 8 11v21q0 6-6 6H12q-6 0-6-6V31q6-3 8-11z" fill="#3a4352" />
      <path d="M18 24h28v12H18z" fill="#556175" />
      <path d="M12 42h16v11H12zM36 42h16v11H36z" fill="#2a313d" />
      <path d="M23 30h18" stroke="#ffd84a" />
    </>
  ),
  bomba: (
    <>
      <path d="M28 22a19 19 0 1 0 .1 0" fill="#343946" />
      <path d="M22 15h13v9H22z" fill="#59616e" transform="rotate(16 28 20)" />
      <path d="M32 14q4-9 14-6" fill="none" stroke="#c99a5b" strokeWidth="4" />
      <path d="M50 1l2 6 7-2-4 6 5 5-7-1-2 7-3-6-7 1 5-5-3-6 6 2z" fill="#ff9d2e" />
      <path d="M17 38q1-8 8-10" stroke="#aab4c6" fill="none" strokeWidth="4" />
    </>
  ),
  gas: (
    <>
      <path d="M19 20h24v37q0 4-4 4H23q-4 0-4-4z" fill="#5f8a4c" />
      <path d="M19 33h24v11H19z" fill="#f2c230" />
      <path d="M24 11h14v9H24z" fill="#8c96a5" />
      <path d="M38 9h7q5 0 5 6v15" fill="none" stroke="#c9d2dd" strokeWidth="4" />
      <path d="M17 8a5 5 0 1 0 .1 0" fill="none" />
      <path d="M24 24v5" stroke="#b5dba3" />
    </>
  ),
};

/** Desenho do item; sem desenho: inicial do nome. */
export function ItemArt({ id, size = 64 }: { id: string; size?: number }) {
  return (
    <svg className="item-art" width={size} height={size} viewBox="0 0 64 64" stroke="#12141b" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ART[id] ?? <text x="32" y="44" textAnchor="middle" fontSize="34" fill="#fff" stroke="none">{id.slice(0, 1).toUpperCase()}</text>}
    </svg>
  );
}
