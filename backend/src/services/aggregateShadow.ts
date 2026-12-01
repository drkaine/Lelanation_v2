/**
 * Réagrégation complète dans des tables fantômes (schéma agg_shadow), hors verrou d'agrégation :
 * le batch du poller continue d'écrire dans public pendant la construction. Sous le verrou, une
 * passe de rattrapage (matchs agrégés entre-temps dans public) puis la bascule : tables échangées
 * par SET SCHEMA dans une transaction (renommage, pas de copie : ~2,4 Go d'agrégats).
 */
import type { Sql } from "postgres";
import type { LockResult } from "./aggregationLock.js";

export const SHADOW_SCHEMA = "agg_shadow";
const OLD_SCHEMA = "agg_old";

export interface AggregateTableCatalog {
  name: string;
  /** `pg_get_partkeydef` ; null = table simple. */
  partitionKey: string | null;
  /** Colonnes insérables (hors colonnes générées), dans l'ordre de la table. */
  columns: string[];
  partitions: { name: string; bound: string }[];
  /** Contraintes clé primaire / unique / exclusion (`pg_get_constraintdef`). */
  constraints: { name: string; def: string }[];
  /** Index hors contraintes, `indexdef` de pg_indexes (schéma public). */
  indexes: { name: string; def: string }[];
}

const IDENT = /^[a-z_][a-z0-9_]*$/;

function ident(name: string): string {
  if (!IDENT.test(name)) throw new Error(`invalid identifier: ${name}`);
  return name;
}

/** Colonne quotée : certaines portent un nom réservé (`order` dans item_tier_daily_snapshots). */
function column(name: string): string {
  return `"${ident(name)}"`;
}

/** DDL des tables fantômes : mêmes colonnes, partitions, contraintes et noms d'index que public. */
export function buildShadowDdl(tables: readonly AggregateTableCatalog[]): string[] {
  const ddl = [`DROP SCHEMA IF EXISTS ${SHADOW_SCHEMA} CASCADE`, `CREATE SCHEMA ${SHADOW_SCHEMA}`];
  for (const t of tables) {
    const name = ident(t.name);
    const shadow = `${SHADOW_SCHEMA}.${name}`;
    const partitionBy = t.partitionKey ? ` PARTITION BY ${t.partitionKey}` : "";
    ddl.push(`CREATE TABLE ${shadow} (LIKE public.${name} INCLUDING ALL EXCLUDING INDEXES)${partitionBy}`);
    for (const p of t.partitions) {
      ddl.push(`CREATE TABLE ${SHADOW_SCHEMA}.${ident(p.name)} PARTITION OF ${shadow} ${p.bound}`);
    }
    for (const c of t.constraints) {
      ddl.push(`ALTER TABLE ${shadow} ADD CONSTRAINT ${ident(c.name)} ${c.def}`);
    }
    for (const i of t.indexes) {
      ident(i.name);
      ddl.push(i.def.replace(new RegExp(` ON (ONLY )?public\\.${name} `), ` ON ${shadow} `));
    }
  }
  return ddl;
}

const FROZEN = `${SHADOW_SCHEMA}._frozen_patches`;

/**
 * Patchs figés : moins de matchs bruts que de matchs agrégés (rétention, purge) ou aucun brut.
 * Leurs agrégats sont recopiés tels quels dans les fantômes, et leurs matchs (bruts restants
 * et purgés) marqués agrégés : la réagrégation ne les recompte pas et ne les perd pas.
 */
export function buildPreserveFrozenSql(tables: readonly AggregateTableCatalog[]): string[] {
  const out = [
    `CREATE TABLE ${FROZEN} AS SELECT a.patch FROM ` +
      `(SELECT patch, SUM(count_match) AS n FROM public.match_outcome_stats GROUP BY patch) a ` +
      `LEFT JOIN (SELECT patch, COUNT(*) AS n FROM public.matchs GROUP BY patch) r USING (patch) ` +
      `WHERE COALESCE(r.n, 0) < a.n`,
  ];
  for (const t of tables) {
    const name = ident(t.name);
    const cols = t.columns.map(column).join(", ");
    if (t.columns.includes("patch")) {
      out.push(
        `INSERT INTO ${SHADOW_SCHEMA}.${name} (${cols}) SELECT ${cols} FROM public.${name} ` +
          `WHERE patch IN (SELECT patch FROM ${FROZEN})`,
      );
    } else if (name === "match_aggregated") {
      out.push(
        `INSERT INTO ${SHADOW_SCHEMA}.${name} (${cols}) SELECT ${cols} FROM public.${name} a WHERE NOT EXISTS ` +
          `(SELECT 1 FROM public.matchs m WHERE m.riot_match_id = a.riot_match_id ` +
          `AND m.patch NOT IN (SELECT patch FROM ${FROZEN}))`,
      );
    }
  }
  return out;
}

