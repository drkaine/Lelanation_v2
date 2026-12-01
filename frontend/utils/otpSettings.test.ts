import { describe, expect, it } from 'vitest'
import { DEFAULT_OTP_SETTINGS, otpSettingsValid, parseOtpSettings } from './otpSettings'

describe('parseOtpSettings', () => {
  it('lit la réponse admin { settings }', () => {
    expect(
      parseOtpSettings({ settings: { thresholdPct: 80, minGames: 20, patchWindow: 5 } })
    ).toEqual({
      thresholdPct: 80,
      minGames: 20,
      patchWindow: 5,
    })
  })
  it('patchWindow absent : 3 patchs par défaut', () => {
    expect(parseOtpSettings({ settings: { thresholdPct: 80, minGames: 20 } }).patchWindow).toBe(3)
  })
  it('réponse invalide : défauts 70 % / 10 parties / 3 patchs', () => {
    expect(parseOtpSettings(null)).toEqual(DEFAULT_OTP_SETTINGS)
    expect(parseOtpSettings({ settings: { thresholdPct: 'x' } })).toEqual(DEFAULT_OTP_SETTINGS)
    expect(DEFAULT_OTP_SETTINGS).toEqual({ thresholdPct: 70, minGames: 10, patchWindow: 3 })
  })
})

describe('otpSettingsValid', () => {
  const ok = { thresholdPct: 70, minGames: 10, patchWindow: 3 }
  it('seuil 1-100, minGames entier >= 1, fenêtre entière 1-20', () => {
    expect(otpSettingsValid(ok)).toBe(true)
    expect(otpSettingsValid({ ...ok, thresholdPct: 0 })).toBe(false)
    expect(otpSettingsValid({ ...ok, thresholdPct: 101 })).toBe(false)
    expect(otpSettingsValid({ ...ok, minGames: 0 })).toBe(false)
    expect(otpSettingsValid({ ...ok, minGames: 2.5 })).toBe(false)
    expect(otpSettingsValid({ ...ok, patchWindow: 0 })).toBe(false)
    expect(otpSettingsValid({ ...ok, patchWindow: 21 })).toBe(false)
    expect(otpSettingsValid({ ...ok, patchWindow: 1.5 })).toBe(false)
  })
})
