import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** `backend/`: two levels above both `src/utils/` and the bundle in `dist/app/`. */
export const BACKEND_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
export const ROOT_LOGS_DIR = join(BACKEND_ROOT, '..', 'logs')

export const youtubeConfigFile = (): string => join(process.cwd(), 'data', 'youtube', 'channels.json')
