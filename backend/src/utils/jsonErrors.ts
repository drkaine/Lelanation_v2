import type { Request, RequestHandler, Response } from 'express'

export const errorMessage = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** Runs a route handler; anything it throws becomes a 500 `{ error, ...extra }`. */
export function jsonErrors(
  handler: (req: Request, res: Response) => unknown,
  extra: Record<string, unknown> = {},
): RequestHandler {
  return async (req, res) => {
    try {
      await handler(req, res)
    } catch (err) {
      res.status(500).json({ error: errorMessage(err), ...extra })
    }
  }
}
