/** Duo : part minimale des parties de CHAQUE joueur passées dans la même équipe. */
export const DUO_MIN_SHARE = 0.1;
/** Duo : nombre minimal de parties ensemble (évite le bruit des petits échantillons). */
export const DUO_MIN_GAMES = 3;
/** Un duo sans partie commune depuis ce délai est oublié. */
export const DUO_RETENTION_DAYS = 90;

/** Règles des duos éditées depuis Gestion > Data. */
export interface DuoSettings {
  /** Parties ensemble minimum. */
  minGames: number;
  /** Part minimale (%) des parties de CHAQUE joueur passées ensemble. */
  minSharePct: number;
  /** Duo oublié sans partie commune depuis ce nombre de jours (fenêtre de comptage). */
  retentionDays: number;
  /** Duo perdu si un des joueurs a joué plus de X parties sans l'autre depuis leur dernière ensemble ; 0 = désactivé. */
  maxGamesApart: number;
}

export const DEFAULT_DUO_SETTINGS: DuoSettings = {
  minGames: DUO_MIN_GAMES,
  minSharePct: DUO_MIN_SHARE * 100,
  retentionDays: DUO_RETENTION_DAYS,
  maxGamesApart: 0,
};

/** Bornes (entiers) des réglages duo. */
export const DUO_SETTINGS_BOUNDS: Record<keyof DuoSettings, { min: number; max: number }> = {
  minGames: { min: 2, max: 50 },
  minSharePct: { min: 1, max: 100 },
  retentionDays: { min: 7, max: 365 },
  maxGamesApart: { min: 0, max: 500 },
};

export interface DuoCandidateRow {
  puuid: string;
  region: string;
  partners: string[];
}

export function isDuoPair(gamesTogether: number, gamesA: number, gamesB: number): boolean {
  if (gamesTogether < DUO_MIN_GAMES) return false;
  return gamesTogether >= DUO_MIN_SHARE * gamesA && gamesTogether >= DUO_MIN_SHARE * gamesB;
}

export function orderPair(x: string, y: string): [string, string] {
  return x < y ? [x, y] : [y, x];
}

/**
 * Garde l'ordre d'entrée, retire doublons et joueurs dont un partenaire de duo
 * est déjà retenu dans ce lot ou déjà pollé aujourd'hui (`polledToday`).
 */
export function selectDuoSafeBatch<T extends DuoCandidateRow>(
  rows: T[],
  limit: number,
  polledToday: ReadonlySet<string>,
): T[] {
  const taken = new Set<string>();
  const out: T[] = [];
  for (const row of rows) {
    if (out.length >= limit) break;
    if (taken.has(row.puuid)) continue;
    if (row.partners.some((p) => taken.has(p) || polledToday.has(p))) continue;
    taken.add(row.puuid);
    out.push(row);
  }
  return out;
}
