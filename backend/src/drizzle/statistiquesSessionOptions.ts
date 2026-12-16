/**
 * Réglages de session Postgres (`options` libpq) du pool `lelanation_statistiques`.
 * Les lectures de stats agrègent des millions de lignes : plus de work_mem évite les tris sur disque,
 * le JIT coûte plus qu'il ne rapporte sur ces requêtes courtes et larges.
 * Actif seulement si `STATS_PG_TUNING=1` (process API, ecosystem.config.js) : le poller, qui écrit, garde les réglages du serveur.
 * `STATS_PG_WORK_MEM` (défaut 64MB) et `STATS_PG_JIT` (défaut off) ; « default » = valeur du serveur.
 */
const WORK_MEM_RE = /^\d+(kB|MB|GB)$/
const DEFAULT_WORK_MEM = '64MB'
const DEFAULT_JIT = 'off'

type Env = Record<string, string | undefined>

function pick(raw: string | undefined, fallback: string, valid: (v: string) => boolean): string | null {
  const v = raw?.trim()
  if (v === 'default') return null
  return v && valid(v) ? v : fallback
}

export function statistiquesSessionOptions(env: Env = process.env): string | undefined {
  if (env.STATS_PG_TUNING?.trim() !== '1') return undefined
  const workMem = pick(env.STATS_PG_WORK_MEM, DEFAULT_WORK_MEM, (v) => WORK_MEM_RE.test(v))
  const jit = pick(env.STATS_PG_JIT, DEFAULT_JIT, (v) => v === 'on' || v === 'off')
  const parts = [workMem && `-c work_mem=${workMem}`, jit && `-c jit=${jit}`].filter(Boolean)
  return parts.length > 0 ? parts.join(' ') : undefined
}
