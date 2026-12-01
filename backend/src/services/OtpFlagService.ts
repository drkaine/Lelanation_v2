/**
 * Flag OTP : catégorie statistique, jamais exposée par joueur.
 * Un joueur est OTP sur un champion si sa part de parties sur ce champion atteint le seuil
 * (réglages Gestion > OTP) sur les N derniers patchs, avec un minimum de parties.
 * Source : `player_champion_pool` (historique par patch, survit à la purge de `participants`).
 * Recalcul nocturne dans `otp_players (puuid, champion_id)`. Le flag d'un match est figé à
 * son agrégation : un joueur qui change de champion n'est plus OTP sur les matchs suivants.
 */
import { sql } from '../db/client.js';
import type { OtpSettings } from './OtpSettingsService.js';

export interface PlayerChampionShare {
  games: number;
  topChampionGames: number;
}

export function isOtpPlayer(share: PlayerChampionShare, settings: OtpSettings): boolean {
  return share.games >= settings.minGames && share.topChampionGames >= (settings.thresholdPct / 100) * share.games;
}

/** Requête de recalcul : $1 = part (0-1, float8), $2 = minimum de parties, $3 = fenêtre de patchs. */
export function otpFlagsSql(settings: OtpSettings): { text: string; values: [number, number, number] } {
  const text = `
    WITH recent AS (
      SELECT patch FROM (SELECT DISTINCT patch FROM player_champion_pool) d
      ORDER BY string_to_array(patch, '.')::int[] DESC
      LIMIT $3
    ), counts AS (
      SELECT pool.puuid, pool.champion_id, sum(pool.games)::int AS n
      FROM player_champion_pool pool
      JOIN recent r ON r.patch = pool.patch
      GROUP BY pool.puuid, pool.champion_id
    ), per_player AS (
      SELECT puuid, champion_id, n,
        sum(n) OVER (PARTITION BY puuid)::int AS games
      FROM counts
    )
    INSERT INTO otp_players (puuid, champion_id, games, top_champion_games, computed_at)
    SELECT puuid, champion_id, games, n, now()
    FROM per_player
    WHERE games >= $2 AND n >= $1::float8 * games`;
  return { text, values: [settings.thresholdPct / 100, settings.minGames, settings.patchWindow] };
}

/** Clé d'un flag OTP : un joueur sur un champion. */
export const otpKey = (puuid: string, championId: number): string => `${puuid}:${championId}`;

interface FlaggableParticipant {
  puuid: string;
  championId: number;
  teamId: 100 | 200;
  otp?: boolean;
}

interface FlaggableTeamStats {
  otp?: boolean;
  otpTeam100?: boolean;
  otpTeam200?: boolean;
}

/** Participant : OTP sur le champion joué. Équipe : au moins un OTP dans l'équipe. Match : au moins un OTP. */
export function applyOtpFlags(
  payload: { participants: FlaggableParticipant[]; teamStats: FlaggableTeamStats },
  otpKeys: ReadonlySet<string>,
): void {
  for (const p of payload.participants) p.otp = otpKeys.has(otpKey(p.puuid, p.championId));
  const team = (id: 100 | 200) => payload.participants.some((p) => p.teamId === id && p.otp === true);
  payload.teamStats.otpTeam100 = team(100);
  payload.teamStats.otpTeam200 = team(200);
  payload.teamStats.otp = payload.teamStats.otpTeam100 || payload.teamStats.otpTeam200;
}

/** Flags OTP des joueurs d'un match (lecture `otp_players`), clés `otpKey`. */
export async function loadOtpKeys(puuids: string[]): Promise<Set<string>> {
  if (puuids.length === 0) return new Set();
  const rows = await sql<{ puuid: string; champion_id: number }[]>`
    SELECT puuid, champion_id FROM otp_players WHERE puuid = ANY(${puuids})`;
  return new Set(rows.map((r) => otpKey(r.puuid, Number(r.champion_id))));
}

/** Recalcul nocturne : remplace tous les flags. Renvoie le nombre de joueurs OTP. */
export async function recomputeOtpFlags(settings: OtpSettings): Promise<number> {
  const { text, values } = otpFlagsSql(settings);
  return sql.begin(async (tx) => {
    await tx.unsafe('DELETE FROM otp_players');
    const res = await tx.unsafe(text, values);
    return res.count;
  });
}
