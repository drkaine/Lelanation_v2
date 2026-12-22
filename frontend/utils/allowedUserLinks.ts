/**
 * Seules plateformes vers lesquelles un texte saisi par un utilisateur peut
 * contenir un lien cliquable. Toute autre URL reste du texte.
 */
const ALLOWED_LINK_HOSTS = [
  'twitch.tv',
  'youtube.com',
  'youtu.be',
  'instagram.com',
  'tiktok.com',
] as const

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function isAllowedUserLink(rawUrl: string): boolean {
  const trimmed = rawUrl.trim()
  if (!/^https?:\/\//i.test(trimmed)) return false
  try {
    const url = new URL(trimmed)
    if (url.username || url.password) return false
    const host = url.hostname.toLowerCase()
    return ALLOWED_LINK_HOSTS.some(allowed => host === allowed || host.endsWith(`.${allowed}`))
  } catch {
    return false
  }
}

/** Balise `<a>` ouvrante sûre, ou `null` si le lien doit rester du texte. */
export function userLinkOpenTag(rawUrl: string, className = ''): string | null {
  const href = rawUrl.trim()
  if (!isAllowedUserLink(href)) return null
  const classAttr = className ? ` class="${escapeHtml(className)}"` : ''
  return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer"${classAttr}>`
}
