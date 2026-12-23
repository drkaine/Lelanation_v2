import { createHash } from 'crypto'
import { join, relative } from 'path'
import { promises as fs } from 'fs'
import { fetchJson, HttpRequestError } from '../utils/httpFetch.js'
import { FileManager } from '../utils/fileManager.js'
import { Result } from '../utils/Result.js'
import { AppError } from '../utils/errors.js'
import { DataDragonService } from './DataDragonService.js'

type ChampionSpell = Record<string, unknown>
type ChampionRecord = Record<string, unknown>
type CDragonChampionSpell = Record<string, unknown>
type CDragonChampion = Record<string, unknown>
type CDragonItem = Record<string, unknown>
type CDragonPerk = Record<string, unknown>
type ChampionBinJson = Record<string, Record<string, unknown>>

const SUPPORTED_LANGS = ['fr_FR', 'en_US'] as const
const SCHEMA_VERSION = 2
const CDRAGON_BASE = 'https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global'
const CDRAGON_HASHES_URL = 'https://raw.communitydragon.org/data/hashes/lol/hashes.game.txt'

function toGameDataLocale(lang: string): string {
  const normalized = lang.trim().toLowerCase().replace('-', '_')
  return normalized === 'fr_fr' ? 'fr_fr' : 'en_us'
}

function cdragonStringTableUrl(lang: string): string {
  const gameLocale = toGameDataLocale(lang)
  return `https://raw.communitydragon.org/latest/game/${gameLocale}/data/menu/en_us/lol.stringtable.json`
}

const TOOLTIP_TAG_MAP: Record<string, { className: string; icon?: string }> = {
  physicaldamage: { className: 'dmg-physical', icon: 'physical' },
  magicdamage: { className: 'dmg-magic', icon: 'magic' },
  truedamage: { className: 'dmg-true', icon: 'true' },
  healing: { className: 'healing', icon: 'heal' },
  shield: { className: 'shield', icon: 'shield' },
  speed: { className: 'speed', icon: 'speed' },
  attackspeed: { className: 'tooltip-tag tooltip-tag-attackspeed' },
  status: { className: 'status-cc' },
  recast: { className: 'recast' },
  passive: { className: 'passive' },
  active: { className: 'active' },
  keywordmajor: { className: 'keyword-major' },
  keyword: { className: 'keyword' },
  keywordstealth: { className: 'keyword-stealth' },
  spellname: { className: 'spell-name' },
  spellactive: { className: 'active' },
  spellpassive: { className: 'passive' },
  rules: { className: 'tooltip-rules' },
  onhit: { className: 'on-hit' },
  true: { className: 'dmg-true', icon: 'true' },
  scalead: { className: 'tooltip-tag scale-ad' },
  scaleap: { className: 'tooltip-tag scale-ap' },
  scalearmor: { className: 'tooltip-tag scale-armor' },
  scalemr: { className: 'tooltip-tag scale-mr' },
  scalemana: { className: 'tooltip-tag scale-mana' },
  scalehealth: { className: 'tooltip-tag scale-hp' },
}

const RATIO_STAT_MAP: Record<string, string> = {
  attackdamage: 'totalAD',
  totalattackdamage: 'totalAD',
  bonusattackdamage: 'bonusAD',
  bonusad: 'bonusAD',
  totalad: 'totalAD',
  spelldamage: 'AP',
  abilitypower: 'AP',
  ap: 'AP',
  hp: 'totalHP',
  health: 'totalHP',
  bonushealth: 'bonusHP',
  bonushp: 'bonusHP',
  armor: 'armor',
  bonusarmor: 'bonusArmor',
  armorratio: 'bonusArmor',
  mrratio: 'bonusMagicResist',
  spellblock: 'magicResist',
  bonusspellblock: 'bonusMagicResist',
  mana: 'maxMana',
}

/** Bin mStat → stat totale (identifiants relevés sur les bins des 173 champions). */
const BIN_STAT_MAP: Record<number, string> = {
  0: 'AP',
  1: 'armor',
  2: 'totalAD',
  4: 'attackSpeed',
  6: 'magicResist',
  7: 'moveSpeed',
  8: 'critChance',
  9: 'critDamage',
  10: 'cooldownReduction',
  12: 'totalHP',
  13: 'currentHP',
  14: 'currentHPPercent',
  15: 'missingHP',
  16: 'missingHPPercent',
  18: 'lifeSteal',
  29: 'lethality',
  31: 'attackRange',
}

/** Stat totale → sa part bonus (mStatFormula 2). */
const BONUS_STAT_MAP: Record<string, string> = {
  armor: 'bonusArmor',
  totalAD: 'bonusAD',
  attackSpeed: 'bonusAttackSpeed',
  magicResist: 'bonusMagicResist',
  moveSpeed: 'bonusMoveSpeed',
  totalHP: 'bonusHP',
  attackRange: 'bonusAttackRange',
  critDamage: 'bonusCritDamage',
}

/** Drapeau (haché) d'une partie dont la stat est lue sur la cible, pas sur le lanceur. */
const TARGET_STAT_FLAG = '{a8cb9c14}'

/** Stat du lanceur → même stat lue sur la cible. */
const TARGET_STAT_MAP: Record<string, string> = {
  totalHP: 'targetMaxHP',
  currentHP: 'targetCurrentHP',
  missingHP: 'targetMissingHP',
}

/** PV max × fraction de PV → la stat de vie correspondante. */
const HEALTH_FRACTION_MAP: Record<string, string> = {
  currentHPPercent: 'currentHP',
  missingHPPercent: 'missingHP',
}

/** Stat non identifiée ou sans ratio possible : aucun ratio plutôt qu'un faux ratio d'AP. */
const UNKNOWN_BIN_STAT = 'unknown'

/** Default critical strike damage multiplier (patch 26.01+). Not in Data Dragon champion stats. */
const BASE_CRIT_DAMAGE_MULTIPLIER = 2

/** Baseline stats for bin tooltip previews (0% crit → base headshot ratios only). */
const DEFAULT_BIN_STAT_VALUES: Record<string, number> = {
  critChance: 0,
  critDamage: BASE_CRIT_DAMAGE_MULTIPLIER,
  totalAD: 1,
  bonusAD: 0,
  AP: 0,
}

/** Dégâts critiques : comptés à leur valeur par défaut (2, dont 0 de bonus). */
const CRIT_DAMAGE_STATS = new Set(['critDamage', 'bonusCritDamage'])

function defaultBinStatValue(stat: string): number {
  return DEFAULT_BIN_STAT_VALUES[stat] ?? 0
}

const APHELIOS_WEAPON_KEYS = [
  'Calibrum',
  'Severum',
  'Infernum',
  'Crescendum',
  'Gravitum',
] as const

/** Bin mStat index → stat key; omitted mStat defaults to AP (e.g. Lee Sin W shield). */
function resolveBinStat(rawStat: unknown, fallback: string = 'AP'): string {
  if (rawStat == null || rawStat === '') return fallback
  const statId = Number(rawStat)
  if (!Number.isFinite(statId) || statId < 0) return fallback
  return BIN_STAT_MAP[statId] ?? UNKNOWN_BIN_STAT
}

/**
 * Bin mStatFormula : 0/absent = total, 1 = base, 2 = bonus.
 * Ex. Aatrox Q/W : mStat 2 sans mStatFormula → AD total (confirmé wiki).
 */
function applyBinStatFormula(stat: string, part: Record<string, unknown>): string {
  return Number(part.mStatFormula ?? 0) === 2 ? (BONUS_STAT_MAP[stat] ?? stat) : stat
}

/** Stat d'une partie de calcul : formule bonus et cible comprises. */
function resolvePartStat(part: Record<string, unknown>): string {
  const stat = resolveBinStat(part.mStat)
  if (part[TARGET_STAT_FLAG]) return TARGET_STAT_MAP[stat] ?? UNKNOWN_BIN_STAT
  return applyBinStatFormula(stat, part)
}

/** Dans un produit de stats : la stat de dégâts d'abord, le critique en dernier. */
function productRank(stat: string): number {
  if (stat.startsWith('crit')) return 2
  return stat === 'AP' || stat === 'totalAD' || stat === 'bonusAD' ? 0 : 1
}

/** Produit de stats → la stat et son éventuel multiplicateur ; UNKNOWN_BIN_STAT au-delà de deux. */
function reduceStatProduct(stats: string[]): { stat: string; per?: string } {
  const fraction = stats.find((stat) => stat in HEALTH_FRACTION_MAP)
  const reduced =
    fraction && stats.includes('totalHP')
      ? stats.filter((stat) => stat !== fraction).map((stat) => (stat === 'totalHP' ? HEALTH_FRACTION_MAP[fraction]! : stat))
      : [...stats]
  if (reduced.length > 2) return { stat: UNKNOWN_BIN_STAT }
  const [stat = UNKNOWN_BIN_STAT, per] = reduced.sort((a, b) => productRank(a) - productRank(b))
  return per ? { stat, per } : { stat }
}

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

function parseNumberArray(value: unknown): number[] {
  if (!Array.isArray(value)) return []
  return value.map((v) => Number(v)).filter((v) => Number.isFinite(v))
}

function normalizeSpellSlot(index: number): 'Q' | 'W' | 'E' | 'R' {
  return (['Q', 'W', 'E', 'R'][index] ?? 'Q') as 'Q' | 'W' | 'E' | 'R'
}

function toCDragonLocale(lang: string): string {
  if (lang === 'fr_FR') return 'fr_fr'
  if (lang === 'en_US') return 'default'
  return lang.toLowerCase()
}

function normalizeTooltipPlainText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .trim()
}

function normalizeChampionBinId(championId: string): string {
  return championId.trim().toLowerCase().replace(/[^a-z0-9]/g, '')
}

