import { Router, type NextFunction, type Request, type Response } from 'express'
import {
  createUserTextTranslator,
  parseTranslationRequest,
  TranslationUnavailableError,
  type UserTextTranslator,
} from '../services/userTextTranslator.js'
import { createRateLimit } from '../utils/httpRateLimit.js'

const DEFAULT_ENGINE_URL = 'http://127.0.0.1:5055'

export function createTranslateRouter(translator: UserTextTranslator): Router {
  const router = Router()
  const rateLimit = createRateLimit({ windowMs: 60_000, max: 20, keyPrefix: 'translate' })

  router.post('/', rateLimit, async (req: Request, res: Response, next: NextFunction) => {
    const request = parseTranslationRequest(req.body)
    if (!request) {
      res.status(400).json({ error: 'Invalid translation request' })
      return
    }
    try {
      res.json({ texts: await translator.translate(request) })
    } catch (error) {
      if (!(error instanceof TranslationUnavailableError)) {
        next(error)
        return
      }
      console.error('[translate] engine unavailable:', error.cause)
      res.status(503).json({ error: 'Translation unavailable' })
    }
  })

  return router
}

export default createTranslateRouter(
  createUserTextTranslator({ baseUrl: process.env.LIBRETRANSLATE_URL || DEFAULT_ENGINE_URL })
)
