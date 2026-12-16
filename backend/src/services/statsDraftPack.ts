/**
 * Draft (style draftgap) : mise en forme compacte des agrégats, sans I/O.
 * Tuples plutôt qu'objets : plusieurs dizaines de milliers de paires par réponse.
 */

import { patchEqualsSql } from '../stats/statsPatchQuery.js';

export const DRAFT_ROLES = ["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"] as const;

const ROLE_INDEX = new Map<string, number>(DRAFT_ROLES.map((r, i) => [r, i]));

type Num = number | string | bigint;

/** [championId, roleIndex, games, wins] */
export type DraftChampionTuple = [number, number, number, number];
/** [championId, roleIndex, otherId, otherRoleIndex, games, wins] — wins du premier champion. */
export type DraftPairTuple = [number, number, number, number, number, number];

export function packDraftChampions(
  rows: { champion_id: Num; role: string; games: Num; wins: Num }[],
): DraftChampionTuple[] {
  const out: DraftChampionTuple[] = [];
  for (const r of rows) {
    const role = ROLE_INDEX.get(r.role);
    if (role == null) continue;
    out.push([Number(r.champion_id), role, Number(r.games), Number(r.wins)]);
  }
  return out;
}

/**
 * Une direction par paire (la plus petite clé champion/rôle en premier). Allié : même résultat
 * des deux côtés. Ennemi : la direction inverse donne wins = games − wins.
 */
export function packDraftPairs(
  rows: { champion_id: Num; role: string; other_id: Num; other_role: string; games: Num; wins: Num }[],
  kind: "ally" | "enemy",
): DraftPairTuple[] {
  const out = new Map<string, DraftPairTuple>();
  for (const r of rows) {
    const role = ROLE_INDEX.get(r.role);
    const otherRole = ROLE_INDEX.get(r.other_role);
    if (role == null || otherRole == null) continue;
    const a = Number(r.champion_id);
    const b = Number(r.other_id);
    const games = Number(r.games);
    const wins = Number(r.wins);
    const swap = a > b || (a === b && role > otherRole);
    const t: DraftPairTuple = swap
      ? [b, otherRole, a, role, games, kind === "enemy" ? games - wins : wins]
      : [a, role, b, otherRole, games, wins];
    const key = `${t[0]}:${t[1]}:${t[2]}:${t[3]}`;
    if (!out.has(key)) out.set(key, t);
  }
  return [...out.values()];
}

export function draftPairSql(
  from: string,
  alias: string,
  otherIdCol: string,
  otherRoleCol: string,
  where: string,
  minGames: number,
): string {
  const a = alias;
  return `
    SELECT ${a}.champion_id, ${a}.role, ${a}.${otherIdCol} AS other_id, ${a}.${otherRoleCol} AS other_role,
      SUM(${a}.count_game)::bigint AS games, SUM(${a}.count_win)::bigint AS wins
    FROM ${from}
    WHERE ${where}
    GROUP BY ${a}.champion_id, ${a}.role, ${a}.${otherIdCol}, ${a}.${otherRoleCol}
    HAVING SUM(${a}.count_game) >= ${Math.max(1, Math.trunc(minGames))}
  `;
}

/** Patchs demandés (virgules ou paramètre répété) → `X.Y` uniques ; le reste est ignoré. */
export function draftVersions(value: string | string[] | null | undefined): string[] {
  const raw = (Array.isArray(value) ? value : value ? [value] : []).flatMap((v) => String(v).split(","));
  const out: string[] = [];
  for (const v of raw) {
    const m = /^\s*(\d+)\.(\d+)/.exec(v);
    if (!m) continue;
    const key = `${Number(m[1])}.${Number(m[2])}`;
    if (!out.includes(key)) out.push(key);
  }
  return out;
}

/** Plusieurs patchs : IN exact (une seule version passe par la partition). */
export function draftVersionsSql(alias: string, versions: string[]): string | null {
  if (versions.length < 2) return null;
  return patchEqualsSql(`${alias}.game_version`, versions);
}

/**
 * Tuples → colonnes (format « columns » de /api/stats/draft) : tri lexicographique,
 * 1re colonne en delta. Brotli : ~415 Ko → ~215 Ko sur un patch complet.
 */
export function toDraftColumns(tuples: readonly (readonly number[])[]): number[][] {
  if (!tuples.length) return [];
  const sorted = [...tuples].sort((x, y) => {
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i];
    return 0;
  });
  const width = sorted[0].length;
  const cols: number[][] = Array.from({ length: width }, () => new Array<number>(sorted.length));
  let prev = 0;
  sorted.forEach((t, r) => {
    cols[0][r] = t[0] - prev;
    prev = t[0];
    for (let c = 1; c < width; c++) cols[c][r] = t[c];
  });
  return cols;
}

export function draftDataToColumns<
  T extends { champions: readonly (readonly number[])[]; allies: readonly (readonly number[])[]; enemies: readonly (readonly number[])[] },
>(data: T): Omit<T, "champions" | "allies" | "enemies"> & { layout: "columns"; champions: number[][]; allies: number[][]; enemies: number[][] } {
  return {
    ...data,
    layout: "columns",
    champions: toDraftColumns(data.champions),
    allies: toDraftColumns(data.allies),
    enemies: toDraftColumns(data.enemies),
  };
}
