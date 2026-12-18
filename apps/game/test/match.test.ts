import { Buttons, DEFAULT_VISUAL, MATCH, scoreToWinFor, type ServerMessage } from '@torcidas/shared';
import { describe, expect, it } from 'vitest';
import { GameMatch, RECONNECT_TICKS, SESSION_MIN_TICKS, SESSION_WIN_TICKS, type SessionReport } from '../src/match';

const client = (userId: string, inbox: ServerMessage[] = [], closed: number[] = []) => ({
  userId,
  nick: userId,
  team: 0 as const,
  send: (m: ServerMessage) => void inbox.push(m),
  close: (code: number) => void closed.push(code),
});

describe('reconexão', () => {
  it('voltando com visual novo (salvou o personagem fora), o roster usa o novo', () => {
    const m = new GameMatch('m', 1, () => {});
    m.join({ ...client('ana'), visual: { ...DEFAULT_VISUAL, peso: 10 } });
    m.leave('ana');
    m.join({ ...client('ana'), visual: { ...DEFAULT_VISUAL, peso: 100 } });
    expect(m.state.roster.ana?.visual?.peso).toBe(100);
  });

  it('quem cai fica com o lutador por um tempo e volta para ele; depois a vaga vai para um bot', () => {
    const m = new GameMatch('m', 1, () => {});
    expect(m.join(client('ana'))).toBe(true);
    const fighter = () => m.state.sim.fighters.find((f) => f.id === 'ana');
    fighter()!.kos = 3;
    m.leave('ana');
    expect(m.isAway('ana')).toBe(true);
    for (let i = 0; i < 10; i++) m.tick();
    expect(fighter()?.kos).toBe(3);
    // Volta dentro do prazo: mesmo lutador, sem duplicar.
    expect(m.join(client('ana'))).toBe(true);
    expect(m.isAway('ana')).toBe(false);
    expect(m.state.sim.fighters.filter((f) => f.id === 'ana')).toHaveLength(1);
    expect(fighter()?.kos).toBe(3);
    // Cai de novo e não volta: sai e o time fica completo com bot.
    m.leave('ana');
    const before = m.state.sim.fighters.length;
    m.state.sim.tick += RECONNECT_TICKS; // pula o prazo (simular 60 s da cidade é lento)
    m.tick();
    expect(fighter()).toBeUndefined();
    expect(m.isAway('ana')).toBe(false);
    expect(m.state.sim.fighters.length).toBe(before);
  });
});

describe('sair de propósito', () => {
  it('no morro a vaga vira bot na hora e a conexão fechando depois não reserva nada', () => {
    const m = new GameMatch('m', 1, () => {}, { morro: [0, 1] });
    const c = client('ana');
    const bots = m.bots(0);
    m.join(c);
    m.quit('ana');
    m.leave('ana', c);
    expect(m.state.roster.ana).toBeUndefined();
    expect(m.isAway('ana')).toBe(false);
    expect(m.bots(0)).toBe(bots);
  });

  it('na sala a vaga continua reservada para voltar do lobby', () => {
    const m = new GameMatch('m', 1, () => {}, { roomId: 's', autoBots: false, maxPerTeam: 5 });
    const c = client('ana');
    m.join(c);
    m.quit('ana');
    m.leave('ana', c);
    expect(m.isAway('ana')).toBe(true);
  });
});

describe('conexão nova antes de o servidor notar a queda', () => {
  it('o fechamento atrasado da conexão velha não derruba a nova', () => {
    const m = new GameMatch('m', 2, () => {});
    const oldClosed: number[] = [];
    const c1 = client('ana', [], oldClosed);
    const inbox: ServerMessage[] = [];
    const c2 = client('ana', inbox);
    m.join(c1);
    m.join(c2);
    expect(oldClosed).toEqual([4010]);
    m.leave('ana', c1); // chega depois
    expect(m.isAway('ana')).toBe(false);
    for (let i = 0; i < 4; i++) m.tick();
    expect(inbox.some((x) => x.t === 'snapshot')).toBe(true);
  });
});

