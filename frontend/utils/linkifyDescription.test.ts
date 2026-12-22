import { describe, expect, it } from 'vitest'
import { linkifyDescription } from './linkifyDescription'

describe('linkifyDescription', () => {
  it('unit_creates_link_when_url_is_a_known_platform', () => {
    const html = linkifyDescription('Voir https://youtu.be/abc?a=1&b=2.')
    expect(html).toContain('<a href="https://youtu.be/abc?a=1&amp;b=2" target="_blank"')
    expect(html.endsWith('</a>.')).toBe(true)
  })

  it('unit_keeps_plain_text_when_url_is_another_site', () => {
    expect(linkifyDescription('Voir https://www.op.gg/x')).toBe('Voir https://www.op.gg/x')
  })

  it('unit_escapes_html_when_text_has_tags_and_newlines', () => {
    expect(linkifyDescription('<b>"a"</b>\n& b')).toBe(
      '&lt;b&gt;&quot;a&quot;&lt;/b&gt;<br>&amp; b'
    )
  })
})
