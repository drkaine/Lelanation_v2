import type { BuildNotesEntityType } from '@lelanation/shared-types'
import { escapeHtml } from './allowedUserLinks'

export function buildNotesEntityHtml(options: {
  type: BuildNotesEntityType
  id: string
  label: string
  imageUrl?: string
}): string {
  const { type, id, label, imageUrl } = options
  const safeLabel = escapeHtml(label)
  const safeId = escapeHtml(id)
  const safeType = escapeHtml(type)
  let html = `<span class="notes-entity" contenteditable="false" data-entity-type="${safeType}" data-entity-id="${safeId}" data-entity-label="${safeLabel}">`
  if (imageUrl) {
    html += `<img class="notes-entity-icon" src="${escapeHtml(imageUrl)}" alt="${safeLabel}" />`
  } else {
    html += safeLabel
  }
  html += '</span>'
  return html
}
