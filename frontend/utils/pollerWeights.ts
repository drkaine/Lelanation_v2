/** Répartition du poller par division, en %. */
export type Weights = Record<string, number>

export function weightsTotal(weights: Weights): number {
  return Object.values(weights).reduce((a, b) => a + b, 0)
}

const floorTenth = (v: number) => Math.floor(v * 10 + 1e-9) / 10

/**
 * Fixe `tier` à `value` (borné 0-100) ; si le total dépasse 100,
 * les autres divisions sont réduites au prorata (arrondi au dixième inférieur).
 */
export function rebalanceWeights(weights: Weights, tier: string, value: number): Weights {
  const v = Math.min(100, Math.max(0, Number.isFinite(value) ? value : 0))
  const others = Object.entries(weights).filter(([k]) => k !== tier)
  const othersTotal = others.reduce((a, [, w]) => a + w, 0)
  const room = 100 - v
  const scale = othersTotal > room && othersTotal > 0 ? room / othersTotal : 1
  const out: Weights = {}
  for (const [k, w] of Object.entries(weights)) {
    out[k] = k === tier ? v : scale === 1 ? w : floorTenth(w * scale)
  }
  if (!(tier in out)) out[tier] = v
  return out
}

/** « Toutes les régions » : mêmes poids partout ; « par région » : poids propres à chaque plateforme. */
export type WeightsMode = 'all' | 'byRegion'

/** Poids de chaque plateforme : ceux enregistrés, sinon copie des poids toutes régions. */
/** Poids par région de limite (europe, americas, asia, sea) : enregistrés, sinon copie des poids globaux. */
export function initRegionWeights(
  clusters: readonly string[],
  global: Weights,
  saved: Record<string, Weights>
): Record<string, Weights> {
  return Object.fromEntries(clusters.map(c => [c, { ...(saved[c] ?? global) }]))
}

/** Régions de limite des plateformes cochées, sans doublon, dans l'ordre des choix. */
export function selectedClusters(
  choices: readonly { platform: string; cluster: string }[],
  platforms: readonly string[]
): string[] {
  return [...new Set(choices.filter(c => platforms.includes(c.platform)).map(c => c.cluster))]
}

/** Règles des duos (miroir de backend duoRules.ts). */
export interface DuoSettings {
  minGames: number
  minSharePct: number
  retentionDays: number
  maxGamesApart: number
}
export const DUO_KEYS = ['minGames', 'minSharePct', 'retentionDays', 'maxGamesApart'] as const
export const DEFAULT_DUO: DuoSettings = {
  minGames: 3,
  minSharePct: 10,
  retentionDays: 90,
  maxGamesApart: 0,
}
export const DUO_BOUNDS: Record<keyof DuoSettings, { min: number; max: number }> = {
  minGames: { min: 2, max: 50 },
  minSharePct: { min: 1, max: 100 },
  retentionDays: { min: 7, max: 365 },
  maxGamesApart: { min: 0, max: 500 },
}

/** Réglages duo reçus du serveur ; champ absent ou invalide = défaut. */
export function toDuoSettings(raw: unknown): DuoSettings {
  const rec: Record<string, unknown> = typeof raw === 'object' && raw !== null ? { ...raw } : {}
  const out: DuoSettings = { ...DEFAULT_DUO }
  for (const key of DUO_KEYS) {
    const v = rec[key]
    if (typeof v === 'number' && Number.isFinite(v)) out[key] = v
  }
  return out
}

export function duoValid(duo: DuoSettings): boolean {
  return DUO_KEYS.every(key => {
    const v = duo[key]
    return Number.isInteger(v) && v >= DUO_BOUNDS[key].min && v <= DUO_BOUNDS[key].max
  })
}

export function settingsBody(
  platforms: readonly string[],
  clusters: readonly string[],
  tierWeights: Weights,
  mode: WeightsMode,
  byRegion: Record<string, Weights>,
  duo?: DuoSettings
) {
  const body = { platforms: [...platforms], tierWeights, ...(duo ? { duo: { ...duo } } : {}) }
  if (mode === 'all') return body
  return { ...body, tierWeightsByRegion: initRegionWeights(clusters, tierWeights, byRegion) }
}
