/**
 * Charge réelle de la clé = bucket app le plus chargé pour une fenêtre.
 * Le tracker expose aussi un hôte `default` vide (0 %) lu en premier :
 * le prendre faisait croire au tuner que la clé était inutilisée.
 */
export function busiestAppBucket<T extends { bucketId: string }>(
  buckets: readonly T[],
  windowMs: number,
  pctOf: (bucket: T) => number,
): T | undefined {
  const suffix = `:${windowMs}`;
  let best: T | undefined;
  for (const bucket of buckets) {
    if (!bucket.bucketId.startsWith('app:') || !bucket.bucketId.endsWith(suffix)) continue;
    if (!best || pctOf(bucket) > pctOf(best)) best = bucket;
  }
  return best;
}
