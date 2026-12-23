import { CAR } from './cars';
import { estadioAberto } from './city';
import type { TeamSide, Vec2 } from './combat/types';
import { type Box, CAR_COLORS, type Circle, type ControlPointDef, type GameMap, type SedeDef } from './map';

// Mapa do Rei do Morro: um quadrado de 210 × 210 m, só estacionamento, com o Castelão no centro.
// Cada torcida tem uma base no meio de uma lateral: o corredor e as vagas vazias em volta, sem muro nem grade.
// O mapa é igual girado meia volta (x, z → -x, -z): as duas torcidas correm a mesma distância até cada dominação.
//
//   ┌──────────────────────────┐   norte = +z, oeste = +x
//   │ vagas   [NORTE]   vagas  │
//   │ vagas    ▒▒▒▒▒    vagas  │
//   │ [base 2] ▒[G]▒  [base 1] │   [G] gramado, por quatro túneis
//   │ vagas    ▒▒▒▒▒    vagas  │
//   │ vagas    [SUL]    vagas  │
//   └──────────────────────────┘

export const DOMINACOES_MORRO: ControlPointDef[] = [
  { id: 'est-sul', nome: 'Estacionamento Sul', curto: 'Est. Sul', area: [{ x: 0, z: -80, hw: 12, hd: 14 }], label: { x: 0, z: -80 } },
  { id: 'gramado', nome: 'Gramado do Castelão', curto: 'Gramado', area: [{ x: 0, z: 0, hw: 14, hd: 9 }], label: { x: 0, z: 0 } },
  { id: 'est-norte', nome: 'Estacionamento Norte', curto: 'Est. Norte', area: [{ x: 0, z: 80, hw: 12, hd: 14 }], label: { x: 0, z: 80 } },
];

/** Onde as armas melhores aparecem: na boca dos túneis dos lados, um par igual para as duas sedes. */
export const ARMAS_MORRO = { lugares: [{ x: 0, z: 50 }, { x: 0, z: -50 }], ids: ['taco', 'barra', 'punhal'] } as const;

/** Bancos de reservas na beira do gramado, um para cada torcida. */
export const BANCOS_MORRO = [{ x: 12, z: -23.4 }, { x: -12, z: 23.4 }] as const;

/** Largura da vaga (m), a mesma da cidade. */
const VAGA = 3.2;
const MODELOS = ['gol', 'fiesta', 'tiggo', 'gol', 'civic', 'picape', 'kombi'] as const;
/**
 * Quadras de cada lado: duas fileiras de costas uma para a outra, a cada 20 m, com um corredor entre elas. Ao norte e
 * ao sul correm em x (`v` é o |z| do meio); nas laterais (`lado`) acompanham a grade, em z (`v` é o |x|), e os carros
 * ficam deitados. Inteiras, sem rua cortando: atravessa-se pela avenida do meio, pela ponta ou por uma vaga vazia.
 */
const QUADRAS = [
  { v: 87, ini: 9.4, vagas: 15, lado: true },
  { v: 70, ini: 4.5, vagas: 28, lado: false },
  { v: 90, ini: 4.5, vagas: 28, lado: false },
] as const;
/** Faixa sem carro parado em volta da parede do estádio (m): calçada e a via de contorno. */
export const LIVRE_ESTADIO = 25;
/** Canteiro em cada ponta da quadra: fica no lugar de meia vaga. */
export const CANTEIRO = VAGA / 2;
/** Do meio da quadra ao centro de cada fileira: sobra a calçada entre as duas (meia-largura `CALCADA_MORRO`). */
const FILEIRA = 4;
export const CALCADA_MORRO = 0.9;
/** Corredores e ruas por onde os bots andam. */
const NOS_Z = [0, 20, 40, 60, 80, 99];
const NOS_X = [0, 17, 33.6, 50, 66.2, 76, 98.5];

export interface Quadra {
  /** Começo e fim das vagas no comprimento (os canteiros ficam por fora), e a linha do meio, entre as duas fileiras. */
  u0: number;
  u1: number;
  v: number;
  vagas: number;
  /** Quadra das laterais: o comprimento corre em z, não em x. */
  lado: boolean;
}

/** Ponto do mapa a `u` no comprimento e `v` na largura de uma quadra. */
export const naQuadra = (lado: boolean, u: number, v: number): Vec2 => (lado ? { x: v, z: u } : { x: u, z: v });

/**
 * Quadras do estacionamento: duas fileiras de costas uma para a outra. Entram inteiras ou não entram, então toda
 * fileira começa e termina na mesma linha; onde não cabem (perto do estádio) fica pátio livre.
 */
