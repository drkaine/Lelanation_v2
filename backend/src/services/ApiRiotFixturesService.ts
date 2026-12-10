/**
 * Rafraîchit les fixtures de référence `data/api-riot/*.json` une fois par patch
 * (match récent du patch courant + league-exp + liste de matchs).
 */
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { riotConfig } from '../riot-gateway/config/riotConfig.js';
import { riotFetch } from '../riot-gateway/http/undiciClient.js';
import type { LeagueEntryDto, MatchDto, TimelineDto } from '../riot-gateway/routes/dto.js';
import { PatchResolver } from '../poll-orchestration/PatchResolver.js';
import { updateFieldRegistryFromFixtures } from './RiotApiFieldRegistryUpdateService.js';
import {
  checkRiotMatchIdsTypeParamOptions,
  type CheckMatchIdsTypeParamResult,
} from './RiotMatchIdsTypeParamMonitor.js';
import { normalizeGamePatchKey } from './VersionService.js';

const FIXTURES_DIR = join(process.cwd(), 'data', 'api-riot');
const STATE_PATH = join(FIXTURES_DIR, '.fixtures-refresh-state.json');
const PLATFORM = 'euw1';
const REGIONAL_URL = 'https://europe.api.riotgames.com';
const PLATFORM_URL = `https://${PLATFORM}.api.riotgames.com`;
const RANKED_SOLO_QUEUE = 420;
const MATCH_IDS_TYPE_RANKED = 'ranked';

type FixturesRefreshState = {
  lastRefreshedPatch: string;
  refreshedAt: string;
  matchId?: string;
};

