import { CommunityDragonService } from '../services/CommunityDragonService.js'
import { CronStatusService } from '../services/CronStatusService.js'
import { VersionService } from '../services/VersionService.js'
import { appendUnifiedLog } from '../logging/unifiedAppLog.js'
import { createCronLogger } from '../utils/cronLogger.js'
import { notifyCommunityDragonSynced } from '../services/gameDataSyncAlerts.js'

export type CommunityDragonSyncOptions = {
  /** Bypass version gate (manual admin trigger or post–Data Dragon sync). */
  force?: boolean
  triggeredBy?: string
}

/**
 * Run Community Dragon sync once (manual trigger or after a new game version from Data Dragon).
 */
export async function runCommunityDragonSyncOnce(
  options: CommunityDragonSyncOptions = {},
): Promise<
  { ok: true; synced: number; failed: number; skipped: number; updated?: boolean } | { ok: false; error: string }
> {
  const communityDragonService = new CommunityDragonService()
  const cronStatus = new CronStatusService()
  const versionService = new VersionService()
  const log = createCronLogger('communityDragonSync')
  const triggeredBy = options.triggeredBy ?? 'communityDragonSync'

  if (!options.force) {
    const versionCheckResult = await versionService.checkForNewVersion()
    if (versionCheckResult.isErr()) {
      const error = versionCheckResult.unwrapErr()
      await log.error('Failed to check game version:', error)
      await cronStatus.markFailure('communityDragonSync', error)
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }

    const versionInfo = versionCheckResult.unwrap()
    if (!versionInfo.hasNew && versionInfo.current) {
      await log.info('No new game version — Community Dragon sync skipped. Current:', versionInfo.current)
      await cronStatus.markSuccess('communityDragonSync')
      await appendUnifiedLog({
        section: 'back',
        type: 'fin',
        script: 'community_dragon',
        message: 'Community Dragon sync ignoré (pas de nouvelle version)',
        json: { updated: false, currentVersion: versionInfo.current },
      })
      return { ok: true, synced: 0, failed: 0, skipped: 0, updated: false }
    }
  }

  const startTime = new Date()
  await log.info('START Community Dragon synchronization')
  await appendUnifiedLog({
    section: 'back',
    type: 'debut',
    script: 'community_dragon',
    message: 'Community Dragon sync démarré',
  })

  await cronStatus.markStart('communityDragonSync')

  await log.step('Syncing assets')
  const result = await communityDragonService.syncAll()
  if (result.isErr()) {
    const error = result.unwrapErr()
    await log.error('Community Dragon assets sync failed:', error)
    await cronStatus.markFailure('communityDragonSync', error)
    return { ok: false, error: error.message }
  }

  const { synced, failed, groups } = result.unwrap()
  for (const [name, report] of Object.entries(groups)) {
    await log.info(`${name}:`, report.synced, 'synced,', report.failed, 'failed')
  }

  await cronStatus.markSuccess('communityDragonSync')

  const duration = Math.round((new Date().getTime() - startTime.getTime()) / 1000)
  await log.step('Done', {
    synced,
    failed,
    skipped: 0,
    duration: `${duration}s`
  })

  await notifyCommunityDragonSynced({
    synced,
    failed,
    emblemsSynced: groups.rankedEmblems.synced,
    objectiveIconsSynced: groups.objectiveIcons.synced,
    pingIconsSynced: groups.pingIcons.synced,
    mapPlannerSynced: groups.mapPlanner.synced,
    kaynHudSynced: groups.kaynHud.synced,
    durationSeconds: duration,
    triggeredBy,
  })

  await appendUnifiedLog({
    section: 'back',
    type: 'fin',
    script: 'community_dragon',
    message: 'Community Dragon sync terminé',
    json: {
      synced,
      failed,
      skipped: 0,
      updated: true,
      durationSeconds: duration,
    },
  })

  return {
    ok: true,
    synced,
    failed,
    skipped: 0,
    updated: true,
  }
}

/**
 * Community Dragon assets sync is version-gated: triggered by Data Dragon on patch change
 * (`runDataDragonSyncOnce`) or manually via admin. No standalone daily schedule.
 */
export function setupCommunityDragonSync(): void {
  // Intentionally empty — see dataDragonSync.ts
}
