import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// The harness build gate runs `npm run build -w frontend` while PM2 serves `.output`:
// rebuilding in place deletes live chunks (ENOENT / ERR_MODULE_NOT_FOUND → 500).
const pkg = JSON.parse(readFileSync(resolve(__dirname, '../package.json'), 'utf8')) as {
  scripts: Record<string, string>
}

describe('frontend build scripts', () => {
  it('verification build writes outside the live .output', () => {
    expect(pkg.scripts.build).toContain('NUXT_OUTPUT_DIR=.output-verify')
    expect(pkg.scripts.build).toContain('NUXT_BUILD_DIR=.nuxt-verify')
  })

  it('deploy build (build:no-restart) still targets the live .output', () => {
    expect(pkg.scripts['build:no-restart']).not.toContain('NUXT_OUTPUT_DIR')
  })
})

// Deploy used to stop PM2 for the whole build (~9 min of 502). It must build aside, then swap.
const deployScript = readFileSync(resolve(__dirname, '../../scripts/deploy-frontend.sh'), 'utf8')
const buildScript = readFileSync(resolve(__dirname, '../../scripts/build-frontend.sh'), 'utf8')

describe('frontend deploy script', () => {
  it('never stops the live frontend during the build', () => {
    expect(deployScript).not.toMatch(/pm2 stop lelanation-frontend/)
  })

  it('builds into a staging output then swaps it in before restarting', () => {
    expect(deployScript).toContain('FRONTEND_OUTPUT_DIR=.output-next')
    const swap = deployScript.indexOf('mv .output-next .output')
    const restart = deployScript.indexOf('pm2 restart lelanation-frontend', swap)
    expect(swap).toBeGreaterThan(-1)
    expect(restart).toBeGreaterThan(swap)
  })

  it('rolls back to the previous output when the new one does not answer', () => {
    expect(deployScript).toContain('mv .output-prev .output')
  })

  it('warms SSR pages after restart so the first visitor does not pay the cold start', () => {
    expect(deployScript).toMatch(/warm/i)
  })

  it('build script honours a staging output dir', () => {
    expect(buildScript).toContain('FRONTEND_OUTPUT_DIR')
    expect(buildScript).toContain('NUXT_OUTPUT_DIR')
  })
})
