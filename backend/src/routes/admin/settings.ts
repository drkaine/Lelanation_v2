import { Router } from 'express'
import { readBalanceRules, writeBalanceRules } from '../../services/BalanceRulesService.js'
import { pollerSettingsView, updatePollerSettings } from '../../services/PollerSettingsAdminService.js'
import { pollerSettingsFile } from '../../poller/pollerSettings.js'
import { loadOtpSettings, otpSettingsFile, updateOtpSettings } from '../../services/OtpSettingsService.js'
import {
  loadTierDistribution,
  tierDistributionFile,
  updateTierDistribution,
} from '../../services/TierDistributionService.js'
import { clearTierListCache } from '../../services/TierListService.js'
import { getStatsLimits, updateStatsLimits } from '../../services/StatsLimitsService.js'
import { getAdminLimits, updateAdminLimits } from '../../services/AdminLimitsService.js'
import { resetRegionCompareCache } from '../../services/StatsRegionCompareService.js'
import { resetOtpCompareCache } from '../../services/StatsOtpCompareService.js'
import { allowedPollerPlatforms } from '../../poller/utils/pollerScope.js'
import { jsonErrors } from '../../utils/jsonErrors.js'

interface SettingsRoute {
  /** GET response body. */
  view: () => object
  update: (body: unknown) => { ok: true; settings: unknown } | { ok: false }
  /** 400 message when `update` refuses the body. */
  invalid: string
  /** Runs after a successful write. */
  applied?: () => unknown
}

const router = Router()

function settingsRoute(path: string, { view, update, invalid, applied }: SettingsRoute): void {
  router.get(path, jsonErrors((_req, res) => res.json(view())))
  router.put(path, jsonErrors(async (req, res) => {
    const saved = update(req.body)
    if (!saved.ok) return res.status(400).json({ error: invalid })
    await applied?.()
    return res.json({ success: true, settings: saved.settings })
  }))
}

async function clearTierLists(): Promise<void> {
  await clearTierListCache()
}

router.get('/balance-rules', jsonErrors(async (_req, res) => res.json({ rules: await readBalanceRules() })))

router.put('/balance-rules', jsonErrors(async (req, res) => {
  const saved = await writeBalanceRules(req.body?.rules ?? req.body)
  if (!saved.ok) return res.status(500).json({ error: saved.error ?? 'Unable to save balance rules' })
  return res.json({ success: true, rules: saved.data })
}))

// Page Gestion > Data : régions et répartition par division du poller.
// PUT = en attente ; appliqué à 00 h par cron/pollerSettingsSwitch.ts.
settingsRoute('/poller-settings', {
  view: () => pollerSettingsView(pollerSettingsFile(), allowedPollerPlatforms(process.env.POLLER_PLATFORMS)),
  update: (body) => updatePollerSettings(pollerSettingsFile(), body),
  invalid: 'Invalid poller settings',
})

// Page Gestion > OTP : seuil OTP. Pris en compte au recalcul nocturne (cron/otpRecompute.ts).
settingsRoute('/otp-settings', {
  view: () => ({ settings: loadOtpSettings(otpSettingsFile()) }),
  update: (body) => updateOtpSettings(otpSettingsFile(), body),
  invalid: 'Invalid OTP settings',
})

// Page Gestion > Stats : répartition des tiers de la tier list. Appliquée tout de suite (caches vidés).
settingsRoute('/tier-distribution', {
  view: () => ({ settings: loadTierDistribution(tierDistributionFile()) }),
  update: (body) => updateTierDistribution(tierDistributionFile(), body),
  invalid: 'Invalid tier distribution',
  applied: clearTierLists,
})

// Page Gestion > Stats : seuils des statistiques (admin + lelariva). Caches des stats vidés.
settingsRoute('/stats-limits', {
  view: () => ({ settings: getStatsLimits() }),
  update: updateStatsLimits,
  invalid: 'Invalid stats limits',
  applied: () => {
    resetRegionCompareCache()
    resetOtpCompareCache()
    return clearTierLists()
  },
})

// Admin seulement (hors GESTION_PATHS) : votes, cadence du poller, fenêtres et rétentions. Relu par le poller sous 5 s.
settingsRoute('/admin-limits', {
  view: () => ({ settings: getAdminLimits() }),
  update: updateAdminLimits,
  invalid: 'Invalid admin limits',
})

export default router
