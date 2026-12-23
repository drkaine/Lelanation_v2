import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = join(__dirname, '..')
const SOURCE_DIRS = [
  'app.vue',
  'components',
  'composables',
  'constants',
  'layouts',
  'pages',
  'plugins',
  'stores',
  'utils',
]

/** `.vue`/`.ts` source files (tests excluded) under `path`, recursively. */
function sourceFiles(path: string): string[] {
  let stat
  try {
    stat = statSync(path)
  } catch {
    return []
  }
  if (!stat.isDirectory())
    return /\.(vue|ts)$/.test(path) && !path.endsWith('.test.ts') ? [path] : []
  return readdirSync(path).flatMap(name => sourceFiles(join(path, name)))
}

/** Leaf keys of a nested messages object, dot-joined. */
function leafKeys(messages: Record<string, unknown>, prefix = ''): string[] {
  return Object.entries(messages).flatMap(([key, value]) => {
    const full = prefix ? `${prefix}.${key}` : key
    return value && typeof value === 'object'
      ? leafKeys(value as Record<string, unknown>, full)
      : [full]
  })
}

const locale = (lang: string) =>
  leafKeys(JSON.parse(readFileSync(join(root, 'i18n/locales', `${lang}.json`), 'utf8')))

/** A `t()` call: the capture is the whole key, or the static prefix of a templated one. */
const LITERAL_KEY = /\$?\bt\(\s*['"]([\w.-]+)['"]\s*[,)]/g
const TEMPLATED_KEY_PREFIX = /\$?\bt\(\s*`([\w.-]+)\$\{/g

/** Keys captured by `pattern` in the sources, with the first file calling each. */
function calledKeys(pattern: RegExp): Map<string, string> {
  const calls = new Map<string, string>()
  for (const file of SOURCE_DIRS.flatMap(dir => sourceFiles(join(root, dir)))) {
    const src = readFileSync(file, 'utf8')
    for (const [, key] of src.matchAll(pattern)) {
      if (key && !calls.has(key)) calls.set(key, file.slice(root.length + 1))
    }
  }
  return calls
}

describe('i18n keys', () => {
  const fr = locale('fr')
  const en = locale('en')

  it('fr and en define the same keys', () => {
    expect(fr.filter(key => !en.includes(key))).toEqual([])
    expect(en.filter(key => !fr.includes(key))).toEqual([])
  })

  it('every literal t() key exists in fr and en', () => {
    const defined = new Set(fr.filter(key => en.includes(key)))
    const missing = [...calledKeys(LITERAL_KEY)]
      .filter(([key]) => !defined.has(key))
      .map(([key, file]) => `${key} (${file})`)
    expect(missing).toEqual([])
  })

  it('every templated t() key has a prefix defined in fr and en', () => {
    const called = [...calledKeys(TEMPLATED_KEY_PREFIX)]
    const missing = called
      .filter(([prefix]) => ![fr, en].every(keys => keys.some(key => key.startsWith(prefix))))
      .map(([prefix, file]) => `${prefix}* (${file})`)
    expect(called.length).toBeGreaterThan(0)
    expect(missing).toEqual([])
  })
})
