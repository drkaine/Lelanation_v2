/**
 * Agrégat des affrontements croisés (draft) : chaque champion contre chacun des 5 ennemis,
 * rôles des deux côtés. `champion_vs_stats` ne garde que l'adversaire de lane.
 * Pur, sans I/O : testable hors worker.
 */
import type { ParsedParticipantDto } from "../dto/match.dto.js";

export interface EnemyRoleRow {
  patch: string;
  rankTier: string;
  region: string;
  championId: number;
  role: string;
  enemyChampionId: number;
  enemyRole: string;
  otp: boolean;
  countGame: number;
  countWin: number;
}

const TABLE = "champion_enemy_role_stats";
const COLS = [
  "patch", "rank_tier", "region", "champion_id", "role",
  "enemy_champion_id", "enemy_role", "otp", "count_game", "count_win",
] as const;

const valid = (p: ParsedParticipantDto): boolean => p.championId > 0 && Boolean(p.role);

export function buildEnemyRoleRows(participants: ParsedParticipantDto[]): EnemyRoleRow[] {
  const ok = participants.filter(valid);
  const rows = new Map<string, EnemyRoleRow>();
  for (const me of ok) {
    for (const enemy of ok) {
      if (enemy.matchId !== me.matchId || enemy.teamId === me.teamId) continue;
      const otp = me.otp === true;
      const key = [me.patch, me.rankTier, me.region, me.championId, me.role, enemy.championId, enemy.role, otp].join("\u0001");
      const win = me.win ? 1 : 0;
      const existing = rows.get(key);
      if (existing) {
        existing.countGame += 1;
        existing.countWin += win;
      } else {
        rows.set(key, {
          patch: me.patch,
          rankTier: me.rankTier,
          region: me.region,
          championId: me.championId,
          role: me.role,
          enemyChampionId: enemy.championId,
          enemyRole: enemy.role,
          otp,
          countGame: 1,
          countWin: win,
        });
      }
    }
  }
  return [...rows.values()];
}

export function buildEnemyRoleUpsert(rows: EnemyRoleRow[]): { query: string; params: unknown[] } | null {
  if (rows.length === 0) return null;
  const params: unknown[] = [];
  const tuples = rows.map((r) => {
    const start = params.length;
    params.push(r.patch, r.rankTier, r.region, r.championId, r.role, r.enemyChampionId, r.enemyRole, r.otp, r.countGame, r.countWin);
    return `(${COLS.map((_, i) => `$${start + i + 1}`).join(", ")})`;
  });
  const query =
    `INSERT INTO ${TABLE} (${COLS.join(", ")}) VALUES ${tuples.join(", ")} ` +
    `ON CONFLICT (patch, rank_tier, region, champion_id, role, enemy_champion_id, enemy_role, otp) DO UPDATE SET ` +
    `count_game = ${TABLE}.count_game + EXCLUDED.count_game, ` +
    `count_win = ${TABLE}.count_win + EXCLUDED.count_win, ` +
    `updated_at = NOW()`;
  return { query, params };
}
