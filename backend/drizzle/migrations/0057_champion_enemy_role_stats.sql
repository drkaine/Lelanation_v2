-- Draft : affrontements croisés champion × chacun des 5 ennemis, rôles des deux côtés
-- (champion_vs_stats ne garde que l'adversaire de lane). Alimenté à l'agrégation.
-- Les patchs déjà agrégés ne sont pas rétro-remplis (bruts purgés) : données à partir du déploiement.
CREATE TABLE IF NOT EXISTS champion_enemy_role_stats (
  patch TEXT NOT NULL,
  rank_tier TEXT NOT NULL,
  region TEXT NOT NULL,
  champion_id INTEGER NOT NULL,
  role TEXT NOT NULL,
  enemy_champion_id INTEGER NOT NULL,
  enemy_role TEXT NOT NULL,
  otp BOOLEAN NOT NULL DEFAULT false,
  count_game INTEGER NOT NULL DEFAULT 0,
  count_win INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (patch, rank_tier, region, champion_id, role, enemy_champion_id, enemy_role, otp)
) PARTITION BY LIST (patch);
CREATE TABLE IF NOT EXISTS champion_enemy_role_stats_p_default PARTITION OF champion_enemy_role_stats DEFAULT;
