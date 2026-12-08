import { describe, expect, it } from 'vitest'
import { solveChallenge } from 'altcha-lib'
import { deriveKey } from 'altcha-lib/algorithms/pbkdf2'
import { createContactCaptcha } from '../../../../src/services/contactCaptcha.js'

const EASY = { cost: 1, minCounter: 1, maxCounter: 20 }

async function solvedPayload(captcha: ReturnType<typeof createContactCaptcha>) {
  const challenge = await captcha.createChallenge()
  const solution = await solveChallenge({ challenge, deriveKey })
  expect(solution).not.toBeNull()
  return Buffer.from(JSON.stringify({ challenge, solution })).toString('base64')
}

describe('contactCaptcha', () => {
  it('creates a signed proof-of-work challenge', async () => {
    const captcha = createContactCaptcha({ secret: 's3cret', ...EASY })
    const challenge = await captcha.createChallenge()
    expect(challenge.signature).toBeTruthy()
    expect(challenge.parameters.algorithm).toBe('PBKDF2/SHA-256')
    expect(challenge.parameters.expiresAt).toBeGreaterThan(Date.now() / 1000)
  })

  it('accepts a solved challenge once, then rejects the replay', async () => {
    const captcha = createContactCaptcha({ secret: 's3cret', ...EASY })
    const payload = await solvedPayload(captcha)
    expect(await captcha.verify(payload)).toBe(true)
    expect(await captcha.verify(payload)).toBe(false)
  })

  it('rejects missing, malformed or foreign payloads', async () => {
    const captcha = createContactCaptcha({ secret: 's3cret', ...EASY })
    const other = createContactCaptcha({ secret: 'other', ...EASY })
    expect(await captcha.verify(undefined)).toBe(false)
    expect(await captcha.verify('')).toBe(false)
    expect(await captcha.verify('not-base64-json')).toBe(false)
    expect(await captcha.verify(await solvedPayload(other))).toBe(false)
  })

  it('rejects an expired challenge', async () => {
    const captcha = createContactCaptcha({ secret: 's3cret', ...EASY, ttlSeconds: -10 })
    expect(await captcha.verify(await solvedPayload(captcha))).toBe(false)
  })
})
