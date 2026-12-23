import assert from 'node:assert/strict'
import { setDefaultResultOrder } from 'node:dns'
import { test } from 'node:test'
import { asyncPool } from '../poller/utils/asyncPool.js'
import { fetchJson } from '../utils/httpFetch.js'
import { theorycraftTooltipTestUtils } from './TheorycraftDataBuilderService.js'

const {
  extractBinDataValues,
  extractBinCalculations,
  inferSpellSlotIndex,
} = theorycraftTooltipTestUtils

const DDRAGON = 'https://ddragon.leagueoflegends.com'
const CDRAGON_CHARACTERS = 'https://raw.communitydragon.org/latest/game/data/characters'

/** Données du patch en cours : ce test demande le réseau (lancé à la main, hors gate). */
async function fetchLiveChampionBins(): Promise<Map<string, Record<string, unknown>>> {
  setDefaultResultOrder('ipv4first') // CommunityDragon répond très lentement en IPv6
  const [version] = await fetchJson<string[]>(`${DDRAGON}/api/versions.json`)
  const { data } = await fetchJson<{ data: Record<string, unknown> }>(
    `${DDRAGON}/cdn/${version}/data/en_US/champion.json`
  )
  const ids = Object.keys(data).map((id) => id.toLowerCase())
  const results = await asyncPool(12, ids, (id) =>
    fetchJson<Record<string, unknown>>(`${CDRAGON_CHARACTERS}/${id}/${id}.bin.json`)
  )
  const failed = results.filter((entry) => entry.error).map((entry) => entry.item)
  assert.deepEqual(failed, [], 'champion bins not downloaded')
  return new Map(results.map((entry) => [entry.item, entry.result!]))
}

function collectBinSpells(championBin: Record<string, unknown>): Array<{
  scriptName: string
  spell: Record<string, unknown>
}> {
  const spells: Array<{ scriptName: string; spell: Record<string, unknown> }> = []
  for (const value of Object.values(championBin)) {
    if (!value || typeof value !== 'object') continue
    const spell = asObject((value as Record<string, unknown>).mSpell)
    if (Object.keys(spell).length === 0) continue
    const scriptName = String((value as Record<string, unknown>).mScriptName ?? '')
    spells.push({ scriptName, spell })
  }
  return spells
}

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

test('all live champion bins resolve spell calculations used in tooltips', async () => {
  const bins = await fetchLiveChampionBins()
  assert.ok(bins.size > 100, `expected many champion bins, got ${bins.size}`)

  const failures: string[] = []
  for (const [championId, championBin] of bins) {
    for (const { scriptName, spell } of collectBinSpells(championBin)) {
      const calculations = asObject(spell.mSpellCalculations)
      if (Object.keys(calculations).length === 0) continue
      const maxRank = 5
      const slotIndex = inferSpellSlotIndex({ id: scriptName })
      const dataValues = extractBinDataValues(spell, maxRank)
      const built = extractBinCalculations(spell, dataValues, { maxRank, slotIndex })
      for (const calc of built) {
        if (/^\{[0-9a-f]+\}$/i.test(calc.key)) continue
        const raw = calculations[calc.key] ?? calculations[Object.keys(calculations).find((k) => k.toLowerCase() === calc.key) ?? '']
        if (!raw) continue
        const parts = Array.isArray(asObject(raw).mFormulaParts) ? asObject(raw).mFormulaParts : []
        if (parts.length === 0) continue
        if (!calc.expression && calc.baseValues.length === 0) {
          failures.push(`${championId}/${scriptName}:${calc.key}`)
        }
      }
    }
  }

  // A few passives use hashed/conditional bin calculations not exposed in spell tooltips.
  const allowedExceptions = new Set([
    'draven/dravenpassive:dravenpassivegoldearned',
    'draven/dravenpassive:dravenpassivehighestbounty',
    'kindred/kindredpassivemanager:qmarkbonus',
    'kindred/kindredpassivemanager:wmarkbonus',
    'kindred/kindredpassivemanager:emarkbonus',
    'lulu/luluw:totalms',
    'zed/zedpassive:totaldamage',
    'zilean/heightenedlearning:totalxp',
  ])
  const unexpected = failures.filter((entry) => !allowedExceptions.has(entry.toLowerCase()))

  if (unexpected.length > 0) {
    assert.fail(
      `Unresolved calculations (${unexpected.length}): ${unexpected.slice(0, 20).join(', ')}${unexpected.length > 20 ? '…' : ''}`
    )
  }
})
