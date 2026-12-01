import { describe, expect, it, vi } from 'vitest';
import {
  SHADOW_SCHEMA,
  buildShadowDdl,
  buildSwapDdl,
  buildPreserveFrozenSql,
  runShadowReaggregation,
  type AggregateTableCatalog,
  type ShadowReaggregationDeps,
} from '../../../../src/services/aggregateShadow.js';

const partitioned: AggregateTableCatalog = {
  name: 'champion_stats',
  partitionKey: 'LIST (patch)',
  columns: ['patch', 'role', 'count_game'],
  partitions: [{ name: 'champion_stats_p_default', bound: 'DEFAULT' }],
  constraints: [{ name: 'champion_stats_pkey', def: 'PRIMARY KEY (patch, role)' }],
  indexes: [{ name: 'champion_stats_patch_idx', def: 'CREATE INDEX champion_stats_patch_idx ON ONLY public.champion_stats USING btree (patch)' }],
};
const plain: AggregateTableCatalog = {
  name: 'match_aggregated',
  partitionKey: null,
  columns: ['riot_match_id', 'aggregated_at'],
  partitions: [],
  constraints: [{ name: 'match_aggregated_pkey', def: 'PRIMARY KEY (riot_match_id)' }],
  indexes: [{ name: 'match_aggregated_at_idx', def: 'CREATE INDEX match_aggregated_at_idx ON public.match_aggregated USING btree (at)' }],
};

describe('tables fantômes : DDL', () => {
  it('schéma recréé, tables copiées sans index, partitions, contraintes et index aux mêmes noms', () => {
    const ddl = buildShadowDdl([partitioned, plain]);
    expect(ddl[0]).toBe(`DROP SCHEMA IF EXISTS ${SHADOW_SCHEMA} CASCADE`);
    expect(ddl[1]).toBe(`CREATE SCHEMA ${SHADOW_SCHEMA}`);
    expect(ddl).toContain(
      'CREATE TABLE agg_shadow.champion_stats (LIKE public.champion_stats INCLUDING ALL EXCLUDING INDEXES) PARTITION BY LIST (patch)',
    );
    expect(ddl).toContain('CREATE TABLE agg_shadow.champion_stats_p_default PARTITION OF agg_shadow.champion_stats DEFAULT');
    expect(ddl).toContain('ALTER TABLE agg_shadow.champion_stats ADD CONSTRAINT champion_stats_pkey PRIMARY KEY (patch, role)');
    expect(ddl).toContain('CREATE INDEX champion_stats_patch_idx ON agg_shadow.champion_stats USING btree (patch)');
    expect(ddl).toContain('CREATE TABLE agg_shadow.match_aggregated (LIKE public.match_aggregated INCLUDING ALL EXCLUDING INDEXES)');
    expect(ddl).toContain('CREATE INDEX match_aggregated_at_idx ON agg_shadow.match_aggregated USING btree (at)');
    // partitions créées avant les contraintes (propagées aux partitions)
    const part = ddl.findIndex((s) => s.includes('PARTITION OF'));
    const pk = ddl.findIndex((s) => s.includes('champion_stats_pkey'));
    expect(part).toBeLessThan(pk);
  });

  it('bascule : anciennes tables et partitions sorties, fantômes dans public, anciennes supprimées', () => {
    const ddl = buildSwapDdl([partitioned, plain]);
    expect(ddl).toEqual([
      'DROP SCHEMA IF EXISTS agg_old CASCADE',
      'CREATE SCHEMA agg_old',
      'ALTER TABLE public.champion_stats SET SCHEMA agg_old',
      'ALTER TABLE public.champion_stats_p_default SET SCHEMA agg_old',
      'ALTER TABLE agg_shadow.champion_stats SET SCHEMA public',
      'ALTER TABLE agg_shadow.champion_stats_p_default SET SCHEMA public',
      'ALTER TABLE public.match_aggregated SET SCHEMA agg_old',
      'ALTER TABLE agg_shadow.match_aggregated SET SCHEMA public',
      'DROP SCHEMA agg_old CASCADE',
      'DROP SCHEMA agg_shadow CASCADE',
    ]);
  });

  it('nom de table invalide refusé (DDL non paramétrable)', () => {
    expect(() => buildShadowDdl([{ ...plain, name: 'x; DROP TABLE y' }])).toThrow(/identifier/);
  });
});

