/** Réglages OTP (Gestion > OTP) : seuil de parties sur un même champion, minimum de parties, fenêtre de patchs. */
export interface OtpSettings {
  thresholdPct: number
  minGames: number
  patchWindow: number
}

export const DEFAULT_OTP_SETTINGS: OtpSettings = { thresholdPct: 70, minGames: 10, patchWindow: 3 }
export const MAX_PATCH_WINDOW = 20

export function otpSettingsValid(s: OtpSettings): boolean {
  return (
    Number.isFinite(s.thresholdPct) &&
    s.thresholdPct > 0 &&
    s.thresholdPct <= 100 &&
    Number.isInteger(s.minGames) &&
    s.minGames >= 1 &&
    Number.isInteger(s.patchWindow) &&
    s.patchWindow >= 1 &&
    s.patchWindow <= MAX_PATCH_WINDOW
  )
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/** Réponse `GET /api/admin/otp-settings` ; invalide → défauts. */
export function parseOtpSettings(body: unknown): OtpSettings {
  const s = isRecord(body) && isRecord(body.settings) ? body.settings : null
  if (!s || typeof s.thresholdPct !== 'number' || typeof s.minGames !== 'number') {
    return { ...DEFAULT_OTP_SETTINGS }
  }
  const patchWindow =
    typeof s.patchWindow === 'number' ? s.patchWindow : DEFAULT_OTP_SETTINGS.patchWindow
  const parsed = { thresholdPct: s.thresholdPct, minGames: s.minGames, patchWindow }
  return otpSettingsValid(parsed) ? parsed : { ...DEFAULT_OTP_SETTINGS }
}
