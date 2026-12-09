export function createAuthenticateRequest({ verifyAccessToken }) {
  return async function authenticateRequest(req, res, next) {
    const header = req.get('authorization') || ''
    const match = /^Bearer ([A-Za-z0-9._~-]{20,8192})$/.exec(header)
    if (!match) return res.status(401).json({ code: 'AUTHENTICATION_REQUIRED', error: 'Sign in with Getafe Pass to continue.' })
    try {
      req.identity = await verifyAccessToken(match[1])
      return next()
    } catch {
      return res.status(401).json({ code: 'INVALID_ACCESS_TOKEN', error: 'Sign in with Getafe Pass to continue.' })
    }
  }
}