export function quadrasMorro(S: GameMap['stadium']): Quadra[] {
  // Distância até a parede oval, por amostras de 2°: sobra no máximo uns centímetros de erro.
  const longe = ({ x, z }: Vec2) => {
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 90) if (Math.hypot(x - S.x - Math.cos(a) * S.rx, z - S.z - Math.sin(a) * S.rz) < LIVRE_ESTADIO) return false;
    return true;
  };
  const out: Quadra[] = [];
  for (const { v, ini, vagas, lado } of QUADRAS)
    for (const s of [-1, 1]) {
      const fim = ini + vagas * VAGA;
      const [u0, u1] = s > 0 ? [ini + CANTEIRO, fim - CANTEIRO] : [CANTEIRO - fim, -ini - CANTEIRO];
      // Basta olhar os cantos e o meio da ponta: o estádio é convexo. O canteiro pode entrar na faixa livre, carro não.
      if (![u0, u1].every((u) => [-7, 0, 7].every((dv) => longe(naQuadra(lado, u, v + dv))))) continue;
      const q = { vagas: vagas - 1, lado };
      out.push({ ...q, u0, u1, v }, { ...q, u0: -u1, u1: -u0, v: -v });
    }
  return out;
}

/**
 * Base da torcida: a rua do meio da lateral, entre as quadras. Rival ali perde vida, até a invasão abrir.
 * Fica
 * na frente da entrada por onde a torcida chegou; o carro e a moto param no fundo, de frente para o estádio.
 */
export function baseMorro(team: TeamSide, out: { carSpawns: NonNullable<GameMap['carSpawns']> }, side: -1 | 1): SedeDef {
  const area = { x: side * 92, z: 0, hw: 12, hd: 9 };
  const p = { x: side * 100, yaw: -side * (Math.PI / 2), team };
  out.carSpawns.push({ ...p, z: -side * 6, kind: 'carro' }, { ...p, z: side * 6, kind: 'moto' });
  return { team, side, spawn: { x: side * 98, z: 0 }, flag: { x: side * 102, z: 0 }, area, doors: [{ outside: { x: side * 76, z: 0 }, inside: { x: side * 84, z: 0 } }], patio: true };
}

/** Preenche o estacionamento e o estádio; devolve os pontos por onde os bots andam. */
export function morroLayout(out: { boxes: Box[]; circles: Circle[] }, S: GameMap['stadium'], sedes: readonly SedeDef[]): Vec2[] {
  estadioAberto(S, (b) => out.boxes.push(b));
  for (const b of BANCOS_MORRO) out.boxes.push({ ...b, hw: 3.7, hd: 1, h: 2.2, kind: 'marco', hidden: true, color: '#c9d2dc' });
  // Fixo, sem sorteio: o mapa é o mesmo em toda partida. As quadras vêm aos pares, cada uma com a sua do outro lado.
  let n = 0;
  const quadras = quadrasMorro(S);
  for (let q = 0; q < quadras.length; q += 2) {
    const { u0, v, vagas, lado } = quadras[q]!;
    const [hw, hd] = lado ? [CAR.hd, CAR.hw] : [CAR.hw, CAR.hd];
    for (const dv of [-FILEIRA, FILEIRA])
      for (let i = 0; i < vagas; i++) {
        const { x, z } = naQuadra(lado, u0 + (i + 0.5) * VAGA, v + dv);
        const k = (++n * 7919) % 101;
        const modelo = MODELOS[k % MODELOS.length]!;
        // Dentro de uma dominação a vaga é pintada, mas fica sem carro.
        const vazia = DOMINACOES_MORRO.some((d) => Math.abs(x - d.label.x) < 9 && Math.abs(z - d.label.z) < 9);
        if (k < 64 && !vazia) for (const s of [1, -1]) out.boxes.push({ x: s * x, z: s * z, hw, hd, h: modelo === 'kombi' ? 2.7 : CAR.h, kind: 'carro', modelo, color: CAR_COLORS[k % CAR_COLORS.length]! });
      }
    // Postes na calçada do meio: nas pontas e a cada 9 vagas.
    for (let i = 0; i <= vagas + 1; i += 9) {
      const { x, z } = naQuadra(lado, u0 + (Math.min(i, vagas + 0.5) - (i ? 0 : 0.5)) * VAGA, v);
      for (const s of [1, -1]) out.circles.push({ x: s * x, z: s * z, r: 0.25, kind: 'poste' });
    }
  }

  const nos: Vec2[] = [];
  // Nenhum dentro das bases: na porta, o bot voltava para o nó de dentro em vez de sair.
  for (const z of NOS_Z) for (const x of NOS_X) for (const a of [-1, 1]) for (const b of [-1, 1]) if (!sedes.some((sd) => Math.abs(a * x - sd.area.x) < sd.area.hw + 3 && Math.abs(b * z - sd.area.z) < sd.area.hd + 1)) nos.push({ x: a * x, z: b * z });
  // Volta do estádio e os túneis (boca de fora e de dentro).
  for (let i = 0; i < 16; i++) nos.push({ x: Math.cos((i * Math.PI) / 8) * (S.rx + 9), z: Math.sin((i * Math.PI) / 8) * (S.rz + 9) });
  for (const s of [-1, 1]) nos.push({ x: s * 32, z: 0 }, { x: 0, z: s * 22 });
  return nos;
}
