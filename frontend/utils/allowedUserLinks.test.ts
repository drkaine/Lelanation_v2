import { describe, expect, it } from 'vitest'
import { isAllowedUserLink, userLinkOpenTag } from './allowedUserLinks'

describe('isAllowedUserLink', () => {
  it.each([
    'https://www.youtube.com/watch?v=abc',
    'https://youtu.be/abc',
    'https://m.twitch.tv/someone',
    'http://instagram.com/someone',
    'https://vm.tiktok.com/xyz',
    'HTTPS://YouTube.com/@someone',
  ])('unit_allows_link_when_host_is_a_known_platform (%s)', url => {
    expect(isAllowedUserLink(url)).toBe(true)
  })

  it.each([
    'https://www.op.gg/summoners/euw/x',
    'https://notyoutube.com/watch',
    'https://youtube.com.evil.io/watch',
    'https://youtube.com@evil.io/',
    'https://evil.io/?u=youtube.com',
    'https://evil.io\\@youtube.com/',
    'https://user:pw@youtube.com/',
    'javascript:alert(1)//youtube.com',
    '//youtube.com/watch',
    'youtube.com/watch',
    '',
  ])('unit_refuses_link_when_url_is_not_a_known_platform (%s)', url => {
    expect(isAllowedUserLink(url)).toBe(false)
  })
})

describe('userLinkOpenTag', () => {
  it('unit_returns_escaped_tag_when_link_is_allowed', () => {
    expect(userLinkOpenTag('https://youtube.com/watch?a=1&b="2')).toBe(
      '<a href="https://youtube.com/watch?a=1&amp;b=&quot;2" target="_blank" rel="noopener noreferrer">'
    )
  })

  it('unit_returns_null_when_link_is_refused', () => {
    expect(userLinkOpenTag('https://evil.io')).toBeNull()
  })
})
