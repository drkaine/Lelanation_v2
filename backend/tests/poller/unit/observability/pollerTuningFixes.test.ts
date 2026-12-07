import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { busiestAppBucket } from '../../../../src/riot-gateway/gateway/busiestAppBucket.js';
import { riotConfig } from '../../../../src/riot-gateway/config/riotConfig.js';
import { AggregateComputer } from '../../../../src/observability/poller-metrics/AggregateComputer.js';
import { MetricsStore } from '../../../../src/observability/poller-metrics/MetricsStore.js';
import { SnapshotPersistence } from '../../../../src/observability/poller-metrics/SnapshotPersistence.js';
import { pollerMetricsLogger } from '../../../../src/observability/poller-metrics/logger.js';

describe('busiestAppBucket : charge réelle = hôte le plus chargé', () => {
  const b = (bucketId: string, pct: number) => ({ bucketId, pct });
  test('ignore le bucket "default" vide lu en premier', () => {
    const out = busiestAppBucket(
      [
        b('app:default:120000', 0),
        b('app:default:1000', 0),
        b('app:europe.api.riotgames.com:120000', 94),
        b('app:asia.api.riotgames.com:120000', 91),
        b('method:match:120000', 99),
      ],
      120_000,
      (x) => x.pct,
    );
    expect(out?.bucketId).toBe('app:europe.api.riotgames.com:120000');
  });
  test('aucun bucket de cette fenêtre : undefined', () => {
    expect(busiestAppBucket([b('app:x:1000', 5)], 120_000, (x) => x.pct)).toBeUndefined();
  });
});

describe('cible clé personnelle : ~97 req / 2 min par hôte', () => {
  test('défaut 98 % → 98 jetons sur 100, espacement 1225 ms', () => {
    vi.stubEnv('PERSONAL_TARGET_UTILIZATION_PCT', '');
    vi.stubEnv('PERSONAL_TARGET_TOKENS_120S', '');
    vi.stubEnv('PERSONAL_MIN_DISPATCH_INTERVAL_MS', '');
    expect(riotConfig.personalTargetUtilizationPct).toBe(0.98);
    expect(riotConfig.personalTargetTokens120s(100)).toBe(98);
    expect(riotConfig.personalDispatchSpacingMs(100)).toBe(1225);
    vi.unstubAllEnvs();
  });
});

describe('fenêtre 24 h : le tampon gateway couvre 24 h à pleine charge', () => {
  beforeEach(() => MetricsStore.resetInstance());
  test('150 000 requêtes comptées sur 24 h', () => {
    const store = MetricsStore.getInstance();
    const now = Date.now();
    for (let i = 0; i < 150_000; i += 1) {
      store.gateway.push({
        ts: now - 23 * 3_600_000 + i * 500,
        latencyMs: 200,
        methodKey: 'match',
        statusCode: 200,
        is429: false,
        isError: false,
        tokensUsed_120s: 0,
        tokensUsed_1s: 0,
        limit_120s: 100,
        limit_1s: 20,
      });
    }
    const g = new AggregateComputer(store).computeGateway('24h', 99);
    expect(g.total_requests).toBe(150_000);
  });
});

describe('SnapshotPersistence : écritures simultanées', () => {
  beforeEach(() => MetricsStore.resetInstance());
  afterEach(() => vi.restoreAllMocks());
  test('deux fenêtres en parallèle : aucun échec, les deux écrites', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'snap-'));
    const file = join(dir, 'logs', 'poller-observability.json');
    const warn = vi.spyOn(pollerMetricsLogger, 'warn');
    const p = new SnapshotPersistence(file);
    const snap = new AggregateComputer(MetricsStore.getInstance()).computeFull('10m', 99, 19, []);
    await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        p.save((['10m', '30m', '1h', '6h', '12h', '24h'] as const)[i]!, snap),
      ),
    );
    expect(warn).not.toHaveBeenCalled();
    const saved: unknown = JSON.parse(await readFile(file, 'utf8'));
    expect(Object.keys(saved ?? {}).sort()).toEqual(['10m', '12h', '1h', '24h', '30m', '6h']);
  });
});
