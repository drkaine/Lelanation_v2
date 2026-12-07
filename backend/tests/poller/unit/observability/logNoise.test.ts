import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test, vi } from 'vitest';
import { ChangeGate, IntervalGate } from '../../../../src/logging/logGates.js';
import { assertPollConfigFiltersWired } from '../../../../src/poll-orchestration/startupPollConfigCheck.js';

describe('IntervalGate : un log par clé et par intervalle', () => {
  test('bloque les répétitions, rouvre après l’intervalle, clés indépendantes', () => {
    const g = new IntervalGate(60_000);
    expect(g.allow('eu', 0)).toBe(true);
    expect(g.allow('eu', 59_999)).toBe(false);
    expect(g.allow('asia', 10)).toBe(true);
    expect(g.allow('eu', 60_000)).toBe(true);
  });
});

describe('ChangeGate : log seulement si la valeur change', () => {
  test('première fois, puis seulement sur changement', () => {
    const g = new ChangeGate();
    expect(g.changed('tuner', 'b1|s2')).toBe(true);
    expect(g.changed('tuner', 'b1|s2')).toBe(false);
    expect(g.changed('tuner', 'b2|s2')).toBe(true);
  });
});

describe('startup check : une ligne au démarrage, pas à chaque poll', () => {
  test('second appel silencieux tant que les filtres sont branchés', () => {
    const calls: string[] = [];
    const log = { info: (_p: Record<string, unknown>, m: string) => calls.push(m), error: () => undefined };
    const cfg = { matchFilter: async (ids: string[]) => ids, rankFilter: async () => false };
    const gate = new ChangeGate();
    assertPollConfigFiltersWired(cfg, log, () => { throw new Error('exit'); }, gate);
    assertPollConfigFiltersWired(cfg, log, () => { throw new Error('exit'); }, gate);
    expect(calls).toEqual(['poll config filters - startup check']);
  });
});

/** Messages émis à chaque joueur / match / session : debug, pas info (≈ 200 Mo/jour). */
const PER_EVENT: Array<[string, string]> = [
  ['src/poll-orchestration/PollerDbConsumer.ts', 'player last_seen updated'],
  ['src/poll-orchestration/PollerDbConsumer.ts', 'match queued for ingestion'],
  ['src/poll-orchestration/PollerDbConsumer.ts', 'session complete'],
  ['src/poll-orchestration/PlayerDiscovery.ts', 'player last_seen updated'],
  ['src/poll-orchestration/SessionPool.ts', 'session started'],
  ['src/poll-orchestration/SessionPool.ts', 'session complete'],
  ['src/poll-orchestration/ParticipantDiscovery.ts', 'new players discovered'],
  ['src/poller/PlayerPoller.ts', 'match ids complete'],
  ['src/poller/PlayerPoller.ts', 'player complete'],
  ['src/poller/MatchProcessor.ts', 'match processed'],
  ['src/poller/PollSession.ts', 'session started'],
  ['src/poller/PollSession.ts', 'session complete'],
  ['src/poller/PollerEngine.ts', 'poll started'],
];

function levelOf(src: string, msg: string): string[] {
  const levels: string[] = [];
  let at = src.indexOf(`'${msg}'`);
  while (at !== -1) {
    const before = src.slice(0, at);
    const m = [...before.matchAll(/\.(trace|debug|info|warn|error)\(/g)].pop();
    levels.push(m?.[1] ?? 'none');
    at = src.indexOf(`'${msg}'`, at + 1);
  }
  return levels;
}

describe('bruit de logs : événements unitaires en debug', () => {
  test.each(PER_EVENT)('%s : « %s » en debug', (file, msg) => {
    const levels = levelOf(readFileSync(join(process.cwd(), file), 'utf8'), msg);
    expect(levels.length).toBeGreaterThan(0);
    expect(levels.every((l) => l === 'debug')).toBe(true);
  });
});

describe('tuner : correction loggée en info seulement quand elle bouge', () => {
  test('au plafond, plus de log info à chaque session', async () => {
    const { PollerTuner } = await import('../../../../src/tuner/PollerTuner.js');
    const { tunerLogger } = await import('../../../../src/tuner/TuningLogger.js');
    PollerTuner.resetInstance();
    const tuner = PollerTuner.getInstance();
    for (let i = 0; i < 500; i += 1) tuner.recordUtilization(0);
    const info = vi.spyOn(tunerLogger, 'info');
    for (let i = 0; i < 200; i += 1) tuner.recordUtilization(0);
    const ups = info.mock.calls.filter((c) => c[1] === 'utilization below target — scaling batch size up');
    expect(ups).toHaveLength(0);
    info.mockRestore();
  });
});

describe('tuner : « tuning params applied » en info seulement si les params changent', () => {
  test('mêmes params calculés deux fois : une seule info', async () => {
    const { PollerTuner } = await import('../../../../src/tuner/PollerTuner.js');
    const { tunerLogger } = await import('../../../../src/tuner/TuningLogger.js');
    const { buildGatewayStatus } = await import('../../../tuner/helpers/gatewayFixtures.js');
    PollerTuner.resetInstance();
    const tuner = PollerTuner.getInstance();
    const info = vi.spyOn(tunerLogger, 'info');
    const ctx = { gatewayStatus: buildGatewayStatus(500, 50), queueDepth: 0, availablePlayers: 20 };
    tuner.compute(ctx);
    tuner.compute(ctx);
    tuner.compute(ctx);
    const applied = info.mock.calls.filter((c) => c[1] === 'tuning params applied');
    expect(applied).toHaveLength(1);
    info.mockRestore();
  });
});
