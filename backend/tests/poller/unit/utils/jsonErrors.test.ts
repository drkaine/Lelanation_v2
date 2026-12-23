import type { Request, Response } from 'express'
import { describe, expect, it, vi } from 'vitest'
import { errorMessage, jsonErrors } from '../../../../src/utils/jsonErrors.js'

function fakeResponse() {
  const res = { status: vi.fn(), json: vi.fn() }
  res.status.mockReturnValue(res)
  return res
}

async function run(handler: Parameters<typeof jsonErrors>[0], extra?: Record<string, unknown>) {
  const res = fakeResponse()
  await jsonErrors(handler, extra)({} as Request, res as unknown as Response, vi.fn())
  return res
}

describe('jsonErrors', () => {
  it('leaves a successful handler alone', async () => {
    const res = await run((_req, r) => r.json({ ok: true }))
    expect(res.status).not.toHaveBeenCalled()
    expect(res.json).toHaveBeenCalledWith({ ok: true })
  })

  it('answers 500 with the message on a sync throw and on a rejection', async () => {
    for (const handler of [() => { throw new Error('boom') }, async () => { throw new Error('boom') }]) {
      const res = await run(handler)
      expect(res.status).toHaveBeenCalledWith(500)
      expect(res.json).toHaveBeenCalledWith({ error: 'boom' })
    }
  })

  it('adds the extra fields to the error body', async () => {
    const res = await run(() => { throw 'plain' }, { ok: false })
    expect(res.json).toHaveBeenCalledWith({ error: 'plain', ok: false })
  })

  it('errorMessage reads an Error or stringifies the rest', () => {
    expect(errorMessage(new Error('x'))).toBe('x')
    expect(errorMessage(42)).toBe('42')
  })
})
