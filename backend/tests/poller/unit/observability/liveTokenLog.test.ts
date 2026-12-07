import { describe, expect, test, vi } from 'vitest';
import type { Queue } from 'bullmq';
import { LiveTokenDisplay } from '../../../../src/observability/poller-metrics/LiveTokenDisplay.js';
import { MetricsStore } from '../../../../src/observability/poller-metrics/MetricsStore.js';
import { pollerMetricsLogger } from '../../../../src/observability/poller-metrics/logger.js';
import type { RiotGateway } from '../../../../src/riot-gateway/gateway/RiotGateway.js';

describe('live-tokens : snapshot à chaque tick, log info 1×/min', () => {
  test('12 ticks rapprochés : 12 snapshots, 1 log info', async () => {
    MetricsStore.resetInstance();
    const store = MetricsStore.getInstance();
    // Double de test minimal (même forme que tests/observability/unit/LiveTokenDisplay.test.ts).
    const gateway = {
      getStatus: () => ({
        buckets: [{ bucketId: 'app:europe:120000', windowMs: 120_000, used: 90, limit: 100, pctUsed: 90 }],
        inFlight: { global: 1 },
        queue: { size: 0 },
        metrics: { rps: { current: 1, avg60s: 1 }, latency: { p50: 1, p95: 2 } },
      }),
    } as unknown as RiotGateway;
    const queue = { getJobCounts: vi.fn().mockResolvedValue({ waiting: 0, active: 0 }) } as unknown as Queue;
    const info = vi.spyOn(pollerMetricsLogger, 'info');
    const display = new LiveTokenDisplay(gateway, queue, store, 5_000);
    for (let i = 0; i < 12; i += 1) await display.tick();
    expect(store.tokenSnap.size).toBe(12);
    const live = info.mock.calls.filter((c) => {
      const first: unknown = c[0];
      return typeof first === 'object' && first !== null && 'component' in first && first.component === 'live-tokens';
    });
    expect(live).toHaveLength(1);
    info.mockRestore();
  });
});
