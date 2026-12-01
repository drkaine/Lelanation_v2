/**
 * Reconstruit champion_item_order_stats depuis les matchs bruts déjà agrégés.
 * Nécessaire car la réagrégation recopie les patchs figés (bruts partiellement purgés)
 * sans les recalculer : une table d'agrégat ajoutée après coup y resterait vide.
 */
export type ItemOrderBackfillDeps = {
  pageSize: number;
  setup: () => Promise<void>;
  listIds: (after: string | null, limit: number) => Promise<string[]>;
  processIds: (ids: string[]) => Promise<number>;
  swap: () => Promise<void>;
  drop: () => Promise<void>;
  withLock: <T>(
    fn: (renew: () => Promise<boolean>) => Promise<T>,
  ) => Promise<{ ran: boolean; value?: T }>;
  onPage?: (line: string) => void;
};

/** Sous le verrou d'agrégation : fantôme, pages par curseur, bascule. Renvoie le nombre de matchs traités. */
export async function runItemOrderBackfill(
  d: ItemOrderBackfillDeps,
): Promise<number> {
  const res = await d.withLock(async (renew) => {
    let swapped = false;
    try {
      await d.setup();
      let total = 0;
      let after: string | null = null;
      for (;;) {
        await renew();
        const ids = await d.listIds(after, d.pageSize);
        if (ids.length === 0) break;
        total += await d.processIds(ids);
        after = ids[ids.length - 1];
        d.onPage?.(`processed=${total} last=${after}`);
        if (ids.length < d.pageSize) break;
      }
      await d.swap();
      swapped = true;
      return total;
    } finally {
      if (!swapped) await d.drop();
    }
  });
  if (!res.ran) throw new Error("aggregation_lock_busy");
  return res.value as number;
}
