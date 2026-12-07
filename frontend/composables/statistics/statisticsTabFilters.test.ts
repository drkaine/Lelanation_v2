import { describe, expect, it } from 'vitest'
import {
  appendStatisticsCohortParams,
  cohortFiltersForTab,
  statisticsTabFilterFlags,
  statisticsTabShowsFiltersPanel,
  statisticsTabUsesOtpPlayers,
  statisticsTabUsesRegion,
} from './statisticsTabFilters'

describe('statisticsTabFilterFlags', () => {
  it('objectives: division only among cohort filters', () => {
    expect(statisticsTabFilterFlags('objectives')).toEqual({
      division: true,
      role: false,
      otp: false,
      championSearch: false,
    })
  })

  it('surrender: version/progression cohort only (no division/role/otp)', () => {
    expect(statisticsTabFilterFlags('surrender')).toEqual({
      division: false,
      role: false,
      otp: false,
      championSearch: false,
    })
  })

  it('teamMisc: rang du panneau filtres (filtré côté client), rôle dans l’onglet', () => {
    expect(statisticsTabFilterFlags('teamMisc')).toEqual({
      division: true,
      role: false,
      otp: false,
      championSearch: false,
    })
  })

  it('afk : mêmes filtres que les duos (rang seulement)', () => {
    expect(statisticsTabFilterFlags('afk')).toEqual(statisticsTabFilterFlags('teamMisc'))
  })

  it('bans: no otp', () => {
    expect(statisticsTabFilterFlags('bans').otp).toBe(false)
    expect(statisticsTabFilterFlags('bans').role).toBe(true)
  })

  it('overview and team: no champion search', () => {
    expect(statisticsTabFilterFlags('overview').championSearch).toBe(false)
    expect(statisticsTabFilterFlags('team').championSearch).toBe(false)
    expect(statisticsTabFilterFlags('championTable').championSearch).toBe(true)
  })

  it('regions: toutes régions, aucun filtre cohorte ni recherche', () => {
    expect(statisticsTabFilterFlags('regions')).toEqual({
      division: false,
      role: false,
      otp: false,
      championSearch: false,
    })
  })

  it('otpCompare: OTP vs autres, aucun filtre cohorte ni recherche', () => {
    expect(statisticsTabFilterFlags('otpCompare')).toEqual({
      division: false,
      role: false,
      otp: false,
      championSearch: false,
    })
  })

  it('patchNotes: champion/item search, no cohort filter', () => {
    expect(statisticsTabFilterFlags('patchNotes')).toEqual({
      division: false,
      role: false,
      otp: false,
      championSearch: true,
    })
  })

  it('misc: champion search only', () => {
    expect(statisticsTabFilterFlags('misc')).toEqual({
      division: false,
      role: false,
      otp: false,
      championSearch: true,
    })
  })
})

describe('appendStatisticsCohortParams', () => {
  const filters = {
    division: ['DIAMOND'],
    role: 'TOP',
    otp: 'solo' as const,
  }

  it('strips role and otp for objectives', () => {
    const params = new URLSearchParams()
    appendStatisticsCohortParams(params, 'objectives', filters, { alwaysSendOtp: true })
    expect(params.getAll('rankTier')).toEqual(['DIAMOND'])
    expect(params.get('role')).toBeNull()
    expect(params.get('otp')).toBeNull()
  })

  it('cohortFiltersForTab defaults otp to oui when tab ignores otp', () => {
    expect(cohortFiltersForTab('bans', filters).otp).toBe('oui')
    expect(cohortFiltersForTab('bans', filters).role).toBe('TOP')
  })
})

describe('statisticsTabShowsFiltersPanel / region', () => {
  it('infos: panneau visible avec le filtre région', () => {
    expect(statisticsTabShowsFiltersPanel('infos')).toBe(true)
    expect(statisticsTabUsesRegion('infos')).toBe(true)
  })
  it('regions: pas de filtre région (onglet de comparaison)', () => {
    expect(statisticsTabUsesRegion('regions')).toBe(false)
  })
  it('infos: pas de filtre OTP joueurs', () => {
    expect(statisticsTabUsesOtpPlayers('infos')).toBe(false)
    expect(statisticsTabUsesOtpPlayers('otpCompare')).toBe(false)
    expect(statisticsTabUsesOtpPlayers('overview')).toBe(true)
  })
})
