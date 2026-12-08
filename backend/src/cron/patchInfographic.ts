import cron from 'node-cron'
import { createDefaultPatchInfographicDeps } from '../infographic/patchInfographicIo.js'
import {
  runPatchInfographicJob,
  type PatchInfographicDeps,
  type PatchInfographicResult,
} from '../infographic/patchInfographicJob.js'

type Deps = PatchInfographicDeps & { dispose?: () => Promise<void> }

/**
 * Un passage : détecte le patch qui vient de se clore et génère ses infographies.
 * Idempotent (manifest), ne jette jamais : une API injoignable est loguée et retentée le lendemain.
 */
export async function runPatchInfographicOnce(
  opts: { patch?: string } = {},
  deps: Deps = createDefaultPatchInfographicDeps(),
): Promise<PatchInfographicResult | null> {
  try {
    return await runPatchInfographicJob(deps, opts)
  } catch (error) {
    await deps.log.error('Patch infographic check failed', { error: String(error) })
    return null
  } finally {
    await deps.dispose?.()
  }
}

/** 07:00 heure serveur, chaque jour : le patch précédent est clos dès que le nouveau a assez de parties. */
export function setupPatchInfographic(): void {
  cron.schedule('0 7 * * *', () => void runPatchInfographicOnce())
}
