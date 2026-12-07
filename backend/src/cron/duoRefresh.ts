import cron from 'node-cron'
import { refreshPlayerDuos } from '../poll-orchestration/DuoRefresh.js'
import { createCronLogger } from '../utils/cronLogger.js'
import { duoSettingsOf, loadPollerSettings, pollerSettingsFile } from '../poller/pollerSettings.js'
import { POLLER_PLATFORMS } from '../poller/utils/pollerScope.js'

export async function runDuoRefreshOnce(): Promise<void> {
  const log = createCronLogger('duoRefresh')
  try {
    // Réglages actifs de Gestion > Data, relus à chaque passage.
    const settings = loadPollerSettings(pollerSettingsFile(), POLLER_PLATFORMS)
    const result = await refreshPlayerDuos(duoSettingsOf(settings))
    await log.info('Duo refresh done', result)
  } catch (error) {
    await log.error('Duo refresh failed', { error: String(error) })
  }
}

/** Recalcul quotidien des duos (requête lourde sur participants : pas de lancement au démarrage). */
export function setupDuoRefresh(): void {
  cron.schedule('15 3 * * *', () => void runDuoRefreshOnce(), { timezone: 'Etc/UTC' })
}
