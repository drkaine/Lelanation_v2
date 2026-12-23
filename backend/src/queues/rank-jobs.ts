import type { ParsedParticipantDto } from "../dto/match.dto.js";
import { normalizePlatformRegion } from "../riot/platform-region.js";
import { rankQueue } from "./index.js";
import { RANK_CHILD_JOB_OPTS, RANK_GATE_PRIORITY, rankChildJobId, todayIsoDate } from "./rank-jobs-shared.js";

export {
  computeRankExistingJobsDelayMs,
  rankChildJobId,
  RANK_PREFETCH_PRIORITY,
  RANK_GATE_PRIORITY,
  RANK_FILL_PRIORITY,
} from "./rank-jobs-shared.js";

/** Enfile les rank jobs gate (sans bloquer le worker hydration). */
export async function enqueueRankGateJobsForParticipants(
  missingParticipants: ParsedParticipantDto[],
  matchRegion: string,
): Promise<{ enqueued: number; alreadyPending: number }> {
  const today = todayIsoDate();
  const normalizedMatchRegion = normalizePlatformRegion(matchRegion);
  let enqueued = 0;
  let alreadyPending = 0;

  for (const participant of missingParticipants) {
    const puuid = String(participant.puuid ?? "").trim();
    if (!puuid) continue;

    const jobId = rankChildJobId(puuid, normalizedMatchRegion, today);
    const existing = await rankQueue.getJob(jobId);
    if (existing) {
      const state = await existing.getState();
      if (state !== "failed") {
        alreadyPending += 1;
        continue;
      }
      await existing.remove().catch(() => undefined);
    }

    try {
      await rankQueue.add(
        "fetch-rank",
        { puuid, region: normalizedMatchRegion, matchDate: today },
        {
          ...RANK_CHILD_JOB_OPTS,
          jobId,
          priority: RANK_GATE_PRIORITY,
        },
      );
      enqueued += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (
        message.includes("Job already exists") ||
        message.includes("cannot be replaced") ||
        message.includes("-7")
      ) {
        alreadyPending += 1;
        continue;
      }
      throw error;
    }
  }

  return { enqueued, alreadyPending };
}

/** Enfile les fetch-rank dédupliqués (sans parent) — ex. post-ingestion. */
export async function enqueueRankFetchJobsForParticipants(
  participants: ParsedParticipantDto[],
  options?: { priority?: number },
): Promise<number> {
  const today = todayIsoDate();
  const priority = options?.priority ?? 10;

  const rankJobs = participants
    .filter((p) => p.needsRankFetch)
    .map((p) => {
      const region = normalizePlatformRegion(p.region);
      return {
        name: "fetch-rank",
        data: { puuid: p.puuid, region, matchDate: p.gameDate },
        opts: {
          jobId: rankChildJobId(p.puuid, region, today),
          priority,
          ...RANK_CHILD_JOB_OPTS,
          removeOnComplete: { count: 100 },
        },
      };
    });

  if (rankJobs.length > 0) {
    await rankQueue.addBulk(rankJobs);
  }

  return rankJobs.length;
}
