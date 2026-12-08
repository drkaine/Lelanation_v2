import { beforeEach, describe, expect, it, vi } from 'vitest';

const queries: string[] = [];
const sqlMock = vi.fn((strings: TemplateStringsArray) => {
  queries.push(strings.join('?'));
  return Promise.resolve([]);
});
vi.mock('../../../../src/db/client.js', () => ({ sql: sqlMock }));
vi.mock('../../../../src/logging/unifiedAppLog.js', () => ({ appendUnifiedLog: vi.fn() }));
vi.mock('../../../../src/services/RiotGateway.js', () => ({ riotGateway: { getAccountByRiotId: vi.fn() } }));
vi.mock('../../../../src/services/RiotConfigService.js', () => ({
  loadMatchFilters: vi.fn(),
  loadCurrentGameVersion: vi.fn(),
}));

vi.mock('../../../../src/utils/riotPollerLogger.js', () => ({
  createRiotPollerLogger: () => ({ step: vi.fn(), error: vi.fn() }),
}));

const { createRiotPollerLogger } = await import('../../../../src/utils/riotPollerLogger.js');
const { runPuuidKeySyncPhase2 } = await import('../../../../src/worker/puuidKeySyncPhase2.js');

describe('runPuuidKeySyncPhase2', () => {
  beforeEach(() => {
    queries.length = 0;
  });

  it('Riot ID pris du dernier match du joueur (players n’a pas de nom)', async () => {
    await runPuuidKeySyncPhase2(createRiotPollerLogger('test'), 'prod', () => false, { n: 0 });
    const select = queries[0] ?? '';
    expect(select).toContain('FROM participants');
    expect(select).toContain('riot_id_game_name');
    expect(select).toContain('riot_id_tagline');
    expect(select).toContain('ORDER BY m.game_date DESC');
    expect(select).not.toMatch(/players[^;]*\bgame_name IS NOT NULL/);
  });
});
