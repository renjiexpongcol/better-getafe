export function httpsRejection(req, environment = process.env.NODE_ENV) {
  if (environment !== 'production' || req.secure === true) return null
  return { status: 426, body: { error: 'Secure HTTPS is required to use this application.' } }
}
