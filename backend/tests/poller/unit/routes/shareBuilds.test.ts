import type { Server } from 'node:http'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import express from 'express'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const BUILD_ID = '3f2b8c1e-5a4d-4b6f-9c7e-1d2e3f4a5b6c'

let root: string
let server: Server
let base: string

function share(body: unknown): Promise<Response> {
  return fetch(base, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

describe('/api/share-builds', () => {
  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'share-builds-'))
    vi.spyOn(process, 'cwd').mockReturnValue(root)
    const { default: router } = await import('../../../../src/routes/shareBuilds.js')
    const app = express()
    app.use(express.json())
    app.use('/share', router)
    server = app.listen(0, '127.0.0.1')
    await new Promise((resolve) => server.once('listening', resolve))
    const address = server.address()
    if (address === null || typeof address === 'string') throw new Error('no TCP port')
    base = `http://127.0.0.1:${address.port}/share`
  })

  afterAll(async () => {
    server.close()
    vi.restoreAllMocks()
    await rm(root, { recursive: true, force: true })
  })

  it('unit_keeps_the_owner_private_file_when_a_private_build_is_shared_and_read', async () => {
    const buildsDir = join(root, 'data', 'builds')
    const privateFile = join(buildsDir, `${BUILD_ID}_priv.json`)
    await mkdir(buildsDir, { recursive: true })
    await writeFile(privateFile, '{}')

    const build = { id: BUILD_ID, visibility: 'private' }
    const { code } = (await (await share({ builds: [build] })).json()) as { code: string }
    const read = await fetch(`${base}/${code}`)

    expect(await read.json()).toMatchObject({ builds: [build], favoriteIds: [] })
    expect(existsSync(privateFile)).toBe(true)
  })

  it('unit_writes_only_the_shared_file_when_a_private_build_is_shared', async () => {
    await share({ builds: [{ id: BUILD_ID, visibility: 'private' }] })

    expect(await readdir(join(root, 'data'))).not.toContain('private-temp')
  })

  it('unit_returns_404_when_a_code_is_read_twice', async () => {
    const { code } = (await (await share({ builds: [{ id: BUILD_ID }] })).json()) as { code: string }

    expect((await fetch(`${base}/${code}`)).status).toBe(200)
    expect((await fetch(`${base}/${code}`)).status).toBe(404)
  })

  it('unit_keeps_only_favorites_that_are_in_the_shared_builds', async () => {
    const created = await share({ builds: [{ id: BUILD_ID }], favoriteIds: [BUILD_ID, 'other', 3] })
    const { code } = (await created.json()) as { code: string }

    expect(await (await fetch(`${base}/${code}`)).json()).toMatchObject({ favoriteIds: [BUILD_ID] })
  })

  it.each([
    ['no builds', {}],
    ['an empty list', { builds: [] }],
    ['a path as id', { builds: [{ id: '../../etc/passwd' }] }],
    ['too many builds', { builds: Array.from({ length: 51 }, () => ({ id: BUILD_ID })) }],
  ])('unit_returns_400_when_body_has_%s', async (_label, body) => {
    expect((await share(body)).status).toBe(400)
  })
})
