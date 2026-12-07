import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';

// EXPLAIN ANALYZE prod (07/12, 5,2 M joueurs, 111 k cibles) : JOIN plat → seq scan players 1,84 s ;
// cibles triées par tour + LATERAL sur la clé primaire, arrêt au LIMIT → 0,26 s.
describe('player_discovery_fetch : pas de scan complet de players', () => {
  const src = readFileSync(join(process.cwd(), 'src/poll-orchestration/PlayerDiscovery.ts'), 'utf8');
  const fetchSql = src.slice(src.indexOf("timedDbOp('player_discovery_fetch'"), src.indexOf("timedDbOp('player_discovery_fallback'"));

  test('cibles triées par tour avant la jointure, players lu par LATERAL', () => {
    expect(fetchSql).toMatch(/ORDER BY turn, t\.region\s*\)\s*r\s*CROSS JOIN LATERAL/);
    expect(fetchSql).not.toMatch(/JOIN players p ON p\.puuid = r\.puuid/);
  });
});
