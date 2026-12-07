import { describe, expect, test, vi } from 'vitest';
import { RateLimitTracker } from '../../../src/riot-gateway/gateway/RateLimitTracker.js';
import { gatewayLogger } from '../../../src/riot-gateway/logger.js';

describe('RateLimitTracker : warn « near limit » limité', () => {
  test('même bucket près de la limite à chaque réponse : un seul warn par minute', () => {
    const tracker = new RateLimitTracker(0);
    const warn = vi.spyOn(gatewayLogger, 'warn');
    for (let i = 0; i < 50; i += 1) {
      tracker.updateFromHeaders('GET /lol/match/v5/matches/{matchId}', {
        'x-app-rate-limit': '100:120',
        'x-app-rate-limit-count': `${95 + (i % 3)}:120`,
      });
    }
    const near = warn.mock.calls.filter((c) => c[1] === 'Rate limit bucket near limit');
    expect(near).toHaveLength(1);
    warn.mockRestore();
  });
});
