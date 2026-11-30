import { beforeEach, describe, expect, it, vi } from 'vitest';

const queryMock = vi.fn(async (_text: string): Promise<unknown[]> => []);
vi.mock('../../../../src/db/query.js', () => ({
  queryRawUnsafe: (text: string) => queryMock(text),
  isDatabaseConfigured: () => true,
}));
vi.mock('../../../../src/config/index.js', () => ({ config: {} }));

const { getInfosMetaCounts, getMatchesByVersionStats } = await import(
  '../../../../src/services/StatsOverviewService.js'
);
const { runWithStatsRegion } = await import('../../../../src/stats/statsRegion.js');

const sqlSent = () => queryMock.mock.calls.map((c) => String(c[0]));

describe('onglet infos : comptages filtrés par région', () => {
  beforeEach(() => queryMock.mockClear());

  it('getMatchesByVersionStats applique la région du contexte', async () => {
    await runWithStatsRegion(['KR'], () => getMatchesByVersionStats(null));
    const q = sqlSent().find((s) => s.includes('GROUP BY mo.game_version'));
    expect(q).toMatch(/mo\.region\s+IN\s*\('KR'\)|mo\.region\s*=\s*'KR'/);
  });

  it('getInfosMetaCounts : matchs et joueurs filtrés par région', async () => {
    await runWithStatsRegion(['KR'], () => getInfosMetaCounts(null, null, null));
    const matches = sqlSent().find((s) => s.includes('SUM(mo.count_match)'));
    expect(matches).toMatch(/mo\.region\s+IN\s*\('KR'\)|mo\.region\s*=\s*'KR'/);
    const players = sqlSent().find((s) => /FROM players/.test(s));
    expect(players).toMatch(/region\s+IN\s*\('KR'\)|region\s*=\s*'KR'/);
  });

  it('sans région : pas de condition région', async () => {
    await getMatchesByVersionStats(null);
    const q = sqlSent().find((s) => s.includes('GROUP BY mo.game_version'));
    expect(q).not.toMatch(/region\s+IN|region\s*=\s*'/);
  });
});
