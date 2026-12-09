import cron from 'node-cron'
import { createDefaultPatchInfographicDeps } from '../infographic/patchInfographicIo.js'
import {
  runPatchInfographicJob,
  type PatchInfographicDeps,
  type PatchInfographicResult,
} from '../infographic/patchInfographicJob.js'
import { DiscordService } from '../services/DiscordService.js'

export interface InfographicEmbed {
  title: string
  description: string
  color: number
}

type Deps = PatchInfographicDeps & {
  dispose?: () => Promise<void>
  /** Discord notification of the outcome (success or failure); never blocks the job. */
  notify?: (embed: InfographicEmbed) => Promise<void>
}

const GREEN = 0x2ecc71
const RED = 0xe74c3c

/** Discord embed for a run outcome; `null` when there was nothing to generate. */
export function infographicDiscordEmbed(
  result: PatchInfographicResult | { status: 'crashed'; error: string },
): InfographicEmbed | null {
  switch (result.status) {
    case 'idle':
      return null
    case 'generated':
      return {
        title: `🖼️ Infographie patch ${result.patch} générée`,
        description: `${result.files.length} image(s) générée(s) dans /infographics/${result.patch}/.`,
        color: GREEN,
      }
    case 'failed':
      return {
        title: `❌ Infographie patch ${result.patch} en échec`,
        description: `Erreur : ${result.error}`.slice(0, 4000),
        color: RED,
      }
    case 'crashed':
      return {
        title: '❌ Infographie : vérification du patch en échec',
        description: `Erreur : ${result.error}`.slice(0, 4000),
        color: RED,
      }
  }
}

async function defaultNotify(embed: InfographicEmbed): Promise<void> {
  await new DiscordService().sendCustomEmbed(embed)
}

function createDefaultDeps(): Deps {
  return { ...createDefaultPatchInfographicDeps(), notify: defaultNotify }
}

async function safeNotify(deps: Deps, embed: InfographicEmbed | null): Promise<void> {
  if (!embed || !deps.notify) return
  try {
    await deps.notify(embed)
  } catch (error) {
    await deps.log.error('Patch infographic Discord notification failed', { error: String(error) })
  }
}

/**
 * Un passage : détecte le patch qui vient de se clore et génère ses infographies.
 * Idempotent (manifest), ne jette jamais : une API injoignable est loguée et retentée le lendemain.
 * Le résultat (généré / échec) est notifié sur Discord.
 */
export async function runPatchInfographicOnce(
  opts: { patch?: string } = {},
  deps: Deps = createDefaultDeps(),
): Promise<PatchInfographicResult | null> {
  try {
    const result = await runPatchInfographicJob(deps, opts)
    await safeNotify(deps, infographicDiscordEmbed(result))
    return result
  } catch (error) {
    await deps.log.error('Patch infographic check failed', { error: String(error) })
    await safeNotify(deps, infographicDiscordEmbed({ status: 'crashed', error: String(error) }))
    return null
  } finally {
    await deps.dispose?.()
  }
}

/** 07:00 heure serveur, chaque jour : le patch précédent est clos dès que le nouveau a assez de parties. */
export function setupPatchInfographic(): void {
  cron.schedule('0 7 * * *', () => void runPatchInfographicOnce())
}
