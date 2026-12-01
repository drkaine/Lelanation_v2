import { describe, expect, it, vi } from 'vitest';
vi.mock('../../../../src/db/client.js', () => ({ sql: {} }));
vi.mock('../../../../src/utils/cronLogger.js', () => ({ createCronLogger: vi.fn() }));
vi.mock('../../../../src/services/OtpFlagService.js', () => ({ recomputeOtpFlags: vi.fn() }));
import { runOtpRecomputeOnce, type OtpRecomputeDeps } from '../../../../src/cron/otpRecompute.js';

const deps = (over: Partial<OtpRecomputeDeps> = {}): OtpRecomputeDeps => ({
  loadSettings: () => ({ thresholdPct: 70, minGames: 10, patchWindow: 3 }),
  recompute: vi.fn(async () => 3),
  log: { info: vi.fn(async () => undefined), error: vi.fn(async () => undefined) },
  ...over,
});

describe('runOtpRecomputeOnce (cron nocturne)', () => {
  it('recalcule les flags avec les réglages, sans réagrégation (flag figé à l’ingestion)', async () => {
    const d = deps();
    expect(await runOtpRecomputeOnce(d)).toEqual({ otpPlayers: 3 });
    expect(d.recompute).toHaveBeenCalledWith({ thresholdPct: 70, minGames: 10, patchWindow: 3 });
    expect(Object.keys(d)).not.toContain('reaggregate');
  });
  it('erreur : loggée, pas levée', async () => {
    const d = deps({ recompute: vi.fn(async () => Promise.reject(new Error('boom'))) });
    expect(await runOtpRecomputeOnce(d)).toBeNull();
    expect(d.log.error).toHaveBeenCalled();
  });
});
