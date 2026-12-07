/** Laisse passer un log au plus une fois par `intervalMs` et par clé. */
export class IntervalGate {
  private readonly last = new Map<string, number>();
  constructor(private readonly intervalMs: number) {}

  allow(key: string, nowMs: number = Date.now()): boolean {
    const prev = this.last.get(key);
    if (prev !== undefined && nowMs - prev < this.intervalMs) return false;
    this.last.set(key, nowMs);
    return true;
  }
}

/** Laisse passer un log seulement quand la signature d'une clé change. */
export class ChangeGate {
  private readonly last = new Map<string, string>();

  changed(key: string, signature: string): boolean {
    if (this.last.get(key) === signature) return false;
    this.last.set(key, signature);
    return true;
  }
}