function toSha256(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

function formatResolvedNumber(value: number): string {
  if (!Number.isFinite(value)) return '0'
  const abs = Math.abs(value)
  const precision = abs > 0 && abs < 1 ? 4 : 2
  const fixed = Number(value.toFixed(precision))
  return Number.isInteger(fixed) ? String(fixed) : String(fixed).replace(/\.?0+$/, '')
}

/** Collapse 40/40/40/40/40 → 40; otherwise join with separator (default "/"). */
function formatValueSeries(values: number[], separator = '/'): string {
  if (!values.length) return ''
  const formatted = values.map((v) => formatResolvedNumber(v))
  if (formatted.every((v) => v === formatted[0])) return formatted[0]
  return formatted.join(separator)
}

function ratioStatDisplayLabel(stat: string): string {
  const labels: Record<string, string> = {
    totalAD: 'AD',
    bonusAD: 'AD',
    AP: 'AP',
    bonusArmor: 'bonus Armor',
    armor: 'Armor',
    bonusMagicResist: 'bonus Magic Resist',
    magicResist: 'Magic Resist',
    totalHP: 'max Health',
    bonusHP: 'bonusHP',
    currentHP: 'current Health',
    missingHP: 'missing Health',
    targetMaxHP: 'target max Health',
    targetCurrentHP: 'target current Health',
    targetMissingHP: 'target missing Health',
    lifeSteal: 'Life Steal',
    maxMana: 'max Mana',
    attackSpeed: 'Attack Speed',
    bonusAttackSpeed: 'bonus Attack Speed',
    moveSpeed: 'Move Speed',
    bonusMoveSpeed: 'bonus Move Speed',
    lethality: 'Lethality',
    critChance: 'Crit Chance',
    cooldownReduction: 'Cooldown Reduction',
    bonusAttackRange: 'bonus Attack Range',
  }
  return labels[stat] ?? stat
}

function ratioScaleClass(stat: string): string | null {
  if (stat === 'bonusArmor' || stat === 'armor') return 'scale-armor'
  if (stat === 'bonusMagicResist' || stat === 'magicResist') return 'scale-mr'
  if (stat === 'totalAD' || stat === 'bonusAD') return 'scale-ad'
  if (stat === 'AP') return 'scale-ap'
  if (stat === 'maxMana') return 'scale-mana'
  if (stat.endsWith('HP')) return 'scale-hp'
  return null
}

type StatRatio = { stat: string; coefficient: number[]; per?: string }

/** Stats comprises entre 0 et 1 : un gros coefficient s'y lit « 23 × », pas « 2300 % ». */
const UNIT_STATS = new Set(['critChance', 'cooldownReduction'])

/** « 57.5% AD × Crit Chance » ; le signe est rendu à part. */
function formatRatioAmount(ratio: Pick<StatRatio, 'stat' | 'per'>, coefficients: number[]): string {
  const label = [ratio.stat, ratio.per].flatMap((stat) => (stat ? [ratioStatDisplayLabel(stat)] : [])).join(' × ')
  const magnitudes = coefficients.map(Math.abs)
  if (UNIT_STATS.has(ratio.stat) && magnitudes.some((value) => value >= 5)) {
    return `${formatValueSeries(magnitudes, ' / ')} × ${label}`
  }
  return `${formatValueSeries(magnitudes.map((value) => value * 100), ' / ')}% ${label}`
}

function formatRatioSuffix(ratio: StatRatio, options?: { html?: boolean }): string {
  const coeffs = ratio.coefficient.filter(Number.isFinite)
  const sign = Math.sign(coeffs.find((c) => c !== 0) ?? 0)
  if (sign === 0) return ''
  if (ratio.stat === 'critDamage') {
    const pct = formatValueSeries(coeffs.map((c) => (c <= 1 ? c * 100 : c)))
    const text = `${pct}%`
    return options?.html ? `<span class="tooltip-tag tooltip-tag-crit">${text}</span>` : text
  }
  const text = `(${sign < 0 ? '-' : '+'} ${formatRatioAmount(ratio, coeffs)})`
  const scaleClass = options?.html ? ratioScaleClass(ratio.stat) : null
  return scaleClass ? `<span class="tooltip-tag ${scaleClass}">${text}</span>` : text
}

function ratioTypeForStat(stat: string): 'physical' | 'magic' | 'true' {
  if (stat === 'totalAD' || stat === 'bonusAD') return 'physical'
  return 'magic'
}

function parseNumberSeries(raw: string): number[] {
  return raw
    .split('/')
    .map((part) => Number(part.trim()))
    .filter((n) => Number.isFinite(n))
}

const DEFAULT_ABILITY_MAX_RANK = 5

function trimByMaxRank(values: number[], maxRank?: number): number[] {
  if (!Array.isArray(values) || values.length === 0) return []
  const rank = Number(maxRank ?? 0)
  if (!Number.isFinite(rank) || rank <= 0) {
    // CDragon/bin arrays often include a leading rank-0 slot (e.g. BaseDamage: -5, 20, 45…).
    if (values.length > DEFAULT_ABILITY_MAX_RANK) return values.slice(1)
    return values
  }
  const limit = Math.max(1, Math.trunc(rank))
  // Skip rank-0 slot when the array is longer than the ability max rank.
  const offset = values.length > limit ? 1 : 0
  return values.slice(offset, offset + limit)
}

const MAX_CHAMPION_LEVEL = 18
/** Innate passives scale at these champion levels (not ability rank). */
const PASSIVE_CHAMPION_LEVELS = [1, 5, 9, 13, 17] as const
const ABILITY_RANK_CHAMPION_LEVELS: number[][] = [
  [1, 3, 5, 7, 9],
  [3, 5, 7, 9, 11],
  [4, 6, 8, 10, 12],
  [6, 11, 16],
]

function inferSpellSlotIndex(ddSpell: ChampionSpell): number {
  const id = String(ddSpell.id ?? '').toUpperCase()
  if (id.endsWith('W')) return 1
  if (id.endsWith('E')) return 2
  if (id.endsWith('R')) return 3
  return 0
}

/** Stats du CharacterRecord bin CDragon, normalisées à la convention DDragon. */
interface BinCharacterStats {
  hp?: number
  hpPerLevel?: number
  hpRegen?: number
  hpRegenPerLevel?: number
  armor?: number
  armorPerLevel?: number
  magicResist?: number
  magicResistPerLevel?: number
  attackDamage?: number
  attackDamagePerLevel?: number
  attackSpeed?: number
  attackSpeedPerLevel?: number
  movespeed?: number
  attackRange?: number
}

function binModifiableNumber(record: Record<string, unknown>, key: string): number | undefined {
  const raw = record[key]
  const value =
    raw != null && typeof raw === 'object' ? Number(asObject(raw).baseValue ?? NaN) : Number(raw ?? NaN)
  return Number.isFinite(value) ? value : undefined
}

/**
 * Source de vérité croisée : DDragon publie parfois des stats cassées (ex.
 * attackdamageperlevel=0 pour tous les champions depuis que Riot a déplacé la
 * croissance d'AD dans les fichiers du jeu). Le CharacterRecord du bin CDragon
 * contient les valeurs réelles du jeu.
 */
function binCharacterStats(championBin: ChampionBinJson | null): BinCharacterStats {
  if (!championBin) return {}
  const records: Array<{ key: string; record: Record<string, unknown> }> = []
  for (const [key, raw] of Object.entries(championBin)) {
    const record = asObject(raw)
    if (String(record.__type ?? '') !== 'CharacterRecord') continue
    records.push({ key: key.toLowerCase(), record })
  }
  if (records.length === 0) return {}
  // Un bin peut contenir plusieurs CharacterRecords (pets…) : préférer Root.
  const root = records.find((r) => r.key.endsWith('/characterrecords/root')) ?? records[0]!
  const rec = root.record
  const perFiveSeconds = (value: number | undefined) => (value == null ? undefined : value * 5)
  return {
    hp: binModifiableNumber(rec, 'baseHPModifiable'),
    hpPerLevel: binModifiableNumber(rec, 'hpPerLevelModifiable'),
    // Régén bin en PV/s, DDragon en PV/5 s.
    hpRegen: perFiveSeconds(binModifiableNumber(rec, 'baseStaticHPRegenModifiable')),
    hpRegenPerLevel: perFiveSeconds(binModifiableNumber(rec, 'hpRegenPerLevelModifiable')),
    armor: binModifiableNumber(rec, 'baseArmorModifiable'),
    armorPerLevel: binModifiableNumber(rec, 'armorPerLevelModifiable'),
    magicResist: binModifiableNumber(rec, 'baseMR') ?? binModifiableNumber(rec, 'baseSpellBlockModifiable'),
    magicResistPerLevel: binModifiableNumber(rec, 'mrPerLevel'),
    attackDamage: binModifiableNumber(rec, 'baseDamageModifiable'),
    attackDamagePerLevel:
      binModifiableNumber(rec, 'damagePerLevelModifiable') ?? binModifiableNumber(rec, 'damagePerLevel'),
    attackSpeed: binModifiableNumber(rec, 'attackSpeedModifiable'),
    attackSpeedPerLevel: binModifiableNumber(rec, 'attackSpeedPerLevelModifiable'),
    movespeed: binModifiableNumber(rec, 'baseMoveSpeedModifiable'),
    attackRange: binModifiableNumber(rec, 'attackRangeModifiable'),
  }
}

const STAT_CROSSCHECK_TOLERANCE = 0.011

/** Champions sans croissance d'AD par design (l'AD vient de leur passif). */
const ZERO_AD_GROWTH_WHITELIST = new Set(['Senna'])

const VALID_RATIO_STATS = new Set([
  ...Object.values(BIN_STAT_MAP),
  ...Object.values(BONUS_STAT_MAP),
  ...Object.values(TARGET_STAT_MAP),
  'maxMana',
  'maxHealth',
])

const NUMBER_SERIES_RE = /(?:\d+(?:\.\d+)?\s*\/\s*){2,}\d+(?:\.\d+)?/g

/** Fin d'une plage « 0.8/0.9/1 à 1.6/1.8/2 sec » : l'unité suit la seconde série. */
const RANGE_END_RE = /^\s*(?:à|to)\s*(?:\d+(?:\.\d+)?\s*\/\s*)+\d+(?:\.\d+)?/

/**
 * Détecte les anomalies de rendu dans un texte de description : « %% » et
 * séries fractionnaires affichées brutes (0.1 / 0.18 / …) sans « % » — le
 * symptôme d'un mDisplayAsPercent non appliqué (ex. bug Kalista E corrigé).
 * Les durées en secondes et les séries suivies de % sont légitimes.
 */
function auditDescriptionText(text: string): string[] {
  const issues: string[] = []
  if (text.includes('%%')) issues.push('double %')
  for (const match of text.matchAll(NUMBER_SERIES_RE)) {
    const values = (match[0].match(/\d+(?:\.\d+)?/g) ?? []).map(Number)
    const fractionCount = values.filter((v) => v < 1).length
    if (fractionCount < 2 || values.some((v) => v >= 3)) continue
    const tail = text.slice((match.index ?? 0) + match[0].length).replace(RANGE_END_RE, '')
    if (/^\s*%/.test(tail) || /^\s*(?:sec|s\b)/.test(tail)) continue
    issues.push(`fraction sans %: ${match[0].slice(0, 30)}`)
  }
  return issues
}

/**
 * Séries fractionnaires légitimes vérifiées contre le wiki (valeurs plates,
 * pas des pourcentages) : Sett P régénère 0.15–2 PV par 5 % de PV manquants,
 * Tryndamere Q rend 0.5–2.3 PV par point de Fureur.
 */
const LEGITIMATE_FRACTION_SERIES = new Set([
  'Sett|P|descriptionText',
  'Tryndamere|Q|detailedText',
])

/** Anomalies de rendu des descriptions (warnings, ne bloquent pas le build). */
function auditChampionDescriptions(champion: Record<string, unknown>): string[] {
  const warnings: string[] = []
  const championId = String(champion.id ?? '?')
  const scopes: Array<{ label: string; scope: Record<string, unknown> }> = [
    { label: 'P', scope: asObject(champion.passive) },
    ...(Array.isArray(champion.spells)
      ? (champion.spells as Array<Record<string, unknown>>).map((spell) => ({
          label: String(spell.slot ?? '?'),
          scope: spell,
        }))
      : []),
  ]
  for (const { label, scope } of scopes) {
    for (const field of ['descriptionText', 'detailedText'] as const) {
      const legitimateFractions = LEGITIMATE_FRACTION_SERIES.has(`${championId}|${label}|${field}`)
      const seen = new Set<string>()
      for (const issue of auditDescriptionText(String(scope[field] ?? ''))) {
        if (legitimateFractions && issue.startsWith('fraction sans %')) continue
        if (seen.has(issue)) continue
        seen.add(issue)
        warnings.push(`${label} ${field}: ${issue}`)
      }
    }
  }
  return warnings
}

/**
 * Invariants de santé des exports (bornes du jeu avec marge, tokens résolus,
 * ratios valides). Exécutés à chaque génération — donc à chaque nouvelle
 * version — pour détecter une corruption de source (ex. le bug DDragon
 * attackdamageperlevel=0) avant qu'elle n'atteigne le theorycraft.
 */
function validateExportedChampion(champion: Record<string, unknown>): string[] {
  const issues: string[] = []
  const id = String(champion.id ?? '?')
  const base = asObject(champion.baseStats)
  const growth = asObject(champion.growthStats)
  const inRange = (value: unknown, min: number, max: number) => {
    const n = Number(value)
    return Number.isFinite(n) && n >= min && n <= max
  }

  const baseChecks: Array<[string, number, number]> = [
    ['hp', 300, 900],
    ['armor', 10, 60],
    ['magicResist', 15, 50],
    ['attackDamage', 35, 90],
    ['attackSpeed', 0.4, 1.0],
    ['attackRange', 100, 700],
    ['movespeed', 300, 400],
  ]
  for (const [field, min, max] of baseChecks) {
    if (!inRange(base[field], min, max)) issues.push(`baseStats.${field}=${base[field]}`)
  }

  const adGrowthMin = ZERO_AD_GROWTH_WHITELIST.has(id) ? 0 : 0.5
  const growthChecks: Array<[string, number, number]> = [
    ['hp', 50, 160],
    ['armor', 0, 8],
    ['magicResist', 0, 4],
    ['attackDamage', adGrowthMin, 8],
    ['attackSpeed', 0, 10],
  ]
  for (const [field, min, max] of growthChecks) {
    if (!inRange(growth[field], min, max)) issues.push(`growthStats.${field}=${growth[field]}`)
  }

  const spells = Array.isArray(champion.spells) ? (champion.spells as Array<Record<string, unknown>>) : []
  const slots = spells.map((s) => String(s.slot ?? ''))
  if (slots.join(',') !== 'Q,W,E,R') issues.push(`spells slots=${slots.join(',')}`)
  for (const spell of spells) {
    const slot = String(spell.slot ?? '?')
    const text = String(spell.descriptionText ?? '')
    if (!text.trim()) issues.push(`${slot}: description vide`)
    if (text.includes('{{')) issues.push(`${slot}: token non résolu`)
    const calculations = Array.isArray(spell.calculations)
      ? (spell.calculations as Array<Record<string, unknown>>)
      : []
    for (const calc of calculations) {
      const key = String(calc.key ?? '?')
      const baseValues = Array.isArray(calc.baseValues) ? (calc.baseValues as unknown[]) : []
      if (baseValues.some((v) => !Number.isFinite(Number(v)))) {
        issues.push(`${slot} ${key}: baseValue non fini`)
      }
      const ratios = Array.isArray(calc.ratios) ? (calc.ratios as Array<Record<string, unknown>>) : []
      for (const ratio of ratios) {
        const stat = String(ratio.stat ?? '')
        if (!VALID_RATIO_STATS.has(stat)) issues.push(`${slot} ${key}: stat inconnue "${stat}"`)
        const coefficient = Array.isArray(ratio.coefficient) ? (ratio.coefficient as unknown[]) : []
        if (coefficient.length === 0 || coefficient.some((c) => !Number.isFinite(Number(c)))) {
          issues.push(`${slot} ${key}: coefficient invalide`)
        }
      }
    }
  }
  const passiveText = String(asObject(champion.passive).descriptionText ?? '')
  if (passiveText.includes('{{')) issues.push(`P: token non résolu`)
  return issues
}

/**
 * DDragon fait foi (versionné), sauf 0 manifestement cassé alors que le jeu
 * (bin) a une valeur non nulle → on prend le bin. Tout autre écart est signalé
 * (dérive de patch bin "latest" vs DDragon versionné, ou bug de source).
 */
function crossCheckedStat(
  ddValue: number,
  binValue: number | undefined,
  field: string,
  mismatches: string[]
): number {
  if (binValue == null) return ddValue
  if (ddValue === 0 && binValue !== 0) {
    mismatches.push(`${field}: ddragon=0 corrigé via bin=${binValue}`)
    return binValue
  }
  if (Math.abs(ddValue - binValue) > STAT_CROSSCHECK_TOLERANCE) {
    mismatches.push(`${field}: ddragon=${ddValue} ≠ bin=${binValue} (ddragon conservé)`)
  }
  return ddValue
}

const STAT_CORRECTION_MARKER = ': ddragon=0 corrigé via bin='

/** Corrections ddragon=0 → bin attendues (champ seul) vs vraies divergences (message complet). */
function partitionStatMismatches(mismatches: string[]): { corrections: string[]; divergences: string[] } {
  const corrections: string[] = []
  const divergences: string[] = []
  for (const mismatch of mismatches) {
    const at = mismatch.indexOf(STAT_CORRECTION_MARKER)
    if (at >= 0) corrections.push(mismatch.slice(0, at))
    else divergences.push(mismatch)
  }
  return { corrections, divergences }
}

function championLevelForAbilityRank(slotIndex: number, rank: number): number {
  const levels = ABILITY_RANK_CHAMPION_LEVELS[slotIndex] ?? ABILITY_RANK_CHAMPION_LEVELS[0]
  return levels[Math.min(Math.max(rank - 1, 0), levels.length - 1)] ?? rank
}

function championLevelForCalculationRank(options: BinCalculationBuildOptions, rank: number): number {
  if (options.isPassive) {
    return PASSIVE_CHAMPION_LEVELS[Math.min(Math.max(rank - 1, 0), PASSIVE_CHAMPION_LEVELS.length - 1)] ?? rank
  }
  return championLevelForAbilityRank(options.slotIndex ?? 0, rank)
}

function interpolateByCharLevel(start: number, end: number, level: number): number {
  const clamped = Math.min(Math.max(level, 1), MAX_CHAMPION_LEVEL)
  if (MAX_CHAMPION_LEVEL <= 1) return start
  return start + (end - start) * (clamped - 1) / (MAX_CHAMPION_LEVEL - 1)
}

type BinCalculationBuildOptions = {
  htmlRatios?: boolean
  maxRank?: number
  slotIndex?: number
  /** Innate passives use PASSIVE_CHAMPION_LEVELS instead of ability rank → level mapping. */
  isPassive?: boolean
  displayAsPercent?: boolean
  precision?: number
  binSpell?: Record<string, unknown>
  ddSpell?: ChampionSpell
  /** Bin complet du champion : un calcul peut lire la DataValue d'un autre sort. */
  championBin?: ChampionBinJson | null
}

/** Contribution = coefficient × stat, multipliée par la stat `per` si elle est là. */
type BinRatio = StatRatio & { type: 'physical' | 'magic' | 'true' }

type BuiltBinCalculation = {
  expression: string
  expressionHtml: string
  baseValues: number[]
  ratios: BinRatio[]
  displayAsPercent: boolean
}

/** `mEffectIndex` commence à 1, comme les effets de Data Dragon. */
function extractBinEffectAmountValues(
  binSpell: Record<string, unknown>,
  effectIndex: number,
  maxRank?: number
): number[] {
  const raw = binSpell.mEffectAmount
  if (!Array.isArray(raw) || effectIndex < 0) return []
  return trimByMaxRank(parseNumberArray(asObject(raw[effectIndex - 1]).value), maxRank)
}

function extractDDragonEffectValues(
  ddSpell: ChampionSpell | undefined,
  effectIndex: number,
  maxRank?: number
): number[] {
  const ddEffect = ddSpell?.effect
  if (!Array.isArray(ddEffect) || effectIndex < 0 || effectIndex >= ddEffect.length) return []
  return trimByMaxRank(parseNumberArray(ddEffect[effectIndex]), maxRank)
}

function resolveEffectValueSeries(
  effectIndex: number,
  options: BinCalculationBuildOptions
): number[] {
  const maxRank = Number(options.maxRank ?? DEFAULT_ABILITY_MAX_RANK)
  const fromBin = extractBinEffectAmountValues(asObject(options.binSpell), effectIndex, maxRank)
  return fromBin.length > 0 ? fromBin : extractDDragonEffectValues(options.ddSpell, effectIndex, maxRank)
}

/**
 * Chaque niveau gagné ajoute le bonus par niveau en cours ; un palier le remplace (0 si absent)
 * et peut ajouter, une seule fois, son propre bonus.
 */
function valueAtCharLevelFromBreakpoints(part: Record<string, unknown>, level: number): number {
  const breakpoints = (Array.isArray(part.mBreakpoints) ? part.mBreakpoints : []).map(asObject)
  let perLevel = Number(part.mInitialBonusPerLevel ?? part.mBonusPerLevel ?? 0)
  let value = Number(part.mLevel1Value ?? 0)
  for (let charLevel = 1; charLevel <= level; charLevel += 1) {
    for (const bp of breakpoints) {
      if (Number(bp.mLevel ?? 1) !== charLevel) continue
      perLevel = Number(bp.mBonusPerLevelAtAndAfter ?? 0)
      value += Number(bp.mAdditionalBonusAtThisLevel ?? 0)
    }
    if (charLevel > 1) value += perLevel
  }
  return value
}

function renderByCharLevelBreakpointsSeries(
  part: Record<string, unknown>,
  options: BinCalculationBuildOptions
): { values: number[]; text: string } {
  const maxRank = Math.max(1, Number(options.maxRank ?? 5))
  const raw: number[] = []
  for (let rank = 1; rank <= maxRank; rank += 1) {
    const level = championLevelForCalculationRank(options, rank)
    raw.push(valueAtCharLevelFromBreakpoints(part, level))
  }
  return finalizePercentSeries(raw, options)
}

/**
 * Ne multiplie par 100 que si toutes les valeurs sont fractionnaires (< 1) :
 * certains calculs marqués « percent » stockent déjà la valeur en pourcentage
 * (ex. Vladimir Q : 10 → « 10 % », pas « 1000 % »).
 */
function finalizePercentSeries(
  raw: number[],
  options: BinCalculationBuildOptions
): { values: number[]; text: string } {
  const precision = Number(options.precision ?? 2)
  const displayAsPercent = Boolean(options.displayAsPercent)
  const needsScale = displayAsPercent && raw.length > 0 && raw.every((v) => Math.abs(v) < 1)
  const values = raw.map((value) => {
    let out = needsScale ? value * 100 : value
    if (Number.isFinite(precision) && precision >= 0) {
      out = Number(out.toFixed(precision))
    }
    return out
  })
  const series = formatValueSeries(values, ' / ')
  return { values, text: displayAsPercent && series ? `${series}%` : series }
}

function renderByCharLevelFormulaSeries(
  part: Record<string, unknown>,
  options: BinCalculationBuildOptions
): { values: number[]; text: string } {
  const maxRank = Math.max(1, Number(options.maxRank ?? 5))
  const allValues = trimByMaxRank(parseNumberArray(part.values), MAX_CHAMPION_LEVEL)
  const raw: number[] = []
  for (let rank = 1; rank <= maxRank; rank += 1) {
    const level = championLevelForCalculationRank(options, rank)
    raw.push(allValues[Math.min(Math.max(level - 1, 0), allValues.length - 1)] ?? 0)
  }
  return finalizePercentSeries(raw, options)
}

function formatCalculationValuesAsText(
  values: number[],
  options: BinCalculationBuildOptions
): string {
  if (values.length === 0) return ''
  const needsScale =
    options.displayAsPercent &&
    values.length > 0 &&
    values.every((v) => Math.abs(v) < 1)
  const scaled = needsScale ? values.map((v) => Number((v * 100).toFixed(4))) : values
  const series = formatValueSeries(scaled, ' / ')
  return options.displayAsPercent && series ? `${series}%` : series
}

function findCalculationByKey(
  calculations: Record<string, unknown>,
  key: string
): Record<string, unknown> | null {
  const normalized = key.toLowerCase()
  if (calculations[normalized]) return asObject(calculations[normalized])
  if (calculations[key]) return asObject(calculations[key])
  for (const [calcKey, raw] of Object.entries(calculations)) {
    if (calcKey.toLowerCase() === normalized) return asObject(raw)
  }
  return null
}

/** Sort sous condition de buff : on affiche la valeur sans le buff, l'autre seulement à défaut. */
function conditionalReferenceKey(calculation: Record<string, unknown>): string {
  return String(calculation.mDefaultGameCalculation ?? calculation.mConditionalGameCalculation ?? '')
}

function resolveReferencedCalculationValues(
  calculationKey: string,
  dataValues: Array<{ name: string; values: number[] }>,
  options: BinCalculationBuildOptions
): number[] {
  const calculations = asObject(options.binSpell?.mSpellCalculations)
  const ref = findCalculationByKey(calculations, calculationKey)
  if (!ref) return []

  const refType = String(ref.__type ?? '')
  if (refType === 'GameCalculationConditional') {
    const namedRef = conditionalReferenceKey(ref)
    if (namedRef) {
      return resolveReferencedCalculationValues(namedRef, dataValues, options)
    }
    return []
  }

  const parts = Array.isArray(ref.mFormulaParts) ? ref.mFormulaParts : []
  if (parts.length === 0) return []
  const built = buildBinCalculationExpression(parts, dataValues, options)
  return built.baseValues.length > 0
    ? built.baseValues
    : parseNumberSeries(built.expression)
}

function scaleCalculationValues(
  values: number[],
  multiplier: number[],
  precision: number
): number[] {
  if (values.length === 0) return []
  return values.map((value, index) => {
    const mult = multiplier[Math.min(index, multiplier.length - 1)] ?? multiplier[0] ?? 1
    let scaled = value * mult
    if (Number.isFinite(precision) && precision >= 0) {
      scaled = Number(scaled.toFixed(precision))
    }
    return scaled
  })
}

function renderByCharLevelInterpolationSeries(
  part: Record<string, unknown>,
  options: BinCalculationBuildOptions
): { values: number[]; text: string } {
  const maxRank = Math.max(1, Number(options.maxRank ?? 5))
  const start = Number(part.mStartValue ?? 0)
  const end = Number(part.mEndValue ?? 0)
  const raw: number[] = []
  for (let rank = 1; rank <= maxRank; rank += 1) {
    const level = championLevelForCalculationRank(options, rank)
    raw.push(interpolateByCharLevel(start, end, level))
  }
  return finalizePercentSeries(raw, options)
}

function multiplyValueSeries(series: number[][]): number[] {
  if (series.length === 0) return []
  const limit = Math.max(...series.map((entry) => entry.length))
  const out: number[] = []
  for (let i = 0; i < limit; i += 1) {
    let product = 1
    for (const entry of series) {
      if (entry.length === 0) continue
      const value = entry[Math.min(i, entry.length - 1)]
      product *= Number.isFinite(value) ? value : 0
    }
    out.push(product)
  }
  return out
}

function addValueSeries(series: number[][]): number[] {
  const filled = series.filter((entry) => entry.length > 0)
  return Array.from({ length: Math.max(0, ...filled.map((entry) => entry.length)) }, (_, index) =>
    filled.reduce((sum, entry) => sum + entry[Math.min(index, entry.length - 1)]!, 0)
  )
}

function subpartsOf(part: Record<string, unknown>): Record<string, unknown>[] {
  const subparts = Array.isArray(part.mSubparts) ? part.mSubparts : [part.mPart1, part.mPart2].filter(Boolean)
  return subparts.map(asObject)
}

/** Bornes d'un plafonnement ; un plancher absent vaut 0, un plafond absent ou nul n'en est pas un. */
function clampValue(part: Record<string, unknown>, value: number): number {
  return Math.min(Number(part.mCeiling ?? Number.POSITIVE_INFINITY), Math.max(Number(part.mFloor ?? 0), value))
}

/**
 * Riot décrit certaines courbes par niveau avec des noms de DataValues au lieu de nombres
 * (types et champs hachés dans les bins). On les ramène aux types numériques équivalents.
 */
function resolveNamedLevelPart(
  part: Record<string, unknown>,
  dataValues: Array<{ name: string; values: number[] }>
): Record<string, unknown> {
  const valueOf = (name: unknown): number | undefined =>
    firstValuesFromDataValues(dataValues, String(name ?? ''))?.[0]

  switch (part.__type) {
    case '{ee18a47b}': {
      const [start, end] = [valueOf(part.StartDataValue), valueOf(part.EndDataValue)]
      if (start == null || end == null) return part
      return { __type: 'ByCharLevelInterpolationCalculationPart', mStartValue: start, mEndValue: end }
    }
    case '{b22609db}':
    case '{4ce08984}': {
      const level1 = valueOf(part['{91d404a5}'])
      if (level1 == null) return part
      const breakpoints = Array.isArray(part['{9823b29a}']) ? part['{9823b29a}'] : []
      return {
        __type: 'ByCharLevelBreakpointsCalculationPart',
        mLevel1Value: level1,
        mInitialBonusPerLevel: valueOf(part['{bbd778a2}'] ?? part['{b2cd0eb0}']),
        mBreakpoints: breakpoints.map(asObject).map((breakpoint) => ({
          mLevel: breakpoint.level,
          mAdditionalBonusAtThisLevel: valueOf(breakpoint['{ae9b464d}']),
          mBonusPerLevelAtAndAfter: valueOf(breakpoint['{b0d8b2ac}']),
        })),
      }
    }
    default:
      return part
  }
}

function evaluateCalculationPartValues(
  rawPart: Record<string, unknown>,
  dataValues: Array<{ name: string; values: number[] }>,
  options: BinCalculationBuildOptions
): number[] {
  const part = resolveNamedLevelPart(rawPart, dataValues)
  const partType = String(part.__type ?? '')
  const binSpell = options.binSpell ?? {}
  const maxRank = Number(options.maxRank ?? 5)

  if (partType === 'NamedDataValueCalculationPart') {
    return firstValuesFromDataValues(dataValues, String(part.mDataValue ?? '')) ?? []
  }
  if (partType === 'BuffCounterByCoefficientCalculationPart') {
    const coeff = Number(part.mCoefficient ?? 0)
    const dataValueName = String(part.mDataValue ?? '')
    if (dataValueName) {
      const values = firstValuesFromDataValues(dataValues, dataValueName)
      if (!values || values.length === 0) return []
      return coeff !== 0 && Number.isFinite(coeff) ? values.map((v) => v * coeff) : values
    }
    return Number.isFinite(coeff) ? Array.from({ length: maxRank }, () => 0) : []
  }
  if (partType === 'BuffCounterByNamedDataValueCalculationPart') {
    const values = firstValuesFromDataValues(dataValues, String(part.mDataValue ?? ''))
    if (!values || values.length === 0) return []
    const coeff = Number(part.mCoefficient ?? 1)
    return Number.isFinite(coeff) && coeff !== 1 ? values.map((v) => v * coeff) : values
  }
  if (part.mSpellCalculationKey) {
    return resolveReferencedCalculationValues(String(part.mSpellCalculationKey), dataValues, options)
  }
  if (partType === 'CooldownMultiplierCalculationPart') {
    const innerParts = Array.isArray(part.mFormulaParts) ? part.mFormulaParts : []
    if (innerParts.length > 0) {
      return evaluateCalculationPartValues(asObject(innerParts[0]), dataValues, options)
    }
    return []
  }
  if (partType === 'NumberCalculationPart') {
    const value = Number(part.mNumber ?? 0)
    return Number.isFinite(value) ? Array.from({ length: maxRank }, () => value) : []
  }
  if (partType === 'ByCharLevelInterpolationCalculationPart') {
    return renderByCharLevelInterpolationSeries(part, options).values
  }
  if (partType === 'ByCharLevelBreakpointsCalculationPart') {
    return renderByCharLevelBreakpointsSeries(part, options).values
  }
  if (partType === 'ByCharLevelFormulaCalculationPart') {
    return renderByCharLevelFormulaSeries(part, options).values
  }
  if (partType === 'EffectValueCalculationPart') {
    const effectIndex = Number(part.mEffectIndex ?? -1)
    return resolveEffectValueSeries(effectIndex, { ...options, binSpell, maxRank })
  }
  if (partType === 'PercentageOfBuffNameElapsed') {
    // Part de la durée du buff écoulée : 0 au lancement du sort.
    return Array.from({ length: maxRank }, () => 0)
  }
  if (/^(?:Clamp|ProductOf|SumOf)SubPartsCalculationPart$/.test(partType)) {
    const series = subpartsOf(part)
      .map((subpart) => evaluateCalculationPartValues(subpart, dataValues, options))
      .filter((entry) => entry.length > 0)
    if (partType === 'ProductOfSubPartsCalculationPart') return multiplyValueSeries(series)
    const sum = addValueSeries(series)
    return partType === 'ClampSubPartsCalculationPart' ? sum.map((value) => clampValue(part, value)) : sum
  }
  if (partType === 'StatByCoefficientCalculationPart') {
    const stat = resolvePartStat(part)
    const coeff = Number(part.mCoefficient ?? 1)
    if (!Number.isFinite(coeff)) return []
    const statValue = defaultBinStatValue(stat)
    return Array.from({ length: maxRank }, () => statValue * coeff)
  }
  if (partType === 'StatByNamedDataValueCalculationPart') {
    const stat = resolvePartStat(part)
    const dvValues = firstValuesFromDataValues(dataValues, String(part.mDataValue ?? ''))
    const coeffSeries =
      dvValues && dvValues.length > 0
        ? trimByMaxRank(dvValues, maxRank)
        : Array.from({ length: maxRank }, () => 1)
    const statValue = defaultBinStatValue(stat)
    return coeffSeries.map((coeff) => statValue * coeff)
  }
  if (partType === 'StatBySubPartCalculationPart') {
    const subpart = asObject(part.mSubpart)
    return evaluateCalculationPartValues(subpart, dataValues, options)
  }
  if (partType === '{9e9e2e5c}') {
    // DataValue d'un autre sort : son rang est inconnu ici, on prend le minimum garanti (rang 1).
    const otherSpell = asObject(asObject(options.championBin?.[String(part.SourceObject ?? '')]).mSpell)
    const values = firstValuesFromDataValues(extractBinDataValues(otherSpell, maxRank), String(part.DataValue ?? ''))
    return values ? values.slice(0, 1) : []
  }
  return []
}

/** Efface le bruit des flottants sans perdre les très petits coefficients. */
function roundSeries(values: number[]): number[] {
  return values.map((value) => Number(value.toPrecision(8)))
}

/** Produit de deux séries ; une série constante ne change pas la longueur de l'autre. */
function multiplySeries(values: number[], multiplier: number[]): number[] {
  const isConstant = multiplier.every((value) => value === multiplier[0])
  return roundSeries(multiplyValueSeries([values, isConstant ? multiplier.slice(0, 1) : multiplier]))
}

function scaleRatios(ratios: BinRatio[], multiplier: number[]): BinRatio[] {
  return ratios.map((ratio) => ({ ...ratio, coefficient: multiplySeries(ratio.coefficient, multiplier) }))
}

type BinTerms = { baseValues: number[]; ratios: BinRatio[] }

const isUsableRatio = ({ stat, per, coefficient }: BinRatio): boolean =>
  [stat, per].every((name) => !name || !hasNoRatio(name)) &&
  coefficient.some((value) => value !== 0)

/** Ratio d'une stat ; une réduction de délai se soustrait. */
function statRatio(stat: string, coefficient: number[]): BinRatio {
  const signed = stat === 'cooldownReduction' ? coefficient.map((value) => -value) : coefficient
  return { stat, coefficient: signed, type: ratioTypeForStat(stat) }
}

/** Coefficient × stat ; les dégâts critiques valent leur défaut. */
function statTerms(stat: string, coefficient: number[]): BinTerms {
  if (CRIT_DAMAGE_STATS.has(stat)) {
    return { baseValues: coefficient.map((value) => value * defaultBinStatValue(stat)), ratios: [] }
  }
  return { baseValues: [], ratios: [statRatio(stat, coefficient)] }
}

function addTerms(terms: BinTerms[]): BinTerms {
  return {
    baseValues: roundSeries(addValueSeries(terms.map((term) => term.baseValues))),
    ratios: terms.flatMap((term) => term.ratios),
  }
}

function multiplyRatios(left: BinRatio, right: BinRatio): BinRatio {
  const stats = [left.stat, left.per, right.stat, right.per].filter((stat): stat is string => Boolean(stat))
  const product = reduceStatProduct(stats)
  return { ...product, coefficient: multiplySeries(left.coefficient, right.coefficient), type: ratioTypeForStat(product.stat) }
}

/** (base + ratios) × (base + ratios), développé. */
function multiplyTerms(left: BinTerms, right: BinTerms): BinTerms {
  const scaled = (ratios: BinRatio[], base: number[]) => (base.length > 0 ? scaleRatios(ratios, base) : [])
  const hasBase = left.baseValues.length > 0 && right.baseValues.length > 0
  return {
    baseValues: hasBase ? roundSeries(multiplyValueSeries([left.baseValues, right.baseValues])) : [],
    ratios: [
      ...scaled(left.ratios, right.baseValues),
      ...scaled(right.ratios, left.baseValues),
      ...left.ratios.flatMap((a) => right.ratios.map((b) => multiplyRatios(a, b))),
    ],
  }
}

/** Constante bornée ; ses stats ne comptent que si elle est déjà dans les bornes. */
function clampTerms(part: Record<string, unknown>, terms: BinTerms): BinTerms {
  const base = terms.baseValues.length > 0 ? terms.baseValues : [0]
  const baseValues = base.map((value) => clampValue(part, value))
  return { baseValues, ratios: base.every((value, index) => value === baseValues[index]) ? terms.ratios : [] }
}

/** Options pour des valeurs qui servent de facteur : 0.06, jamais « 6 % », et sans arrondi d'affichage. */
function asFraction(options: BinCalculationBuildOptions): BinCalculationBuildOptions {
  return { ...options, displayAsPercent: false, precision: 6 }
}

function applyOperation(left: number, operator: string, right: number): number {
  if (operator === '*') return left * right
  if (operator === '/') return right === 0 ? 0 : left / right
  if (operator === '+') return left + right
  if (operator === '-') return left - right
  return left
}

function stableStringify(value: unknown): string {
  if (value == null) return JSON.stringify(value)
  if (typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) {
    return `[${value.map((v) => stableStringify(v)).join(',')}]`
  }
  const obj = value as Record<string, unknown>
  const keys = Object.keys(obj).sort()
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`
}

function mapRatioStat(rawKey: string): string {
  const normalized = rawKey.replace(/[^a-zA-Z]/g, '').toLowerCase()
  return RATIO_STAT_MAP[normalized] ?? 'AP'
}

function firstValuesFromDataValues(
  dataValues: Array<{ name: string; values: number[] }>,
  key: string
): number[] | null {
  const normalized = key.toLowerCase()
  for (const value of dataValues) {
    if (value.name.toLowerCase() === normalized) {
      return value.values
    }
  }
  return null
}

function extractBinDataValues(
  binSpell: Record<string, unknown>,
  maxRank?: number
): Array<{ name: string; values: number[] }> {
  const raw = binSpell.DataValues
  if (!Array.isArray(raw)) return []
  const resolvedRank = Number(maxRank ?? DEFAULT_ABILITY_MAX_RANK) || DEFAULT_ABILITY_MAX_RANK
  return raw
    .map((entry) => {
      const obj = asObject(entry)
      return {
        name: String(obj.name ?? ''),
        values: trimByMaxRank(parseNumberArray(obj.values), resolvedRank),
      }
    })
    .filter((v) => v.name.length > 0 && v.values.length > 0)
}

/** Partie de formule développée en base + ratios ; null s'il lui manque une donnée. */
function developTerms(
  rawPart: Record<string, unknown>,
  dataValues: Array<{ name: string; values: number[] }>,
  options: BinCalculationBuildOptions
): BinTerms | null {
  const part = resolveNamedLevelPart(rawPart, dataValues)
  const partType = String(part.__type ?? '')
  const developAll = (subparts: Record<string, unknown>[]) => {
    const terms = subparts.map((subpart) => developTerms(subpart, dataValues, options))
    return terms.every((term) => term !== null) ? terms : null
  }
  switch (partType) {
    case 'StatByCoefficientCalculationPart':
      return statTerms(resolvePartStat(part), [Number(part.mCoefficient ?? 1)])
    case 'StatByNamedDataValueCalculationPart': {
      const coefficient = firstValuesFromDataValues(dataValues, String(part.mDataValue ?? ''))
      return coefficient && statTerms(resolvePartStat(part), coefficient)
    }
    case 'StatBySubPartCalculationPart': {
      const inner = developTerms(asObject(part.mSubpart), dataValues, options)
      return inner && multiplyTerms(statTerms(resolvePartStat(part), [1]), inner)
    }
    case 'ProductOfSubPartsCalculationPart':
      return developAll(subpartsOf(part))?.reduce(multiplyTerms) ?? null
    case 'SumOfSubPartsCalculationPart':
    case 'ClampSubPartsCalculationPart': {
      const terms = developAll(subpartsOf(part))
      const sum = terms && addTerms(terms)
      return sum && partType === 'ClampSubPartsCalculationPart' ? clampTerms(part, sum) : sum
    }
    case 'BuffCounterByCoefficientCalculationPart':
      if (!part.mDataValue) return { baseValues: [], ratios: [] }
  }
  const { baseValues, ratios } = buildBinCalculationExpression([part], dataValues, asFraction(options))
  return baseValues.length > 0 || ratios.length > 0 ? { baseValues, ratios } : null
}

/** Termes affichables ; null s'il ne reste rien parce qu'une stat est inconnue. */
function developUsableTerms(
  part: Record<string, unknown>,
  dataValues: Array<{ name: string; values: number[] }>,
  options: BinCalculationBuildOptions
): BinTerms | null {
  const terms = developTerms(part, dataValues, options)
  if (!terms) return null
  const ratios = terms.ratios.filter(isUsableRatio)
  return ratios.length > 0 || terms.ratios.length === 0 || terms.baseValues.length > 0
    ? { baseValues: terms.baseValues, ratios }
    : null
}

/** Stat inconnue, ou qui ne vaut rien seule : pas de ratio affichable. */
function hasNoRatio(stat: string): boolean {
  return stat === UNKNOWN_BIN_STAT || stat === 'bonusCritDamage' || stat in HEALTH_FRACTION_MAP
}

function extractRatioFromCalculationPart(
  part: Record<string, unknown>,
  dataValues: Array<{ name: string; values: number[] }>,
  options?: BinCalculationBuildOptions
): BinRatio | null {
  const partType = String(part.__type ?? '')
  if (partType === 'AbilityResourceByCoefficientCalculationPart') {
    const coeffRaw = Number(part.mCoefficient ?? 0)
    if (!Number.isFinite(coeffRaw) || coeffRaw === 0) return null
    const coeff = Number(formatResolvedNumber(coeffRaw))
    return { stat: 'maxMana', coefficient: [coeff], type: 'magic' }
  }
  if (partType === 'StatBySubPartCalculationPart') {
    const subpart = asObject(part.mSubpart)
    const values = evaluateCalculationPartValues(subpart, dataValues, asFraction(options ?? {}))
    if (values.length === 0) return null
    const stat = resolvePartStat(part)
    return hasNoRatio(stat) ? null : statRatio(stat, values)
  }
  if (partType === 'StatByCoefficientCalculationPart') {
    const coeffRaw = Number(part.mCoefficient ?? 0)
    if (!Number.isFinite(coeffRaw) || coeffRaw === 0) return null
    const coeff = Number(formatResolvedNumber(coeffRaw))
    const stat = resolvePartStat(part)
    return hasNoRatio(stat) ? null : statRatio(stat, [coeff])
  }
  if (partType === 'StatByNamedDataValueCalculationPart') {
    const values = firstValuesFromDataValues(dataValues, String(part.mDataValue ?? ''))
    if (!values || values.length === 0) return null
    const dataValueName = String(part.mDataValue ?? '').toLowerCase()
    if (dataValueName.startsWith('astoad') || dataValueName.startsWith('astoap')) {
      return null
    }
    if (
      dataValueName.includes('percentmana') ||
      dataValueName.includes('manaincrease') ||
      (dataValueName.includes('percent') && !dataValueName.includes('ad') && !dataValueName.includes('ap'))
    ) {
      return null
    }
    const stat = resolvePartStat(part)
    return hasNoRatio(stat) ? null : statRatio(stat, values)
  }
  return null
}

/** Une somme dans une formule vaut ses termes : les traiter un par un garde ses stats hors de la base. */
function flattenSum(rawPart: unknown): unknown[] {
  const part = asObject(rawPart)
  if (part.__type !== 'SumOfSubPartsCalculationPart') return [rawPart]
  return subpartsOf(part).flatMap(flattenSum)
}

function buildBinCalculationExpression(
  parts: unknown[],
  dataValues: Array<{ name: string; values: number[] }>,
  options?: BinCalculationBuildOptions
): {
  expression: string
  baseValues: number[]
  ratios: BinRatio[]
} {
  let baseValues: number[] = []
  const baseParts: string[] = []
  const numericBaseSeries: number[][] = []
  const ratios: BinRatio[] = []

  for (const rawPart of parts.flatMap(flattenSum)) {
    const part = resolveNamedLevelPart(asObject(rawPart), dataValues)
    const partType = String(part.__type ?? '')
    if (part.mSpellCalculationKey) {
      const values = resolveReferencedCalculationValues(String(part.mSpellCalculationKey), dataValues, options ?? {})
      if (values.length > 0) {
        baseValues = values
        baseParts.push(formatCalculationValuesAsText(values, options ?? {}) || formatValueSeries(values, ' / '))
        if (!options?.displayAsPercent) numericBaseSeries.push(values)
      }
      continue
    }
    if (partType === 'NamedDataValueCalculationPart') {
      const values = firstValuesFromDataValues(dataValues, String(part.mDataValue ?? ''))
      if (values && values.length > 0) {
        baseValues = values
        // Respecter mDisplayAsPercent (ex. Kalista E : slow 0.1→10 %).
        baseParts.push(
          formatCalculationValuesAsText(values, options ?? {}) || formatValueSeries(values, ' / ')
        )
        numericBaseSeries.push(values)
      }
      continue
    }
    if (partType === 'BuffCounterByCoefficientCalculationPart') {
      const coeff = Number(part.mCoefficient ?? 0)
      const dataValueName = String(part.mDataValue ?? '')
      if (dataValueName) {
        const values = firstValuesFromDataValues(dataValues, dataValueName)
        if (values && values.length > 0) {
          const scaled =
            coeff !== 0 && Number.isFinite(coeff) ? values.map((v) => v * coeff) : values
          baseValues = scaled
          baseParts.push(formatCalculationValuesAsText(scaled, options ?? {}))
          numericBaseSeries.push(scaled)
        }
      } else if (Number.isFinite(coeff) && coeff !== 0) {
        // Valeur plate (Nasus Q, Thresh E, Senna R) sauf si le bin demande un pourcentage (Kindred).
        const perMark = options?.displayAsPercent
          ? `${formatResolvedNumber(coeff * 100)}%`
          : formatResolvedNumber(coeff)
        baseParts.push(`(+ ${perMark} per mark)`)
      }
      continue
    }
    if (partType === 'BuffCounterByNamedDataValueCalculationPart') {
      const values = firstValuesFromDataValues(dataValues, String(part.mDataValue ?? ''))
      if (values && values.length > 0 && baseValues.length === 0) {
        const coeff = Number(part.mCoefficient ?? 1)
        const scaled =
          Number.isFinite(coeff) && coeff !== 1 ? values.map((v) => v * coeff) : values
        baseValues = scaled
        baseParts.push(formatCalculationValuesAsText(scaled, options ?? {}))
        numericBaseSeries.push(scaled)
      }
      continue
    }
    if (partType === 'ByCharLevelInterpolationCalculationPart') {
      const rendered = renderByCharLevelInterpolationSeries(part, options ?? {})
      if (rendered.values.length > 0) {
        baseValues = rendered.values
        baseParts.push(rendered.text)
        numericBaseSeries.push(rendered.values)
      }
      continue
    }
    if (partType === 'ByCharLevelBreakpointsCalculationPart') {
      const rendered = renderByCharLevelBreakpointsSeries(part, options ?? {})
      if (rendered.values.length > 0) {
        baseValues = rendered.values
        baseParts.push(rendered.text)
        numericBaseSeries.push(rendered.values)
      }
      continue
    }
    if (partType === 'ByCharLevelFormulaCalculationPart') {
      const rendered = renderByCharLevelFormulaSeries(part, options ?? {})
      if (rendered.values.length > 0) {
        baseValues = rendered.values
        baseParts.push(rendered.text)
        numericBaseSeries.push(rendered.values)
      }
      continue
    }
    if (partType === 'NumberCalculationPart') {
      const values = evaluateCalculationPartValues(part, dataValues, options ?? {})
      if (values.length > 0) {
        baseValues = values
        baseParts.push(formatCalculationValuesAsText(values, options ?? {}))
        numericBaseSeries.push(values)
      }
      continue
    }
    if (partType === 'EffectValueCalculationPart') {
      const values = evaluateCalculationPartValues(part, dataValues, options ?? {})
      if (values.length > 0) {
        baseValues = values
        baseParts.push(
          formatCalculationValuesAsText(values, options ?? {}) || formatValueSeries(values, ' / ')
        )
        numericBaseSeries.push(values)
      }
      continue
    }
    if (partType === 'StatByNamedDataValueCalculationPart') {
      const dataValueName = String(part.mDataValue ?? '')
      const values = firstValuesFromDataValues(dataValues, dataValueName)
      const lower = dataValueName.toLowerCase()
      if (values && values.length > 0 && (lower.startsWith('astoad') || lower.startsWith('astoap'))) {
        baseValues = values
        baseParts.push(formatValueSeries(values, ' / '))
        numericBaseSeries.push(values)
        continue
      }
      if (
        values &&
        values.length > 0 &&
        (lower.includes('percentmana') ||
          lower.includes('manaincrease') ||
          (lower.includes('percent') && !lower.includes('ad') && !lower.includes('ap')))
      ) {
        if (values.every((v) => Math.abs(v) <= 1)) {
          // Coefficient fractionnaire d'une stat (ex. Taric W : 0.06 × armure,
          // Briar W : 0.6…1 × AD) : Riot l'affiche en pourcentage.
          const scaled = values.map((v) => Number((v * 100).toFixed(2)))
          const stat = resolvePartStat(part)
          const suffix =
            isAdStatKey(stat) || isApStatKey(stat) ? ` ${ratioStatDisplayLabel(stat)}` : ''
          baseValues = scaled
          baseParts.push(`${formatValueSeries(scaled, ' / ')}%${suffix}`)
          numericBaseSeries.push(scaled)
        } else {
          baseValues = values
          baseParts.push(formatValueSeries(values, ' / '))
          numericBaseSeries.push(values)
        }
        continue
      }
    }
    if (/^(?:StatBySubPart|ProductOfSubParts|ClampSubParts)CalculationPart$/.test(partType)) {
      const developed = developUsableTerms(part, dataValues, options ?? {})
      if (developed) {
        if (developed.baseValues.length > 0) {
          baseValues = developed.baseValues
          baseParts.push(formatCalculationValuesAsText(baseValues, options ?? {}))
          numericBaseSeries.push(baseValues)
        }
        ratios.push(...developed.ratios)
        continue
      }
    }
    const ratio = extractRatioFromCalculationPart(part, dataValues, options)
    if (ratio) {
      ratios.push(ratio)
      continue
    }
    if (
      partType === 'ProductOfSubPartsCalculationPart' ||
      partType === 'ClampSubPartsCalculationPart'
    ) {
      const values = evaluateCalculationPartValues(part, dataValues, options ?? {})
      if (values.length > 0) {
        baseValues = values
        baseParts.push(formatCalculationValuesAsText(values, options ?? {}) || formatValueSeries(values, ' / '))
        numericBaseSeries.push(values)
      }
      const nested = buildBinCalculationExpression(subpartsOf(part), dataValues, options)
      if (baseValues.length === 0 && nested.baseValues.length > 0) baseValues = nested.baseValues
      if (!baseParts.length && nested.expression) baseParts.push(nested.expression)
      // Les facteurs d'un produit ne s'additionnent pas : aucun ratio plutôt qu'un faux.
      if (partType === 'ClampSubPartsCalculationPart') ratios.push(...nested.ratios)
    }
  }

  const ratioText = ratios
    .map((ratio) => formatRatioSuffix(ratio, { html: options?.htmlRatios }))
    .filter(Boolean)
    .join(' ')
  let baseText = baseParts.filter(Boolean).join(' + ')
  if (numericBaseSeries.length > 1) {
    baseValues = addValueSeries(numericBaseSeries)
    baseText = formatCalculationValuesAsText(baseValues, options ?? {})
  }
  let expression = [baseText, ratioText].filter(Boolean).join(' ')
  if (baseText === '0' && ratioText) expression = ratioText
  return { expression, baseValues, ratios }
}

function calculationUsesPercentDisplay(key: string, calculation: Record<string, unknown>): boolean {
  const normalized = key.toLowerCase()
  if (/passivemanacalctooltip|manacalctooltip/.test(normalized)) {
    return Boolean(calculation.mDisplayAsPercent)
  }
  if (Boolean(calculation.mDisplayAsPercent)) return true
  return /attackspeed|attack speed|msbuff|movementspeed|percentms|slowpercent|percenthp|percentmax|percent/.test(
    normalized
  )
}

/**
 * GameCalculationModified n'a souvent pas son propre mDisplayAsPercent :
 * il hérite du calcul référencé (ex. Yunara E Calc_Move_Speed_Enhanced).
 */
function calculationDisplaysAsPercent(
  key: string,
  calculation: Record<string, unknown>,
  allCalculations: Record<string, unknown>
): boolean {
  if (calculationUsesPercentDisplay(key, calculation)) return true
  const refKey = String(calculation.mModifiedGameCalculation ?? '')
  if (!refKey) return false
  const ref = findRawBinCalculation(allCalculations, refKey)
  return calculationUsesPercentDisplay(refKey, ref)
}

function findRawBinCalculation(
  calculations: Record<string, unknown>,
  key: string
): Record<string, unknown> {
  if (calculations[key]) return asObject(calculations[key])
  const normalized = key.toLowerCase()
  for (const [calcKey, raw] of Object.entries(calculations)) {
    if (calcKey.toLowerCase() === normalized) return asObject(raw)
  }
  return {}
}

/** Texte d'un calcul : base puis ratios. */
function calculationText(
  baseValues: number[],
  ratios: BinRatio[],
  options: BinCalculationBuildOptions
): Pick<BuiltBinCalculation, 'expression' | 'expressionHtml'> {
  const base = formatCalculationValuesAsText(baseValues, options)
  const render = (html: boolean) =>
    [ratios.length > 0 && base === '0' ? '' : base, ...ratios.map((ratio) => formatRatioSuffix(ratio, { html }))]
      .filter(Boolean)
      .join(' ')
  return { expression: render(false), expressionHtml: render(true) }
}

/**
 * Applique un `mMultiplier` à la base et aux ratios d'un calcul déjà construit.
 * `buildFraction` donne le même calcul sans mise en pourcentage : la base y sert de coefficient.
 */
function multiplyCalculation(
  built: BuiltBinCalculation,
  buildFraction: () => BuiltBinCalculation | null,
  multiplierPart: Record<string, unknown>,
  dataValues: Array<{ name: string; values: number[] }>,
  options: BinCalculationBuildOptions
): BuiltBinCalculation {
  const displayAsPercent = Boolean(options.displayAsPercent)
  const basePrecision = displayAsPercent ? Math.max((options.precision ?? 2) + 2, 6) : (options.precision ?? 2)
  const developed = developUsableTerms(multiplierPart, dataValues, options)
  const statMultiplier = developed && developed.ratios.length > 0 ? developed : null
  const fraction = statMultiplier && buildFraction()
  if (statMultiplier && fraction) {
    // Les dégâts critiques sont déjà comptés dans la base (stat par défaut).
    const scalable = { ...fraction, ratios: fraction.ratios.filter((ratio) => ratio.stat !== 'critDamage') }
    const product = multiplyTerms(scalable, statMultiplier)
    const baseValues = scaleCalculationValues(product.baseValues, [1], basePrecision)
    const ratios = product.ratios.filter(isUsableRatio)
    const shownBase = baseValues.some((value) => value !== 0) ? baseValues : []
    const asPercent = displayAsPercent && shownBase.length > 0
    const text = calculationText(shownBase, ratios, { ...options, displayAsPercent: asPercent })
    return { ...text, baseValues: shownBase, ratios, displayAsPercent: asPercent }
  }

  const evaluated = evaluateCalculationPartValues(multiplierPart, dataValues, options)
  const multiplier = evaluated.length > 0 ? evaluated : [1]
  const baseValues = scaleCalculationValues(built.baseValues, multiplier, basePrecision)
  // Les dégâts critiques sont déjà comptés dans la base (stat par défaut).
  const scalable = built.ratios.filter((ratio) => ratio.stat !== 'critDamage')
  const ratios = scaleRatios(scalable, multiplier)
  const text = calculationText(baseValues, ratios, options)
  return {
    expression: text.expression || built.expression,
    expressionHtml: text.expressionHtml || built.expressionHtml,
    baseValues,
    ratios,
    displayAsPercent,
  }
}

function extractBinCalculations(
  binSpell: Record<string, unknown>,
  dataValues: Array<{ name: string; values: number[] }>,
  context: BinCalculationBuildOptions = {}
): Array<BuiltBinCalculation & { key: string }> {
  const calculations = asObject(binSpell.mSpellCalculations)
  const { maxRank, slotIndex, isPassive, ddSpell, championBin } = context
  const spellOptions = { maxRank, slotIndex, isPassive, ddSpell, championBin, binSpell: asObject(binSpell.mSpell ?? binSpell) }
  /** `null` = en cours (coupe les références circulaires) ou impossible à construire. */
  const builtByKey = new Map<string, BuiltBinCalculation | null>()

  const buildFormula = (
    calculation: Record<string, unknown>,
    displayAsPercent: boolean,
    precision: number
  ): BuiltBinCalculation => {
    const options: BinCalculationBuildOptions = { ...spellOptions, displayAsPercent, precision }
    const parts = Array.isArray(calculation.mFormulaParts) ? calculation.mFormulaParts : []
    const plain = buildBinCalculationExpression(parts, dataValues, options)
    const html = buildBinCalculationExpression(parts, dataValues, { ...options, htmlRatios: true })
    const fallback = formatValueSeries(plain.baseValues, ' / ')
    const built: BuiltBinCalculation = {
      expression: plain.expression || fallback,
      expressionHtml: html.expression || fallback,
      baseValues: plain.baseValues,
      ratios: plain.ratios,
      displayAsPercent,
    }
    const multiplier = asObject(calculation.mMultiplier)
    if (Object.keys(multiplier).length === 0) return built
    const buildFraction = () => buildFormula({ ...calculation, mMultiplier: undefined }, false, 6)
    return multiplyCalculation(built, buildFraction, multiplier, dataValues, options)
  }

  const build = (key: string, fraction = false): BuiltBinCalculation | null => {
    const id = `${key.toLowerCase()}|${fraction}`
    const known = builtByKey.get(id)
    if (known !== undefined) return known
    builtByKey.set(id, null)
    const built = buildUncached(key, fraction)
    builtByKey.set(id, built)
    return built
  }

  const buildUncached = (key: string, fraction: boolean): BuiltBinCalculation | null => {
    const calculation = findRawBinCalculation(calculations, key)
    const displayAsPercent = !fraction && calculationDisplaysAsPercent(key, calculation, calculations)
    const precision = fraction ? 6 : Number(calculation.mPrecision ?? 2)
    if (calculation.__type === 'GameCalculationModified') {
      const refKey = String(calculation.mModifiedGameCalculation ?? '')
      const ref = build(refKey, fraction)
      const options = { ...spellOptions, displayAsPercent, precision }
      const multiplier = asObject(calculation.mMultiplier)
      return ref && multiplyCalculation(ref, () => build(refKey, true), multiplier, dataValues, options)
    }
    if (calculation.__type === 'GameCalculationConditional') {
      const refKey = conditionalReferenceKey(calculation)
      const ref = findRawBinCalculation(calculations, refKey)
      if (!ref.mFormulaParts) return build(refKey, fraction)
      return buildFormula(
        ref,
        displayAsPercent || (!fraction && calculationUsesPercentDisplay(key, ref)),
        fraction ? 6 : Number(calculation.mPrecision ?? ref.mPrecision ?? 2)
      )
    }
    if (!calculation.__type && !calculation.mFormulaParts) return null
    return buildFormula(calculation, displayAsPercent, precision)
  }

  const isModified = (key: string) => asObject(calculations[key]).__type === 'GameCalculationModified'
  const keys = Object.keys(calculations)
  return [...keys.filter((key) => !isModified(key)), ...keys.filter(isModified)].flatMap((key) => {
    const built = build(key)
    return built ? [{ key: key.toLowerCase(), ...built }] : []
  })
}

function normalizeLookupToken(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '')
}

function findBinSpellForDDragon(
  championBin: ChampionBinJson | null,
  lookupTokens: string[]
): Record<string, unknown> | null {
  if (!championBin) return null
  const tokens = lookupTokens
    .map((token) => String(token || '').trim())
    .filter(Boolean)
    .map((token) => normalizeLookupToken(token))
    .filter(Boolean)
  if (tokens.length === 0) return null

  let bestSpell: Record<string, unknown> | null = null
  let bestScore = -1
  for (const [key, value] of Object.entries(championBin)) {
    if (!value || typeof value !== 'object') continue
    const scriptName = normalizeLookupToken(String(value.mScriptName ?? ''))
    const pathEnd = key.replace(/\\/g, '/').toLowerCase()
    const matchedToken = tokens.find((target) => {
      if (scriptName === target) return true
      return pathEnd.endsWith(`/${target}`)
    })
    if (!matchedToken) continue
    const spell = asObject(value.mSpell)
    if (Object.keys(spell).length === 0) continue
    let score = 0
    if (scriptName === matchedToken) score += 8
    if (pathEnd.endsWith(`/${matchedToken}`)) score += 4
    if (Object.keys(asObject(spell.mSpellCalculations)).length > 0) score += 5
    if (Array.isArray(spell.DataValues) && spell.DataValues.length > 0) score += 3
    if (score > bestScore) {
      bestScore = score
      bestSpell = spell
    }
  }
  return bestSpell
}

function mapCDragonCoefficientKey(key: string): { stat: string; type: 'physical' | 'magic' | 'true' } {
  const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, '')
  if (normalized === 'coefficient1' || normalized.endsWith('coefficient1')) {
    return { stat: 'totalAD', type: 'physical' }
  }
  if (normalized.includes('attack') || normalized.includes('ad')) {
    return { stat: 'totalAD', type: 'physical' }
  }
  return { stat: mapRatioStat(key), type: 'magic' }
}

function extractSpellRatios(
  ddSpell: ChampionSpell,
  cdSpell: CDragonChampionSpell,
  binSpell?: Record<string, unknown> | null
): BinRatio[] {
  const maxRank = Number(ddSpell.maxrank ?? cdSpell.maxLevel ?? 0)
  const ratios: BinRatio[] = []
  const binDataValues = extractBinDataValues(binSpell ?? {}, maxRank)
  const binCalculations = extractBinCalculations(binSpell ?? {}, binDataValues, {
    maxRank,
    slotIndex: inferSpellSlotIndex(ddSpell),
  })
  const fromBin = binCalculations.flatMap((calc) => calc.ratios)
  if (fromBin.length > 0) return fromBin

  const ddVars = Array.isArray(ddSpell.vars) ? (ddSpell.vars as Array<Record<string, unknown>>) : []
  ddVars.forEach((entry) => {
    const coeff = trimByMaxRank(parseNumberArray(entry.coeffs), maxRank)
    if (coeff.length === 0) return
    const link = String(entry.link ?? '')
    const stat = mapRatioStat(link)
    const lower = link.toLowerCase()
    const type: 'physical' | 'magic' | 'true' = lower.includes('attack') ? 'physical' : 'magic'
    ratios.push({ stat, coefficient: coeff, type })
  })

  const cdCoefficients = asObject(cdSpell.coefficients)
  for (const [key, value] of Object.entries(cdCoefficients)) {
    const coeff = trimByMaxRank(typeof value === 'number' ? [value] : parseNumberArray(value), maxRank)
    if (coeff.length === 0 || coeff.every((c) => c === 0)) continue
    const mapped = mapCDragonCoefficientKey(key)
    ratios.push({ stat: mapped.stat, coefficient: coeff, type: mapped.type })
  }
  for (const dataValue of binDataValues) {
    const lower = dataValue.name.toLowerCase()
    if (!lower.includes('ratio')) continue
    const stat = mapRatioStat(lower)
    const type: 'physical' | 'magic' | 'true' = lower.includes('ad') ? 'physical' : 'magic'
    ratios.push({ stat, coefficient: dataValue.values, type })
  }
  return ratios
}

function extractSpellEffects(
  ddSpell: ChampionSpell,
  cdSpell: CDragonChampionSpell,
  binSpell?: Record<string, unknown> | null
): Array<{ key: string; values: number[] }> {
  const maxRank = Number(ddSpell.maxrank ?? cdSpell.maxLevel ?? 0)
  const out = new Map<string, number[]>()
  const ddEffect = ddSpell.effect
  if (Array.isArray(ddEffect)) {
    ddEffect.forEach((entry, idx) => {
      const values = trimByMaxRank(parseNumberArray(entry), maxRank)
      if (idx <= 0 || values.length === 0) return
      out.set(`e${idx}`, values)
    })
  }

  const effectAmounts = asObject(cdSpell.effectAmounts)
  for (const [key, valuesRaw] of Object.entries(effectAmounts)) {
    const values = trimByMaxRank(parseNumberArray(valuesRaw), maxRank)
    if (values.length === 0) continue
    out.set(key.toLowerCase(), values)
  }
  const binDataValues = extractBinDataValues(binSpell ?? {}, maxRank)
  for (const value of binDataValues) {
    if (!out.has(value.name.toLowerCase())) {
      out.set(value.name.toLowerCase(), value.values)
    }
  }
  return Array.from(out.entries()).map(([key, values]) => ({ key, values }))
}

function formatRatioComponentLabel(
  ratio: StatRatio,
  rankIndex = 0
): string {
  const coeffs = ratio.coefficient.filter(Number.isFinite)
  const coeff = coeffs[Math.min(rankIndex, coeffs.length - 1)]
  if (!coeff) return ''
  return formatRatioAmount(ratio, [coeff])
}

function isAdStatKey(stat: string): boolean {
  const normalized = stat.toLowerCase().replace(/[^a-z0-9]/g, '')
  return normalized === 'totalad' || normalized === 'bonusad' || normalized === 'attackdamage'
}

function isApStatKey(stat: string): boolean {
  const normalized = stat.toLowerCase().replace(/[^a-z0-9]/g, '')
  return normalized === 'ap' || normalized === 'abilitypower' || normalized === 'spelldamage'
}

function applySplitDamageComponentAliases(
  setVar: (key: string, value: string) => void,
  calculations: Array<{
    key: string
    baseValues: number[]
    ratios: StatRatio[]
  }>,
  dataValues: Array<{ name: string; values: number[] }>,
  rankIndex = 0
): void {
  const findCalc = (...keys: string[]) =>
    calculations.find((entry) => keys.some((key) => entry.key.toLowerCase() === key.toLowerCase()))

  const applyFromCalculation = (
    calculation:
      | {
          key: string
          baseValues: number[]
          ratios: StatRatio[]
        }
      | undefined,
    suffix: '' | 'extra'
  ) => {
    if (!calculation) return
    for (const ratio of calculation.ratios ?? []) {
      if (ratio.per) continue
      const key = suffix === 'extra'
        ? isAdStatKey(ratio.stat)
          ? 'addamageextra'
          : isApStatKey(ratio.stat)
            ? 'apdamageextra'
            : null
        : isAdStatKey(ratio.stat)
          ? 'addamage'
          : isApStatKey(ratio.stat)
            ? 'apdamage'
            : null
      if (!key) continue
      const rendered = formatRatioComponentLabel(ratio, rankIndex)
      if (rendered) setVar(key, rendered)
    }
  }

  applyFromCalculation(
    findCalc('damage', 'totaldamage', 'cast1damage', 'e1damage'),
    ''
  )
  applyFromCalculation(findCalc('miniondamage', 'bonusminiondamage'), 'extra')

  const firstScalar = (name: string): number | null => {
    const entry = dataValues.find((value) => value.name.toLowerCase() === name.toLowerCase())
    if (!entry || entry.values.length === 0) return null
    const value = Number(entry.values[Math.min(rankIndex, entry.values.length - 1)])
    return Number.isFinite(value) ? value : null
  }

  const adRatioValue =
    firstScalar('tadratio') ?? firstScalar('totaladratio') ?? firstScalar('passivebadratio')
  if (adRatioValue != null && adRatioValue > 0) {
    const adStat = firstScalar('totaladratio') != null ? 'totalAD' : 'bonusAD'
    const rendered = formatRatioComponentLabel(
      { stat: adStat, coefficient: [adRatioValue] },
      rankIndex
    )
    if (rendered) setVar('addamage', rendered)
  }

  const apRatioValue =
    firstScalar('apratio') ?? firstScalar('totalapratio') ?? firstScalar('passiveapratio')
  if (apRatioValue != null && apRatioValue > 0) {
    const rendered = formatRatioComponentLabel({ stat: 'AP', coefficient: [apRatioValue] }, rankIndex)
    if (rendered) setVar('apdamage', rendered)
  }

  const baseDamage = firstScalar('basedamage')
  if (baseDamage != null) {
    setVar('basedamage1', formatResolvedNumber(baseDamage))
  }

  const passiveSpeed = findCalc('passivespeedbonus')
  if (passiveSpeed && passiveSpeed.baseValues.length > 0) {
    const base = passiveSpeed.baseValues[Math.min(rankIndex, passiveSpeed.baseValues.length - 1)]!
    const pct = Math.abs(base) <= 1 ? base * 100 : base
    setVar('passivespeedbonus', `${formatResolvedNumber(pct)}%`)
  }
}

function buildSpellVariableMap(
  ddSpell: ChampionSpell,
  cdSpell: CDragonChampionSpell,
  binSpell?: Record<string, unknown> | null,
  sharedVars?: Map<string, string>,
  options?: { isPassive?: boolean }
): Map<string, string> {
  const maxRank = options?.isPassive
    ? PASSIVE_CHAMPION_LEVELS.length
    : Number(ddSpell.maxrank ?? cdSpell.maxLevel ?? DEFAULT_ABILITY_MAX_RANK) || DEFAULT_ABILITY_MAX_RANK
  const map = new Map<string, string>()
  const setVar = (key: string, value: string): void => {
    const normalized = key.toLowerCase()
    map.set(normalized, value)
    const compact = normalized.replace(/[^a-z0-9]/g, '')
    if (compact) map.set(compact, value)
  }
  extractSpellEffects(ddSpell, cdSpell, binSpell).forEach((effect) => {
    setVar(effect.key, formatValueSeries(effect.values))
  })
  if (Array.isArray(ddSpell.effect)) {
    ddSpell.effect.forEach((entry, idx) => {
      if (idx <= 0) return
      const values = trimByMaxRank(parseNumberArray(entry), maxRank)
      if (values.length === 0) return
      setVar(`effect${idx}amount`, formatValueSeries(values))
    })
  }
  const binDataValues = extractBinDataValues(binSpell ?? {}, maxRank)
  binDataValues.forEach((entry) => {
    setVar(entry.name, formatValueSeries(entry.values))
  })
  if (options?.isPassive) {
    const id = String(ddSpell.id ?? '').toLowerCase()
    // Riot sometimes ships passive templates with legacy @fXX@ placeholders.
    // Provide known aliases from bin data values when available.
    if (id.includes('xayahpassive')) {
      const fAliases: Array<[string, string]> = [
        ['f12', 'PFeatherDuration'],
        ['f14', 'PStacksPerCast'],
        ['f16', 'PDamageFalloffMax'],
      ]
      fAliases.forEach(([alias, dataKey]) => {
        const found = binDataValues.find((entry) => entry.name.toLowerCase() === dataKey.toLowerCase())
        if (found && found.values.length > 0) {
          setVar(alias, formatValueSeries(found.values))
        }
      })
    }
  }
  const calculations = extractBinCalculations(binSpell ?? {}, binDataValues, {
    maxRank,
    slotIndex: inferSpellSlotIndex(ddSpell),
    isPassive: options?.isPassive,
    ddSpell,
  })
  calculations.forEach((calculation) => {
    const calcKeyLower = calculation.key.toLowerCase()
    if (calcKeyLower === 'currentcritdamage') {
      const mod = binDataValues.find((v) => v.name.toLowerCase() === 'critdamagemod')
      if (mod && mod.values.length > 0) {
        const pct = formatValueSeries(mod.values.map((v) => Math.round(v * 100)))
        setVar(calculation.key, `${pct}%`)
        return
      }
    }
    if (calcKeyLower.includes('passivemanacalctooltip') || calcKeyLower.includes('manacalctooltip')) {
      if (calculation.baseValues.length > 0) {
        const percentSeries = calculation.baseValues.map((value) => {
          const normalized = value > 0 && value <= 1 ? value * 100 : value
          return Number(normalized.toFixed(2))
        })
        setVar(calculation.key, formatValueSeries(percentSeries))
        return
      }
    }
    let rendered =
      calculation.expressionHtml ||
      calculation.expression ||
      (calculation.baseValues.length > 0 ? formatValueSeries(calculation.baseValues, ' / ') : '')
    if (
      options?.isPassive &&
      calculation.baseValues.length > 0 &&
      calculation.ratios.some((ratio) => ratio.coefficient.some((coeff) => Math.abs(coeff) >= 5))
    ) {
      rendered = formatValueSeries(calculation.baseValues, ' / ')
    }
    if (!rendered && calculation.ratios.length > 0) {
      rendered = calculation.ratios
        .map((ratio) => formatRatioSuffix(ratio, { html: Boolean(calculation.expressionHtml) }))
        .filter(Boolean)
        .join(' ')
    }
    if (rendered) {
      setVar(calculation.key, rendered)
    } else if (calculation.displayAsPercent) {
      // Calcul non rendu (part hashée, ex. K'Sante P PercentHealthDamage) mais
      // une data value homonyme (locale ou partagée) fournit la série brute :
      // reformater en %.
      const compactKey = calcKeyLower.replace(/[^a-z0-9]/g, '')
      const existing =
        map.get(calcKeyLower) ??
        map.get(compactKey) ??
        sharedVars?.get(calcKeyLower) ??
        sharedVars?.get(compactKey)
      const numbers = existing ? parseNumberSeries(existing) : []
      if (numbers.length > 0 && numbers.every((v) => Math.abs(v) < 1)) {
        const scaled = numbers.map((v) => Number((v * 100).toFixed(2)))
        setVar(calculation.key, `${formatValueSeries(scaled, ' / ')}%`)
      }
    }
  })
  applySplitDamageComponentAliases(setVar, calculations, binDataValues)
  const cooldown = trimByMaxRank(parseNumberArray(ddSpell.cooldown), maxRank)
  if (cooldown.length > 0) setVar('cooldown', formatValueSeries(cooldown))
  const cost = trimByMaxRank(parseNumberArray(ddSpell.cost), maxRank)
  if (cost.length > 0) setVar('cost', formatValueSeries(cost))
  const range = trimByMaxRank(parseNumberArray(ddSpell.range), maxRank)
  if (range.length > 0) setVar('range', formatValueSeries(range))

  // Add scalar and array numeric values from CDragon spell for tooltip variables
  // like slowduration, stunduration, etc.
  for (const [key, raw] of Object.entries(cdSpell)) {
    const normalizedKey = key.toLowerCase()
    if (!normalizedKey) continue
    if (map.has(normalizedKey)) continue
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      setVar(normalizedKey, formatResolvedNumber(raw))
      continue
    }
    const arr = trimByMaxRank(parseNumberArray(raw), maxRank)
    if (arr.length > 0) {
      setVar(normalizedKey, formatValueSeries(arr))
    }
  }

  for (const [key, raw] of Object.entries(ddSpell)) {
    const normalizedKey = key.toLowerCase()
    if (!normalizedKey || map.has(normalizedKey)) continue
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      setVar(normalizedKey, formatResolvedNumber(raw))
      continue
    }
    const arr = trimByMaxRank(parseNumberArray(raw), maxRank)
    if (arr.length > 0) {
      setVar(normalizedKey, formatValueSeries(arr))
    }
  }

  if (sharedVars) {
    for (const [key, value] of sharedVars.entries()) {
      const normalized = key.toLowerCase()
      if (!map.has(normalized)) {
        map.set(normalized, value)
      }
      const compact = normalized.replace(/[^a-z0-9]/g, '')
      if (compact && !map.has(compact)) {
        map.set(compact, value)
      }
    }
  }

  return map
}

/** Riot client tokens: %i:scaleArmor%{{ f1 }} — icon + dynamic armor value (f1/f2 not in bin). */
function normalizeRiotInlineIconTokens(raw: string): string {
  let text = raw
  // Armor % is already in the sentence; drop redundant (icon + unresolved f1/f2).
  text = text.replace(/\s*\(%i:scalearmor%\{\{\s*f1\s*\}\}\)/gi, '')
  text = text.replace(/\s*\(%i:scalearmor%\{\{\s*f2\s*\}\}\)/gi, '')
  // e.g. %i:OnHit% <OnHit>…</OnHit> — drop token when the semantic tag follows.
  text = text.replace(/%i:([a-zA-Z][a-zA-Z0-9]*)%\s*(<\s*\1\b)/gi, '$1')
  text = text.replace(/%i:([a-zA-Z][a-zA-Z0-9]*)%/gi, (_match, tag: string) => {
    const meta = TOOLTIP_TAG_MAP[tag.toLowerCase()]
    if (!meta?.icon) return ''
    return `<span class="tooltip-icon tooltip-icon-${meta.icon}" aria-hidden="true"></span>`
  })
  return text
}

function wrapTrueDamageHtml(inner: string): string {
  const trimmed = inner.trim()
  if (!trimmed) return ''
  return `<span class="dmg-true"><span class="tooltip-icon tooltip-icon-true" aria-hidden="true"></span> ${trimmed}</span>`
}

function firstScalarFromDataValues(
  dataValues: Array<{ name: string; values: number[] }>,
  name: string
): number | null {
  const entry = dataValues.find((v) => v.name.toLowerCase() === name.toLowerCase())
  if (!entry || entry.values.length === 0) return null
  const value = Number(entry.values[0])
  return Number.isFinite(value) ? value : null
}

type StringTableEntries = Record<string, string>

function extractPassiveTooltipLocKeys(
  binSpell: Record<string, unknown> | null | undefined
): { tooltipKey?: string; extendedKey?: string; summaryKey?: string; keyName?: string } {
  if (!binSpell) return {}
  const client = asObject(binSpell.mClientData)
  const tooltipData = asObject(client.mTooltipData)
  const locKeys = asObject(tooltipData.mLocKeys)
  return {
    tooltipKey: String(locKeys.keyTooltip ?? '').trim() || undefined,
    extendedKey:
      String(locKeys.keyTooltipExtendedBelowLine ?? locKeys.keyTooltipExtended ?? '').trim() ||
      undefined,
    summaryKey: String(locKeys.keySummary ?? locKeys.keyTooltipSimple ?? '').trim() || undefined,
    keyName: String(locKeys.keyName ?? '').trim() || undefined,
  }
}

function lookupStringTableEntry(entries: StringTableEntries, key: string): string {
  const normalized = String(key ?? '').trim().toLowerCase()
  if (!normalized) return ''
  return String(entries[normalized] ?? '').trim()
}

function spellRefToStringTableKeys(ref: string, gameMode = 1): string[] {
  const trimmed = String(ref ?? '').trim()
  if (!trimmed) return []
  const withGamemode = trimmed.replace(/@gamemodeinteger@/gi, String(gameMode))
  const match = withGamemode.match(/^spell_([a-z0-9_]+)_tooltip(?:_(\d+))?$/i)
  if (!match) return []
  const scriptPart = String(match[1] ?? '').toLowerCase()
  const modeSuffix = match[2] ? String(match[2]) : String(gameMode)
  return [
    `spell_${scriptPart}_tooltip_${modeSuffix}`,
    `spell_${scriptPart}_tooltip_${gameMode}`,
    `spell_${scriptPart}_tooltip`,
  ]
}

function resolveStringTableMustacheRefs(
  raw: string,
  entries: StringTableEntries,
  gameMode = 1,
  depth = 0
): string {
  if (!raw || depth > 6) return raw
  let out = String(raw)
  out = out.replace(/@gamemodeinteger@/gi, String(gameMode))
  out = out.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_match, expression: string) => {
    const expr = String(expression).trim()
    if (!expr) return _match
    const spellKeys = spellRefToStringTableKeys(expr, gameMode)
    for (const key of spellKeys) {
      const resolved = lookupStringTableEntry(entries, key)
      if (resolved) {
        return resolveStringTableMustacheRefs(resolved, entries, gameMode, depth + 1)
      }
    }
    const direct = lookupStringTableEntry(entries, expr)
    if (direct) {
      return resolveStringTableMustacheRefs(direct, entries, gameMode, depth + 1)
    }
    return _match
  })
  if (out !== raw && depth < 6) {
    return resolveStringTableMustacheRefs(out, entries, gameMode, depth + 1)
  }
  return out
}

function extractClientTooltipMarkup(raw: string): string {
  let text = sanitizeRiotTooltipMarkup(String(raw ?? '').trim())
  if (!text) return ''
  const mainMatch = text.match(/<mainText>([\s\S]*?)<\/mainText>/i)
  if (mainMatch) text = mainMatch[1].trim()
  text = text.replace(/<rules>([\s\S]*?)<\/rules>/gi, '<span class="tooltip-rules">$1</span>')
  text = text
    .replace(/<\/?titleLeft[^>]*>/gi, '')
    .replace(/<\/?titleRight[^>]*>/gi, '')
    .replace(/<\/?subtitleLeft[^>]*>/gi, '')
    .replace(/<\/?subtitleRight[^>]*>/gi, '')
    .replace(/<\/?postScriptLeft[^>]*>/gi, '')
    .replace(/<\/?postScriptRight[^>]*>/gi, '')
    .replace(/<infoArea>[\s\S]*?<\/infoArea>/gi, '')
    .replace(/<br\s*\/?>\s*<br\s*\/?>/gi, '<br><br>')
  return text.trim()
}

function buildChampionPassivePrefixes(championId: string): string[] {
  const id = normalizeChampionBinId(championId)
  return [...new Set([id, `${id}p`, `${id}passive`, `${id}passivebuff`])]
}

function derivePassiveScriptTokensFromLocKeys(locKeys: ReturnType<typeof extractPassiveTooltipLocKeys>): string[] {
  const out = new Set<string>()
  const candidates = [locKeys.tooltipKey, locKeys.extendedKey, locKeys.summaryKey]
  for (const raw of candidates) {
    const key = String(raw ?? '').trim().toLowerCase()
    if (!key) continue
    const stripped = key
      .replace(/^spell_/, '')
      .replace(/^generatedtip_passive_/, '')
      .replace(/^game_character_passivetooltip_/, '')
      .replace(/_(tooltipwithextendedbehaviorhint|tooltipextended|tooltip|summary|description)$/g, '')
      .replace(/_+\d+$/g, '')
      .trim()
    if (stripped) out.add(stripped)
  }
  return [...out]
}

function expandPassiveScriptTokenVariants(token: string, championId: string): string[] {
  const out = new Set<string>()
  const normalizedToken = String(token ?? '').trim().toLowerCase()
  if (!normalizedToken) return []
  out.add(normalizedToken)
  const id = normalizeChampionBinId(championId)
  if (id) {
    if (normalizedToken.startsWith(id) && normalizedToken.length > id.length) {
      const rest = normalizedToken.slice(id.length).replace(/^_+/, '')
      if (rest) {
        out.add(`${id}_${rest}`)
        out.add(`${id}${rest}`)
      }
    } else {
      out.add(`${id}_${normalizedToken}`)
      out.add(`${id}${normalizedToken}`)
    }
  }
  return [...out]
}

/** Client tooltips use @PassiveHealAmount@ or @HealthPercentPer5*100@; parser expects {{ … }}. */
function normalizeAtVariablesToMustache(raw: string): string {
  return raw.replace(/@([a-zA-Z0-9_.:]+(?:\*[.\d-]+)?)@/gi, '{{ $1 }}')
}

function sanitizeRiotTooltipMarkup(raw: string): string {
  let text = String(raw ?? '')
  text = text.replace(/<font\b[^>]*>/gi, '')
  text = text.replace(/<\/font>/gi, '')
  text = text.replace(/<color\b[^>]*>/gi, '')
  text = text.replace(/<\/color>/gi, '')
  return text
}

function cleanupTooltipArtifacts(html: string): string {
  let out = String(html ?? '')
  out = out.replace(/\(\s*\+\s*-\s*\)/g, '')
  out = out.replace(/\(\s*\+-\s*\)/g, '')
  out = out.replace(/\(\s*-\s*\)/g, '')
  out = out.replace(
    /<span class="tooltip-tag[^"]*">\s*\+\s*<span class="tooltip-tag[^"]*">\(\s*-\s*\)<\/span>\s*<\/span>/g,
    ''
  )
  out = out.replace(/<span class="[^"]*">\s*-\s*<\/span>/g, '')
  out = out.replace(/\}\}(?=\s*(?:<|$))/g, '')
  // « %% » n'est jamais légitime : valeur résolue avec % + % littéral du template.
  out = out.replace(/%{2,}/g, '%')
  out = out.replace(/\s{2,}/g, ' ')
  return out.trim()
}

function stripInlineHtmlTags(html: string): string {
  return String(html ?? '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function buildPassiveStringTableLookupKeys(
  championId: string,
  binSpell: Record<string, unknown> | null | undefined,
  locKeys: ReturnType<typeof extractPassiveTooltipLocKeys>,
  gameMode = 1
): string[] {
  const id = normalizeChampionBinId(championId)
  const scriptName = String(binSpell?.mScriptName ?? '').trim().toLowerCase()
  const prefixes = buildChampionPassivePrefixes(championId)
  const keys: string[] = [
    locKeys.tooltipKey ?? '',
    scriptName ? `spell_${scriptName}_tooltip_${gameMode}` : '',
    scriptName ? `spell_${scriptName}_tooltip` : '',
    scriptName ? `generatedtip_passive_${scriptName}_tooltip` : '',
    locKeys.extendedKey ?? '',
    scriptName ? `spell_${scriptName}_tooltipextended` : '',
    scriptName ? `generatedtip_passive_${scriptName}_tooltipextended` : '',
  ]
  for (const prefix of prefixes) {
    keys.push(
      `spell_${prefix}_tooltip_${gameMode}`,
      `spell_${prefix}_tooltip`,
      `generatedtip_passive_${prefix}_tooltip`,
      `spell_${prefix}passivebuff_tooltip_${gameMode}`,
      `spell_${prefix}passivebuff_tooltip`,
      `generatedtip_passive_${prefix}passivebuff_tooltip`,
      `spell_${prefix}passive_tooltip_${gameMode}`,
      `spell_${prefix}passive_tooltip`,
      `spell_${prefix}_tooltipextended`,
      `spell_${prefix}passivebuff_tooltipextended`,
      `generatedtip_passive_${prefix}_tooltipextended`
    )
  }
  keys.push(
    `spell_${id}passive_tooltip_${gameMode}`,
    `spell_${id}passive_tooltip`,
    `spell_${id}passive_tooltipextended`,
    locKeys.summaryKey ?? '',
    `spell_${id}passive_summary`,
    scriptName ? `generatedtip_passive_${scriptName}_description` : '',
    `game_character_passivetooltip_${id}`,
    `game_character_passivedescription_${id}`
  )

  // Many passives live under generatedtip_passive_{ruby_}{scriptToken}_tooltip.
  const scriptTokens = derivePassiveScriptTokensFromLocKeys(locKeys)
  scriptTokens.forEach((token) => {
    const variants = expandPassiveScriptTokenVariants(token, championId)
    variants.forEach((variant) => {
      keys.push(
        `generatedtip_passive_${variant}_tooltip`,
        `generatedtip_passive_${variant}_tooltipextended`,
        `generatedtip_passive_${variant}_tooltipwithextendedbehaviorhint`,
        `generatedtip_passive_ruby_${variant}_tooltip`,
        `generatedtip_passive_ruby_${variant}_tooltipextended`,
        `generatedtip_passive_ruby_${variant}_tooltipwithextendedbehaviorhint`
      )
    })
  })

  const normalized = keys
    .filter((key): key is string => Boolean(key))
    .map((key) => key.toLowerCase())
  return [...new Set(normalized)]
}

function isDetailedPassiveTooltipKey(key: string): boolean {
  const normalized = key.toLowerCase()
  if (normalized.endsWith('_summary') || normalized.endsWith('_description')) return false
  if (normalized.includes('simple')) return false
  return (
    normalized.endsWith('_tooltip') ||
    normalized.includes('_tooltip') ||
    normalized.includes('tooltipextended')
  )
}

function normalizePassiveStringTableSection(
  section: string,
  stringTable: StringTableEntries,
  gameMode: number
): string {
  const resolved = resolveStringTableMustacheRefs(String(section ?? ''), stringTable, gameMode)
  const extracted = extractClientTooltipMarkup(resolved)
  let out = extracted || resolved
  out = out.replace(/@?spellmodifierdescriptionappend@?/gi, '')
  return normalizeAtVariablesToMustache(out)
}

function scorePassiveTooltipCandidate(text: string): number {
  const trimmed = String(text ?? '').trim()
  if (!trimmed || isBrokenTooltipText(trimmed) || isMetaDdragonTooltip(trimmed)) return -1
  let score = trimmed.length
  if (trimmed.includes('{{') || trimmed.includes('@')) score -= 80
  if (/<titleLeft>/i.test(trimmed)) score -= 40
  if (trimmed.includes('tooltip-rules')) score += 20
  return score
}

function pickBestPassiveTooltipFromKeys(
  lookupKeys: string[],
  stringTable: StringTableEntries,
  gameMode: number,
  options?: { extended?: boolean }
): string {
  let best = ''
  let bestScore = -1
  for (const key of lookupKeys) {
    const isExtended = key.includes('extended') || key.includes('tooltipextended')
    if (options?.extended && !isExtended) continue
    if (!options?.extended && isExtended) continue
    if (!options?.extended && !isDetailedPassiveTooltipKey(key)) continue
    if (options?.extended && key.endsWith('_summary')) continue
    const raw = lookupStringTableEntry(stringTable, key)
    if (!raw) continue
    const normalized = normalizePassiveStringTableSection(raw, stringTable, gameMode)
    const score = scorePassiveTooltipCandidate(normalized)
    if (score > bestScore) {
      bestScore = score
      best = normalized
    }
  }
  return best
}

function extractSupplementalPassiveSection(main: string, extended: string): string {
  const mainPlain = normalizeTooltipPlainText(main).replace(/\s+/g, ' ').trim()
  const extPlain = normalizeTooltipPlainText(extended).replace(/\s+/g, ' ').trim()
  if (!extPlain) return ''
  if (mainPlain && extPlain === mainPlain) return ''
  if (mainPlain && extPlain.startsWith(mainPlain)) {
    const rulesOnly = extended.match(/<span class="tooltip-rules">[\s\S]*<\/span>/i)
    if (rulesOnly?.[0]) return rulesOnly[0]
    const remainder = extended.slice(extended.toLowerCase().indexOf('<br'))
    return remainder.trim()
  }
  const rulesOnly = extended.match(/<span class="tooltip-rules">[\s\S]*<\/span>/i)
  if (rulesOnly?.[0] && !mainPlain.includes(normalizeTooltipPlainText(rulesOnly[0]).slice(0, 40))) {
    return rulesOnly[0]
  }
  if (mainPlain && extPlain.includes(mainPlain.slice(0, Math.min(60, mainPlain.length)))) {
    const rulesOnlyMatch = extended.match(/<span class="tooltip-rules">[\s\S]*<\/span>/i)
    return rulesOnlyMatch?.[0] ?? ''
  }
  return extended
}

function resolvePassiveTooltipContent(args: {
  championId: string
  passiveBinSpell: Record<string, unknown> | null
  stringTable: StringTableEntries
}): { main: string; extended: string[] } {
  const { championId, passiveBinSpell, stringTable } = args
  const locKeys = extractPassiveTooltipLocKeys(passiveBinSpell)
  const gameMode = resolveGameModeInteger(passiveBinSpell)
  const lookupKeys = buildPassiveStringTableLookupKeys(championId, passiveBinSpell, locKeys, gameMode)
  let main = pickBestPassiveTooltipFromKeys(lookupKeys, stringTable, gameMode)

  const extendedKeys = lookupKeys.filter((key) => key.includes('extended') || key.includes('tooltipextended'))
  const discoveredKeys: string[] = []
  if (!main) {
    const id = normalizeChampionBinId(championId)
    if (id) {
      for (const key of Object.keys(stringTable)) {
        const normalized = key.toLowerCase()
        if (!normalized.startsWith('generatedtip_passive_')) continue
        if (!normalized.includes(id)) continue
        if (!normalized.includes('tooltip')) continue
        if (normalized.includes('tooltipsimple')) continue
        if (normalized.includes('tft_')) continue
        discoveredKeys.push(normalized)
      }
      const fallbackMain = pickBestPassiveTooltipFromKeys(discoveredKeys, stringTable, gameMode)
      if (fallbackMain) {
        main = fallbackMain
      }
    }
  }

  const allExtendedKeys = [
    ...extendedKeys,
    ...discoveredKeys.filter((key) => key.includes('extended') || key.includes('tooltipextended')),
  ]
  const extended: string[] = []
  for (const key of allExtendedKeys) {
    const raw = lookupStringTableEntry(stringTable, key)
    if (!raw) continue
    const normalized = normalizePassiveStringTableSection(raw, stringTable, gameMode)
    if (!normalized || isMetaDdragonTooltip(normalized) || isBrokenTooltipText(normalized)) continue
    const supplemental = main ? extractSupplementalPassiveSection(main, normalized) : normalized
    if (!supplemental || extended.includes(supplemental)) continue
    extended.push(supplemental)
  }

  return { main, extended }
}

function isBrokenTooltipText(text: string): boolean {
  const trimmed = String(text ?? '').trim()
  if (!trimmed) return true
  if (trimmed === '-}}' || trimmed === '-' || trimmed === '}}' || trimmed === '{{') return true
  if (/^[-{}]+$/.test(trimmed)) return true
  return false
}

function isMetaDdragonTooltip(raw: string): boolean {
  const text = String(raw ?? '').trim()
  if (!text) return false
  if (/spell_[a-z0-9]+_tooltip/i.test(text)) return true
  if (/\{\{\s*spell_[a-z0-9_]+_tooltip/i.test(text)) return true
  if (/@gamemodeinteger@/i.test(text)) return true
  const withoutSpellModAppend = text.replace(/\{\{\s*spellmodifierdescriptionappend\s*\}\}/gi, '').trim()
  if (!withoutSpellModAppend || /^\s*$/.test(withoutSpellModAppend)) return true
  if (/\{\{[^{}]*\{\{/.test(text)) return true
  return false
}

function resolveGameModeInteger(binSpell?: Record<string, unknown> | null): number {
  if (!binSpell) return 1
  const dataValues = extractBinDataValues(binSpell, DEFAULT_ABILITY_MAX_RANK)
  const entry = dataValues.find((v) => v.name.toLowerCase() === 'gamemodeinteger')
  const value = entry?.values?.[0]
  if (value != null && Number.isFinite(value)) {
    const mode = Math.round(value)
    return mode > 0 ? mode : 1
  }
  return 1
}

function buildSpellStringTableLookupKeys(
  ddSpell: ChampionSpell,
  binSpell: Record<string, unknown> | null | undefined,
  gameMode: number
): string[] {
  const spellId = String(ddSpell.id ?? '').trim().toLowerCase()
  const scriptName = String(binSpell?.mScriptName ?? '').trim().toLowerCase()
  const locKeys = extractPassiveTooltipLocKeys(binSpell)
  const keys = [
    locKeys.tooltipKey,
    `spell_${spellId}_tooltip_${gameMode}`,
    scriptName ? `spell_${scriptName}_tooltip_${gameMode}` : '',
    `spell_${spellId}_tooltip`,
    scriptName ? `spell_${scriptName}_tooltip` : '',
    locKeys.extendedKey,
    scriptName ? `spell_${scriptName}_tooltipextended` : '',
    `spell_${spellId}_tooltipextended`,
    locKeys.summaryKey,
    `spell_${spellId}_summary`,
    scriptName ? `generatedtip_spell_${scriptName}_description` : '',
  ]
  return [...new Set(keys.filter((k): k is string => Boolean(k)).map((key) => key.toLowerCase()))]
}

function isUsableSpellTooltipKey(key: string): boolean {
  const normalized = key.toLowerCase()
  if (
    normalized.includes('tooltiplevelup') ||
    normalized.includes('displayname') ||
    normalized.includes('pickchoice')
  ) {
    return false
  }
  if (normalized.endsWith('_summary') && !normalized.includes('tooltip')) return false
  return normalized.includes('tooltip')
}

function normalizeStringTableTooltipSection(
  section: string,
  stringTable: StringTableEntries,
  gameMode = 1
): string {
  const resolved = resolveStringTableMustacheRefs(
    sanitizeRiotTooltipMarkup(String(section ?? '')),
    stringTable,
    gameMode
  )
  const extracted = extractClientTooltipMarkup(resolved)
  let out = extracted || resolved
  out = out.replace(/@?spellmodifierdescriptionappend@?/gi, '')
  return normalizeAtVariablesToMustache(out)
}

function splitTooltipParagraphsForCompare(html: string): string[] {
  return String(html ?? '')
    .replace(/<titleLeft>[\s\S]*?<\/titleLeft>/gi, '')
    .replace(/<infoArea>[\s\S]*?<\/infoArea>/gi, '')
    .split(/<br\s*\/?>\s*<br\s*\/?>/gi)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
}

function areAllTooltipParagraphsContainedIn(containerHtml: string, sectionHtml: string): boolean {
  const containerPlain = normalizeTooltipPlainText(containerHtml).replace(/\s+/g, ' ').trim()
  if (!containerPlain) return false
  const paragraphs = splitTooltipParagraphsForCompare(sectionHtml)
  if (paragraphs.length === 0) return false
  for (const paragraph of paragraphs) {
    const plain = normalizeTooltipPlainText(paragraph).replace(/\s+/g, ' ').trim()
    if (plain.length < 16) continue
    if (!containerPlain.includes(plain)) return false
  }
  return true
}

function isDuplicateTooltipSection(mainHtml: string, sectionHtml: string): boolean {
  const mainPlain = normalizeTooltipPlainText(mainHtml).replace(/\s+/g, ' ').trim()
  const sectionPlain = normalizeTooltipPlainText(sectionHtml).replace(/\s+/g, ' ').trim()
  if (!sectionPlain) return true
  if (!mainPlain) return false
  if (sectionPlain === mainPlain) return true
  if (sectionPlain.length > 40 && mainPlain.includes(sectionPlain.slice(0, Math.min(100, sectionPlain.length)))) {
    return true
  }
  if (mainPlain.length > 40 && sectionPlain.includes(mainPlain.slice(0, Math.min(100, mainPlain.length)))) {
    return true
  }
  return false
}

function isNearDuplicateTooltipSection(mainHtml: string, sectionHtml: string): boolean {
  const normalize = (value: string): string =>
    value
      .toLowerCase()
      .replace(/\d+(?:[.,]\d+)?/g, '')
      .replace(/[^a-zàâäçéèêëîïôöùûüÿñæœ\s]/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  const mainPlain = normalize(normalizeTooltipPlainText(mainHtml))
  const sectionPlain = normalize(normalizeTooltipPlainText(sectionHtml))
  if (!mainPlain || !sectionPlain) return false
  const firstSentence = (value: string): string => {
    const idx = value.search(/[.!?]/)
    return (idx >= 0 ? value.slice(0, idx) : value).trim()
  }
  const mainFirst = firstSentence(mainPlain)
  const sectionFirst = firstSentence(sectionPlain)
  if (mainFirst.length < 30 || sectionFirst.length < 30) return false
  if (mainFirst === sectionFirst) return true
  if (mainPlain.includes(sectionFirst) || sectionPlain.includes(mainFirst)) return true

  const sharedOpening = 18
  if (
    mainPlain.length > 80 &&
    sectionPlain.length > 80 &&
    mainPlain.slice(0, sharedOpening) === sectionPlain.slice(0, sharedOpening) &&
    (/r[eé]activ/i.test(mainPlain) || /recast/i.test(mainPlain)) &&
    (/r[eé]activ/i.test(sectionPlain) || /recast/i.test(sectionPlain) || /relanc/i.test(sectionPlain))
  ) {
    return true
  }
  return false
}

function buildUniqueSupplementalSections(mainHtml: string, sections: string[]): string[] {
  const mainPlain = normalizeTooltipPlainText(mainHtml).replace(/\s+/g, ' ').trim()
  const seen = new Set<string>()
  const out: string[] = []
  for (const section of sections) {
    const supplemental = extractSupplementalPassiveSection(mainHtml, section)
      .replace(/^(?:<br\s*\/?>\s*)+/i, '')
      .trim()
    if (!supplemental) continue
    const fragments = supplemental
      .split(/<br\s*\/?>\s*<br\s*\/?>/i)
      .map((fragment) => fragment.trim())
      .filter(Boolean)
    const filteredFragments = fragments.filter((fragment) => {
      const fragmentPlain = normalizeTooltipPlainText(fragment).replace(/\s+/g, ' ').trim()
      if (!fragmentPlain) return false
      return !mainPlain.includes(fragmentPlain)
    })
    const resolvedSection = filteredFragments.length > 0
      ? filteredFragments.join('<br><br>')
      : supplemental
    const plain = normalizeTooltipPlainText(resolvedSection).replace(/\s+/g, ' ').trim()
    if (
      /:\s*$/.test(plain) ||
      /\+\s*(puissance|dégâts d'attaque|attack damage)\.?$/i.test(plain)
    ) {
      continue
    }
    if (/\bmoins de\s+unités\b/i.test(plain) || /\bwithin\s+units\b/i.test(plain)) {
      continue
    }
    const normalizeForCompare = (value: string): string =>
      value
        .toLowerCase()
        .replace(/\d+(?:[.,]\d+)?/g, '')
        .replace(/[^a-zàâäçéèêëîïôöùûüÿñæœ\s]/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    const mainCompare = normalizeForCompare(mainPlain)
    const sectionCompare = normalizeForCompare(plain)
    if (mainCompare && sectionCompare) {
      const prefixLen = Math.min(90, mainCompare.length, sectionCompare.length)
      if (prefixLen >= 50 && mainCompare.slice(0, prefixLen) === sectionCompare.slice(0, prefixLen)) {
        continue
      }
    }
    if (!plain || plain === mainPlain || seen.has(plain)) continue
    seen.add(plain)
    out.push(resolvedSection)
  }
  return out
}

function resolveSpellTooltipContent(args: {
  ddSpell: ChampionSpell
  cdSpell: CDragonChampionSpell
  binSpell: Record<string, unknown> | null | undefined
  stringTable: StringTableEntries
  sharedVars: Map<string, string>
}): { main: string; detailRaws: string[] } {
  const { ddSpell, cdSpell, binSpell, stringTable, sharedVars } = args
  const rawTooltip = String(ddSpell.tooltip ?? '')
    .replace(/\{\{\s*spellmodifierdescriptionappend\s*\}\}/gi, '')
    .trim()
  const ddSections = splitTooltipSections(rawTooltip)
  const ddMain = (ddSections[0] ?? rawTooltip).trim()
  const ddDetailRaws = ddSections.slice(1)

  const ddParsed = ddMain
    ? parseTooltip(ddMain, ddSpell, cdSpell, binSpell, sharedVars)
    : { descriptionText: '' }
  const needsStringTable =
    !ddMain || isMetaDdragonTooltip(ddMain) || isBrokenTooltipText(ddParsed.descriptionText)

  const spellId = String(ddSpell.id ?? '').trim().toLowerCase()
  const scriptName = String(binSpell?.mScriptName ?? '').trim().toLowerCase()

  if (!needsStringTable) {
    const gameMode = resolveGameModeInteger(binSpell)
    const extendedDetailRaws = [...ddDetailRaws]
    for (const key of [
      `spell_${spellId}_tooltipextended`,
      scriptName ? `spell_${scriptName}_tooltipextended` : '',
      extractPassiveTooltipLocKeys(binSpell).extendedKey ?? '',
    ]) {
      if (!key) continue
      const candidate = lookupStringTableEntry(stringTable, key)
      if (!candidate || isMetaDdragonTooltip(candidate) || extendedDetailRaws.includes(candidate))
        continue
      const normalized = normalizeStringTableTooltipSection(candidate, stringTable, gameMode)
      if (
        isNearDuplicateTooltipSection(ddMain, normalized) ||
        isDuplicateTooltipSection(ddMain, normalized)
      )
        continue
      extendedDetailRaws.push(normalized)
    }
    return { main: ddMain, detailRaws: extendedDetailRaws }
  }

  const gameMode = resolveGameModeInteger(binSpell)
  const lookupKeys = buildSpellStringTableLookupKeys(ddSpell, binSpell, gameMode)

  let main = ''
  let bestScore = -1
  for (const key of lookupKeys) {
    if (!isUsableSpellTooltipKey(key)) continue
    const candidate = lookupStringTableEntry(stringTable, key)
    if (!candidate || isMetaDdragonTooltip(candidate)) continue
    const normalized = normalizeStringTableTooltipSection(candidate, stringTable, gameMode)
    const score = scorePassiveTooltipCandidate(normalized)
    if (score > bestScore) {
      bestScore = score
      main = normalized
    }
  }

  if (!main) {
    main =
      lookupStringTableEntry(stringTable, `spell_${spellId}_summary`) ||
      lookupStringTableEntry(
        stringTable,
        scriptName ? `generatedtip_spell_${scriptName}_description` : ''
      ) ||
      String(ddSpell.description ?? '').trim()
  }

  const detailRaws: string[] = [...ddDetailRaws]
  for (const key of [
    `spell_${spellId}_tooltipextended`,
    scriptName ? `spell_${scriptName}_tooltipextended` : '',
    extractPassiveTooltipLocKeys(binSpell).extendedKey ?? '',
  ]) {
    if (!key) continue
    const candidate = lookupStringTableEntry(stringTable, key)
    if (!candidate || isMetaDdragonTooltip(candidate) || detailRaws.includes(candidate)) continue
    const normalized = normalizeStringTableTooltipSection(candidate, stringTable, gameMode)
    if (
      main &&
      (isNearDuplicateTooltipSection(main, normalized) ||
        isDuplicateTooltipSection(main, normalized))
    ) {
      continue
    }
    detailRaws.push(candidate)
  }

  return {
    main,
    detailRaws: detailRaws
      .map((section) => normalizeStringTableTooltipSection(section, stringTable, gameMode))
      .filter((section) => {
        if (!section || isMetaDdragonTooltip(section)) return false
        if (
          main &&
          (isNearDuplicateTooltipSection(main, section) ||
            isDuplicateTooltipSection(main, section))
        ) {
          return false
        }
        return true
      }),
  }
}

function findPassiveBinSpell(
  championBin: ChampionBinJson | null,
  championId: string
): Record<string, unknown> | null {
  if (!championBin) return null
  const id = normalizeChampionBinId(championId)

  let bestSpell: Record<string, unknown> | null = null
  let bestScore = -1
  for (const value of Object.values(championBin)) {
    if (!value || typeof value !== 'object') continue
    const spell = asObject(value.mSpell)
    if (Object.keys(spell).length === 0) continue
    const locKeys = extractPassiveTooltipLocKeys(spell)
    const tooltipKey = String(locKeys.tooltipKey ?? '').toLowerCase()
    const keyName = String(locKeys.keyName ?? '').toLowerCase()
    const championPassiveTooltip = `spell_${id}p_tooltip`
    const isPassiveTooltip =
      tooltipKey.includes('passive') ||
      keyName.startsWith('passive_') ||
      tooltipKey === championPassiveTooltip ||
      tooltipKey.endsWith(`${id}p_tooltip`)
    if (!tooltipKey || !isPassiveTooltip) continue
    if (tooltipKey.endsWith('_summary') || tooltipKey.endsWith('summary')) continue
    let score = 6
    if (tooltipKey.includes('_tooltip')) score += 8
    if (Object.keys(asObject(spell.mSpellCalculations)).length > 0) score += 5
    if (Array.isArray(spell.DataValues) && spell.DataValues.length > 0) score += 3
    const calcKeys = Object.keys(asObject(spell.mSpellCalculations)).map((k) => k.toLowerCase())
    if (calcKeys.some((k) => k.includes('minionad') || k.includes('championad') || k.includes('passivemanacalc'))) {
      score += 12
    }
    if (score > bestScore) {
      bestScore = score
      bestSpell = spell
    }
  }
  if (bestSpell) return bestSpell

  const direct = findBinSpellForDDragon(championBin, [
    `${championId}Passive`,
    `${championId}P`,
    `${id}passive`,
    `${id}p`,
    'Passive',
    'DeadlyVenom',
    'Deadly_Venom',
    'TwitchDeadlyVenomMarker',
  ])
  if (direct) return direct

  const byScript = findPassiveBinSpellByChampionScriptPattern(championBin, championId)
  if (byScript) return byScript

  let venomBestSpell: Record<string, unknown> | null = null
  let venomBestScore = -1
  for (const value of Object.values(championBin)) {
    if (!value || typeof value !== 'object') continue
    const spell = asObject(asObject(value).mSpell)
    if (Object.keys(spell).length === 0) continue
    const calculations = asObject(spell.mSpellCalculations)
    const hasDamagePerSecond = Object.keys(calculations).some(
      (key) => key.toLowerCase() === 'damagepersecond'
    )
    if (!hasDamagePerSecond) continue
    const dataValues = extractBinDataValues(spell, DEFAULT_ABILITY_MAX_RANK)
    const hasStacks = dataValues.some((v) => v.name.toLowerCase() === 'maxstacks')
    if (!hasStacks) continue
    const score = dataValues.length + Object.keys(calculations).length
    if (score > venomBestScore) {
      venomBestScore = score
      venomBestSpell = spell
    }
  }
  return venomBestSpell
}

function findPassiveBinSpellByChampionScriptPattern(
  championBin: ChampionBinJson | null,
  championId: string
): Record<string, unknown> | null {
  if (!championBin) return null
  const idToken = normalizeLookupToken(normalizeChampionBinId(championId))
  let bestSpell: Record<string, unknown> | null = null
  let bestScore = -1
  for (const value of Object.values(championBin)) {
    if (!value || typeof value !== 'object') continue
    const wrapper = asObject(value)
    const scriptName = normalizeLookupToken(String(wrapper.mScriptName ?? ''))
    if (!scriptName.includes(idToken)) continue
    const isPassiveLike = /passive|hemomarker|passivebuff|innate|rapidreload/i.test(scriptName)
    if (!isPassiveLike) continue
    const spell = asObject(wrapper.mSpell)
    if (Object.keys(spell).length === 0) continue
    const calcCount = Object.keys(asObject(spell.mSpellCalculations)).length
    const dvCount = extractBinDataValues(spell, DEFAULT_ABILITY_MAX_RANK).length
    if (calcCount + dvCount === 0) continue
    const score = calcCount * 3 + dvCount
    if (score > bestScore) {
      bestScore = score
      bestSpell = spell
    }
  }
  return bestSpell
}

function extractTooltipVariableNames(tooltipRaw: string): Set<string> {
  const names = new Set<string>()
  const template = String(tooltipRaw ?? '')
  for (const match of template.matchAll(/\{\{\s*([^}]+)\s*\}\}/g)) {
    const expression = match[1].trim()
    if (!expression || /spellmodifier/i.test(expression)) continue
    const normalized = expression.toLowerCase().replace(/[^a-z0-9]/g, '')
    if (normalized) names.add(normalized)
    const baseToken = expression
      .split(/[*+\-/]/)[0]
      ?.trim()
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
    if (baseToken) names.add(baseToken)
  }
  return names
}

function findPassiveBinSpellForTooltip(
  championBin: ChampionBinJson | null,
  tooltipRaw: string
): Record<string, unknown> | null {
  if (!championBin) return null
  const varNames = extractTooltipVariableNames(tooltipRaw)
  if (varNames.size === 0) return null

  let bestSpell: Record<string, unknown> | null = null
  let bestScore = -1
  for (const value of Object.values(championBin)) {
    if (!value || typeof value !== 'object') continue
    const spell = asObject(asObject(value).mSpell)
    if (Object.keys(spell).length === 0) continue
    const calculations = Object.keys(asObject(spell.mSpellCalculations)).map((key) =>
      key.toLowerCase()
    )
    const dataValues = extractBinDataValues(spell, DEFAULT_ABILITY_MAX_RANK).map((entry) =>
      entry.name.toLowerCase()
    )
    let score = 0
    for (const name of varNames) {
      if (calculations.some((key) => key === name)) score += 4
      else if (calculations.some((key) => key.includes(name) || name.includes(key))) score += 2
      if (dataValues.some((key) => key === name)) score += 3
      else if (dataValues.some((key) => key.includes(name) || name.includes(key))) score += 1
    }
    if (score > bestScore) {
      bestScore = score
      bestSpell = spell
    }
  }
  return bestScore > 0 ? bestSpell : null
}

const PASSIVE_VENOM_LABELS: Record<
  SupportedLang,
  { stacksDuration: string; perStackLine: string; maxStacksLine: string }
> = {
  fr_FR: {
    stacksDuration: 'Les stacks durent {duration} s (maximum {stacks}).',
    perStackLine:
      'Par stack : {perSecond} pts de dégâts bruts par seconde ({perStackTotal} sur la durée, selon le niveau).',
    maxStacksLine: 'À {stacks} stacks : {total} pts de dégâts bruts au total sur la durée (selon le niveau).',
  },
  en_US: {
    stacksDuration: 'Stacks last {duration} seconds (up to {stacks}).',
    perStackLine:
      'Per stack: {perSecond} true damage per second ({perStackTotal} over the duration, by level).',
    maxStacksLine: 'At {stacks} stacks: {total} total true damage over the duration (by level).',
  },
}

function applyPassiveLabelTemplate(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_match, key: string) => String(values[key] ?? ''))
}

function buildPassiveVenomDetailFromBin(
  binSpell: Record<string, unknown>,
  lang: SupportedLang
): { descriptionHtml: string; descriptionText: string } | null {
  const dataValues = extractBinDataValues(binSpell, PASSIVE_CHAMPION_LEVELS.length)
  const calcOptions: BinCalculationBuildOptions = {
    maxRank: PASSIVE_CHAMPION_LEVELS.length,
    isPassive: true,
    binSpell,
    htmlRatios: true,
  }
  const calculations = extractBinCalculations(binSpell, dataValues, calcOptions)
  const perSecond = calculations.find((c) => c.key.toLowerCase() === 'damagepersecond')
  const perStackTotal = calculations.find((c) => c.key.toLowerCase() === 'damagepersecondmax')
  const grandTotal = calculations.find((c) => c.key.toLowerCase() === 'damagemaxtotal')
  if (!perSecond?.expressionHtml && !perSecond?.expression) return null

  const labels = PASSIVE_VENOM_LABELS[lang]
  const duration = firstScalarFromDataValues(dataValues, 'Duration') ?? 6
  const stacks = firstScalarFromDataValues(dataValues, 'MaxStacks') ?? 6
  const perSecondHtml = wrapTrueDamageHtml(perSecond.expressionHtml || perSecond.expression)
  const perStackTotalHtml = wrapTrueDamageHtml(
    perStackTotal?.expressionHtml || perStackTotal?.expression || ''
  )
  const grandTotalHtml = wrapTrueDamageHtml(grandTotal?.expressionHtml || grandTotal?.expression || '')

  const htmlParts = [
    applyPassiveLabelTemplate(labels.stacksDuration, { duration, stacks }),
    applyPassiveLabelTemplate(labels.perStackLine, { perSecond: perSecondHtml, perStackTotal: perStackTotalHtml }),
    applyPassiveLabelTemplate(labels.maxStacksLine, { stacks, total: grandTotalHtml }),
  ].filter(Boolean)

  const textParts = [
    applyPassiveLabelTemplate(labels.stacksDuration, { duration, stacks }),
    applyPassiveLabelTemplate(labels.perStackLine, {
      perSecond: perSecond.expression || '',
      perStackTotal: perStackTotal?.expression || '',
    }),
    applyPassiveLabelTemplate(labels.maxStacksLine, {
      stacks,
      total: grandTotal?.expression || '',
    }),
  ].filter(Boolean)

  return {
    descriptionHtml: htmlParts.join('<br><br>'),
    descriptionText: textParts.join('\n\n'),
  }
}

function parseTooltip(
  raw: string,
  ddSpell: ChampionSpell,
  cdSpell: CDragonChampionSpell,
  binSpell?: Record<string, unknown> | null,
  sharedVars?: Map<string, string>,
  options?: { isPassive?: boolean }
): { descriptionParsed: string; unresolvedVariables: string[]; descriptionText: string } {
  if (!raw) return { descriptionParsed: '', unresolvedVariables: [], descriptionText: '' }
  const normalizedRaw = normalizeAtVariablesToMustache(normalizeRiotInlineIconTokens(raw))
  const vars = buildSpellVariableMap(ddSpell, cdSpell, binSpell, sharedVars, options)
  const unresolved = new Set<string>()
  const openedTags: string[] = []

  const lookupVar = (rawValue: string): string | null => {
    const base = rawValue.toLowerCase()
    const candidates = new Set<string>([base, base.replace(/[^a-z0-9]/g, '')])
    const baseWithoutDecimalSuffix = base.replace(/\.\d+$/, '')
    if (baseWithoutDecimalSuffix !== base) {
      candidates.add(baseWithoutDecimalSuffix)
      candidates.add(baseWithoutDecimalSuffix.replace(/[^a-z0-9]/g, ''))
    }
    const colonIndex = base.lastIndexOf(':')
    if (colonIndex >= 0 && colonIndex < base.length - 1) {
      const tail = base.slice(colonIndex + 1)
      candidates.add(tail)
      candidates.add(tail.replace(/[^a-z0-9]/g, ''))
    }
    const dotIndex = base.lastIndexOf('.')
    if (dotIndex >= 0 && dotIndex < base.length - 1) {
      const tail = base.slice(dotIndex + 1)
      candidates.add(tail)
      candidates.add(tail.replace(/[^a-z0-9]/g, ''))
    }
    for (const candidate of candidates) {
      const value = vars.get(candidate)
      if (value != null) return value
    }
    return null
  }

  const resolveExpression = (expressionRaw: string): string | null => {
    const expression = expressionRaw.trim()
    if (!expression) return null

    const direct = lookupVar(expression)
    if (direct != null) return direct

    const normalized = expression.replace(/\s+/g, '')
    const opMatch = normalized.match(
      /^([a-zA-Z0-9_:.-]+)([+\-*/])(-?\d+(?:\.\d+)?)$/
    ) ?? normalized.match(
      /^([a-zA-Z0-9_:.-]+|[-+]?\d*\.?\d+)([+\-*/])([a-zA-Z0-9_:.-]+|[-+]?\d*\.?\d+)$/
    )
    if (!opMatch) return null

    const leftRaw = opMatch[1]
    const operator = opMatch[2]
    const rightRaw = opMatch[3]
    const leftVar = lookupVar(leftRaw)
    const rightVar = lookupVar(rightRaw)
    const parseNum = (raw: string): number => {
      const trimmed = raw.trim()
      if (/^-\.\d+$/.test(trimmed)) return -Number(`0${trimmed}`)
      if (/^\.\d+$/.test(trimmed)) return Number(`0${trimmed}`)
      return Number(trimmed)
    }
    const leftNum = parseNum(leftRaw)
    const rightNum = parseNum(rightRaw)

    const computeSeries = (series: number[], scalar: number, scalarLeft: boolean): string => {
      const computed = series.map((n) =>
        scalarLeft ? applyOperation(scalar, operator, n) : applyOperation(n, operator, scalar)
      )
      return formatValueSeries(computed)
    }

    if (leftVar != null && Number.isFinite(rightNum)) {
      const series = parseNumberSeries(leftVar)
      if (series.length > 0) return computeSeries(series, rightNum, false)
      const value = Number(leftVar)
      if (Number.isFinite(value)) return formatResolvedNumber(applyOperation(value, operator, rightNum))
    }

    if (rightVar != null && Number.isFinite(leftNum)) {
      const series = parseNumberSeries(rightVar)
      if (series.length > 0) return computeSeries(series, leftNum, true)
      const value = Number(rightVar)
      if (Number.isFinite(value)) return formatResolvedNumber(applyOperation(leftNum, operator, value))
    }

    if (leftVar != null && rightVar != null) {
      const leftSeries = parseNumberSeries(leftVar)
      const rightSeries = parseNumberSeries(rightVar)
      if (leftSeries.length > 0 && rightSeries.length > 0) {
        const len = Math.min(leftSeries.length, rightSeries.length)
        const out: string[] = []
        for (let i = 0; i < len; i += 1) {
          out.push(formatResolvedNumber(applyOperation(leftSeries[i], operator, rightSeries[i])))
        }
        if (out.length > 0) return formatValueSeries(out.map(Number))
      }
      const lv = Number(leftVar)
      const rv = Number(rightVar)
      if (Number.isFinite(lv) && Number.isFinite(rv)) {
        return formatResolvedNumber(applyOperation(lv, operator, rv))
      }
    }

    if (Number.isFinite(leftNum) && Number.isFinite(rightNum)) {
      return formatResolvedNumber(applyOperation(leftNum, operator, rightNum))
    }

    return null
  }

  let parsed = normalizedRaw.replace(/<\s*br\s*\/?>/gi, '___TOOLTIP_BR___')

  parsed = parsed.replace(
    /\{\{\s*([^}]+)\s*\}\}/g,
    (_match, expression: string, offset: number, full: string) => {
      const resolved = resolveExpression(String(expression))
      if (resolved == null) {
        const exp = expression.trim()
        unresolved.add(exp)
        if (exp.toLowerCase().includes('spellmodifier') || exp.toLowerCase().includes('append')) {
          return ''
        }
        if (exp.toLowerCase().includes('displayname')) {
          const display = lookupVar(exp)
          if (display != null) return display
        }
        if (exp.includes('{{') || exp.includes('}}')) return ''
        return ''
      }
      // Le template Riot contient souvent déjà un % littéral après le token
      // (ex. « {{ movementspeedonq2 }}% ») : éviter le double %.
      if (resolved.endsWith('%') && full.charAt(offset + _match.length) === '%') {
        return resolved.slice(0, -1)
      }
      return resolved
    }
  )

  parsed = parsed.replace(/<\s*([a-zA-Z0-9_]+)\s*>/g, (_match, rawTag: string) => {
    const tag = rawTag.toLowerCase()
    const meta = TOOLTIP_TAG_MAP[tag]
    const className = meta?.className ?? `tooltip-tag tooltip-tag-${tag.replace(/[^a-z0-9_-]/g, '')}`
    openedTags.push(tag)
    const icon = meta?.icon
      ? `<span class="tooltip-icon tooltip-icon-${meta.icon}" aria-hidden="true"></span> `
      : ''
    return `<span class="${className}">${icon}`
  })
  parsed = parsed.replace(/<\s*\/\s*([a-zA-Z0-9_]+)\s*>/g, (_match, rawTag: string) => {
    const tag = rawTag.toLowerCase()
    if (tag === 'span') return '</span>'
    const idx = openedTags.lastIndexOf(tag)
    if (idx === -1) return ''
    openedTags.splice(idx, 1)
    return '</span>'
  })
  if (openedTags.length > 0) {
    parsed += '</span>'.repeat(openedTags.length)
  }

  parsed = parsed.replace(/___TOOLTIP_BR___/g, '<br>')
  parsed = cleanupTooltipArtifacts(parsed)

  return {
    descriptionParsed: normalizeKaynFormMarkupHtml(parsed),
    unresolvedVariables: Array.from(unresolved),
    descriptionText: normalizeTooltipPlainText(parsed),
  }
}

/** Kayn Shadow Assassin (blue) / Darkin Slayer (red) — locale-agnostic label matching. */
function normalizeKaynFormMarkupHtml(html: string): string {
  if (!html) return ''
  let out = String(html)
  out = out.replace(/<font\s+color=["']#fe5c50["']>/gi, '<span class="kayn-form-darkin">')
  out = out.replace(/<font\s+color=["']#8484fb["']>/gi, '<span class="kayn-form-shadow">')
  out = out.replace(/<\/font>/gi, '</span>')
  out = out.replace(
    /<span class="keyword-major">([^<]*)<\/span>/gi,
    (match, inner: string) => {
      if (/Shadow Assassin|Assassin de l['']ombre/i.test(inner)) {
        return `<span class="kayn-form-shadow">${inner}</span>`
      }
      if (/Darkin Slayer|Tueur [Dd]arkin/i.test(inner)) {
        return `<span class="kayn-form-darkin">${inner}</span>`
      }
      return match
    }
  )
  return out
}

type SupportedLang = (typeof SUPPORTED_LANGS)[number]

const SPELL_STAT_LABELS: Record<SupportedLang, Record<string, string>> = {
  fr_FR: {
    cost: 'COÛT',
    cooldown: 'DÉLAI DE RÉCUPÉRATION',
    castTime: 'TEMPS D\'INCANTATION',
    targetRange: 'PORTÉE CIBLE',
    range: 'PORTÉE',
    effectRadius: 'RAYON D\'EFFET',
  },
  en_US: {
    cost: 'COST',
    cooldown: 'COOLDOWN',
    castTime: 'CAST TIME',
    targetRange: 'TARGET RANGE',
    range: 'RANGE',
    effectRadius: 'EFFECT RADIUS',
  },
}

const TICK_STAT_LABELS: Record<SupportedLang, Record<string, string>> = {
  fr_FR: {
    maxHpMagicDamage: 'Dégâts magiques totaux',
    maxHpMagicDamagePerTick: 'Dégâts magiques par tick',
    minDamage: 'Dégâts minimum totaux',
    minDamagePerTick: 'Dégâts minimum par tick',
    monsterDamageCap: 'Plafond de dégâts (monstres)',
    monsterDamageCapPerTick: 'Plafond par tick (monstres)',
  },
  en_US: {
    maxHpMagicDamage: 'Total Magic Damage',
    maxHpMagicDamagePerTick: 'Magic Damage Per Tick',
    minDamage: 'Total Minimum/Minion Damage',
    minDamagePerTick: 'Minimum/Minion Damage Per Tick',
    monsterDamageCap: 'Total Monster Damage Cap',
    monsterDamageCapPerTick: 'Monster Damage Cap Per Tick',
  },
}

const PARTYPE_RESOURCE_LABELS: Record<SupportedLang, Record<string, string>> = {
  fr_FR: {
    Mana: 'Mana',
    Energy: 'Énergie',
    Fury: 'Fureur',
    Rage: 'Rage',
    Ferocity: 'Férocité',
    Heat: 'Chaleur',
    BloodWell: 'Puits de sang',
    GnarFury: 'Fureur',
    Shields: 'Bouclier',
    Wind: 'Vents',
    RunicPower: 'Puissance runique',
    Flow: 'Flux',
    Courage: 'Courage',
  },
  en_US: {
    Mana: 'Mana',
    Energy: 'Energy',
    Fury: 'Fury',
    Rage: 'Rage',
    Ferocity: 'Ferocity',
    Heat: 'Heat',
    BloodWell: 'Blood Well',
    GnarFury: 'Fury',
    Shields: 'Shield',
    Wind: 'Wind',
    RunicPower: 'Runic Power',
    Flow: 'Flow',
    Courage: 'Courage',
  },
}

const MAX_HP_DAMAGE_SUFFIX: Record<SupportedLang, string> = {
  fr_FR: 'des PV max de la cible',
  en_US: "of target's max health",
}

function resolveLang(lang: string): SupportedLang {
  return lang === 'fr_FR' ? 'fr_FR' : 'en_US'
}

function formatPercentFromRatio(ratio: number): string {
  const pct = ratio <= 1 && ratio > 0 ? ratio * 100 : ratio
  return `${formatResolvedNumber(pct)}%`
}

function wrapMagicDamageHtml(text: string): string {
  if (!text) return ''
  return `<span class="dmg-magic"><span class="tooltip-icon tooltip-icon-magic" aria-hidden="true"></span> ${text}</span>`
}

function splitTooltipSections(raw: string): string[] {
  const trimmed = String(raw ?? '').trim()
  if (!trimmed) return []
  return trimmed
    .split(/<br\s*\/?>\s*<br\s*\/?>/i)
    .map((section) => section.trim())
    .filter(Boolean)
}

function binDataValueMap(
  binSpell: Record<string, unknown> | null | undefined,
  maxRank: number
): Map<string, number[]> {
  const spellBin = asObject(binSpell?.mSpell ?? binSpell)
  const map = new Map<string, number[]>()
  extractBinDataValues(spellBin, maxRank).forEach((entry) => {
    map.set(entry.name.toLowerCase(), trimByMaxRank(entry.values, maxRank))
  })
  return map
}

function resolveSpellResourceLabel(
  ddSpell: ChampionSpell,
  championPartype: string,
  lang: SupportedLang
): string {
  const costType = String(ddSpell.costType ?? ddSpell.resource ?? '')
    .replace(/\{\{[^}]+\}\}/g, '')
    .trim()
    .toLowerCase()

  if (costType.includes('energy') || costType.includes('énergie')) {
    return lang === 'fr_FR' ? 'Énergie' : 'Energy'
  }
  if (costType.includes('mana')) {
    return lang === 'fr_FR' ? 'Mana' : 'Mana'
  }
  if (costType.includes('fury') || costType.includes('fureur')) {
    return lang === 'fr_FR' ? 'Fureur' : 'Fury'
  }
  if (costType.includes('rage')) {
    return lang === 'fr_FR' ? 'Rage' : 'Rage'
  }
  if (costType.includes('ferocity') || costType.includes('férocité')) {
    return lang === 'fr_FR' ? 'Férocité' : 'Ferocity'
  }

  const partype = String(championPartype ?? '').trim()
  const fromPartype = PARTYPE_RESOURCE_LABELS[lang][partype]
  if (fromPartype) return fromPartype

  if (costType) return costType

  return lang === 'fr_FR' ? 'Mana' : 'Mana'
}

function buildSpellHeaderStats(args: {
  ddSpell: ChampionSpell
  binSpell: Record<string, unknown> | null | undefined
  championPartype?: string
  lang: SupportedLang
}): Array<{ key: string; label: string; valueText: string; valueHtml?: string }> {
  const { ddSpell, binSpell, championPartype = '', lang } = args
  const labels = SPELL_STAT_LABELS[lang]
  const maxRank = Number(ddSpell.maxrank ?? 5)
  const stats: Array<{ key: string; label: string; valueText: string; valueHtml?: string }> = []
  const spellBin = asObject(binSpell?.mSpell ?? binSpell)
  const dataByName = binDataValueMap(binSpell, maxRank)

  const cost = trimByMaxRank(parseNumberArray(ddSpell.cost), maxRank)
  const hasNonZeroCost = cost.some((value) => Number(value) > 0)
  if (cost.length > 0 && hasNonZeroCost) {
    const resourceLabel = resolveSpellResourceLabel(ddSpell, championPartype, lang)
    const valueText = `${formatValueSeries(cost, ' / ')} ${resourceLabel}`.trim()
    stats.push({ key: 'cost', label: labels.cost, valueText, valueHtml: valueText })
  }

  const cooldown = trimByMaxRank(parseNumberArray(ddSpell.cooldown), maxRank)
  if (cooldown.length > 0) {
    const valueText = formatValueSeries(cooldown, ' / ')
    stats.push({ key: 'cooldown', label: labels.cooldown, valueText, valueHtml: valueText })
  }

  const castFrame = Number(spellBin.castFrame ?? 0)
  const castSeconds = castFrame > 0 ? castFrame / 30 : 0
  if (castSeconds >= 0.5) {
    const castValue = `${formatResolvedNumber(castSeconds)} sec`
    stats.push({ key: 'castTime', label: labels.castTime, valueText: castValue, valueHtml: castValue })
  }

  const rectangleLength = dataByName.get('rectanglelength') ?? []
  const finalLength = dataByName.get('finaltickrectanglelength') ?? []

  const spellRange = trimByMaxRank(parseNumberArray(ddSpell.range), maxRank)
  if (spellRange.length > 0 && rectangleLength.length === 0) {
    const valueText = formatValueSeries(spellRange, ' / ')
    stats.push({ key: 'targetRange', label: labels.targetRange, valueText, valueHtml: valueText })
  }

  const dashSpeed = dataByName.get('dashspeed') ?? []
  const dashSpeedScaling = dataByName.get('dashspeedscaling') ?? []
  if (dashSpeed.length > 0) {
    const base = formatValueSeries(dashSpeed, ' / ')
    let valueText = base
    if (dashSpeedScaling.length > 0) {
      const scaleRaw = dashSpeedScaling[0] ?? 0
      const scalePct =
        scaleRaw > 0 && scaleRaw <= 1 ? formatPercentFromRatio(scaleRaw) : `${formatResolvedNumber(scaleRaw)}%`
      const speedLabel = lang === 'fr_FR' ? 'vitesse de déplacement' : 'movement speed'
      valueText = `${base} (+ ${scalePct} ${speedLabel})`
    }
    const speedLabel = lang === 'fr_FR' ? 'VITESSE' : 'SPEED'
    stats.push({ key: 'dashSpeed', label: speedLabel, valueText, valueHtml: valueText })
  }

  if (rectangleLength.length > 0) {
    const start = rectangleLength[0] ?? 0
    const end = finalLength[0] ?? start
    const valueText =
      finalLength.length > 0 && end !== start
        ? `${formatResolvedNumber(start)} • ${formatResolvedNumber(end)}`
        : formatValueSeries(rectangleLength, ' / ')
    stats.push({ key: 'targetRange', label: labels.targetRange, valueText, valueHtml: valueText })
  }

  const breathDuration = dataByName.get('breathduration') ?? []
  const moveSpeedReduction = dataByName.get('movementspeedreduction') ?? []
  if (breathDuration.length > 0 && moveSpeedReduction.length > 0) {
    const duration = breathDuration[0] ?? 0
    const movePct = formatPercentFromRatio(moveSpeedReduction[0] ?? 0)
    const valueText = `${formatResolvedNumber(duration)} sec × ${movePct} movement speed`
    const valueHtml = `${formatResolvedNumber(duration)} sec × <span class="scale-ms">${movePct}</span>`
    stats.push({ key: 'range', label: labels.range, valueText, valueHtml })
  }

  const rectangleWidth = dataByName.get('rectanglewidth') ?? []
  if (rectangleWidth.length > 0) {
    const valueText = formatValueSeries(rectangleWidth, ' / ')
    stats.push({ key: 'effectRadius', label: labels.effectRadius, valueText, valueHtml: valueText })
  }

  return stats
}

function buildSpellTickStats(args: {
  ddSpell: ChampionSpell
  binSpell: Record<string, unknown> | null | undefined
  lang: SupportedLang
}): Array<{
  key: string
  label: string
  totalText: string
  totalHtml: string
  perTickText?: string
  perTickHtml?: string
}> {
  const { ddSpell, binSpell, lang } = args
  const labels = TICK_STAT_LABELS[lang]
  const maxRank = Number(ddSpell.maxrank ?? 5)
  const dataByName = binDataValueMap(binSpell, maxRank)
  const tickCount = Math.max(1, Math.round(dataByName.get('numberofticks')?.[0] ?? 1))
  const out: Array<{
    key: string
    label: string
    totalText: string
    totalHtml: string
    perTickText?: string
    perTickHtml?: string
  }> = []

  const percentPerTick = dataByName.get('percenthppertick') ?? []
  const maxPercentTooltip = dataByName.get('maxpercenthpperticktooltip') ?? []
  if (percentPerTick.length > 0 || maxPercentTooltip.length > 0) {
    const perTickSeries = percentPerTick.map((v) => formatPercentFromRatio(v))
    const totalSeries =
      maxPercentTooltip.length > 0
        ? maxPercentTooltip.map((v) => `${formatResolvedNumber(v)}%`)
        : percentPerTick.map((v) => formatPercentFromRatio(v * tickCount))
    const suffix = MAX_HP_DAMAGE_SUFFIX[lang]
    const joinPercentSeries = (parts: string[]): string =>
      parts.length > 0 && parts.every((p) => p === parts[0]) ? parts[0] : parts.join(' / ')
    const totalText = `${joinPercentSeries(totalSeries)} ${suffix}`
    const perTickText = `${joinPercentSeries(perTickSeries)} ${suffix}`
    out.push({
      key: 'maxHpMagicDamage',
      label: labels.maxHpMagicDamage,
      totalText,
      totalHtml: wrapMagicDamageHtml(totalText),
      perTickText,
      perTickHtml: wrapMagicDamageHtml(perTickText),
    })
  }

  const minPerTick = dataByName.get('minimumdamagepertick') ?? []
  if (minPerTick.length > 0) {
    const perTickText = formatValueSeries(minPerTick, ' / ')
    const totalText = formatValueSeries(
      minPerTick.map((v) => Math.round(v * tickCount)),
      ' / '
    )
    out.push({
      key: 'minDamage',
      label: labels.minDamage,
      totalText,
      totalHtml: totalText,
      perTickText: perTickText,
      perTickHtml: perTickText,
    })
  }

  const monsterPerTick = dataByName.get('monsterdamagepertickcap') ?? []
  if (monsterPerTick.length > 0) {
    const perTickText = formatValueSeries(monsterPerTick, ' / ')
    const totalText = formatValueSeries(
      monsterPerTick.map((v) => Math.round(v * tickCount)),
      ' / '
    )
    out.push({
      key: 'monsterDamageCap',
      label: labels.monsterDamageCap,
      totalText,
      totalHtml: totalText,
      perTickText: perTickText,
      perTickHtml: perTickText,
    })
  }

  return out
}

type ExportedStackCalculation = {
  key: string
  baseValues: number[]
  ratios: Array<{ stat: string; coefficient: number[] | number; type: string }>
}

type ExportedStackDefinition = {
  id: string
  scope: 'passive' | 'spell'
  spellSlot?: string
  label: string
  maxStacks: number
  statBonuses: Array<{
    stat: 'abilityPower' | 'attackDamage' | 'health' | 'armor' | 'magicResist' | 'attackSpeed'
    perStackKey: string
    isPercent?: boolean
  }>
  tooltipVars: Array<{ key: string; perStackKey: string }>
  damageBonuses?: Array<{ targetKey: string; perStackKey: string }>
}

function mapPerStackKeyToStat(
  key: string
): ExportedStackDefinition['statBonuses'][number]['stat'] | null {
  const lower = key.toLowerCase()
  if (lower === 'apperstack' || (lower.includes('ap') && lower.includes('stack'))) return 'abilityPower'
  if (lower.includes('ad') && lower.includes('stack')) return 'attackDamage'
  if (lower.includes('hp') && lower.includes('stack')) return 'health'
  if (lower.includes('armor') && lower.includes('stack') && !lower.includes('magic')) return 'armor'
  if (lower.includes('magicresist') && lower.includes('stack')) return 'magicResist'
  if (lower.includes('attackspeed') && lower.includes('stack')) return 'attackSpeed'
  return null
}

function mapStackDataValueToStat(
  name: string
): ExportedStackDefinition['statBonuses'][number]['stat'] | null {
  const lower = name.toLowerCase()
  if (/healthperstack$|hpperstack$|maxhealthperstack$/.test(lower)) return 'health'
  if (lower === 'apperstack' || (lower.includes('ap') && lower.includes('stack'))) return 'abilityPower'
  if (lower.includes('ad') && lower.includes('stack')) return 'attackDamage'
  if (lower.includes('armor') && lower.includes('stack') && !lower.includes('magic')) return 'armor'
  if (lower.includes('magicresist') && lower.includes('stack')) return 'magicResist'
  if (lower.includes('attackspeed') && lower.includes('stack')) return 'attackSpeed'
  return null
}

function statBonusesFromDataValues(
  dataValues?: Array<{ name: string; values: number[] }>
): ExportedStackDefinition['statBonuses'] {
  if (!dataValues) return []
  return dataValues
    .map((entry) => {
      const stat = mapStackDataValueToStat(String(entry.name))
      if (!stat || !entry.values?.length) return null
      return {
        stat,
        perStackKey: String(entry.name),
        isPercent: stat === 'attackSpeed',
      }
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry != null)
}

function findPerStackSourceForTotal(totalKey: string, perStackKeys: string[]): string | null {
  const normalizedTotal = totalKey.toLowerCase().replace(/^total/, '').replace(/fromstacks$/, '')
  for (const perStackKey of perStackKeys) {
    const normalizedPerStack = perStackKey.toLowerCase().replace(/perstack$/, '')
    if (
      normalizedTotal.includes(normalizedPerStack) ||
      normalizedPerStack.includes(normalizedTotal)
    ) {
      return perStackKey
    }
  }
  return perStackKeys[0] ?? null
}

function resolveMaxStacksFromDataValues(
  dataValues?: Array<{ name: string; values: number[] }>
): number {
  if (!dataValues) return 9999
  const keys = ['maxstacks', 'maxstack', 'stackcap', 'maximumstacks', 'maxcharges']
  for (const key of keys) {
    const entry = dataValues.find((value) => String(value.name).toLowerCase() === key)
    if (!entry?.values?.length) continue
    const raw = entry.values[0]
    if (Number.isFinite(raw) && raw > 0) return Math.floor(raw)
  }
  return 9999
}

function extractStackDefinition(args: {
  id: string
  label: string
  scope: 'passive' | 'spell'
  spellSlot?: string
  calculations: ExportedStackCalculation[]
  dataValues?: Array<{ name: string; values: number[] }>
}): ExportedStackDefinition | null {
  const perStackCalcs = args.calculations.filter((calculation) =>
    /perstack$/i.test(calculation.key)
  )

  const statBonusesFromCalcs = perStackCalcs
    .map((calculation) => {
      const stat = mapPerStackKeyToStat(calculation.key)
      if (!stat) return null
      return {
        stat,
        perStackKey: calculation.key,
        isPercent: stat === 'attackSpeed',
      }
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry != null)

  const statBonusesByKey = new Map<string, ExportedStackDefinition['statBonuses'][number]>()
  for (const bonus of [...statBonusesFromCalcs, ...statBonusesFromDataValues(args.dataValues)]) {
    statBonusesByKey.set(bonus.perStackKey.toLowerCase(), bonus)
  }
  const statBonuses = [...statBonusesByKey.values()]

  const perStackKeys = statBonuses.map((bonus) => bonus.perStackKey)
  const tooltipVars = args.calculations
    .filter(
      (calculation) =>
        /^total.*stack/i.test(calculation.key) &&
        calculation.baseValues.length > 0 &&
        calculation.baseValues.every((value) => value === 0)
    )
    .map((calculation) => {
      const perStackKey = findPerStackSourceForTotal(calculation.key, perStackKeys)
      if (!perStackKey) return null
      return { key: calculation.key, perStackKey }
    })
    .filter((entry): entry is { key: string; perStackKey: string } => entry != null)

  for (const bonus of statBonuses) {
    if (bonus.stat !== 'health') continue
    if (tooltipVars.some((entry) => entry.key.toLowerCase() === 'f1')) break
    tooltipVars.push({ key: 'f1', perStackKey: bonus.perStackKey })
    break
  }

  if (statBonuses.length === 0 && tooltipVars.length === 0) {
    if (args.scope === 'spell') {
      const basicStacks = args.dataValues?.find(
        (entry) => String(entry.name).toLowerCase() === 'basicstacks'
      )
      if (basicStacks?.values?.length) {
        return {
          id: args.id,
          scope: 'spell',
          ...(args.spellSlot ? { spellSlot: args.spellSlot } : {}),
          label: args.label,
          maxStacks: resolveMaxStacksFromDataValues(args.dataValues),
          statBonuses: [],
          tooltipVars: [],
          damageBonuses: [{ targetKey: 'totaldamage', perStackKey: 'basicstacks' }],
        }
      }
    }
    return null
  }

  return {
    id: args.scope === 'passive' ? 'passive' : args.id,
    scope: args.scope,
    ...(args.spellSlot ? { spellSlot: args.spellSlot } : {}),
    label: args.label,
    maxStacks: resolveMaxStacksFromDataValues(args.dataValues),
    statBonuses,
    tooltipVars,
  }
}

/** Tooltip exporté : HTML + texte. Plus de copies `descriptionParsed` / `parsedText` (doublons stricts). */
function tooltipFields(
  descriptionHtml: string,
  descriptionText: string
): { descriptionHtml: string; descriptionText: string } {
  return { descriptionHtml, descriptionText }
}

/** JSON servi au front : minifié (nginx compresse ; l'indentation ne coûtait que des octets). */
function serializeGameData(data: unknown): string {
  return JSON.stringify(data)
}

function buildExportedSpell(args: {
  championId: string
  slotIndex: number
  ddSpell: ChampionSpell
  cdSpell: CDragonChampionSpell
  binSpell: Record<string, unknown> | null | undefined
  championBin: ChampionBinJson | null
  sharedVars: Map<string, string>
  stringTable: StringTableEntries
  championPartype?: string
  lang: SupportedLang
}): Record<string, unknown> {
  const {
    championId,
    slotIndex,
    ddSpell,
    cdSpell,
    binSpell,
    championBin,
    sharedVars,
    stringTable,
    championPartype = '',
    lang,
  } = args
  const spellImage = asObject(ddSpell.image)
  const resolvedSlot = normalizeSpellSlot(slotIndex)

  const { main: mainRaw, detailRaws } = resolveSpellTooltipContent({
    ddSpell,
    cdSpell,
    binSpell,
    stringTable,
    sharedVars,
  })

  const mainTooltip = parseTooltip(mainRaw, ddSpell, cdSpell, binSpell, sharedVars)
  const detailedParsed = detailRaws
    .map((section) => parseTooltip(section, ddSpell, cdSpell, binSpell, sharedVars))
    .filter(
      (section) =>
        !isBrokenTooltipText(section.descriptionText) &&
        !isDuplicateTooltipSection(mainTooltip.descriptionParsed, section.descriptionParsed) &&
        !isNearDuplicateTooltipSection(mainTooltip.descriptionParsed, section.descriptionParsed)
    )
  const detailedSections = buildUniqueSupplementalSections(
    mainTooltip.descriptionParsed,
    detailedParsed.map((section) => section.descriptionParsed)
  )
  const cleanedDetailedSections =
    String(ddSpell.id ?? '').toLowerCase() === 'illaoiw' &&
    normalizeTooltipPlainText(mainTooltip.descriptionParsed)
      .toLowerCase()
      .includes("les dégâts selon les pv s'élèvent au minimum")
      ? []
      : detailedSections
  const summaryParsed = String(ddSpell.description ?? '').trim()
    ? parseTooltip(String(ddSpell.description ?? ''), ddSpell, cdSpell, binSpell, sharedVars)
    : null

  const headerStats = buildSpellHeaderStats({ ddSpell, binSpell, championPartype, lang })
  const tickStats = buildSpellTickStats({ ddSpell, binSpell, lang })

  const maxRank =
    Number(ddSpell.maxrank ?? cdSpell.maxLevel ?? DEFAULT_ABILITY_MAX_RANK) || DEFAULT_ABILITY_MAX_RANK
  const binDataValues = extractBinDataValues(binSpell ?? {}, maxRank)
  const calculations = extractBinCalculations(binSpell ?? {}, binDataValues, {
    maxRank,
    slotIndex: slotIndex,
    ddSpell,
    championBin,
  })
  const basicStacksValue = binDataValues.find(
    (entry) => String(entry.name).toLowerCase() === 'basicstacks'
  )
  if (
    basicStacksValue?.values?.length &&
    !calculations.some((entry) => entry.key.toLowerCase() === 'basicstacks')
  ) {
    calculations.push({
      key: 'basicstacks',
      expression: '',
      expressionHtml: '',
      baseValues: basicStacksValue.values,
      ratios: [],
      displayAsPercent: false,
    })
  }
  const spellEffects = extractSpellEffects(ddSpell, cdSpell, binSpell).map((effect) => ({
    key: effect.key,
    values: effect.values,
  }))

  return {
    id: String(ddSpell.id ?? ''),
    slot: resolvedSlot,
    name: String(ddSpell.name ?? ''),
    maxRank,
    image: {
      full: String(spellImage.full ?? '') || `${championId}${resolvedSlot}.png`,
    },
    tooltipRaw: mainRaw,
    tooltipDetailRaws: detailRaws,
    calculations: calculations.map((calculation) => ({
      key: calculation.key,
      baseValues: calculation.baseValues,
      ratios: calculation.ratios,
      displayAsPercent: calculation.displayAsPercent,
    })),
    dataValues: binDataValues.map((entry) => ({
      name: entry.name,
      values: entry.values,
    })),
    spellEffects,
    ...(summaryParsed &&
    !isNearDuplicateTooltipSection(mainTooltip.descriptionParsed, summaryParsed.descriptionParsed) &&
    !isDuplicateTooltipSection(mainTooltip.descriptionParsed, summaryParsed.descriptionParsed)
      ? {
          summaryHtml: summaryParsed.descriptionParsed,
          summaryText: summaryParsed.descriptionText,
        }
      : {}),
    ...tooltipFields(mainTooltip.descriptionParsed, mainTooltip.descriptionText),
    ...(cleanedDetailedSections.length > 0
      ? {
          detailedTexts: cleanedDetailedSections,
          detailedText: cleanedDetailedSections
            .map((section) => normalizeTooltipPlainText(section))
            .join('\n\n'),
        }
      : {}),
    ...(headerStats.length > 0 ? { headerStats } : {}),
    ...(tickStats.length > 0 ? { tickStats } : {}),
  }
}

type ExportedTheorycraftSpell = ReturnType<typeof buildExportedSpell>

function parseApheliosWeaponTooltipSection(args: {
  tooltipRaw: string
  detailRaw?: string
  weaponKey: string
  weaponIndex: number
  championBin: ChampionBinJson | null
  stringTable: StringTableEntries
  sharedVars: Map<string, string>
}): { descriptionParsed: string; descriptionText: string; detailedTexts: string[] } | null {
  const { tooltipRaw, detailRaw, weaponKey, championBin, stringTable, sharedVars } = args
  const gameMode = 1
  const normalized = normalizeStringTableTooltipSection(tooltipRaw, stringTable, gameMode)
  if (!normalized || isMetaDdragonTooltip(normalized)) return null

  const binSpell = findBinSpellForDDragon(championBin, [`Aphelios${weaponKey}Q`])
  const ddSpell: ChampionSpell = { id: `Aphelios${weaponKey}Q`, maxrank: DEFAULT_ABILITY_MAX_RANK }
  const prepared = normalizeAtVariablesToMustache(sanitizeRiotTooltipMarkup(normalized))
  const main = parseTooltip(prepared, ddSpell, {}, binSpell, sharedVars)
  if (isBrokenTooltipText(main.descriptionText)) return null

  const detailedTexts: string[] = []
  if (detailRaw) {
    const detailNorm = normalizeStringTableTooltipSection(detailRaw, stringTable, gameMode)
    const detailPrepared = normalizeAtVariablesToMustache(sanitizeRiotTooltipMarkup(detailNorm))
    const detail = parseTooltip(detailPrepared, ddSpell, {}, binSpell, sharedVars)
    if (
      detail.descriptionParsed &&
      !isBrokenTooltipText(detail.descriptionText) &&
      !isDuplicateTooltipSection(main.descriptionParsed, detail.descriptionParsed)
    ) {
      detailedTexts.push(detail.descriptionParsed)
    }
  }

  return {
    descriptionParsed: main.descriptionParsed,
    descriptionText: main.descriptionText,
    detailedTexts,
  }
}

function buildApheliosWeaponAbilitySections(args: {
  championBin: ChampionBinJson | null
  stringTable: StringTableEntries
  sharedVars: Map<string, string>
}): Array<{
  name: string
  descriptionHtml: string
  descriptionText: string
  detailedTexts: string[]
}> {
  const { championBin, stringTable, sharedVars } = args
  const sections: Array<{
    name: string
    descriptionHtml: string
    descriptionText: string
    detailedTexts: string[]
  }> = []

  APHELIOS_WEAPON_KEYS.forEach((weaponKey, index) => {
    const weaponIndex = index + 1
    const tooltipRaw =
      lookupStringTableEntry(stringTable, `spell_apheliosq_tooltip_${weaponIndex}`) ||
      lookupStringTableEntry(stringTable, `Spell_ApheliosQ_Tooltip_${weaponIndex}`)
    if (!tooltipRaw) return

    const detailRaw =
      lookupStringTableEntry(stringTable, `spell_apheliosq_tooltipextended_${weaponIndex}`) ||
      lookupStringTableEntry(stringTable, `Spell_ApheliosQ_TooltipExtended_${weaponIndex}`)

    const parsed = parseApheliosWeaponTooltipSection({
      tooltipRaw,
      detailRaw: detailRaw ?? undefined,
      weaponKey,
      weaponIndex,
      championBin,
      stringTable,
      sharedVars,
    })
    if (!parsed) return

    const loreName =
      lookupStringTableEntry(stringTable, `apheliosgun_lorename_${weaponIndex}`) ||
      lookupStringTableEntry(stringTable, `ApheliosGun_LoreName_${weaponIndex}`) ||
      weaponKey
    const name = stripInlineHtmlTags(loreName) || weaponKey

    sections.push({
      name,
      descriptionHtml: parsed.descriptionParsed,
      descriptionText: parsed.descriptionText,
      detailedTexts: parsed.detailedTexts,
    })
  })

  return sections
}

function buildApheliosEWeaponSections(args: {
  championBin: ChampionBinJson | null
  stringTable: StringTableEntries
  sharedVars: Map<string, string>
}): Array<{ name: string; descriptionHtml: string; descriptionText: string }> {
  const { championBin, stringTable, sharedVars } = args
  const sections: Array<{ name: string; descriptionHtml: string; descriptionText: string }> = []
  const gameMode = 1

  APHELIOS_WEAPON_KEYS.forEach((weaponKey, index) => {
    const weaponIndex = index + 1
    const longRaw =
      lookupStringTableEntry(stringTable, `spell_apheliose_long_${weaponIndex}`) ||
      lookupStringTableEntry(stringTable, `Spell_ApheliosE_Long_${weaponIndex}`)
    if (!longRaw) return

    const normalized = normalizeStringTableTooltipSection(longRaw, stringTable, gameMode)
    const binSpell = findBinSpellForDDragon(championBin, [`Aphelios${weaponKey}Q`, `Aphelios${weaponKey}`])
    const ddSpell: ChampionSpell = { id: `Aphelios${weaponKey}`, maxrank: 1 }
    const prepared = normalizeAtVariablesToMustache(sanitizeRiotTooltipMarkup(normalized))
    const parsed = parseTooltip(prepared, ddSpell, {}, binSpell, sharedVars)
    if (!parsed.descriptionParsed || isBrokenTooltipText(parsed.descriptionText)) return

    const loreName =
      lookupStringTableEntry(stringTable, `apheliosgun_lorename_${weaponIndex}`) || weaponKey
    const name = stripInlineHtmlTags(loreName) || weaponKey
    sections.push({
      name,
      descriptionHtml: parsed.descriptionParsed,
      descriptionText: parsed.descriptionText,
    })
  })

  return sections
}

function enrichApheliosSpells(
  spells: ExportedTheorycraftSpell[],
  args: {
    championBin: ChampionBinJson | null
    stringTable: StringTableEntries
    sharedVars: Map<string, string>
  }
): ExportedTheorycraftSpell[] {
  const weaponSections = buildApheliosWeaponAbilitySections(args)
  const eSections = buildApheliosEWeaponSections(args)
  if (weaponSections.length === 0 && eSections.length === 0) return spells

  return spells.map((spell) => {
    if (spell.slot === 'Q' && weaponSections.length > 0) {
      const descriptionHtml = weaponSections
        .map(
          (weapon) =>
            `<p class="tooltip-weapon-title"><strong>${weapon.name}</strong></p>${weapon.descriptionHtml}`
        )
        .join('<br><br>')
      const descriptionText = weaponSections
        .map((weapon) => `${weapon.name}\n${weapon.descriptionText}`)
        .join('\n\n')
      const detailedTexts = [
        ...(Array.isArray(spell.detailedTexts) ? spell.detailedTexts : []),
        ...weaponSections.flatMap((weapon) => weapon.detailedTexts),
      ].filter(Boolean)
      return {
        ...spell,
        ...tooltipFields(descriptionHtml, descriptionText),
        ...(detailedTexts.length > 0
          ? {
              detailedTexts,
              detailedText: detailedTexts
                .map((section) => normalizeTooltipPlainText(section))
                .join('\n\n'),
            }
          : {}),
      }
    }
    if (spell.slot === 'E' && eSections.length > 0) {
      const summaryHtml =
        lookupStringTableEntry(args.stringTable, 'spell_apheliose_summary') ||
        String(spell.summaryHtml ?? '')
      const descriptionHtml = eSections
        .map(
          (weapon) =>
            `<p class="tooltip-weapon-title"><strong>${weapon.name}</strong></p>${weapon.descriptionHtml}`
        )
        .join('<br><br>')
      const descriptionText = eSections
        .map((weapon) => `${weapon.name}\n${weapon.descriptionText}`)
        .join('\n\n')
      return {
        ...spell,
        ...(summaryHtml ? { summaryHtml, summaryText: stripInlineHtmlTags(summaryHtml) } : {}),
        ...tooltipFields(descriptionHtml, descriptionText),
      }
    }
    return spell
  })
}

function enrichSharedVarsWithSpellDisplayNames(
  shared: Map<string, string>,
  championId: string,
  spells: ChampionSpell[],
  stringTable: StringTableEntries
): void {
  const setDisplay = (token: string, label: string): void => {
    const normalized = token.toLowerCase()
    if (!normalized || !label) return
    shared.set(normalized, label)
    shared.set(normalized.replace(/[^a-z0-9]/g, ''), label)
    shared.set(`spell.${normalized}`, label)
  }

  spells.forEach((spell, idx) => {
    const name = String(spell.name ?? '').trim()
    if (!name) return
    const id = String(spell.id ?? '').trim().toLowerCase()
    const slot = normalizeSpellSlot(idx).toLowerCase()
    const tokens = [id, `${normalizeChampionBinId(championId)}${slot}`, id.replace(/clienttooltipwrapper$/i, '')]
    tokens.filter(Boolean).forEach((token) => setDisplay(`${token}:displayname`, name))
  })

  const id = normalizeChampionBinId(championId)
  for (const [key, value] of Object.entries(stringTable)) {
    if (!key.startsWith('generatedtip_spell_') || !key.endsWith('_displayname')) continue
    const script = key.slice('generatedtip_spell_'.length, -'_displayname'.length)
    if (!script.startsWith(id)) continue
    const label = String(value ?? '').trim()
    if (!label) continue
    setDisplay(`${script}:displayname`, label)
  }
}

function buildChampionSharedVariableMap(championBin: ChampionBinJson | null): Map<string, string> {
  const shared = new Map<string, string>()
  if (!championBin) return shared
  for (const value of Object.values(championBin)) {
    const wrapper = asObject(value)
    const spell = asObject(wrapper.mSpell)
    if (Object.keys(spell).length === 0) continue
    const scriptName = String(wrapper.mScriptName ?? '').trim().toLowerCase()
    const dataValues = extractBinDataValues(spell, DEFAULT_ABILITY_MAX_RANK)
    dataValues.forEach((entry) => {
      const key = entry.name.toLowerCase()
      const series = formatValueSeries(entry.values)
      shared.set(key, series)
      if (scriptName) {
        shared.set(`${scriptName}:${key}`, series)
        shared.set(`spell.${scriptName}:${key}`, series)
      }
    })
    const calculations = extractBinCalculations(spell, dataValues, {
      maxRank: DEFAULT_ABILITY_MAX_RANK,
      championBin,
    })
    calculations.forEach((calc) => {
      const rendered =
        calc.expressionHtml ||
        calc.expression ||
        (calc.baseValues.length > 0 ? formatValueSeries(calc.baseValues, ' / ') : '')
      if (!rendered) return
      const calcKey = calc.key.toLowerCase()
      if (!shared.has(calcKey)) {
        shared.set(calcKey, rendered)
      }
      if (scriptName) {
        shared.set(`${scriptName}:${calcKey}`, rendered)
        shared.set(`spell.${scriptName}:${calcKey}`, rendered)
      }
    })
  }
  return shared
}

function toChampionIndexEntry(champion: ChampionRecord): Record<string, unknown> {
  const tags = Array.isArray(champion.tags) ? champion.tags : []
  const roles = tags.map((t) => String(t)).filter(Boolean)
  const image = asObject(champion.image)
  const championId = String(champion.id ?? '')
  return {
    id: championId,
    key: Number(champion.key ?? 0),
    name: String(champion.name ?? ''),
    title: String(champion.title ?? ''),
    roles,
    tags: roles,
    image: {
      full: String(image.full ?? `${championId}.png`),
    },
  }
}

export class TheorycraftDataBuilderService {
  private readonly backendGameDir: string
  private readonly frontendGameDir: string
  private readonly frontendDataDir: string
  private readonly frontendPublicDir: string
  private readonly cdragonCacheDir: string
  /** Corrections ddragon=0 → bin par champ, résumées en une ligne par build. */
  private readonly statCorrectionCounts = new Map<string, number>()

  constructor(
    backendGameDir: string = join(process.cwd(), 'data', 'game'),
    frontendGameDir: string = join(process.cwd(), '..', 'frontend', 'public', 'data', 'game'),
    frontendDataDir: string = join(process.cwd(), '..', 'frontend', 'public', 'data'),
    cdragonCacheDir: string = join(process.cwd(), 'data', 'theorycraft-cache'),
    frontendPublicDir: string = join(process.cwd(), '..', 'frontend', 'public')
  ) {
    this.backendGameDir = backendGameDir
    this.frontendGameDir = frontendGameDir
    this.frontendDataDir = frontendDataDir
    this.frontendPublicDir = frontendPublicDir
    this.cdragonCacheDir = cdragonCacheDir
  }

  private async readGameJson<T>(version: string, lang: string, filename: string): Promise<Result<T, AppError>> {
    const backendPath = join(this.backendGameDir, version, lang, filename)
    const backendRes = await FileManager.readJson<T>(backendPath)
    if (backendRes.isOk()) return backendRes

    const frontendPath = join(this.frontendGameDir, version, lang, filename)
    const frontendRes = await FileManager.readJson<T>(frontendPath)
    if (frontendRes.isOk()) return frontendRes

    return Result.err(backendRes.unwrapErr())
  }

  /**
   * championFull.json is the theorycraft build input (DDragon raw spells).
   * Download from Data Dragon when missing locally (e.g. after partial sync).
   */
  private async readChampionFull(
    version: string,
    lang: string
  ): Promise<Result<{ data: Record<string, ChampionRecord> }, AppError>> {
    const local = await this.readGameJson<{ data: Record<string, ChampionRecord> }>(
      version,
      lang,
      'championFull.json'
    )
    if (local.isOk()) return local

    console.warn(
      `[theorycraft] championFull.json not found for ${version}/${lang}, fetching from Data Dragon...`
    )
    const ddragon = new DataDragonService()
    const fetched = await ddragon.fetchChampionsFull(version, lang)
    if (fetched.isErr()) {
      return Result.err(
        new AppError(
          `championFull.json missing and Data Dragon fetch failed: ${fetched.unwrapErr().message}. Run "npm run sync:data" first.`,
          'DATA_ERROR',
          fetched.unwrapErr()
        )
      )
    }

    const payload = { data: fetched.unwrap() }
    const backendPath = join(this.backendGameDir, version, lang, 'championFull.json')
    const dirResult = await FileManager.ensureDir(join(backendPath, '..'))
    if (dirResult.isErr()) return Result.err(dirResult.unwrapErr())
    const writeResult = await FileManager.writeJson(backendPath, payload)
    if (writeResult.isErr()) return Result.err(writeResult.unwrapErr())

    console.log(`[theorycraft] cached championFull.json → ${backendPath}`)
    return Result.ok(payload)
  }

  /** DDragon championFull is backend-only build input; parsed exports live under champions/. */
  private async removeLegacyFrontendChampionExports(version: string): Promise<void> {
    const legacyFilenames = ['champion.json', 'championFull.json']
    await Promise.all(
      SUPPORTED_LANGS.flatMap((lang) =>
        legacyFilenames.map((filename) =>
          fs.rm(join(this.frontendGameDir, version, lang, filename), { force: true }).catch(() => undefined)
        )
      )
    )
  }

  private async writeJsonWithHash(
    absolutePath: string,
    data: unknown
  ): Promise<Result<{ relativePath: string; sha256: string; bytes: number }, AppError>> {
    try {
      const dirResult = await FileManager.ensureDir(join(absolutePath, '..'))
      if (dirResult.isErr()) return Result.err(dirResult.unwrapErr())
      const content = serializeGameData(data)
      await fs.writeFile(absolutePath, content, 'utf-8')
      const relativePath = relative(this.frontendPublicDir, absolutePath)
      return Result.ok({
        relativePath: relativePath.replace(/\\/g, '/'),
        sha256: toSha256(content),
        bytes: Buffer.byteLength(content, 'utf-8'),
      })
    } catch (error) {
      return Result.err(new AppError(`Failed writing file: ${absolutePath}`, 'FILE_ERROR', error))
    }
  }

  private async fetchWithCache<T>(cacheKey: string, url: string): Promise<T | null> {
    const cachePath = join(this.cdragonCacheDir, `${cacheKey}.json`)
    const cached = await FileManager.readJson<T>(cachePath)
    if (cached.isOk()) return cached.unwrap()
    try {
      const payload = await fetchJson<T>(url, { timeoutMs: 60_000, headers: { 'User-Agent': 'Lelanation/1.0' } })
      await FileManager.writeJson(cachePath, payload)
      return payload
    } catch (error) {
      if (error instanceof HttpRequestError) {
        return null
      }
      return null
    }
  }

  private async fetchTextWithCache(cacheKey: string, url: string): Promise<string | null> {
    const cachePath = join(this.cdragonCacheDir, `${cacheKey}.txt`)
    try {
      const text = await fs.readFile(cachePath, 'utf-8')
      if (text) return text
    } catch {
      // continue
    }
    try {
      const response = await fetch(url, { headers: { 'User-Agent': 'Lelanation/1.0' } })
      if (!response.ok) return null
      const text = await response.text()
      await FileManager.ensureDir(this.cdragonCacheDir)
      await fs.writeFile(cachePath, text, 'utf-8')
      return text
    } catch {
      return null
    }
  }

  private async fetchCDragonArtifacts(
    lang: string,
    champions: ChampionRecord[]
  ): Promise<{
    championsByKey: Map<number, CDragonChampion>
    championBinsById: Map<string, ChampionBinJson>
    itemsById: Map<number, CDragonItem>
    perksById: Map<number, CDragonPerk>
    stringTable: StringTableEntries
    hashesText: string
  }> {
    const cdLocale = toCDragonLocale(lang)
    const championsByKey = new Map<number, CDragonChampion>()
    const championBinsById = new Map<string, ChampionBinJson>()
    const itemsById = new Map<number, CDragonItem>()
    const perksById = new Map<number, CDragonPerk>()

    const [itemsPayload, perksPayload, stringTablePayload, hashesText] = await Promise.all([
      this.fetchWithCache<CDragonItem[]>(
        `cdragon-items-${cdLocale}`,
        `${CDRAGON_BASE}/${cdLocale}/v1/items.json`
      ),
      this.fetchWithCache<CDragonPerk[]>(
        `cdragon-perks-${cdLocale}`,
        `${CDRAGON_BASE}/${cdLocale}/v1/perks.json`
      ),
      this.fetchWithCache<{ entries?: StringTableEntries }>(
        `cdragon-stringtable-${toGameDataLocale(lang)}`,
        cdragonStringTableUrl(lang)
      ),
      this.fetchTextWithCache('cdragon-hashes', CDRAGON_HASHES_URL),
    ])

    ;(itemsPayload ?? []).forEach((item) => {
      const id = Number(item.id ?? 0)
      if (id > 0) itemsById.set(id, item)
    })
    ;(perksPayload ?? []).forEach((perk) => {
      const id = Number(perk.id ?? 0)
      if (id > 0) perksById.set(id, perk)
    })

    const championFetches = champions.map(async (champion) => {
      const key = Number(champion.key ?? 0)
      const id = String(champion.id ?? '')
      const payload = await this.fetchWithCache<CDragonChampion>(
        `cdragon-champion-${cdLocale}-${key || id}`,
        `${CDRAGON_BASE}/${cdLocale}/v1/champions/${key}.json`
      )
      const normalizedId = normalizeChampionBinId(id)
      const binPayload = normalizedId
        ? await this.fetchWithCache<ChampionBinJson>(
            `cdragon-bin-${normalizedId}`,
            `https://raw.communitydragon.org/latest/game/data/characters/${normalizedId}/${normalizedId}.bin.json`
          )
        : null
      return { key, payload, normalizedId, binPayload }
    })
    const championData = await Promise.all(championFetches)
    championData.forEach(({ key, payload, normalizedId, binPayload }) => {
      if (payload) championsByKey.set(key, payload)
      if (normalizedId && binPayload) championBinsById.set(normalizedId, binPayload)
    })

    const stringTable = (asObject(stringTablePayload).entries as StringTableEntries | undefined) ?? {}
    return {
      championsByKey,
      championBinsById,
      itemsById,
      perksById,
      stringTable,
      hashesText: hashesText ?? '',
    }
  }

  private buildChampionDetail(args: {
    champion: ChampionRecord
    cdChampion: CDragonChampion | null
    championBin: ChampionBinJson | null
    stringTable: StringTableEntries
    lang: string
  }): Record<string, unknown> {
    const { champion, cdChampion, championBin, stringTable, lang } = args
    const resolvedLang = resolveLang(lang)
    const spellsRaw = Array.isArray(champion.spells) ? (champion.spells as ChampionSpell[]) : []
    const cdSpells = Array.isArray(cdChampion?.spells) ? (cdChampion?.spells as CDragonChampionSpell[]) : []
    const passiveRaw = asObject(champion.passive)
    const cdPassive = asObject(cdChampion?.passive)
    const stats = asObject(champion.stats)
    const championImage = asObject(champion.image)
    const championId = String(champion.id ?? '')
    const championPartype = String(champion.partype ?? '')
    const sharedVars = buildChampionSharedVariableMap(championBin)
    enrichSharedVarsWithSpellDisplayNames(sharedVars, championId, spellsRaw, stringTable)

    let spells: ExportedTheorycraftSpell[] = spellsRaw.map((ddSpell, idx) => {
      const cdSpell = (cdSpells[idx] ?? {}) as CDragonChampionSpell
      const slot = normalizeSpellSlot(idx)
      const binSpell = findBinSpellForDDragon(championBin, [
        String(ddSpell.id ?? ''),
        String((cdSpell as Record<string, unknown>).spellKey ?? ''),
        `${championId}${slot}`,
      ])
      return buildExportedSpell({
        championId,
        slotIndex: idx,
        ddSpell,
        cdSpell,
        binSpell,
        championBin,
        sharedVars,
        stringTable,
        championPartype,
        lang: resolvedLang,
      })
    })

    if (normalizeChampionBinId(championId) === 'aphelios') {
      spells = enrichApheliosSpells(spells, { championBin, stringTable, sharedVars })
    }

    const passiveName = String(passiveRaw.name ?? cdPassive.name ?? '')
    const passiveDetails = (() => {
      const passiveSummary = String(cdPassive.description ?? passiveRaw.description ?? '').trim()
      let passiveBinSpell = findPassiveBinSpell(championBin, championId)
      const passiveDdSpell: ChampionSpell = {
        ...passiveRaw,
        id: `${championId}Passive`,
        maxrank: PASSIVE_CHAMPION_LEVELS.length,
      }
      const passiveContent = resolvePassiveTooltipContent({
        championId,
        passiveBinSpell,
        stringTable,
      })
      let passiveMainRaw = passiveContent.main || passiveSummary
      if (!passiveBinSpell) {
        passiveBinSpell = findPassiveBinSpellForTooltip(
          championBin,
          [passiveMainRaw, ...passiveContent.extended].filter(Boolean).join('\n')
        )
      }
      let passiveTooltip = parseTooltip(
        passiveMainRaw,
        passiveDdSpell,
        cdPassive,
        passiveBinSpell,
        sharedVars,
        { isPassive: true }
      )
      if (isBrokenTooltipText(passiveTooltip.descriptionText) && passiveSummary) {
        passiveMainRaw = passiveSummary
        passiveTooltip = parseTooltip(
          passiveMainRaw,
          passiveDdSpell,
          cdPassive,
          passiveBinSpell,
          sharedVars,
          { isPassive: true }
        )
      }
      const summaryTooltip = passiveSummary
        ? parseTooltip(passiveSummary, passiveDdSpell, cdPassive, passiveBinSpell, sharedVars, {
            isPassive: true,
          })
        : null
      const extendedParsed = passiveContent.extended
        .map((section) =>
          parseTooltip(section, passiveDdSpell, cdPassive, passiveBinSpell, sharedVars, {
            isPassive: true,
          })
        )
        .filter((section) => !isBrokenTooltipText(section.descriptionText))
      const venomDetail =
        passiveContent.main || extendedParsed.length > 0
          ? null
          : passiveBinSpell
            ? buildPassiveVenomDetailFromBin(passiveBinSpell, resolvedLang)
            : null
      const detailedTexts = [
        ...buildUniqueSupplementalSections(
          passiveTooltip.descriptionParsed,
          extendedParsed.map((section) => section.descriptionParsed)
        ),
        ...(venomDetail ? [venomDetail.descriptionHtml] : []),
      ].filter(Boolean)
      const passiveMaxRank = PASSIVE_CHAMPION_LEVELS.length
      const passiveBinDataValues = extractBinDataValues(passiveBinSpell ?? {}, passiveMaxRank)
      const passiveCalculations = extractBinCalculations(
        passiveBinSpell ?? {},
        passiveBinDataValues,
        {
          maxRank: passiveMaxRank,
          isPassive: true,
          ddSpell: passiveDdSpell,
          championBin,
        }
      )
      const passiveSpellEffects = extractSpellEffects(
        passiveDdSpell,
        cdPassive,
        passiveBinSpell
      ).map((effect) => ({
        key: effect.key,
        values: effect.values,
      }))
      return {
        ...tooltipFields(passiveTooltip.descriptionParsed, passiveTooltip.descriptionText),
        tooltipRaw: passiveMainRaw,
        tooltipDetailRaws: passiveContent.extended,
        maxRank: passiveMaxRank,
        calculations: passiveCalculations.map((calculation) => ({
          key: calculation.key,
          baseValues: calculation.baseValues,
          ratios: calculation.ratios,
          displayAsPercent: calculation.displayAsPercent,
        })),
        dataValues: passiveBinDataValues.map((entry) => ({
          name: entry.name,
          values: entry.values,
        })),
        spellEffects: passiveSpellEffects,
        ...(summaryTooltip &&
        !areAllTooltipParagraphsContainedIn(
          passiveTooltip.descriptionParsed,
          summaryTooltip.descriptionParsed
        ) &&
        !isNearDuplicateTooltipSection(
          passiveTooltip.descriptionParsed,
          summaryTooltip.descriptionParsed
        ) &&
        !isDuplicateTooltipSection(passiveTooltip.descriptionParsed, summaryTooltip.descriptionParsed)
          ? {
              summaryHtml: summaryTooltip.descriptionParsed,
              summaryText: summaryTooltip.descriptionText,
            }
          : {}),
        ...(detailedTexts.length > 0
          ? {
              detailedTexts,
              detailedText: detailedTexts
                .map((section) => normalizeTooltipPlainText(section))
                .join('\n\n'),
            }
          : {}),
      }
    })()

    const passive = {
      name: passiveName,
      image: {
        full: String(asObject(passiveRaw.image).full ?? `${championId}_Passive.png`),
      },
      ...passiveDetails,
    }

    const stackDefinitions = [
      extractStackDefinition({
        id: 'passive',
        label: passiveName,
        scope: 'passive',
        calculations: passive.calculations as ExportedStackCalculation[],
        dataValues: (passive.dataValues as Array<{ name: string; values: number[] }>) ?? [],
      }),
      ...spells.flatMap((spell) => {
        const definition = extractStackDefinition({
          id: String(spell.id ?? ''),
          label: String(spell.name ?? ''),
          scope: 'spell',
          spellSlot: String(spell.slot ?? ''),
          calculations: (spell.calculations as ExportedStackCalculation[]) ?? [],
          dataValues: (spell.dataValues as Array<{ name: string; values: number[] }>) ?? [],
        })
        return definition ? [definition] : []
      }),
    ].filter((entry): entry is ExportedStackDefinition => entry != null)

    // Vérification croisée DDragon ↔ bin CDragon (jeu réel) à chaque génération.
    const binStats = binCharacterStats(championBin)
    const statMismatches: string[] = []
    const checked = (dd: unknown, bin: number | undefined, field: string) =>
      crossCheckedStat(Number(dd ?? 0), bin, field, statMismatches)
    const baseStatsChecked = {
      hp: checked(stats.hp, binStats.hp, 'hp'),
      hpRegen: checked(stats.hpregen, binStats.hpRegen, 'hpRegen'),
      mp: Number(stats.mp ?? 0),
      mpRegen: Number(stats.mpregen ?? 0),
      armor: checked(stats.armor, binStats.armor, 'armor'),
      magicResist: checked(stats.spellblock, binStats.magicResist, 'magicResist'),
      attackDamage: checked(stats.attackdamage, binStats.attackDamage, 'attackDamage'),
      attackSpeed: checked(stats.attackspeed, binStats.attackSpeed, 'attackSpeed'),
      attackRange: checked(stats.attackrange, binStats.attackRange, 'attackRange'),
      movespeed: checked(stats.movespeed, binStats.movespeed, 'movespeed'),
    }
    const growthStatsChecked = {
      hp: checked(stats.hpperlevel, binStats.hpPerLevel, 'hp/lvl'),
      hpRegen: checked(stats.hpregenperlevel, binStats.hpRegenPerLevel, 'hpRegen/lvl'),
      mp: Number(stats.mpperlevel ?? 0),
      mpRegen: Number(stats.mpregenperlevel ?? 0),
      armor: checked(stats.armorperlevel, binStats.armorPerLevel, 'armor/lvl'),
      magicResist: checked(stats.spellblockperlevel, binStats.magicResistPerLevel, 'magicResist/lvl'),
      attackDamage: checked(stats.attackdamageperlevel, binStats.attackDamagePerLevel, 'attackDamage/lvl'),
      attackSpeed: checked(stats.attackspeedperlevel, binStats.attackSpeedPerLevel, 'attackSpeed/lvl'),
    }
    const { corrections, divergences } = partitionStatMismatches(statMismatches)
    for (const field of corrections) {
      this.statCorrectionCounts.set(field, (this.statCorrectionCounts.get(field) ?? 0) + 1)
    }
    if (divergences.length > 0) {
      console.warn(`[theorycraft] stats ${championId} (${lang}): ${divergences.join(' | ')}`)
    }

    return {
      id: String(champion.id ?? ''),
      key: Number(champion.key ?? 0),
      name: String(champion.name ?? ''),
      title: String(champion.title ?? ''),
      partype: championPartype,
      image: {
        full: String(championImage.full ?? `${championId}.png`),
      },
      baseStats: baseStatsChecked,
      growthStats: growthStatsChecked,
      passive,
      spells,
      stackDefinitions,
    }
  }

  async build(
    version: string
  ): Promise<
    Result<{ champions: number; validationIssues: string[]; textWarnings: string[] }, AppError>
  > {
    try {
      const generatedAt = new Date().toISOString()
      await FileManager.ensureDir(this.cdragonCacheDir)
      await fs.rm(join(this.frontendDataDir, 'champions'), { recursive: true, force: true }).catch(() => undefined)
      await fs.rm(join(this.frontendDataDir, 'manifest.json'), { force: true }).catch(() => undefined)

      const manifestEntries: Array<{ path: string; sha256: string; bytes: number }> = []
      let championsCount = 0
      const validationIssues: string[] = []
      const textWarnings: string[] = []
      this.statCorrectionCounts.clear()

      for (const lang of SUPPORTED_LANGS) {
        const championFullRes = await this.readChampionFull(version, lang)
        if (championFullRes.isErr()) return Result.err(championFullRes.unwrapErr())

        const champions = Object.values(championFullRes.unwrap().data ?? {})
        const cdragon = await this.fetchCDragonArtifacts(lang, champions)

        championsCount = Math.max(championsCount, champions.length)
        const index = champions.map(toChampionIndexEntry)
        const indexPayload = {
          schemaVersion: SCHEMA_VERSION,
          dataVersion: version,
          generatedAt,
          champions: index,
        }
        const langChampionsDir = join(this.frontendGameDir, version, lang, 'champions')
        await FileManager.ensureDir(langChampionsDir)
        const indexWrite = await this.writeJsonWithHash(join(langChampionsDir, 'index.json'), indexPayload)
        if (indexWrite.isErr()) return Result.err(indexWrite.unwrapErr())
        manifestEntries.push({
          path: indexWrite.unwrap().relativePath,
          sha256: indexWrite.unwrap().sha256,
          bytes: indexWrite.unwrap().bytes,
        })
        const liveChampionFiles = new Set<string>()
        for (const champion of champions) {
          const id = String(champion.id ?? '').toLowerCase()
          if (!id) continue
          const champKey = Number(champion.key ?? 0)
          const cdChampion = cdragon.championsByKey.get(champKey) ?? null
          const championBin = cdragon.championBinsById.get(normalizeChampionBinId(String(champion.id ?? ''))) ?? null
          const championDetail = this.buildChampionDetail({
            champion,
            cdChampion,
            championBin,
            stringTable: cdragon.stringTable,
            lang,
          })
          validationIssues.push(
            ...validateExportedChampion(championDetail).map((issue) => `${lang}/${id}: ${issue}`)
          )
          if (lang === 'fr_FR') {
            textWarnings.push(
              ...auditChampionDescriptions(championDetail).map((warning) => `${id}: ${warning}`)
            )
          }
          const championPayload = {
            schemaVersion: SCHEMA_VERSION,
            dataVersion: version,
            generatedAt,
            champion: championDetail,
          }
          const target = join(langChampionsDir, `${id}.json`)
          liveChampionFiles.add(`${id}.json`)
          const wrote = await this.writeJsonWithHash(target, championPayload)
          if (wrote.isErr()) return Result.err(wrote.unwrapErr())
          manifestEntries.push({
            path: wrote.unwrap().relativePath,
            sha256: wrote.unwrap().sha256,
            bytes: wrote.unwrap().bytes,
          })
        }

        const preservedChampionFiles = new Set(['index.json'])
        const staleFiles = await fs.readdir(langChampionsDir).catch(() => [])
        await Promise.all(
          staleFiles
            .filter(
              (file) =>
                file.endsWith('.json') &&
                !liveChampionFiles.has(file) &&
                !preservedChampionFiles.has(file)
            )
            .map((file) => fs.rm(join(langChampionsDir, file), { force: true }))
        )

      }

      const versionsWrite = await this.writeJsonWithHash(join(this.frontendGameDir, 'versions.json'), {
        currentVersion: version,
        version,
        langs: [...SUPPORTED_LANGS],
        schemaVersion: SCHEMA_VERSION,
        generatedAt,
      })
      if (versionsWrite.isErr()) return Result.err(versionsWrite.unwrapErr())
      manifestEntries.push({
        path: versionsWrite.unwrap().relativePath,
        sha256: versionsWrite.unwrap().sha256,
        bytes: versionsWrite.unwrap().bytes,
      })
      await fs.rm(join(this.frontendDataDir, 'versions.json'), { force: true }).catch(() => undefined)

      const manifest = {
        schemaVersion: SCHEMA_VERSION,
        dataVersion: version,
        generatedAt,
        files: manifestEntries.sort((a, b) => a.path.localeCompare(b.path)),
        hash: toSha256(stableStringify(manifestEntries)),
      }
      const manifestWrite = await this.writeJsonWithHash(join(this.frontendGameDir, version, 'manifest.json'), manifest)
      if (manifestWrite.isErr()) return Result.err(manifestWrite.unwrapErr())

      await this.removeLegacyFrontendChampionExports(version)

      if (this.statCorrectionCounts.size > 0) {
        const summary = [...this.statCorrectionCounts].map(([field, count]) => `${field}×${count}`).join(', ')
        console.log(`[theorycraft] stats ddragon=0 corrigées via bin sur ${version}: ${summary}`)
        this.statCorrectionCounts.clear()
      }
      if (validationIssues.length > 0) {
        console.warn(
          `[theorycraft] validation: ${validationIssues.length} problème(s) détecté(s) sur ${version}:\n` +
            validationIssues.map((issue) => `  - ${issue}`).join('\n')
        )
      }
      if (textWarnings.length > 0) {
        console.warn(
          `[theorycraft] descriptions: ${textWarnings.length} anomalie(s) de rendu (non bloquant):\n` +
            textWarnings.map((warning) => `  - ${warning}`).join('\n')
        )
      }

      return Result.ok({ champions: championsCount, validationIssues, textWarnings })
    } catch (error) {
      return Result.err(new AppError('Failed to build theorycraft data', 'FILE_ERROR', error))
    }
  }
}

export const theorycraftTooltipTestUtils = {
  tooltipFields,
  serializeGameData,
  formatValueSeries,
  trimByMaxRank,
  extractBinDataValues,
  extractBinCalculations,
  extractSpellRatios,
  normalizeRiotInlineIconTokens,
  findPassiveBinSpell,
  findPassiveBinSpellForTooltip,
  resolvePassiveTooltipContent,
  resolveSpellTooltipContent,
  lookupStringTableEntry,
  buildChampionSharedVariableMap,
  buildPassiveVenomDetailFromBin,
  parseTooltip,
  findBinSpellForDDragon,
  inferSpellSlotIndex,
  interpolateByCharLevel,
  championLevelForAbilityRank,
  buildExportedSpell,
  extractStackDefinition,
  validateExportedChampion,
  binCharacterStats,
  crossCheckedStat,
  partitionStatMismatches,
  auditDescriptionText,
}
