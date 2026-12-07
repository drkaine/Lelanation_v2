/**
 * Cache « stale-while-revalidate » : une fois chargée, la valeur est rendue tout de suite ;
 * périmée, elle est rechargée en fond (un seul rechargement à la fois, échec = valeur gardée).
 */
export class StaleWhileRevalidate<T> {
  private entry: { at: number; value: T } | null = null;
  private inflight: Promise<T> | null = null;

  constructor(
    private readonly load: () => Promise<T>,
    private readonly ttlMs: () => number,
  ) {}

  async get(now: number = Date.now()): Promise<T> {
    if (!this.entry) return this.refresh(now);
    if (now - this.entry.at >= this.ttlMs()) {
      this.refresh(now).catch(() => undefined);
    }
    return this.entry.value;
  }

  private refresh(now: number): Promise<T> {
    if (this.inflight) return this.inflight;
    const run = this.load()
      .then((value) => {
        this.entry = { at: now, value };
        return value;
      })
      .finally(() => {
        this.inflight = null;
      });
    this.inflight = run;
    return run;
  }
}
