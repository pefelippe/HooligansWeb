import { NICK_MAX } from '@torcidas/shared';

/** Nicks dos bots: jeito de nick brasileiro de jogo online. No máximo NICK_MAX caracteres, sem repetir. */
export const BOT_NAMES = [
  'pedrinho123', 'joaoxxx', 'matheusmakonha', 'luquinhas_fc', 'gabrielzinho7', 'kauanzin', 'thiaguinho99', 'rafinhabala',
  'felipe_doido', 'brunao_bk', 'vitinho2009', 'carlinhos_ce', 'zezinhoxd', 'davizao', 'enzo_brabo', 'arthurzin',
  'guilherme_tk', 'leozinho_fx', 'caiozinho', 'igorzao', 'samuca_br', 'netinho_ofc', 'juninho_rj', 'tiaguinho_m',
  'marquinhos021', 'renanzinho', 'wesley_mito', 'wellington_xd', 'jeffinho', 'diguinho', 'paulinho_sp', 'fabinho_k',
  'ronaldinhoBH', 'robertinho', 'lucas_pikachu', 'erick_sniper', 'nicolasxx', 'yuri_braboo', 'murilo_ff', 'heitorzin',
  'miguelito', 'bernardo_rx', 'lorenzo_br', 'otaviozin', 'emanuel_ce', 'josue_rei', 'joaozin_vg', 'pedrao_boladao',
  'kaiquezin', 'ryan_trem', 'cauazin', 'vinicin', 'danielzinho', 'rodrigo_bomba', 'andrezinho', 'marcelo_tnt',
  'diegao_br', 'edu_pancada', 'tavinho', 'chicozin', 'toninho_raiz', 'manezinho', 'severino_pc', 'raimundo_ce',
  'francisco_bom', 'cicero_br', 'jurandir', 'gilmarzin', 'valdirzao', 'josivaldo', 'creitinho', 'deivid_ofc',
  'maicon_fx', 'uelinton', 'jhonatan77', 'kelvin_brabo', 'raylan', 'rayan_cria', 'pietro_ff', 'davi_lucca',
  'joaoguilherme', 'bielzinho', 'binho_bala', 'dudu_mil', 'fefe_ce', 'gui_tora', 'lulu_maromba', 'teteu_ff',
  'cadu_rocha', 'nando_bolado', 'tonhao', 'zeca_pagode', 'bebeto_ce', 'kiko_fura', 'lipe_tk', 'zinho_sp',
  'bolinha_ce', 'xandao', 'japa_do_pici', 'alemao_br', 'magrao', 'baixinho_mau', 'gordinho_lol', 'neguinho_fx',
  'branquelo', 'careca_br', 'cabeludo_xd', 'pelado_ce', 'grandao_tk', 'moleque_doido', 'cria_da_barra', 'menor_do_morro',
  'zebrinha', 'pitbull_ce', 'tubarao_br', 'urubu_rei', 'jacare_xd', 'gaviao_mau', 'tigrao_ce', 'leao_do_pici',
  'vozao_oficial', 'leao_azul', 'galo_doido', 'porco_bravo', 'peixe_frito', 'cachorrao', 'marreco_br', 'capivara_ce',
  'pedrinho_kk', 'joaomakonha', 'lucaszinhoxd', 'matheus_trem', 'gabriel_cria', 'rafael_ofc', 'vitor_balaaa', 'kaua_pdpd',
  'carlao_raiz', 'brunin_br', 'arthur_rj', 'julinho_cpx', 'zeca_xxx', 'tiago_mito', 'luan_santana', 'wesley_safado',
  'dinho_pancada', 'feijao_ce', 'farofa_br', 'paçoca_xd', 'coxinha_ce', 'pastel_doido', 'tapioca_mau', 'baiao_rei',
  'cuscuz_ofc', 'rapadura_ce', 'caju_brabo', 'chiclete_xd', 'biscoito_sp', 'pipoca_br', 'pamonha_ce', 'quentao_rj',
].filter((n) => [...n].length <= NICK_MAX);

/** Um nick que ninguém da partida está usando; acabou a lista, um da lista com número no fim. */
export function pickBotName(taken: ReadonlySet<string>, rand: () => number = Math.random): string {
  const free = BOT_NAMES.filter((n) => !taken.has(n));
  if (free.length) return free[Math.floor(rand() * free.length)]!;
  for (;;) {
    const base = BOT_NAMES[Math.floor(rand() * BOT_NAMES.length)]!.slice(0, NICK_MAX - 3);
    const n = `${base}${Math.floor(rand() * 900 + 100)}`;
    if (!taken.has(n)) return n;
  }
}
