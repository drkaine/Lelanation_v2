/**
 * Reconstruit `champion_item_path_stats` (verrou d'items + profil de lane)
 * depuis les tables normalisées, pour les matchs déjà ingérés.
 *
 * Usage: npm run backfill:item-path-stats -w backend
 */
import { pathToFileURL } from "node:url";
import { sql } from "../db/client.js";
import { loadIngestionPayloadFromNormalizedTables } from "../services/normalizedMatchLoader.js";
import { rehydrateParticipantRanksForIngestion } from "../services/matchIngestionPayload.js";
import { upsertItemPathStats } from "../workers/ingestion.worker.js";

export type BackfillOutcome = "upserted" | "skipped";
export type BackfillCounts = {
  processed: number;
  upserted: number;
  skipped: number;
  failed: number;
};

/** Boucle générique : un match à la fois, compteurs, progression tous les `every`. */
export async function backfillMatchList(
  matchIds: readonly string[],
  step: (matchId: string) => Promise<BackfillOutcome>,
  opts: { every: number; log: (line: string) => void },
): Promise<BackfillCounts> {
  const counts: BackfillCounts = {
    processed: 0,
    upserted: 0,
    skipped: 0,
    failed: 0,
  };
  for (const matchId of matchIds) {
    counts.processed += 1;
    try {
      counts[await step(matchId)] += 1;
    } catch (error) {
      counts.failed += 1;
      const message = error instanceof Error ? error.message : String(error);
      opts.log(`failed matchId=${matchId} error=${message}`);
    }
    if (
      counts.processed % opts.every === 0 ||
      counts.processed === matchIds.length
    ) {
      opts.log(
        `progress=${counts.processed}/${matchIds.length} upserted=${counts.upserted} skipped=${counts.skipped} failed=${counts.failed}`,
      );
    }
  }
  return counts;
}

async function backfillOne(matchId: string): Promise<BackfillOutcome> {
  const payload = await loadIngestionPayloadFromNormalizedTables(matchId, {
    skipRankGate: true,
  });
  if (!payload) return "skipped";
  await rehydrateParticipantRanksForIngestion(payload);
  if (!payload.participants.some((p) => p.items.length > 0)) return "skipped";
  await sql.begin(async (tx) => {
    await upsertItemPathStats(tx, payload.participants);
  });
  return "upserted";
}

async function main(): Promise<void> {
  const log = (line: string): void =>
    console.log(`[backfill-item-path-stats] ${line}`);
  log("truncating champion_item_path_stats…");
  await sql`TRUNCATE champion_item_path_stats`;
  // Coupure : les matchs ingérés après (code déployé) sont déjà écrits par le worker.
  const [{ cutoff }] = await sql<{ cutoff: Date }[]>`SELECT now() AS cutoff`;
  log(`cutoff=${cutoff.toISOString()}`);
  const rows = await sql<{ riot_match_id: string }[]>`
    SELECT riot_match_id FROM matchs WHERE created_at <= ${cutoff} ORDER BY created_at, riot_match_id
  `;
  const matchIds = rows
    .map((row) => String(row.riot_match_id ?? "").trim())
    .filter(Boolean);
  const counts = await backfillMatchList(matchIds, backfillOne, {
    every: 500,
    log,
  });
  log(`done ${JSON.stringify(counts)}`);
  await sql.end();
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
