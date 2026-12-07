/**
 * Filtres cohorte (division, rôle, OTP) visibles par onglet — aligné sur statistics/index.vue (panneau filtres).
 * Les valeurs restent en mémoire entre onglets ; seules les requêtes / l’URL de l’onglet actif les appliquent.
 */

export type StatisticsCohortTab =
  | 'overview'
  | 'team'
  | 'objectives'
  | 'surrender'
  | 'teamMisc'
  | 'afk'
  | 'regions'
  | 'otpCompare'
  | 'bans'
  | 'championTable'
  | 'balance'
  | 'runes'
  | 'items'
  | 'spells'
  | 'infos'
  | 'pings'
  | 'vision'
  | 'misc'
  | 'patchNotes'
  | 'duration'
  | 'abandons'
  | 'champions'
  | 'progressions'
  | 'sides'
  | 'detail'
  | string

export type StatisticsOtpFilter = 'oui' | 'non' | 'solo'

export interface StatisticsCohortFilterValues {
  division: readonly string[]
  role: string
  otp: StatisticsOtpFilter
}

export interface StatisticsTabFilterFlags {
  division: boolean
  role: boolean
  otp: boolean
  championSearch: boolean
}

/** Miroir des v-if / v-show du panneau « Filtres » sur /statistics. */
export function statisticsTabFilterFlags(tab: StatisticsCohortTab): StatisticsTabFilterFlags {
  const t = tab
  return {
    division:
      t !== 'balance' &&
      t !== 'surrender' &&
      t !== 'infos' &&
      t !== 'misc' &&
      t !== 'patchNotes' &&
      t !== 'regions' &&
      t !== 'otpCompare',
    role:
      t !== 'objectives' &&
      t !== 'surrender' &&
      t !== 'teamMisc' &&
      t !== 'afk' &&
      t !== 'regions' &&
      t !== 'otpCompare' &&
      t !== 'infos' &&
      t !== 'misc' &&
      t !== 'patchNotes',
    otp:
      t !== 'bans' &&
      t !== 'objectives' &&
      t !== 'surrender' &&
      t !== 'teamMisc' &&
      t !== 'afk' &&
      t !== 'regions' &&
      t !== 'otpCompare' &&
      t !== 'infos' &&
      t !== 'misc' &&
      t !== 'patchNotes',
    championSearch:
      t !== 'overview' &&
      t !== 'team' &&
      t !== 'objectives' &&
      t !== 'surrender' &&
      t !== 'teamMisc' &&
      t !== 'afk' &&
      t !== 'regions' &&
      t !== 'otpCompare' &&
      t !== 'infos',
  }
}

export function statisticsTabUsesDivision(tab: StatisticsCohortTab): boolean {
  return statisticsTabFilterFlags(tab).division
}

export function statisticsTabUsesRole(tab: StatisticsCohortTab): boolean {
  return statisticsTabFilterFlags(tab).role
}

export function statisticsTabUsesOtp(tab: StatisticsCohortTab): boolean {
  return statisticsTabFilterFlags(tab).otp
}

export function statisticsTabUsesChampionSearch(tab: StatisticsCohortTab): boolean {
  return statisticsTabFilterFlags(tab).championSearch
}

/** Ajoute rankTier / role / otp selon l’onglet actif. */
export function appendStatisticsCohortParams(
  params: URLSearchParams,
  tab: StatisticsCohortTab,
  filters: StatisticsCohortFilterValues,
  opts?: { alwaysSendOtp?: boolean }
): void {
  const flags = statisticsTabFilterFlags(tab)
  if (flags.division) {
    for (const tier of filters.division) {
      if (tier) params.append('rankTier', tier)
    }
  }
  if (flags.role && filters.role.trim()) {
    params.set('role', filters.role.trim())
  }
  if (flags.otp) {
    if (opts?.alwaysSendOtp || filters.otp !== 'non') {
      params.set('otp', filters.otp)
    }
  }
}

export function cohortFiltersForTab(
  tab: StatisticsCohortTab,
  filters: StatisticsCohortFilterValues
): StatisticsCohortFilterValues {
  const flags = statisticsTabFilterFlags(tab)
  return {
    division: flags.division ? [...filters.division] : [],
    role: flags.role ? filters.role : '',
    otp: flags.otp ? filters.otp : 'oui',
  }
}

/** Filtre région : tous les onglets sauf la comparaison par région. */
export function statisticsTabUsesRegion(tab: StatisticsCohortTab): boolean {
  return tab !== 'regions'
}

/** Filtre « joueurs OTP » : sans objet sur infos (comptages bruts) et otpCompare. */
export function statisticsTabUsesOtpPlayers(tab: StatisticsCohortTab): boolean {
  return tab !== 'otpCompare' && tab !== 'infos'
}

/** Panneau « Filtres » affiché dès qu'un filtre s'applique à l'onglet. */
export function statisticsTabShowsFiltersPanel(tab: StatisticsCohortTab): boolean {
  const f = statisticsTabFilterFlags(tab)
  return (
    statisticsTabUsesRegion(tab) ||
    statisticsTabUsesOtpPlayers(tab) ||
    f.division ||
    f.role ||
    f.otp ||
    f.championSearch
  )
}
