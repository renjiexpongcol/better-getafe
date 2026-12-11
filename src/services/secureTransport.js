const localHosts = new Set(['localhost', '127.0.0.1', '[::1]'])

export function isSecureApplicationTransport({ protocol, hostname, production = import.meta.env?.PROD === true } = {}) {
  return !production || protocol === 'https:' || localHosts.has(String(hostname || '').toLowerCase())
}

export function assertSecureApplicationTransport(location = globalThis.location, production = import.meta.env?.PROD === true) {
  if (!location || isSecureApplicationTransport({ protocol: location.protocol, hostname: location.hostname, production })) return
  throw new TypeError('Secure HTTPS is required for application API requests.')
}
