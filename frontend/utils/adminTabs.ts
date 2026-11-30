/** Onglets de la page admin, dans l'ordre d'affichage. */
export const ADMIN_TABS = [
  'monitoring',
  'poller',
  'stats',
  'data',
  'logs',
  'buildEngagement',
  'contact',
  'videos',
  'purge',
] as const

export type AdminTab = (typeof ADMIN_TABS)[number]

export const DEFAULT_ADMIN_TAB: AdminTab = 'monitoring'

export function resolveAdminTab(tab: unknown): AdminTab {
  return typeof tab === 'string' && (ADMIN_TABS as readonly string[]).includes(tab)
    ? (tab as AdminTab)
    : DEFAULT_ADMIN_TAB
}
