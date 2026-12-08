import type { TeamSide } from './combat/types';
// Torcidas do jogo. O engine trata cada torcida como dado: nome, cidade, cores, sede e rivais.

export interface Torcida {
  id: string;
  nome: string;
  cidade: string;
  uf: string;
  /** Cores em hex: [camisa, calção/detalhe] */
  cores: readonly [string, string];
  /** Nome da sede (cada time nasce na sua, em lados opostos do estacionamento). */
  sede: string;
  rivais: readonly string[];
  /** Time (e sede) fixo: 0 e 1 jogam todos os mapas; 2 e 3 só a cidade, com as 4.  */
  team: TeamSide;
}

export const TORCIDAS = [
  { id: 'cearalove', nome: 'Cearalove', cidade: 'Fortaleza', uf: 'CE', cores: ['#111111', '#f5f5f5'], sede: 'Barraca da Cearalove', rivais: ['lions-do-pici'], team: 0 },
  { id: 'lions-do-pici', nome: 'Lions do Pici', cidade: 'Fortaleza', uf: 'CE', cores: ['#0033a0', '#e30613'], sede: 'Ônibus dos Lions', rivais: ['cearalove'], team: 1 },
  // Fictícias, uma por bairro da cidade (sedes nos outros dois cantos).
  { id: 'bonde-da-jacarecanga', nome: 'Bonde da Jacarecanga', cidade: 'Fortaleza', uf: 'CE', cores: ['#1b7f3b', '#ffd60a'], sede: 'Galpão do Bonde', rivais: ['galera-de-messejana'], team: 2 },
  { id: 'galera-de-messejana', nome: 'Galera de Messejana', cidade: 'Fortaleza', uf: 'CE', cores: ['#f77f00', '#5a189a'], sede: 'Galpão da Galera', rivais: ['bonde-da-jacarecanga'], team: 3 },
] as const satisfies readonly Torcida[];

export type TorcidaId = (typeof TORCIDAS)[number]['id'];

const BY_ID = new Map<string, Torcida>(TORCIDAS.map((t) => [t.id, t]));

export function getTorcida(id: string): Torcida | undefined {
  return BY_ID.get(id);
}

export function torcidaOfTeam(team: TeamSide): Torcida {
  return TORCIDAS[team];
}

export function isClassico(a: string, b: string): boolean {
  return BY_ID.get(a)?.rivais.includes(b) ?? false;
}
