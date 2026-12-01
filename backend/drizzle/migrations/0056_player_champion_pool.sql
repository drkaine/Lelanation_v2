-- Pool de champions par joueur et par patch : historique long (survit à la purge de
-- `participants`), source du calcul OTP par champion. Alimenté à l'agrégation.
CREATE TABLE IF NOT EXISTS player_champion_pool (
  puuid varchar(78) NOT NULL,
  champion_id integer NOT NULL,
  patch text NOT NULL,
  region text NOT NULL,
  games integer NOT NULL DEFAULT 0,
  wins integer NOT NULL DEFAULT 0,
  last_game_at timestamptz NOT NULL,
  PRIMARY KEY (puuid, champion_id, patch)
);
CREATE INDEX IF NOT EXISTS idx_player_champion_pool_patch ON player_champion_pool (patch);

-- Amorçage depuis les matchs encore présents.
INSERT INTO player_champion_pool (puuid, champion_id, patch, region, games, wins, last_game_at)
SELECT pa.puuid, pa.champion_id, m.patch,
  (array_agg(m.region ORDER BY m.game_date DESC))[1],
  count(*)::int, count(*) FILTER (WHERE pa.win)::int, max(m.game_date)::timestamptz
FROM participants pa JOIN matchs m ON m.riot_match_id = pa.riot_match_id
WHERE pa.puuid IS NOT NULL AND pa.puuid <> '' AND pa.champion_id > 0
GROUP BY pa.puuid, pa.champion_id, m.patch
ON CONFLICT (puuid, champion_id, patch) DO NOTHING;

-- OTP par champion : un joueur peut être OTP sur un champion précis.
-- Contenu recalculé par le cron (03:30) ou l'admin Gestion > OTP.
TRUNCATE otp_players;
ALTER TABLE otp_players ADD COLUMN IF NOT EXISTS champion_id integer NOT NULL;
ALTER TABLE otp_players DROP CONSTRAINT IF EXISTS otp_players_pkey;
ALTER TABLE otp_players ADD CONSTRAINT otp_players_pkey PRIMARY KEY (puuid, champion_id);
