import { describe, expect, it } from 'vitest'
import { extractVideoUrls } from './videoLinkPreview'

describe('extractVideoUrls', () => {
  it('unit_keeps_only_known_platforms_when_text_mixes_links', () => {
    const text =
      'https://youtu.be/a, https://vimeo.com/1 https://evil.io/v.mp4 https://youtube.com.evil.io/x https://www.tiktok.com/@a/video/1'
    expect(extractVideoUrls(text)).toEqual([
      'https://youtu.be/a',
      'https://www.tiktok.com/@a/video/1',
    ])
  })
})