describe('réagrégation par tables fantômes', () => {
  function deps(passes: number[], catchUp: number[], over: Partial<ShadowReaggregationDeps> = {}) {
    const events: string[] = [];
    let locked = false;
    const d: ShadowReaggregationDeps = {
      batchLimit: 10,
      setupShadow: vi.fn(async () => {
        events.push(`setup locked=${locked}`);
      }),
      runShadowPass: vi.fn(async () => {
        const queue = locked ? catchUp : passes;
        const candidates = queue.shift() ?? 0;
        events.push(`pass locked=${locked} c=${candidates}`);
        return { candidates, aggregated: candidates, skippedNotReady: 0, failed: 0 };
      }),
      withLock: async (fn) => {
        locked = true;
        try {
          return { ran: true, value: await fn(async () => true) };
        } finally {
          locked = false;
        }
      },
      swap: vi.fn(async () => {
        events.push(`swap locked=${locked}`);
      }),
      dropShadow: vi.fn(async () => {
        events.push('drop');
      }),
      ...over,
    };
    return { d, events };
  }

  it('construction hors verrou, rattrapage et bascule sous verrou', async () => {
    const { d, events } = deps([10, 10, 3], [10, 2]);
    const total = await runShadowReaggregation(d);
    expect(total).toBe(35);
    expect(events).toEqual([
      'setup locked=false',
      'pass locked=false c=10',
      'pass locked=false c=10',
      'pass locked=false c=3',
      'pass locked=true c=10',
      'pass locked=true c=2',
      'swap locked=true',
    ]);
  });

  it('verrou non obtenu : pas de bascule, schéma fantôme supprimé, erreur', async () => {
    const { d, events } = deps([1], [], { withLock: async () => ({ ran: false }) });
    await expect(runShadowReaggregation(d)).rejects.toThrow('aggregation_lock_busy');
    expect(d.swap).not.toHaveBeenCalled();
    expect(events.at(-1)).toBe('drop');
  });

  it('échec de construction : public intact, fantôme supprimé', async () => {
    const { d } = deps([], [], {
      runShadowPass: vi.fn(async () => {
        throw new Error('boom');
      }),
    });
    await expect(runShadowReaggregation(d)).rejects.toThrow('boom');
    expect(d.swap).not.toHaveBeenCalled();
    expect(d.dropShadow).toHaveBeenCalled();
  });
});

describe('réagrégation : agrégats des patchs sans données brutes complètes conservés', () => {
  const stmts = buildPreserveFrozenSql([partitioned, plain]);
  const all = stmts.join('\n');

  it('patch figé = moins de matchs bruts que de matchs agrégés (ou aucun brut)', () => {
    expect(stmts[0]).toMatch(/CREATE TABLE agg_shadow\._frozen_patches/);
    expect(stmts[0]).toMatch(/SUM\(count_match\)[\s\S]*FROM public\.match_outcome_stats/);
    expect(stmts[0]).toMatch(/FROM public\.matchs/);
    expect(stmts[0]).toMatch(/COALESCE\(r\.n, 0\) < a\.n/);
  });

  it('copie les lignes des patchs figés, colonnes explicites (pas les colonnes générées)', () => {
    expect(stmts).toContain(
      'INSERT INTO agg_shadow.champion_stats ("patch", "role", "count_game") SELECT "patch", "role", "count_game" FROM public.champion_stats WHERE patch IN (SELECT patch FROM agg_shadow._frozen_patches)',
    );
  });

  it('match_aggregated : matchs des patchs figés et matchs purgés restent marqués (pas de double comptage)', () => {
    const ma = stmts.find((x) => x.startsWith('INSERT INTO agg_shadow.match_aggregated'));
    expect(ma).toMatch(/SELECT "riot_match_id", "aggregated_at" FROM public\.match_aggregated a WHERE NOT EXISTS/);
    expect(ma).toMatch(/m\.patch NOT IN \(SELECT patch FROM agg_shadow\._frozen_patches\)/);
  });

  it('colonne au nom réservé (order) quotée : sinon erreur de syntaxe au recalcul OTP', () => {
    const items: AggregateTableCatalog = { ...plain, name: 'item_tier_daily_snapshots', columns: ['patch', 'order', 'item_id'] };
    const ins = buildPreserveFrozenSql([items]).find((x) => x.includes('item_tier_daily_snapshots'));
    expect(ins).toContain('("patch", "order", "item_id") SELECT "patch", "order", "item_id" FROM public.item_tier_daily_snapshots');
  });

  it('jamais de DELETE ni TRUNCATE', () => {
    expect(all).not.toMatch(/DELETE|TRUNCATE/);
  });
});

describe('purges : seules les tables brutes', () => {
  it('purge brute et rétention ne touchent aucune table d\'agrégats', async () => {
    const { readFileSync } = await import('fs');
    const src = ['src/services/rawMatchDataPurge.ts', 'src/services/patch-retention-cleanup.ts']
      .map((f) => readFileSync(f, 'utf8'))
      .join('\n');
    const hits = [...src.matchAll(/(?:DELETE FROM|TRUNCATE)\s+([a-z_]+)/g)].map((m) => m[1]);
    for (const t of hits) expect(['matchs', 'participants', 'teams', 'player_rank_history']).toContain(t);
  });
});
