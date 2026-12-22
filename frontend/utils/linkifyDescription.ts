import { escapeHtml, userLinkOpenTag } from './allowedUserLinks'

const URL_REGEX = /https?:\/\/[^\s<>"']+/g
const LINK_CLASS = 'text-accent hover:underline break-all'

function escapeText(text: string): string {
  return escapeHtml(text).replace(/\n/g, '<br>')
}

/**
 * Converts plain text description to HTML with clickable links.
 * Escapes HTML to prevent XSS; only URLs of the allowed platforms become links.
 */
export function linkifyDescription(text: string): string {
  if (!text || typeof text !== 'string') return ''

  let result = ''
  let lastIndex = 0
  for (const match of text.matchAll(URL_REGEX)) {
    const url = match[0].replace(/[.,;:!?)]+$/, '')
    const openTag = userLinkOpenTag(url, LINK_CLASS)
    if (!openTag) continue
    result += `${escapeText(text.slice(lastIndex, match.index))}${openTag}${escapeHtml(url)}</a>`
    lastIndex = match.index + url.length
  }
  return result + escapeText(text.slice(lastIndex))
}
