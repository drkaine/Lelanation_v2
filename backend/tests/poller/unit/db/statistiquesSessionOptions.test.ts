import { describe, expect, it } from 'vitest'
import { statistiquesSessionOptions } from '../../../../src/drizzle/statistiquesSessionOptions.js'

/** Réglages de session Postgres pour les lectures de stats : process API seulement (STATS_PG_TUNING=1). */
const API = { STATS_PG_TUNING: '1' }

describe('statistiquesSessionOptions', () => {
  it('sans STATS_PG_TUNING (poller) : aucun réglage', () => {
    expect(statistiquesSessionOptions({})).toBeUndefined()
    expect(statistiquesSessionOptions({ STATS_PG_TUNING: '0', STATS_PG_WORK_MEM: '128MB' })).toBeUndefined()
  })

  it('API, défaut : work_mem 64MB et JIT coupé', () => {
    expect(statistiquesSessionOptions(API)).toBe('-c work_mem=64MB -c jit=off')
  })

  it('surcharge par env', () => {
    expect(statistiquesSessionOptions({ ...API, STATS_PG_WORK_MEM: '128MB', STATS_PG_JIT: 'on' })).toBe(
      '-c work_mem=128MB -c jit=on',
    )
  })

  it('« default » rend la main au serveur', () => {
    expect(statistiquesSessionOptions({ ...API, STATS_PG_WORK_MEM: 'default' })).toBe('-c jit=off')
    expect(
      statistiquesSessionOptions({ ...API, STATS_PG_WORK_MEM: 'default', STATS_PG_JIT: 'default' }),
    ).toBeUndefined()
  })

  it('valeur invalide ignorée (pas d’injection dans options)', () => {
    expect(statistiquesSessionOptions({ ...API, STATS_PG_WORK_MEM: '64MB -c x=1', STATS_PG_JIT: 'maybe' })).toBe(
      '-c work_mem=64MB -c jit=off',
    )
  })
})
