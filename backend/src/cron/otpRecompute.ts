import cron from 'node-cron'
import { recomputeOtpFlags } from '../services/OtpFlagService.js'
import { loadOtpSettings, type OtpSettings } from '../services/OtpSettingsService.js'
import { createCronLogger } from '../utils/cronLogger.js'

export interface OtpRecomputeDeps {
  loadSettings: () => OtpSettings
  recompute: (settings: OtpSettings) => Promise<number>
  log: {
    info: (msg: string, meta?: Record<string, unknown>) => Promise<void>
    error: (msg: string, meta?: Record<string, unknown>) => Promise<void>
  }
}

const defaultDeps = (): OtpRecomputeDeps => ({
  loadSettings: () => loadOtpSettings(),
  recompute: recomputeOtpFlags,
  log: createCronLogger('otpRecompute'),
})

/**
 * Recalcule les flags OTP depuis `player_champion_pool` (petite table, pas de scan de
 * `participants`). Pas de réagrégation : le flag d'un match est figé à son ingestion.
 */
export async function runOtpRecomputeOnce(
  deps: OtpRecomputeDeps = defaultDeps(),
): Promise<{ otpPlayers: number } | null> {
  try {
    const otpPlayers = await deps.recompute(deps.loadSettings())
    await deps.log.info('OTP flags recomputed', { otpPlayers })
    return { otpPlayers }
  } catch (error) {
    await deps.log.error('OTP recompute failed', { error: String(error) })
    return null
  }
}

/** 03:30 heure serveur : trafic faible, après le basculement des réglages poller (00 h). */
export function setupOtpRecompute(): void {
  cron.schedule('30 3 * * *', () => void runOtpRecomputeOnce())
}
