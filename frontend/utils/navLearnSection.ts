/** Groupe « Apprendre » de la nav : boutique d'items, vidéos, guides champions, theorycraft libre, outil de draft. */
export type LearnSectionId = 'items' | 'videos' | 'guides' | 'theorycraft' | 'draft'

const LEARN_SECTION_RE = /^(?:\/en)?\/(items|videos|guides|theorycraft)(?:\/|$)/

const DRAFT_RE = /^(?:\/en)?\/draft(?:\/|$)/

/** Entrée du groupe Apprendre active pour ce chemin, ou null hors du groupe. */
export function learnSectionActiveId(path: string): LearnSectionId | null {
  if (DRAFT_RE.test(path)) return 'draft'
  const m = LEARN_SECTION_RE.exec(path)
  return m ? (m[1] as LearnSectionId) : null
}