describe('compensação de lag no servidor', () => {
  it.each([
    ['com', 10, true],
    ['sem', undefined, false],
  ] as const)('o tiro usa as posições do tick que o cliente via (%s view)', (_label, behind, hits) => {
    const m = new GameMatch('m', 3, () => {}, { bots: [0, 0] });
    m.join(client('atirador'));
    m.join({ ...client('alvo'), team: 1 as const });
    const [a, b] = ['atirador', 'alvo'].map((id) => m.state.sim.fighters.find((f) => f.id === id)!);
    a!.pos = { x: 0, z: 0 };
    a!.facing = 0;
    a!.weapon = 'pistola';
    a!.durability = 8;
    a!.protectedUntil = 0;
    b!.protectedUntil = 0;
    // Alvo na frente por alguns ticks (vira histórico), depois sai da linha.
    b!.pos = { x: 0, z: 10 };
    for (let i = 0; i < 20; i++) m.tick();
    // Agora o alvo sai da linha; o atirador está 10 ticks atrás e ainda o vê na frente.
    b!.pos = { x: 4, z: 10 };
    const hp = b!.hp;
    m.setInput('atirador', 1, { moveX: 0, moveZ: 0, aim: 0, buttons: Buttons.LIGHT }, behind === undefined ? undefined : m.state.sim.tick - behind);
    for (let i = 0; i < 12; i++) m.tick();
    if (hits) expect(b!.hp).toBeLessThan(hp);
    else expect(b!.hp).toBe(hp);
  });
});

describe('cidade sem fim: sessões', () => {
  it('sair manda o resultado da sessão (só a diferença) e relata uma vez; a vaga vira bot', () => {
    const reports: SessionReport[] = [];
    const m = new GameMatch('c', 1, () => {}, { onSession: (_m, r) => void reports.push(r) });
    expect(m.endless).toBe(true);
    const fighter = () => m.state.sim.fighters.find((f) => f.id === 'ana')!;
    const inbox: ServerMessage[] = [];
    m.join(client('ana', inbox));
    fighter().kos = 0;
    m.state.sim.tick += SESSION_WIN_TICKS; // pular o tempo (simular 3 min de cidade é lento)
    fighter().kos += 3;
    m.state.score[0] = 50;
    m.state.score[1] = 10;
    m.quit('ana');
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({ userId: 'ana', won: true, sessionId: expect.stringMatching(/^c:ana:\d+$/) });
    expect(reports[0]!.kos).toBeGreaterThanOrEqual(3);
    const end = inbox.find((x) => x.t === 'matchEnd');
    expect(end && end.t === 'matchEnd' && end.result.session).toBe(true);
    expect(m.state.roster.ana).toBeUndefined();
    expect(m.bots(0)).toBe(MATCH.teamSize);
    m.quit('ana');
    expect(reports).toHaveLength(1);
  });

  it('sessão curta não conta partida; cair e não voltar fecha a sessão no fim do prazo', () => {
    const reports: SessionReport[] = [];
    const m = new GameMatch('c', 1, () => {}, { onSession: (_m, r) => void reports.push(r) });
    m.join(client('bia'));
    m.quit('bia');
    expect(reports).toHaveLength(0);
    m.join(client('caio'));
    m.state.sim.tick += SESSION_MIN_TICKS;
    m.leave('caio');
    m.state.sim.tick += RECONNECT_TICKS;
    m.tick();
    expect(reports.map((r) => r.userId)).toEqual(['caio']);
    expect(reports[0]!.won).toBe(false); // menos de 3 min
  });

  it('sala continua com tempo', () => {
    const m = new GameMatch('s', 1, () => {}, { roomId: 'r' });
    expect(m.endless).toBe(false);
    expect(m.ticksLeft()).toBeGreaterThan(0);
  });

  it('sala tem meta de placar e acaba quando um time chega nela', () => {
    let ended: unknown = null;
    const m = new GameMatch('s', 1, (_m, r) => (ended = r), { roomId: 'r', maxPerTeam: 1, bots: [0, 0] });
    expect(m.state.scoreToWin).toBe(scoreToWinFor(1));
    m.state.score[1] = scoreToWinFor(1);
    m.tick();
    expect(m.state.phase).toBe('ended');
    expect(ended).toMatchObject({ winner: 1 });
  });

  it('cidade sem fim não tem meta', () => {
    const m = new GameMatch('c', 1, () => {});
    expect(m.state.scoreToWin).toBeNull();
    m.state.score[0] = 10_000;
    m.tick();
    expect(m.state.phase).toBe('playing');
  });
});
