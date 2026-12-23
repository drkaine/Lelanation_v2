import { afterEach, describe, expect, test, vi } from 'vitest';
import { RiotGateway } from '../../../src/riot-gateway/gateway/RiotGateway.js';
import { getMatchIdsByPUUID } from '../../../src/riot-gateway/routes/matchV5.js';
import { riotConfig } from '../../../src/riot-gateway/config/riotConfig.js';

const request = vi.fn().mockResolvedValue({ data: ['EUW1_1'] });
vi.spyOn(RiotGateway, 'getInstance').mockReturnValue({ request } as unknown as RiotGateway);

afterEach(() => request.mockClear());

describe('getMatchIdsByPUUID', () => {
  test('interroge l’hôte régional avec les paramètres ranked solo par défaut', async () => {
    const ids = await getMatchIdsByPUUID('puuid-1', { startTime: 1_700_000_000 });

    expect(ids).toEqual(['EUW1_1']);
    expect(request).toHaveBeenCalledExactlyOnceWith(
      riotConfig.regionalUrl,
      '/lol/match/v5/matches/by-puuid/{puuid}/ids',
      { puuid: 'puuid-1' },
      { queue: 420, type: 'ranked', start: 0, count: 20, startTime: 1_700_000_000 },
    );
  });
});
