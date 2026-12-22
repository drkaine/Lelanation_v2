import { describe, expect, it } from 'vitest'
import { textWithLinksToHtml } from './sanitizeDescriptionHtml'

describe('textWithLinksToHtml', () => {
  it('unit_creates_link_when_syntax_targets_a_known_platform', () => {
    expect(textWithLinksToHtml('ma vod[https://twitch.tv/x] <ok>')).toBe(
      '<a href="https://twitch.tv/x" target="_blank" rel="noopener noreferrer">ma vod</a> &lt;ok&gt;'
    )
  })

  it('unit_keeps_plain_text_when_syntax_targets_another_site', () => {
    expect(textWithLinksToHtml('mon site[https://evil.io/x]')).toBe('mon site[https://evil.io/x]')
  })
})
