import cron from 'node-cron'
import { createCronLogger } from '../utils/cronLogger.js'
import { runStatsPrewarm, type StatsPopularity } from '../services/statsResponseCache.js'

/**
 * Préchauffage : toutes les 4 min (fraîcheur du cache = 5 min), rafraîchit les URLs stats
 * les plus demandées pour que les visiteurs ne tombent jamais sur un calcul à froid.
 */
export function setupStatsPrewarm(
  popularity: StatsPopularity,
  refresh: (url: string) => Promise<void>,
  limit = Number(process.env.STATS_PREWARM_LIMIT) || 40
): void {
  const log = createCronLogger('statsPrewarm')
  let running = false
  cron.schedule('*/4 * * * *', async () => {
    if (running) return
    running = true
    const start = Date.now()
    try {
      const result = await runStatsPrewarm(popularity, refresh, limit)
      if (result.failed > 0) await log.warn('Stats prewarm partial', { ...result, ms: Date.now() - start })
    } finally {
      running = false
    }
  })
}