/** Bascule (une transaction) : anciennes tables vers agg_old, fantômes vers public, anciennes supprimées. */
export function buildSwapDdl(tables: readonly AggregateTableCatalog[]): string[] {
  const ddl = [`DROP SCHEMA IF EXISTS ${OLD_SCHEMA} CASCADE`, `CREATE SCHEMA ${OLD_SCHEMA}`];
  for (const t of tables) {
    const names = [ident(t.name), ...t.partitions.map((p) => ident(p.name))];
    for (const n of names) ddl.push(`ALTER TABLE public.${n} SET SCHEMA ${OLD_SCHEMA}`);
    for (const n of names) ddl.push(`ALTER TABLE ${SHADOW_SCHEMA}.${n} SET SCHEMA public`);
  }
  ddl.push(`DROP SCHEMA ${OLD_SCHEMA} CASCADE`, `DROP SCHEMA ${SHADOW_SCHEMA} CASCADE`);
  return ddl;
}

/** Structure des tables d'agrégats dans public (catalogue Postgres). */
export async function loadAggregateCatalog(
  db: Sql,
  tables: readonly string[],
): Promise<AggregateTableCatalog[]> {
  const rows = await db<
    {
      name: string;
      partition_key: string | null;
      columns: string[];
      partitions: { name: string; bound: string }[];
      constraints: { name: string; def: string }[];
      indexes: { name: string; def: string }[];
    }[]
  >`
    SELECT c.relname AS name,
      CASE WHEN c.relkind = 'p' THEN pg_get_partkeydef(c.oid) END AS partition_key,
      (SELECT json_agg(a.attname ORDER BY a.attnum) FROM pg_attribute a
        WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = '') AS columns,
      COALESCE((SELECT json_agg(json_build_object('name', ch.relname, 'bound', pg_get_expr(ch.relpartbound, ch.oid)))
        FROM pg_inherits h JOIN pg_class ch ON ch.oid = h.inhrelid WHERE h.inhparent = c.oid), '[]') AS partitions,
      COALESCE((SELECT json_agg(json_build_object('name', k.conname, 'def', pg_get_constraintdef(k.oid)))
        FROM pg_constraint k WHERE k.conrelid = c.oid AND k.contype IN ('p', 'u', 'x')), '[]') AS constraints,
      COALESCE((SELECT json_agg(json_build_object('name', ic.relname, 'def', pg_get_indexdef(ix.indexrelid)))
        FROM pg_index ix JOIN pg_class ic ON ic.oid = ix.indexrelid
        WHERE ix.indrelid = c.oid
          AND NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conindid = ix.indexrelid)), '[]') AS indexes
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = ANY(${[...tables]}::text[])
  `;
  if (rows.length !== tables.length) {
    const found = new Set(rows.map((r) => r.name));
    throw new Error(`aggregate tables missing: ${tables.filter((t) => !found.has(t)).join(", ")}`);
  }
  return rows.map((r) => ({
    name: r.name,
    partitionKey: r.partition_key,
    columns: r.columns,
    partitions: r.partitions,
    constraints: r.constraints,
    indexes: r.indexes,
  }));
}

export interface PassResult {
  candidates: number;
  aggregated: number;
  skippedNotReady: number;
  failed: number;
}

export interface ShadowReaggregationDeps {
  batchLimit: number;
  setupShadow(): Promise<void>;
  /** Une passe de batch d'agrégation écrite dans les tables fantômes. */
  runShadowPass(): Promise<PassResult>;
  withLock<T>(fn: (renew: () => Promise<boolean>) => Promise<T>): Promise<LockResult<T>>;
  swap(): Promise<void>;
  dropShadow(): Promise<void>;
  onPass?(line: string): void;
}

/** Renvoie le nombre de matchs agrégés (construction + rattrapage). */
export async function runShadowReaggregation(d: ShadowReaggregationDeps): Promise<number> {
  let pass = 0;
  const drain = async (renew?: () => Promise<boolean>): Promise<number> => {
    let total = 0;
    for (;;) {
      pass += 1;
      await renew?.();
      const r = await d.runShadowPass();
      total += r.aggregated;
      d.onPass?.(
        `pass=${pass} candidates=${r.candidates} aggregated=${r.aggregated} ` +
          `skipped_not_ready=${r.skippedNotReady} failed=${r.failed}${renew ? " locked" : ""}`,
      );
      if (r.candidates < d.batchLimit) return total;
    }
  };

  let swapped = false;
  try {
    await d.setupShadow();
    const built = await drain();
    const res = await d.withLock(async (renew) => {
      const caughtUp = await drain(renew);
      await d.swap();
      swapped = true;
      return caughtUp;
    });
    if (!res.ran) throw new Error("aggregation_lock_busy");
    return built + res.value;
  } finally {
    if (!swapped) await d.dropShadow();
  }
}
