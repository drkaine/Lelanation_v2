/**
 * Génère l'infographie de fin de patch à la main (l'API backend doit tourner).
 *   npm run infographic:patch -w backend               → patch clos détecté (rien si déjà fait)
 *   npm run infographic:patch -w backend -- --patch 16.23 → ce patch, régénéré
 */
import { runPatchInfographicOnce } from '../cron/patchInfographic.js'

const i = process.argv.indexOf('--patch')
const patch = i > 0 ? process.argv[i + 1] : undefined

const result = await runPatchInfographicOnce({ patch })
console.log(JSON.stringify(result, null, 2))
process.exit(result && result.status !== 'failed' ? 0 : 1)
