import { describe, expect, it, vi } from 'vitest';
import { StaleWhileRevalidate } from '../../../../src/observability/poller-metrics/staleWhileRevalidate.js';

describe('StaleWhileRevalidate : requête lente jamais sur le chemin du snapshot une fois chargée', () => {
  it('1er appel : attend la valeur', async () => {
    const load = vi.fn().mockResolvedValue(1);
    const cache = new StaleWhileRevalidate(load, () => 1000);
    expect(await cache.get(0)).toBe(1);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('frais : pas de rechargement', async () => {
    const load = vi.fn().mockResolvedValue(1);
    const cache = new StaleWhileRevalidate(load, () => 1000);
    await cache.get(0);
    expect(await cache.get(500)).toBe(1);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('périmé : rend l’ancienne valeur tout de suite, recharge en fond, une seule fois', async () => {
    let resolve: (v: number) => void = () => {};
    const load = vi.fn().mockResolvedValueOnce(1).mockImplementationOnce(
      () => new Promise<number>((r) => { resolve = r; }),
    );
    const cache = new StaleWhileRevalidate(load, () => 1000);
    await cache.get(0);
    expect(await cache.get(2000)).toBe(1);
    expect(await cache.get(2001)).toBe(1);
    expect(load).toHaveBeenCalledTimes(2);
    resolve(2);
    await new Promise((r) => setTimeout(r, 0));
    expect(await cache.get(2002)).toBe(2);
  });

  it('échec du rechargement en fond : garde l’ancienne valeur, réessaie au prochain appel', async () => {
    const load = vi.fn().mockResolvedValueOnce(1).mockRejectedValueOnce(new Error('db')).mockResolvedValueOnce(3);
    const cache = new StaleWhileRevalidate(load, () => 1000);
    await cache.get(0);
    expect(await cache.get(2000)).toBe(1);
    await new Promise((r) => setTimeout(r, 0));
    expect(await cache.get(2001)).toBe(1);
    await new Promise((r) => setTimeout(r, 0));
    expect(await cache.get(2002)).toBe(3);
    expect(load).toHaveBeenCalledTimes(3);
  });
});
