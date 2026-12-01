-- Items par slot d'achat (colonnes Item 1, Bottes, Item 2..5) par champion.
-- slot 0 = bottes T2/T3, 1..5 = légendaires complets par premier achat.
CREATE TABLE IF NOT EXISTS champion_item_order_stats (
  patch text NOT NULL,
  role lol_role NOT NULL,
  rank_tier lol_rank_tier NOT NULL,
  region lol_region NOT NULL,
  champion_id integer NOT NULL,
  champion_transform smallint NOT NULL DEFAULT 0,
  otp boolean NOT NULL DEFAULT false,
  slot smallint NOT NULL,
  item_id integer NOT NULL,
  count_game integer NOT NULL DEFAULT 0,
  count_win integer NOT NULL DEFAULT 0,
  sum_timestamp_ms bigint NOT NULL DEFAULT 0,
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  PRIMARY KEY (patch, role, rank_tier, region, champion_id, champion_transform, otp, slot, item_id)
) PARTITION BY LIST (patch);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS champion_item_order_stats_p_default PARTITION OF champion_item_order_stats DEFAULT;
