import type { ParsedParticipantDto } from "../dto/match.dto.js";

/**
 * Pool de champions par joueur et par patch (historique long, indépendant de la purge
 * de `participants`). Source du calcul OTP par champion.
 */
export const PLAYER_CHAMPION_POOL_TABLE = "player_champion_pool";

export type PlayerChampionPoolRow = {
  puuid: string;
  championId: number;
  patch: string;
  region: string;
  games: number;
  wins: number;
  lastGameAt: number;
};

type PoolSource = Pick<
  ParsedParticipantDto,
  "puuid" | "championId" | "win" | "gameEndTimestamp" | "region" | "patch"
>;

export function playerChampionPoolRows(participants: PoolSource[]): PlayerChampionPoolRow[] {
  const byKey = new Map<string, PlayerChampionPoolRow>();
  for (const pa of participants) {
    if (!pa.puuid || !pa.patch || !(pa.championId > 0)) continue;
    const key = `${pa.puuid}\u0001${pa.championId}\u0001${pa.patch}`;
    const ts = Number(pa.gameEndTimestamp) || 0;
    const row = byKey.get(key);
    if (!row) {
      byKey.set(key, {
        puuid: pa.puuid,
        championId: pa.championId,
        patch: pa.patch,
        region: pa.region,
        games: 1,
        wins: pa.win ? 1 : 0,
        lastGameAt: ts,
      });
      continue;
    }
    row.games += 1;
    row.wins += pa.win ? 1 : 0;
    if (ts >= row.lastGameAt) {
      row.lastGameAt = ts;
      row.region = pa.region;
    }
  }
  return [...byKey.values()];
}

const T = PLAYER_CHAMPION_POOL_TABLE;
const COLS = ["puuid", "champion_id", "patch", "region", "games", "wins", "last_game_at"];

export function buildPlayerChampionPoolUpsert(
  rows: PlayerChampionPoolRow[],
): { query: string; params: unknown[] } | null {
  if (rows.length === 0) return null;
  const params: unknown[] = [];
  const tuples = rows.map((r) => {
    const start = params.length;
    params.push(r.puuid, r.championId, r.patch, r.region, r.games, r.wins, new Date(r.lastGameAt));
    return `(${COLS.map((_, i) => `$${start + i + 1}`).join(", ")})`;
  });
  const query =
    `INSERT INTO ${T} (${COLS.join(", ")}) VALUES ${tuples.join(", ")} ` +
    `ON CONFLICT (puuid, champion_id, patch) DO UPDATE SET ` +
    `games = ${T}.games + EXCLUDED.games, ` +
    `wins = ${T}.wins + EXCLUDED.wins, ` +
    `region = CASE WHEN EXCLUDED.last_game_at >= ${T}.last_game_at THEN EXCLUDED.region ELSE ${T}.region END, ` +
    `last_game_at = GREATEST(${T}.last_game_at, EXCLUDED.last_game_at)`;
  return { query, params };
}

/**
 * Upsert du pool pour un match agrégé. Rien pendant une réagrégation (client fantôme) :
 * le pool est un historique long, rejouer les matchs le compterait deux fois.
 */
export function playerChampionPoolUpsertFor(
  participants: PoolSource[],
  opts: { shadowPass: boolean },
): { query: string; params: unknown[] } | null {
  if (opts.shadowPass) return null;
  return buildPlayerChampionPoolUpsert(playerChampionPoolRows(participants));
}
