/**
 * Appels `/api/admin/*` : en-tête d'auth + redirection vers la connexion sur 401.
 * Un seul endroit pour ce traitement (avant : copié dans chaque onglet).
 */
import { apiUrl } from '~/utils/apiUrl'
import { useAdminAuth } from '~/composables/useAdminAuth'

export type AdminJsonResult<T> = { ok: boolean; status: number; data: T | null }

export function useAdminApi() {
  const localePath = useLocalePath()
  const { fetchWithAuth, clearAuth } = useAdminAuth()

  /** `null` = session expirée (redirection lancée). */
  async function adminFetch(path: string, init?: RequestInit): Promise<Response | null> {
    const res = await fetchWithAuth(apiUrl(path), init)
    if (res.status === 401) {
      clearAuth()
      await navigateTo(localePath('/admin/login'))
      return null
    }
    return res
  }

  async function adminJson<T = any>(
    path: string,
    init?: RequestInit & { json?: unknown }
  ): Promise<AdminJsonResult<T> | null> {
    const { json, ...rest } = init ?? {}
    const res = await adminFetch(
      path,
      json === undefined
        ? rest
        : {
            ...rest,
            headers: { 'Content-Type': 'application/json', ...rest.headers },
            body: JSON.stringify(json),
          }
    )
    if (!res) return null
    const data = (await res.json().catch(() => null)) as T | null
    return { ok: res.ok, status: res.status, data }
  }

  /** Message d'erreur lisible depuis une réponse JSON `{ error }`. */
  function errorOf(r: AdminJsonResult<any> | null, fallback: string): string {
    const e = (r?.data as { error?: unknown } | null)?.error
    return typeof e === 'string' && e ? e : fallback
  }

  return { adminFetch, adminJson, errorOf }
}
