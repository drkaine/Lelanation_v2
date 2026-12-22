import type { Server } from 'node:http'
import express from 'express'
import { afterEach, describe, expect, it } from 'vitest'
import { createTranslateRouter } from '../../../../src/routes/translate.js'
import {
  TranslationUnavailableError,
  type UserTextTranslator,
} from '../../../../src/services/userTextTranslator.js'

let server: Server | undefined

async function post(translator: UserTextTranslator, body: unknown): Promise<Response> {
  const app = express()
  app.use(express.json())
  app.use('/api/translate', createTranslateRouter(translator))
  const listening = app.listen(0, '127.0.0.1')
  server = listening
  await new Promise((resolve) => listening.once('listening', resolve))
  const address = listening.address()
  if (address === null || typeof address === 'string') throw new Error('no TCP port')
  return fetch(`http://127.0.0.1:${address.port}/api/translate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

const validBody = { target: 'fr', segments: [{ text: 'hello', format: 'text' }] }

describe('POST /api/translate', () => {
  afterEach(() => {
    server?.close()
  })

  it('unit_returns_texts_when_request_is_valid', async () => {
    const response = await post({ translate: async () => ['bonjour'] }, validBody)

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ texts: ['bonjour'] })
  })

  it('unit_returns_400_when_request_is_invalid', async () => {
    const response = await post({ translate: async () => [] }, { target: 'fr' })

    expect(response.status).toBe(400)
  })

  it('unit_returns_503_when_engine_is_down', async () => {
    const translate = () => Promise.reject(new TranslationUnavailableError(new Error('down')))

    const response = await post({ translate }, validBody)

    expect(response.status).toBe(503)
  })
})
