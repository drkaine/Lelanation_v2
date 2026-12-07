import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { riotConfig } from '../../../src/riot-gateway/config/riotConfig.js';
import { PollerTuner } from '../../../src/tuner/PollerTuner.js';
import type { SessionFeedback } from '../../../src/tuner/types.js';
import { withApiKeyType } from '../helpers/apiKeyType.js';
import { buildGatewayStatus, expectedTargetRps } from '../helpers/gatewayFixtures.js';

const ctx = (status: ReturnType<typeof buildGatewayStatus>, availablePlayers: number, queueDepth = 0) => ({
  gatewayStatus: status,
  queueDepth,
  availablePlayers,
});

function feedback(overrides: Partial<SessionFeedback> = {}): SessionFeedback {
  return {
    playersCompleted: 1,
    totalGatewayRequests: 20,
    sessionDurationMs: 30_000,
    matchesFetched: 2,
    matchesSkipped: 0,
    participantRanksFetched: 5,
    participantRanksFromCache: 5,
    avgMatchLatencyMs: 2600,
    wasGatewayQueueCongested: false,
    ...overrides,
  };
}

describe('PollerTuner', () => {
  beforeEach(() => {
    PollerTuner.resetInstance();
  });

  afterEach(() => {
    PollerTuner.resetInstance();
  });

  test('T1 no buckets uses fallback limits', () => {
    const tuner = PollerTuner.getInstance();
    const params = tuner.compute({
      gatewayStatus: buildGatewayStatus(99, 19, 0, []),
      queueDepth: 0,
      availablePlayers: 20,
    });
    expect(params.detectedLimit120s).toBe(99);
    expect(params.detectedLimit1s).toBe(19);
  });

  test('T2 buckets present uses bucket limits', () => {
    const tuner = PollerTuner.getInstance();
    const params = tuner.compute(ctx(buildGatewayStatus(500, 50), 20));
    expect(params.detectedLimit120s).toBe(500);
    expect(params.detectedLimit1s).toBe(50);
  });

  test('T3 targetRps follows 120s window when it is the bottleneck', () => {
    withApiKeyType('production', () => {
      const tuner = PollerTuner.getInstance();
      const tight = tuner.compute(ctx(buildGatewayStatus(12, 500), 20));
      const loose = tuner.compute(ctx(buildGatewayStatus(120, 500), 20));
      expect(tight.targetRps).toBeCloseTo(expectedTargetRps(12, 500), 5);
      expect(loose.targetRps).toBeGreaterThan(tight.targetRps);
      expect(loose.targetRps).toBeCloseTo(expectedTargetRps(120, 500), 5);
    });
  });

  test('T4 targetRps follows 1s window when it is the bottleneck', () => {
    withApiKeyType('production', () => {
      const tuner = PollerTuner.getInstance();
      const tight = tuner.compute(ctx(buildGatewayStatus(30_000, 2), 20));
      const loose = tuner.compute(ctx(buildGatewayStatus(30_000, 20), 20));
      expect(tight.targetRps).toBeCloseTo(expectedTargetRps(30_000, 2), 5);
      expect(loose.targetRps).toBeGreaterThan(tight.targetRps);
      expect(loose.targetRps).toBeLessThanOrEqual(expectedTargetRps(30_000, 20));
    });
  });

  test('T5 batchSize capped to availablePlayers', () => {
    const tuner = PollerTuner.getInstance();
    const params = tuner.compute({
      gatewayStatus: buildGatewayStatus(29_999, 499),
      queueDepth: 0,
      availablePlayers: 3,
    });
    expect(params.batchSize).toBeLessThanOrEqual(3);
  });

  test('T6 batchSize never below 1', () => {
    const tuner = PollerTuner.getInstance();
    const params = tuner.compute({
      gatewayStatus: buildGatewayStatus(1, 1, 99),
      queueDepth: 0,
      availablePlayers: 0,
    });
    expect(params.batchSize).toBeGreaterThanOrEqual(1);
  });

  test('T7 batchSize never exceeds MAX_BATCH_SIZE (200)', () => {
    withApiKeyType('production', () => {
      const tuner = PollerTuner.getInstance();
      for (let i = 0; i < 5; i += 1) {
        tuner.recordSession(feedback({ totalGatewayRequests: 1, playersCompleted: 1 }));
      }
      const params = tuner.compute(ctx(buildGatewayStatus(29_999, 499), 500));
      expect(params.batchSize).toBeLessThanOrEqual(200);
    });
  });

  test('T8 warmup reduces batchSize vs post-warmup', () => {
    withApiKeyType('production', () => {
      PollerTuner.resetInstance();
      const tuner = PollerTuner.getInstance();
      const warmed = tuner.compute(ctx(buildGatewayStatus(100, 20), 200));
      expect(warmed.warmupActive).toBe(true);

      seedEmaReqPerPlayer(tuner, 2.55);
      const afterWarmup = tuner.compute(ctx(buildGatewayStatus(100, 20), 200));
      expect(afterWarmup.warmupActive).toBe(false);
      expect(afterWarmup.batchSize).toBeGreaterThan(warmed.batchSize);
    });
  });

  test('T10 maxConcurrentPlayers never exceeds MAX_CONCURRENT_PLAYERS', () => {
    const tuner = PollerTuner.getInstance();
    for (let i = 0; i < 5; i += 1) {
      tuner.recordSession(feedback({ totalGatewayRequests: 1, playersCompleted: 1 }));
    }
    const params = tuner.compute(ctx(buildGatewayStatus(29_999, 499), 200));
    expect(params.maxConcurrentPlayers).toBeLessThanOrEqual(20);
  });

  test('personal key applies pipeline caps (gateway still throttles)', () => {
    const tuner = PollerTuner.getInstance();
    for (let i = 0; i < 5; i += 1) {
      tuner.recordSession(feedback({ totalGatewayRequests: 1, playersCompleted: 1 }));
    }
    const params = tuner.compute(ctx(buildGatewayStatus(99, 19), 200));
    expect(params.targetRps).toBeCloseTo(Math.floor(99 * (riotConfig.personalTargetUtilizationPct)) / 120, 5);
    expect(params.maxConcurrentPlayers).toBeLessThanOrEqual(2);
    expect(params.maxConcurrentMatchFetches).toBeLessThanOrEqual(4);
    expect(params.participantRankConcurrency).toBeLessThanOrEqual(2);
    expect(params.maxConcurrentSessions).toBe(2);
    expect(params.rawMaxConcurrentSessions).toBeGreaterThanOrEqual(2);
  });

  test('personal key caps maxConcurrentMatchFetches via gateway queue budget', () => {
    const tuner = PollerTuner.getInstance();
    for (let i = 0; i < 5; i += 1) {
      tuner.recordSession(feedback({ totalGatewayRequests: 2.55, playersCompleted: 1, matchesFetched: 1 }));
    }
    const params = tuner.compute(ctx(buildGatewayStatus(100, 20), 200));
    // floor(0.79×3)=2 → global floor(2/2)=1 → per-session floor(1/2)=1
    expect(params.maxConcurrentSessions).toBe(2);
    expect(params.maxConcurrentMatchFetches).toBe(1);
  });

  test('T11 maxConcurrentMatchFetches never exceeds MAX_CONCURRENT_MATCHES', () => {
    const tuner = PollerTuner.getInstance();
    for (let i = 0; i < 5; i += 1) {
      tuner.recordSession(feedback({ totalGatewayRequests: 1, playersCompleted: 1 }));
    }
    const params = tuner.compute(ctx(buildGatewayStatus(29_999, 499), 200));
    expect(params.maxConcurrentMatchFetches).toBeLessThanOrEqual(20);
  });

  test('T12 higher cache hit rate lowers participantRankConcurrency', () => {
    const lowHit = PollerTuner.getInstance();
    for (let i = 0; i < 5; i += 1) {
      lowHit.recordSession(feedback({ playersCompleted: 1, totalGatewayRequests: 20 }));
    }
    for (let i = 0; i < 8; i += 1) {
      lowHit.recordSession(
        feedback({ participantRanksFetched: 10, participantRanksFromCache: 0, playersCompleted: 1 }),
      );
    }
    const lowParams = lowHit.compute(ctx(buildGatewayStatus(29_999, 499), 20));

    PollerTuner.resetInstance();
    const highHit = PollerTuner.getInstance();
    for (let i = 0; i < 5; i += 1) {
      highHit.recordSession(feedback({ playersCompleted: 1, totalGatewayRequests: 20 }));
    }
    for (let i = 0; i < 8; i += 1) {
      highHit.recordSession(
        feedback({ participantRanksFetched: 0, participantRanksFromCache: 10, playersCompleted: 1 }),
      );
    }
    const highParams = highHit.compute(ctx(buildGatewayStatus(29_999, 499), 20));

    expect(highHit.getSnapshot().ema.cacheHitRate).toBeGreaterThan(0.8);
    expect(lowHit.getSnapshot().ema.cacheHitRate).toBeLessThan(0.2);
    expect(highParams.participantRankConcurrency).toBeLessThanOrEqual(lowParams.participantRankConcurrency);
  });

  test('T9 maxConcurrentPlayers never exceeds batchSize', () => {
    const tuner = PollerTuner.getInstance();
    const params = tuner.compute({
      gatewayStatus: buildGatewayStatus(99, 19),
      queueDepth: 0,
      availablePlayers: 2,
    });
    expect(params.maxConcurrentPlayers).toBeLessThanOrEqual(params.batchSize);
  });

  test('T14 discovery interval unused with SessionPool', () => {
    withApiKeyType('production', () => {
      const tuner = PollerTuner.getInstance();
      const params = tuner.compute(ctx(buildGatewayStatus(99, 19, 75), 10));
      expect(params.discoveryIntervalMs).toBe(0);
    });
  });

  test('T13 discovery interval unused with SessionPool (high util)', () => {
    withApiKeyType('production', () => {
      const tuner = PollerTuner.getInstance();
      const params = tuner.compute({
        gatewayStatus: buildGatewayStatus(99, 19, 95),
        queueDepth: 0,
        availablePlayers: 10,
      });
      expect(params.discoveryIntervalMs).toBe(0);
    });
  });

  test('T15 low utilization and queue gives 0 interval', () => {
    const tuner = PollerTuner.getInstance();
    const params = tuner.compute({
      gatewayStatus: buildGatewayStatus(99, 19, 50),
      queueDepth: 0,
      availablePlayers: 10,
    });
    expect(params.discoveryIntervalMs).toBe(0);
  });

  test('T16 deep queue does not set discovery interval (SessionPool)', () => {
    const tuner = PollerTuner.getInstance();
    const params = tuner.compute({
      gatewayStatus: buildGatewayStatus(99, 19, 50),
      queueDepth: 450,
      availablePlayers: 10,
    });
    expect(params.discoveryIntervalMs).toBe(0);
  });

  test('T18 queueDepth zero leaves targetRps unchanged', () => {
    const tuner = PollerTuner.getInstance();
    const a = tuner.compute(ctx(buildGatewayStatus(99, 19), 20, 0));
    const b = tuner.compute(ctx(buildGatewayStatus(99, 19), 20, 0));
    expect(b.targetRps).toBeCloseTo(a.targetRps, 10);
  });

  test('T17 queue pressure reduces targetRps', () => {
    const tuner = PollerTuner.getInstance();
    const baseline = tuner.compute({
      gatewayStatus: buildGatewayStatus(99, 19),
      queueDepth: 0,
      availablePlayers: 20,
    });
    PollerTuner.resetInstance();
    const pressured = PollerTuner.getInstance().compute({
      gatewayStatus: buildGatewayStatus(99, 19),
      queueDepth: 300,
      availablePlayers: 20,
    });
    expect(pressured.targetRps).toBeLessThan(baseline.targetRps);
  });

  test('T19 playersCompleted=0 does not update session count', () => {
    const tuner = PollerTuner.getInstance();
    tuner.recordSession(feedback({ playersCompleted: 0 }));
    expect(tuner.getSnapshot().sessionCount).toBe(0);
  });

  test('T20 recordSession updates reqPerPlayer EMA', () => {
    const tuner = PollerTuner.getInstance();
    for (let i = 0; i < 10; i += 1) {
      tuner.recordSession(feedback({ totalGatewayRequests: 20, playersCompleted: 1 }));
    }
    expect(tuner.getSnapshot().ema.reqPerPlayer).toBeGreaterThan(15);
  });

  test('T21 recordSession updates cacheHitRate EMA', () => {
    const tuner = PollerTuner.getInstance();
    for (let i = 0; i < 5; i += 1) {
      tuner.recordSession(
        feedback({ participantRanksFetched: 0, participantRanksFromCache: 10, playersCompleted: 1 }),
      );
    }
    expect(tuner.getSnapshot().ema.cacheHitRate).toBeGreaterThan(0.85);
  });

  test('T22 sessionCount increments after recordSession', () => {
    const tuner = PollerTuner.getInstance();
    tuner.recordSession(feedback());
    tuner.recordSession(feedback());
    expect(tuner.getSnapshot().sessionCount).toBe(2);
  });

  test('T23 warmupActive true when sessionCount below WARMUP_SESSIONS', () => {
    const tuner = PollerTuner.getInstance();
    expect(tuner.compute(ctx(buildGatewayStatus(99, 19), 10)).warmupActive).toBe(true);
  });

  test('T24 warmupActive false after WARMUP_SESSIONS', () => {
    const tuner = PollerTuner.getInstance();
    for (let i = 0; i < 5; i += 1) {
      tuner.recordSession(feedback());
    }
    expect(tuner.compute(ctx(buildGatewayStatus(99, 19), 10)).warmupActive).toBe(false);
  });

  test('T26 moderate limit change does not reset EMA to seed', () => {
    const tuner = PollerTuner.getInstance();
    tuner.compute(ctx(buildGatewayStatus(100, 20), 20));
    for (let i = 0; i < 6; i += 1) {
      tuner.recordSession(feedback({ totalGatewayRequests: 10, playersCompleted: 1 }));
    }
    const emaBefore = tuner.getSnapshot().ema.reqPerPlayer;
    expect(emaBefore).toBeLessThan(20);

    tuner.compute(ctx(buildGatewayStatus(150, 20), 20));
    const emaAfter = tuner.getSnapshot().ema.reqPerPlayer;
    expect(emaAfter).toBeCloseTo(emaBefore, 0);
    expect(emaAfter).not.toBe(25);
  });

  test('T27 warmupActive remains true after dramatic limit change during warmup', () => {
    const tuner = PollerTuner.getInstance();
    tuner.compute(ctx(buildGatewayStatus(99, 19), 50));
    tuner.compute(ctx(buildGatewayStatus(29_999, 499), 50));
    expect(tuner.getSnapshot().sessionCount).toBe(0);
    expect(tuner.compute(ctx(buildGatewayStatus(29_999, 499), 50)).warmupActive).toBe(true);
  });

  test('T28 EMA converges toward observed reqPerPlayer', () => {
    const tuner = PollerTuner.getInstance();
    for (let i = 0; i < 10; i += 1) {
      tuner.recordSession(feedback({ totalGatewayRequests: 20, playersCompleted: 1 }));
    }
    expect(tuner.getSnapshot().ema.reqPerPlayer).toBeCloseTo(20, 0);
  });

  test('T29 tight personal limits then high production limits increases batchSize', () => {
    const personal = withApiKeyType('personal', () => {
      const tuner = PollerTuner.getInstance();
      tuner.compute(ctx(buildGatewayStatus(99, 19), 50));
      for (let i = 0; i < 5; i += 1) {
        tuner.recordSession(feedback({ totalGatewayRequests: 20, playersCompleted: 1 }));
      }
      return tuner.compute(ctx(buildGatewayStatus(99, 19), 50));
    });
    const production = withApiKeyType('production', () => {
      const tuner = PollerTuner.getInstance();
      for (let i = 0; i < 5; i += 1) {
        tuner.recordSession(feedback({ totalGatewayRequests: 20, playersCompleted: 1 }));
      }
      return tuner.compute(ctx(buildGatewayStatus(29_999, 499), 50));
    });
    expect(production.batchSize).toBeGreaterThan(personal.batchSize);
  });

  test('T25 dramatic limit change resets EMA and records history', () => {
    const tuner = PollerTuner.getInstance();
    tuner.compute({
      gatewayStatus: buildGatewayStatus(99, 19),
      queueDepth: 0,
      availablePlayers: 50,
    });
    for (let i = 0; i < 3; i += 1) {
      tuner.recordSession(feedback({ totalGatewayRequests: 5, playersCompleted: 1 }));
    }

    tuner.compute({
      gatewayStatus: buildGatewayStatus(29_999, 499),
      queueDepth: 0,
      availablePlayers: 50,
    });

    const snapshot = tuner.getSnapshot();
    expect(snapshot.limitHistory.length).toBeGreaterThanOrEqual(1);
    expect(snapshot.ema.reqPerPlayer).toBeCloseTo(25, 0);
  });

  test('getSnapshot returns JSON-serializable object', () => {
    const tuner = PollerTuner.getInstance();
    tuner.compute({
      gatewayStatus: buildGatewayStatus(99, 19),
      queueDepth: 0,
      availablePlayers: 5,
    });
    expect(() => JSON.stringify(tuner.getSnapshot())).not.toThrow();
  });

  test('T_warmup_concurrency_1 maxConcurrentMatchFetches is scaled by warmup multiplier', () => {
    withApiKeyType('production', () => {
      PollerTuner.resetInstance();
      const tuner = PollerTuner.getInstance();
      const warmupParams = tuner.compute(ctx(buildGatewayStatus(100, 20), 20));
      expect(warmupParams.warmupActive).toBe(true);

      for (let i = 0; i < 5; i += 1) {
        tuner.recordSession(feedback());
      }
      const fullParams = tuner.compute(ctx(buildGatewayStatus(100, 20), 20));
      expect(warmupParams.maxConcurrentMatchFetches).toBeLessThanOrEqual(
        Math.ceil(fullParams.maxConcurrentMatchFetches * 0.5) + 1,
      );
      expect(warmupParams.maxConcurrentMatchFetches).toBeLessThanOrEqual(fullParams.maxConcurrentMatchFetches);
    });
  });

  test('T_warmup_concurrency_2 participantRankConcurrency is scaled by warmup multiplier', () => {
    const tightCtx = ctx(buildGatewayStatus(12, 2), 1);
    const warmupTuner = PollerTuner.getInstance();
    const warmupParams = warmupTuner.compute(tightCtx);

    PollerTuner.resetInstance();
    const fullTuner = PollerTuner.getInstance();
    for (let i = 0; i < 5; i += 1) {
      fullTuner.recordSession(feedback());
    }
    const fullParams = fullTuner.compute(tightCtx);
    expect(warmupParams.participantRankConcurrency).toBeLessThanOrEqual(
      Math.ceil(fullParams.participantRankConcurrency * 0.5) + 1,
    );
    expect(warmupParams.participantRankConcurrency).toBeLessThanOrEqual(
      fullParams.participantRankConcurrency,
    );
  });

  test('T_warmup_concurrency_3 after warmup concurrencies return to full computed value', () => {
    const tuner = PollerTuner.getInstance();
    const warmupParams = tuner.compute(ctx(buildGatewayStatus(100, 20), 20));

    for (let i = 0; i < 5; i += 1) {
      tuner.recordSession(feedback());
    }
    const fullParams = tuner.compute(ctx(buildGatewayStatus(100, 20), 20));
    expect(fullParams.maxConcurrentMatchFetches).toBeGreaterThanOrEqual(
      warmupParams.maxConcurrentMatchFetches,
    );
  });

  test('T_warmup_concurrency_4 MIN_CONCURRENT respected with warmup multiplier', () => {
    const tuner = PollerTuner.getInstance();
    const params = tuner.compute(ctx(buildGatewayStatus(1, 1, 99), 1));
    expect(params.maxConcurrentMatchFetches).toBeGreaterThanOrEqual(1);
    expect(params.participantRankConcurrency).toBeGreaterThanOrEqual(1);
    expect(params.maxConcurrentPlayers).toBeGreaterThanOrEqual(1);
  });

  test('T_ratchet_1 onRateLimitHit increases effectiveSafetyMargin by RATCHET_STEP', () => {
    withApiKeyType('production', () => {
      const tuner = PollerTuner.getInstance();
      const floor = tuner.getSnapshot().ratchet.configuredFloor;
      const before = tuner.compute(ctx(buildGatewayStatus(100, 20), 20)).targetRps;
      tuner.onRateLimitHit();
      expect(tuner.getSnapshot().ratchet.effectiveSafetyMargin).toBeCloseTo(floor + 0.02, 5);
      const after = tuner.compute(ctx(buildGatewayStatus(100, 20), 20)).targetRps;
      expect(after).toBeLessThan(before);
    });
  });

  test('T_ratchet_2 effectiveSafetyMargin never exceeds RATCHET_MAX (0.20)', () => {
    withApiKeyType('production', () => {
      const tuner = PollerTuner.getInstance();
      for (let i = 0; i < 20; i += 1) {
        tuner.onRateLimitHit();
      }
      expect(tuner.getSnapshot().ratchet.effectiveSafetyMargin).toBe(0.2);
    });
  });

  test('T_ratchet_3 margin decays after RATCHET_DECAY_SESSIONS sessions without 429', () => {
    withApiKeyType('production', () => {
      const tuner = PollerTuner.getInstance();
      const floor = tuner.getSnapshot().ratchet.configuredFloor;
      tuner.onRateLimitHit();
      expect(tuner.getSnapshot().ratchet.effectiveSafetyMargin).toBeCloseTo(floor + 0.02, 5);

      for (let i = 0; i < 10; i += 1) {
        tuner.recordSession(feedback());
      }
      expect(tuner.getSnapshot().ratchet.effectiveSafetyMargin).toBeCloseTo(floor, 5);
    });
  });

  test('T_ratchet_4 margin never decays below configured floor', () => {
    withApiKeyType('production', () => {
      const tuner = PollerTuner.getInstance();
      const floor = tuner.getSnapshot().ratchet.configuredFloor;
      tuner.onRateLimitHit();
      for (let i = 0; i < 100; i += 1) {
        tuner.recordSession(feedback());
      }
      expect(tuner.getSnapshot().ratchet.effectiveSafetyMargin).toBeGreaterThanOrEqual(floor);
    });
  });

  test('T_ratchet_5 ratchetActive reflects margin vs floor', () => {
    withApiKeyType('production', () => {
      const tuner = PollerTuner.getInstance();
      expect(tuner.getSnapshot().ratchet.ratchetActive).toBe(false);
      tuner.onRateLimitHit();
      expect(tuner.getSnapshot().ratchet.ratchetActive).toBe(true);
      for (let i = 0; i < 10; i += 1) {
        tuner.recordSession(feedback());
      }
      expect(tuner.getSnapshot().ratchet.ratchetActive).toBe(false);
    });
  });

  test('T_ratchet_6 compute uses effectiveSafetyMargin not config floor', () => {
    withApiKeyType('production', () => {
      const tuner = PollerTuner.getInstance();
      const floorRps = tuner.compute(ctx(buildGatewayStatus(100, 20), 20)).targetRps;
      tuner.onRateLimitHit();
      tuner.onRateLimitHit();
      const ratchetedRps = tuner.compute(ctx(buildGatewayStatus(100, 20), 20)).targetRps;
      expect(ratchetedRps).toBeLessThan(floorRps);
    });
  });

  function seedEmaReqPerPlayer(tuner: PollerTuner, value: number): void {
    for (let i = 0; i < 12; i += 1) {
      tuner.recordSession(
        feedback({ totalGatewayRequests: value, playersCompleted: 1, matchesFetched: 1 }),
      );
    }
  }

  test('batchSize targets 120s window split across concurrent sessions', () => {
    withApiKeyType('production', () => {
      PollerTuner.resetInstance();
      const tuner = PollerTuner.getInstance();
      seedEmaReqPerPlayer(tuner, 2.55);
      const ema = tuner.getSnapshot().ema.reqPerPlayer;
      const params = tuner.compute(ctx(buildGatewayStatus(100, 20), 200));
      const safeTokens = Math.floor(100 * (1 - 0.05));
      const expected = Math.ceil(safeTokens / params.maxConcurrentSessions / ema);
      expect(params.batchSize).toBe(expected);
      expect(params.maxConcurrentSessions).toBeGreaterThanOrEqual(1);
    });
  });

  test('batchSize capped to MAX_BATCH_SIZE on production limits', () => {
    withApiKeyType('production', () => {
      const tuner = PollerTuner.getInstance();
      seedEmaReqPerPlayer(tuner, 2.55);
      const params = tuner.compute(ctx(buildGatewayStatus(29_999, 499), 50_000));
      expect(params.batchSize).toBe(200);
    });
  });

  test('batchSize capped to availablePlayers', () => {
    withApiKeyType('production', () => {
      PollerTuner.resetInstance();
      const tuner = PollerTuner.getInstance();
      seedEmaReqPerPlayer(tuner, 2.55);
      const params = tuner.compute(ctx(buildGatewayStatus(100, 20), 15));
      expect(params.batchSize).toBe(15);
    });
  });

  test('utilization correction scales batch up after low utilization samples', () => {
    withApiKeyType('production', () => {
      PollerTuner.resetInstance();
      const tuner = PollerTuner.getInstance();
      seedEmaReqPerPlayer(tuner, 2.55);
      const baseline = tuner.compute(ctx(buildGatewayStatus(100, 20), 200)).batchSize;
      tuner.recordUtilization(10);
      tuner.recordUtilization(10);
      tuner.recordUtilization(10);
      const corrected = tuner.compute(ctx(buildGatewayStatus(100, 20), 200)).batchSize;
      expect(corrected).toBeGreaterThan(baseline);
    });
  });

  test('utilization correction scales batch down after high utilization samples', () => {
    withApiKeyType('production', () => {
      PollerTuner.resetInstance();
      const tuner = PollerTuner.getInstance();
      seedEmaReqPerPlayer(tuner, 2.55);
      const baseline = tuner.compute(ctx(buildGatewayStatus(100, 20), 200)).batchSize;
      tuner.recordUtilization(99);
      tuner.recordUtilization(99);
      tuner.recordUtilization(99);
      const corrected = tuner.compute(ctx(buildGatewayStatus(100, 20), 200)).batchSize;
      expect(corrected).toBeLessThan(baseline);
    });
  });

  test('utilization correction stays within [0.5, 2.0]', () => {
    withApiKeyType('production', () => {
      PollerTuner.resetInstance();
      const tuner = PollerTuner.getInstance();
      seedEmaReqPerPlayer(tuner, 2.55);
      const baseline = tuner.compute(ctx(buildGatewayStatus(100, 20), 200)).batchSize;
      for (let i = 0; i < 30; i += 1) {
        tuner.recordUtilization(5);
      }
      const highBatch = tuner.compute(ctx(buildGatewayStatus(100, 20), 200)).batchSize;
      expect(highBatch).toBeLessThanOrEqual(baseline * 2);
      expect(highBatch).toBeGreaterThan(baseline);

      PollerTuner.resetInstance();
      const tunerLow = PollerTuner.getInstance();
      seedEmaReqPerPlayer(tunerLow, 2.55);
      const baselineLow = tunerLow.compute(ctx(buildGatewayStatus(100, 20), 200)).batchSize;
      for (let i = 0; i < 30; i += 1) {
        tunerLow.recordUtilization(99);
      }
      const lowBatch = tunerLow.compute(ctx(buildGatewayStatus(100, 20), 200)).batchSize;
      expect(lowBatch).toBeGreaterThanOrEqual(Math.floor(baselineLow * 0.5));
      expect(lowBatch).toBeLessThan(baselineLow);
    });
  });

  test('warmup multiplier still applies to corrected batchSize', () => {
    PollerTuner.resetInstance();
    const cold = PollerTuner.getInstance();
    const warmupBatch = cold.compute(ctx(buildGatewayStatus(100, 20), 200)).batchSize;
    expect(cold.compute(ctx(buildGatewayStatus(100, 20), 200)).warmupActive).toBe(true);

    PollerTuner.resetInstance();
    const warm = PollerTuner.getInstance();
    seedEmaReqPerPlayer(warm, 2.55);
    const fullBatch = warm.compute(ctx(buildGatewayStatus(100, 20), 200)).batchSize;
    expect(warmupBatch).toBeLessThan(fullBatch);
  });

  test('T12 maxConcurrentSessions capped at 2 for personal key', () => {
    withApiKeyType('personal', () => {
      PollerTuner.resetInstance();
      const tuner = PollerTuner.getInstance();
      seedEmaReqPerPlayer(tuner, 2.55);
      for (let i = 0; i < 5; i += 1) {
        tuner.recordSession(feedback({ avgMatchLatencyMs: 45_000, wasGatewayQueueCongested: false }));
      }
      const params = tuner.compute(ctx(buildGatewayStatus(99, 19), 200));
      expect(params.maxConcurrentSessions).toBe(2);
      expect(params.maxConcurrentSessionsCap).toBe(2);
      expect(params.maxConcurrentSessions).toBe(
        Math.min(params.rawMaxConcurrentSessions, params.maxConcurrentSessionsCap),
      );
    });
  });

  test('T4 maxConcurrentSessions never exceeds personal cap', () => {
    withApiKeyType('personal', () => {
      PollerTuner.resetInstance();
      const tuner = PollerTuner.getInstance();
      seedEmaReqPerPlayer(tuner, 2.55);
      for (let i = 0; i < 5; i += 1) {
        tuner.recordSession(feedback({ avgMatchLatencyMs: 45_000, wasGatewayQueueCongested: false }));
      }
      const params = tuner.compute(ctx(buildGatewayStatus(99, 19), 200));
      expect(params.maxConcurrentSessionsCap).toBe(2);
      expect(params.maxConcurrentSessions).toBeLessThanOrEqual(2);
    });
  });

  test('T5 maxConcurrentSessions NOT capped for production key', () => {
    withApiKeyType('production', () => {
      PollerTuner.resetInstance();
      const tuner = PollerTuner.getInstance();
      seedEmaReqPerPlayer(tuner, 2.55);
      const params = tuner.compute(ctx(buildGatewayStatus(29_999, 499), 200));
      expect(params.maxConcurrentSessions).toBe(3);
      expect(params.maxConcurrentSessions).toBe(params.rawMaxConcurrentSessions);
    });
  });

  test('T6 matchLatencyEma NOT updated when wasGatewayQueueCongested=true', () => {
    const tuner = PollerTuner.getInstance();
    for (let i = 0; i < 5; i += 1) {
      tuner.recordSession(feedback());
    }
    const before = tuner.getSnapshot().ema.matchLatencyMs;
    tuner.recordSession(
      feedback({ avgMatchLatencyMs: 20_000, wasGatewayQueueCongested: true }),
    );
    expect(tuner.getSnapshot().ema.matchLatencyMs).toBeCloseTo(before, 0);
  });

  test('T7 matchLatencyEma updated when not congested', () => {
    const tuner = PollerTuner.getInstance();
    for (let i = 0; i < 5; i += 1) {
      tuner.recordSession(feedback());
    }
    const before = tuner.getSnapshot().ema.matchLatencyMs;
    tuner.recordSession(feedback({ avgMatchLatencyMs: 3000, wasGatewayQueueCongested: false }));
    expect(tuner.getSnapshot().ema.matchLatencyMs).toBeGreaterThan(before);
  });

  test('T13 maxConcurrentSessions=3 for production key (latency bound)', () => {
    withApiKeyType('production', () => {
      PollerTuner.resetInstance();
      const tuner = PollerTuner.getInstance();
      seedEmaReqPerPlayer(tuner, 2.55);
      const params = tuner.compute(ctx(buildGatewayStatus(29_999, 499), 200));
      expect(params.maxConcurrentSessions).toBe(3);
    });
  });

  test('T14 batchSize uses 120s window per session for personal', () => {
    withApiKeyType('personal', () => {
      PollerTuner.resetInstance();
      const tuner = PollerTuner.getInstance();
      seedEmaReqPerPlayer(tuner, 2.55);
      const params = tuner.compute(ctx(buildGatewayStatus(99, 19), 200));
      const targetTokens = riotConfig.personalTargetTokens120s(99);
      const rawExpected = Math.ceil(targetTokens / params.maxConcurrentSessions / 2.55);
      expect(params.batchSize).toBeGreaterThanOrEqual(Math.floor(rawExpected * 0.85));
      expect(params.batchSize).toBeLessThanOrEqual(rawExpected);
    });
  });

  test('T15 matchLatencyEma updated from recordSession feedback', () => {
    const tuner = PollerTuner.getInstance();
    const before = tuner.getSnapshot().ema.matchLatencyMs;
    tuner.recordSession(feedback({ matchesFetched: 3, avgMatchLatencyMs: 3100 }));
    expect(tuner.getSnapshot().ema.matchLatencyMs).toBeGreaterThan(before);
    expect(tuner.getSnapshot().ema.matchLatencyMs).toBeGreaterThan(2650);
  });

  test('T16 maxConcurrentSessions never below 1', () => {
    const tuner = PollerTuner.getInstance();
    const params = tuner.compute(ctx(buildGatewayStatus(1, 1, 99), 1));
    expect(params.maxConcurrentSessions).toBeGreaterThanOrEqual(1);
  });
});