export type RefreshApiRiotFixturesResult = {
  refreshed: boolean;
  reason?: string;
  patch?: string;
  matchId?: string;
  fieldDiff?: { added: number; removed: number };
  typeParamCheck?: CheckMatchIdsTypeParamResult;
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function gameVersionMatchesPatch(gameVersion: string, patchLabel: string): boolean {
  const gv = String(gameVersion ?? '').trim();
  const patch = normalizeGamePatchKey(patchLabel);
  if (!gv || !patch) return false;
  return gv === patch || gv.startsWith(`${patch}.`);
}

async function readRefreshState(): Promise<FixturesRefreshState | null> {
  try {
    const raw = await readFile(STATE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as FixturesRefreshState;
    if (!parsed?.lastRefreshedPatch) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function writeRefreshState(state: FixturesRefreshState): Promise<void> {
  await writeFile(STATE_PATH, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
}

async function writeJsonFixture(fileName: string, payload: unknown): Promise<void> {
  const body = JSON.stringify(payload, null, 4);
  await writeFile(join(FIXTURES_DIR, fileName), `${body}\n`, 'utf8');
}

async function fetchLeagueExpPage(): Promise<LeagueEntryDto[]> {
  const { body, statusCode } = await riotFetch(PLATFORM_URL, '/lol/league-exp/v4/entries/RANKED_SOLO_5x5/CHALLENGER/I', {
    page: 1,
  });
  if (statusCode < 200 || statusCode >= 300) {
    throw new Error(`league_exp_http_${statusCode}`);
  }
  if (!Array.isArray(body) || body.length === 0) {
    throw new Error('league_exp_empty');
  }
  return body as LeagueEntryDto[];
}

async function fetchMatchIdsForPuuid(
  puuid: string,
  startTime: number,
  endTime: number,
): Promise<string[]> {
  const { body, statusCode } = await riotFetch(
    REGIONAL_URL,
    `/lol/match/v5/matches/by-puuid/${encodeURIComponent(puuid)}/ids`,
    {
      queue: RANKED_SOLO_QUEUE,
      type: MATCH_IDS_TYPE_RANKED,
      start: 0,
      count: 20,
      startTime,
      endTime,
    },
  );
  if (statusCode < 200 || statusCode >= 300) {
    throw new Error(`match_ids_http_${statusCode}`);
  }
  if (!Array.isArray(body)) {
    throw new Error('match_ids_invalid');
  }
  return body.map((id) => String(id));
}

/**
 * Premier joueur de la liste ayant des parties classées sur le patch.
 * Juste après un nouveau patch, le n°1 Challenger peut ne pas encore avoir joué : on en essaie plusieurs.
 */
export async function findPuuidWithMatchIds(
  puuids: readonly string[],
  fetchIds: (puuid: string) => Promise<string[]>,
  opts: { maxCandidates?: number; pauseMs?: number } = {},
): Promise<{ puuid: string; matchIds: string[] }> {
  const { maxCandidates = 10, pauseMs = 120 } = opts;
  const candidates = puuids.map((p) => String(p ?? '').trim()).filter(Boolean).slice(0, maxCandidates);
  if (candidates.length === 0) {
    throw new Error('league_exp_missing_puuid');
  }
  for (const puuid of candidates) {
    const matchIds = await fetchIds(puuid);
    if (matchIds.length > 0) return { puuid, matchIds };
    if (pauseMs > 0) await sleep(pauseMs);
  }
  throw new Error('match_ids_empty');
}

async function fetchMatch(matchId: string): Promise<MatchDto> {
  const { body, statusCode } = await riotFetch(
    REGIONAL_URL,
    `/lol/match/v5/matches/${encodeURIComponent(matchId)}`,
  );
  if (statusCode < 200 || statusCode >= 300) {
    throw new Error(`match_http_${statusCode}`);
  }
  return body as MatchDto;
}

async function fetchTimeline(matchId: string): Promise<TimelineDto> {
  const { body, statusCode } = await riotFetch(
    REGIONAL_URL,
    `/lol/match/v5/matches/${encodeURIComponent(matchId)}/timeline`,
  );
  if (statusCode < 200 || statusCode >= 300) {
    throw new Error(`timeline_http_${statusCode}`);
  }
  return body as TimelineDto;
}

async function resolveMatchIdForPatch(matchIds: string[], patchLabel: string): Promise<string> {
  for (const matchId of matchIds) {
    const match = await fetchMatch(matchId);
    const gameVersion = String(match.info?.gameVersion ?? '');
    if (gameVersionMatchesPatch(gameVersion, patchLabel)) {
      return matchId;
    }
    await sleep(120);
  }
  return matchIds[0]!;
}

function resolvePatchStartTimestamp(patchLabel: string): number {
  try {
    return PatchResolver.getPatchByName(patchLabel).startTimestamp;
  } catch {
    const fallback = new Date();
    fallback.setUTCDate(fallback.getUTCDate() - 14);
    fallback.setUTCHours(0, 0, 0, 0);
    return Math.floor(fallback.getTime() / 1000);
  }
}

/**
 * Télécharge et remplace les 4 fixtures si le patch (major.minor) n'a pas encore été traité.
 */
async function runMatchIdsTypeParamCheck(): Promise<CheckMatchIdsTypeParamResult | undefined> {
  try {
    return await checkRiotMatchIdsTypeParamOptions({ notifyDiscord: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn('[ApiRiotFixtures] match ids type param check failed (non-blocking):', message);
    return undefined;
  }
}

export async function refreshApiRiotFixturesOnPatchChange(
  patchLabel: string,
): Promise<RefreshApiRiotFixturesResult> {
  const typeParamCheck = await runMatchIdsTypeParamCheck();

  const patch = normalizeGamePatchKey(patchLabel);
  if (!patch) {
    return { refreshed: false, reason: 'invalid_patch', typeParamCheck };
  }

  if (!riotConfig.apiKey?.startsWith('RGAPI-')) {
    return { refreshed: false, reason: 'missing_api_key', patch, typeParamCheck };
  }

  const previous = await readRefreshState();
  if (previous?.lastRefreshedPatch === patch) {
    return { refreshed: false, reason: 'already_refreshed_for_patch', patch, typeParamCheck };
  }

  const leagueEntries = await fetchLeagueExpPage();
  await sleep(120);

  const endTime = Math.floor(Date.now() / 1000);
  const startTime = resolvePatchStartTimestamp(patch);
  const { puuid, matchIds } = await findPuuidWithMatchIds(
    leagueEntries.map((entry) => String(entry.puuid ?? '')),
    (candidate) => fetchMatchIdsForPuuid(candidate, startTime, endTime),
  );
  await sleep(120);

  const matchId = await resolveMatchIdForPatch(matchIds, patch);
  const match = await fetchMatch(matchId);
  await sleep(120);
  const timeline = await fetchTimeline(matchId);

  await writeJsonFixture('league-exp.json', {
    route: '/lol/league-exp/v4/entries/{queue}/{tier}/{division}',
    args: {
      queue: 'RANKED_SOLO_5x5',
      tier: 'CHALLENGER',
      division: 'I',
      page: '1',
      riotRegion: PLATFORM,
    },
    response: leagueEntries,
  });

  await writeJsonFixture('matchs-list.json', {
    route: '/lol/match/v5/matches/by-puuid/{puuid}/ids',
    args: {
      puuid,
      queue: String(RANKED_SOLO_QUEUE),
      count: String(matchIds.length),
      start: '0',
      startTime: String(startTime),
      endTime: String(endTime),
      type: MATCH_IDS_TYPE_RANKED,
      riotRegion: PLATFORM,
    },
    response: matchIds,
  });

  await writeJsonFixture('match-id.json', {
    route: '/lol/match/v5/matches/{matchId}',
    args: {
      matchId,
      riotRegion: PLATFORM,
    },
    metadata: match.metadata ?? {},
    info: match.info ?? {},
  });

  await writeJsonFixture('timeline.json', {
    route: '/lol/match/v5/matches/{matchId}/timeline',
    args: {
      matchId,
      riotRegion: PLATFORM,
    },
    metadata: timeline.metadata ?? {},
    info: timeline.info ?? {},
  });

  const refreshedAt = new Date().toISOString();

  await writeRefreshState({
    lastRefreshedPatch: patch,
    refreshedAt,
    matchId,
  });

  let fieldDiff: { added: number; removed: number } | undefined;
  try {
    const registryResult = await updateFieldRegistryFromFixtures({
      patch,
      matchId,
      refreshedAt,
      notifyDiscord: true,
    });
    fieldDiff = {
      added: registryResult.diff.added.length,
      removed: registryResult.diff.removed.length,
    };
  } catch (registryError) {
    const message = registryError instanceof Error ? registryError.message : String(registryError);
    console.warn('[ApiRiotFixtures] field registry update failed (non-blocking):', message);
  }

  return { refreshed: true, patch, matchId, fieldDiff, typeParamCheck };
}
