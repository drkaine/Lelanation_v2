/**
 * Compteurs objectifs `champion_stats` (`count_*`) depuis les tables normalisées
 * (chemin agrégation sans timeline). Sources :
 * - challenges Riot de `participants` (kills/takedowns dragon, baron, herald, tourelles, inhibiteurs) ;
 * - `teams.objective_outcome_histogram` (tueur par objectif : élément du drake, elder, herald, horde) ;
 * - `teams.have_soul` / `soul_type`.
 * Limites : pas d'assists par élément de drake, elder ni horde (aucune source en base).
 */
import { addChampionObjectiveKillBuckets } from "../parsers/champion-stats-timeline-objectives.js";

type Row = Record<string, unknown>;

const DRAKE_ELEMENTS = ["earth", "water", "wind", "fire", "hextec", "chem"] as const;

function n(v: unknown): number {
  const x = typeof v === "number" ? v : Number(v);
  return Number.isFinite(x) ? Math.trunc(x) : 0;
}

function histogramEntries(raw: unknown): Array<{ objective_type?: unknown; champion_id_initiator?: unknown }> {
  let v = raw;
  if (typeof v === "string") {
    try {
      v = JSON.parse(v);
    } catch {
      return [];
    }
  }
  return Array.isArray(v) ? v : [];
}

function killsByObjective(championId: number, team: Row | undefined): Map<string, number> {
  const out = new Map<string, number>();
  if (championId <= 0 || !team) return out;
  for (const e of histogramEntries(team.objective_outcome_histogram)) {
    if (n(e?.champion_id_initiator) !== championId) continue;
    const type = String(e?.objective_type ?? "");
    out.set(type, (out.get(type) ?? 0) + 1);
  }
  return out;
}

export function normalizedObjectiveCounts(row: Row, team: Row | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  const win = row.win === true;
  const kills = killsByObjective(n(row.champion_id), team);

  const put = (key: string, kill: number, assist: number | null) => {
    out[`count_${key}_kill`] = kill;
    if (assist !== null) out[`count_${key}_assist`] = assist;
    if (win) out[`count_${key}_involved_win`] = kill + (assist ?? 0);
  };
  const split = (killCol: string, takedownCol: string): [number, number] => {
    const k = n(row[killCol]);
    return [k, Math.max(0, n(row[takedownCol]) - k)];
  };

  put("dragon", ...split("dragon_kills", "dragon_takedowns"));
  put("tower", ...split("turret_kills", "turret_takedowns"));
  put("inhibitor", ...split("inhibitor_kills", "inhibitor_takedowns"));
  put("elder", kills.get("elder_drake") ?? 0, null);
  put("horde", kills.get("horde") ?? 0, null);
  const heraldKill = kills.get("rift_herald") ?? 0;
  put("rift_herald", heraldKill, Math.max(0, n(row.rift_herald_takedowns) - heraldKill));

  const [baronKill, baronAssist] = split("baron_kills", "baron_takedowns");
  out.sum_baron_kills = baronKill;
  out.count_baron_assist = baronAssist;
  if (win) out.count_baron_involved_win = baronKill + baronAssist;

  for (const el of DRAKE_ELEMENTS) {
    const k = kills.get(`${el}_drake`) ?? 0;
    if (k > 0) out[`count_${el}_drake_kill`] = k;
  }
  const soul = String(team?.soul_type ?? "").trim().toLowerCase();
  if (team?.have_soul === true && (DRAKE_ELEMENTS as readonly string[]).includes(soul)) {
    out[`count_${soul}_soul`] = 1;
  }

  addChampionObjectiveKillBuckets(out);
  return out;
}
