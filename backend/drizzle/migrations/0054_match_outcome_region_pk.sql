-- match_outcome_stats : la région manquait dans la clé (0052). Un seul compteur par
-- (patch, rank_tier, otp) prenait la région du dernier match → filtre région faux.
-- Clé (patch, rank_tier, region, otp). L'existant est réparti par région au prorata
-- des parties de champion_stats (même patch/rang) ; le reste de l'arrondi est redistribué
-- pour conserver le total de matchs par (patch, rank_tier, otp).
LOCK TABLE match_outcome_stats IN ACCESS EXCLUSIVE MODE;
--> statement-breakpoint
CREATE TEMP TABLE mos_old ON COMMIT DROP AS SELECT * FROM match_outcome_stats;
--> statement-breakpoint
CREATE TEMP TABLE mos_share ON COMMIT DROP AS
  SELECT patch, rank_tier, region, SUM(count_game)::numeric AS games
  FROM champion_stats
  WHERE patch IN (SELECT DISTINCT patch FROM mos_old)
  GROUP BY patch, rank_tier, region
  HAVING SUM(count_game) > 0;
--> statement-breakpoint
DELETE FROM match_outcome_stats;
--> statement-breakpoint
ALTER TABLE match_outcome_stats DROP CONSTRAINT IF EXISTS match_outcome_stats_pkey;
--> statement-breakpoint
ALTER TABLE match_outcome_stats ADD CONSTRAINT match_outcome_stats_pkey PRIMARY KEY (patch, rank_tier, region, otp);
--> statement-breakpoint
INSERT INTO match_outcome_stats (patch, rank_tier, region, otp, count_match, updated_at)
WITH w AS (
  SELECT o.patch, o.rank_tier, o.otp, o.count_match, o.updated_at,
         COALESCE(s.region, o.region) AS region,
         COALESCE(s.games / SUM(s.games) OVER (PARTITION BY o.patch, o.rank_tier, o.otp), 1) AS share
  FROM mos_old o
  LEFT JOIN mos_share s ON s.patch = o.patch AND s.rank_tier = o.rank_tier
), r AS (
  SELECT *, FLOOR(count_match * share)::int AS base,
         count_match * share - FLOOR(count_match * share) AS frac
  FROM w
), k AS (
  SELECT *,
         count_match - SUM(base) OVER (PARTITION BY patch, rank_tier, otp) AS rest,
         row_number() OVER (PARTITION BY patch, rank_tier, otp ORDER BY frac DESC, region) AS rn
  FROM r
)
SELECT patch, rank_tier, region, otp,
       base + CASE WHEN rn <= rest THEN 1 ELSE 0 END,
       updated_at
FROM k
WHERE base + CASE WHEN rn <= rest THEN 1 ELSE 0 END > 0;
