import { createHash, randomInt, timingSafeEqual } from 'crypto'

/** No 0/O/1/I to avoid typos when a code is read aloud. */
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

const sha256 = (value: string): Buffer => createHash('sha256').update(value).digest()

/** Constant-time compare (hashed first so lengths never leak). */
export function safeEqual(a: string, b: string): boolean {
  return timingSafeEqual(sha256(a), sha256(b))
}

export function randomCode(length: number): string {
  return Array.from({ length }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('')
}
