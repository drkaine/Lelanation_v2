/**
 * Reconstruit champion_item_order_stats depuis les matchs bruts déjà agrégés (patchs figés inclus).
 * Usage: ENV=... tsx --import dotenv/config src/scripts/backfillItemOrderStats.ts
 */
import { createSchemaSqlClient, sql } from "../db/client.js";
import { asyncPool } from "../poller/utils/asyncPool.js";
import { redis } from "../redis/client.js";
import { runAdditiveUpsert } from "../workers/aggregationUpsert.js";
import { normalizeAggregationPayload } from "../workers/ingestion.worker.js";
import {
  ITEM_ORDER_KEY_COLUMNS,
  ITEM_ORDER_SUM_COLUMNS,
  ITEM_ORDER_TABLE,
  chunkRowsForParams,
  itemOrderStatsRows,
  type ItemOrderRow,
} from "../workers/itemOrderRows.js";
import {
  SHADOW_SCHEMA,
  buildShadowDdl,
  buildSwapDdl,
  loadAggregateCatalog,
} from "../services/aggregateShadow.js";
import {
  redisLockStore,
  withAggregationLock,
} from "../services/aggregationLock.js";
import { rehydrateParticipantRanksForIngestion } from "../services/matchIngestionPayload.js";
import { loadIngestionPayloadFromNormalizedTables } from "../services/normalizedMatchLoader.js";
import { runItemOrderBackfill } from "../services/itemOrderBackfill.js";

const PAGE_SIZE = 500;
const CONCURRENCY = 16;
const WAIT_FOR_POLLER_BATCH_MS = 20 * 60_000;

async function itemOrderRowsForMatch(matchId: string): Promise<ItemOrderRow[]> {
  const payload = await loadIngestionPayloadFromNormalizedTables(matchId, {
    skipRankGate: true,
  });
  if (!payload) return [];
  await rehydrateParticipantRanksForIngestion(payload, {
    enqueueMissingRankFetch: false,
  });
  await normalizeAggregationPayload(payload);
  return itemOrderStatsRows(payload.participants);
}

/** Câblage réel : fantôme agg_shadow, matchs bruts présents dans match_aggregated. */
async function backfillItemOrderStats(
  onPage?: (line: string) => void,
): Promise<number> {
  const catalog = await loadAggregateCatalog(sql, [ITEM_ORDER_TABLE]);
  const shadow = createSchemaSqlClient(SHADOW_SCHEMA);
  try {
    return await runItemOrderBackfill({
      pageSize: PAGE_SIZE,
      onPage,
      setup: async () => {
        for (const stmt of buildShadowDdl(catalog)) await sql.unsafe(stmt);
      },
      listIds: async (after, limit) => {
        const rows = await sql<{ id: string }[]>`
          SELECT m.riot_match_id AS id FROM matchs m
          JOIN match_aggregated a ON a.riot_match_id = m.riot_match_id
          WHERE ${after}::text IS NULL OR m.riot_match_id > ${after}
          ORDER BY m.riot_match_id LIMIT ${limit}`;
        return rows.map((r) => r.id);
      },
      processIds: async (ids) => {
        const results = await asyncPool(
          CONCURRENCY,
          ids,
          itemOrderRowsForMatch,
        );
        const failed = results.find((r) => r.error);
        if (failed) throw failed.error;
        const rows = results.flatMap((r) => r.result ?? []);
        for (const chunk of chunkRowsForParams(
          rows,
          ITEM_ORDER_KEY_COLUMNS.length + ITEM_ORDER_SUM_COLUMNS.length,
        )) {
          await runAdditiveUpsert(
            {
              unsafe: (query, params) =>
                shadow.unsafe(query, params as never[]),
            },
            {
              table: ITEM_ORDER_TABLE,
              keyColumns: ITEM_ORDER_KEY_COLUMNS,
              sumColumns: ITEM_ORDER_SUM_COLUMNS,
              rows: chunk,
            },
          );
        }
        return ids.length;
      },
      swap: async () => {
        await sql.begin(async (tx) => {
          for (const stmt of buildSwapDdl(catalog)) await tx.unsafe(stmt);
        });
      },
      drop: async () => {
        await sql.unsafe(`DROP SCHEMA IF EXISTS ${SHADOW_SCHEMA} CASCADE`);
      },
      withLock: (fn) =>
        withAggregationLock(redisLockStore(redis), "item-order-backfill", fn, {
          waitMs: WAIT_FOR_POLLER_BATCH_MS,
        }),
    });
  } finally {
    await shadow.end();
  }
}

backfillItemOrderStats((line) => console.log(`[item-order-backfill] ${line}`))
  .then((total) => {
    console.log(`[item-order-backfill] done matches=${total}`);
    process.exit(0);
  })
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
