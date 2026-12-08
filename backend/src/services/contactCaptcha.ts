import { randomBytes } from 'crypto'
import { CappedMap, createChallenge, randomInt, verifySolution, type Challenge, type Solution } from 'altcha-lib'
import { deriveKey } from 'altcha-lib/algorithms/pbkdf2'

/**
 * Anti-bot captcha for the contact form: ALTCHA proof-of-work (MIT, self-hosted).
 * No cookie, no third-party call, no visitor data stored: the browser solves a
 * signed challenge, the server checks the signature, expiry and solution, and
 * remembers used signatures until expiry to block replays.
 */
export interface ContactCaptchaOptions {
  secret: string
  cost?: number
  minCounter?: number
  maxCounter?: number
  ttlSeconds?: number
}

export interface ContactCaptcha {
  createChallenge(): Promise<Challenge>
  verify(payload: unknown): Promise<boolean>
}

function decodePayload(payload: unknown): { challenge: Challenge; solution: Solution } | null {
  if (typeof payload !== 'string' || !payload) return null
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64').toString('utf8'))
    if (!parsed || typeof parsed !== 'object' || !parsed.challenge || !parsed.solution) return null
    return parsed
  } catch {
    return null
  }
}

export function createContactCaptcha(options: ContactCaptchaOptions): ContactCaptcha {
  const { secret, cost = 1_000, minCounter = 1_000, maxCounter = 5_000, ttlSeconds = 600 } = options
  const used = new CappedMap<string, number>({ maxSize: 10_000 })

  return {
    createChallenge() {
      return createChallenge({
        algorithm: 'PBKDF2/SHA-256',
        cost,
        counter: randomInt(maxCounter, minCounter),
        deriveKey,
        expiresAt: Math.floor(Date.now() / 1000) + ttlSeconds,
        hmacSignatureSecret: secret,
        hmacKeySignatureSecret: secret
      })
    },
    async verify(payload) {
      const decoded = decodePayload(payload)
      const signature = decoded?.challenge?.signature
      if (!decoded || typeof signature !== 'string') return false
      try {
        const result = await verifySolution({
          challenge: decoded.challenge,
          solution: decoded.solution,
          deriveKey,
          hmacSignatureSecret: secret,
          hmacKeySignatureSecret: secret
        })
        if (!result.verified) return false
      } catch {
        return false
      }
      return used.setIfAbsent(signature, Date.now())
    }
  }
}

export const contactCaptcha = createContactCaptcha({
  secret: process.env.ALTCHA_HMAC_SECRET || randomBytes(32).toString('hex')
})
