// Builds docs/openapi.json from the audited endpoint policies, so the API
// reference cannot drift from the access rules the server enforces.
//   npm run api:openapi            write the file
//   npm run api:openapi -- --check fail when the file is out of date
import fs from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { endpointPolicies } from '../server/src/services/apiEndpointPolicies.js'

const output = new URL('../docs/openapi.json', import.meta.url)
const accessLabels = {
  PUBLIC: 'Public. No account is needed.',
  AUTH_FLOW: 'Part of the sign-in process.',
  SESSION: 'Any signed-in account.',
  RESIDENT: 'Signed-in resident.',
  STAFF: 'Signed-in municipal employee.',
  CMS: 'Signed-in administrator or content manager.',
}
const signedIn = new Set(['SESSION', 'RESIDENT', 'STAFF', 'CMS'])

const tagFor = path => {
  const [first = 'general', second] = path.replace(/^\/api\/?/, '').split('/')
  return ['admin', 'public', 'staff', 'citizen'].includes(first) && second && !second.startsWith(':') ? `${first}: ${second}` : first
}
const operationId = (method, path) => `${method.toLowerCase()}_${path.replace(/^\/api\/?/, '').replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '')}`

function security(policy) {
  if (policy.authorization === 'api-key') return [{ apiKey: [] }]
  if (!signedIn.has(policy.access)) return []
  return [policy.csrf.startsWith('cookie token') ? { session: [], csrf: [] } : { session: [] }]
}

function operation(policy) {
  const error = description => ({ description, content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } })
  const parameters = [...policy.path.matchAll(/:(\w+)/g)].map(([, name]) => ({ name, in: 'path', required: true, schema: { type: 'string' } }))
  const restricted = signedIn.has(policy.access) || policy.authorization === 'api-key'
  return {
    operationId: operationId(policy.method, policy.path),
    tags: [tagFor(policy.path)],
    description: [accessLabels[policy.access], `Returns or changes: ${policy.ownership}.`, `Checks: ${policy.validation}.`].join(' '),
    security: security(policy),
    ...(policy.permissions.length ? { 'x-required-permissions': policy.permissions } : {}),
    ...(parameters.length ? { parameters } : {}),
    ...(policy.body === 'json' ? { requestBody: { content: { 'application/json': { schema: { type: 'object' } } } } } : {}),
    responses: {
      200: { description: 'Success.' },
      ...(policy.body === 'none' ? {} : { 422: error('The submitted values are not valid.') }),
      ...(restricted ? { 401: error('Sign-in or an API key is required.'), 403: error('The account is not allowed to do this.') } : {}),
      ...(parameters.length ? { 404: error('Not found.') } : {}),
      429: error('Too many requests. Wait for the time in Retry-After.'),
      503: error('Temporarily unavailable. Try again shortly.'),
    },
  }
}

export function buildOpenApi(policies = endpointPolicies) {
  const paths = {}
  const documented = policies.filter(policy => policy.access in accessLabels && policy.path.startsWith('/api/'))
  for (const policy of [...documented].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0)) {
    // Clients use the versioned address. The unversioned one stays as an alias.
    const path = policy.path.replace(/^\/api\//, '/').replace(/:(\w+)/g, '{$1}')
    paths[path] ||= {}
    paths[path][policy.method.toLowerCase()] = operation(policy)
  }
  return {
    openapi: '3.1.0',
    info: {
      title: 'Better Getafe API',
      version: '1',
      description: 'Generated from the server access policies by "npm run api:openapi". Do not edit by hand. Response bodies are not described yet.',
    },
    servers: [{ url: '/api/v1' }],
    paths,
    components: {
      securitySchemes: {
        session: { type: 'apiKey', in: 'cookie', name: 'getafe_session', description: 'Set by the sign-in endpoints.' },
        csrf: { type: 'apiKey', in: 'header', name: 'X-CSRF-Token', description: 'From GET /auth/csrf. Needed for changes made with a session cookie.' },
        apiKey: { type: 'apiKey', in: 'header', name: 'X-API-Key', description: 'Integration key created in Admin. "Authorization: Bearer <key>" also works.' },
      },
      schemas: { Error: { type: 'object', required: ['error'], properties: { error: { type: 'string' }, code: { type: 'string' }, request_id: { type: 'string' } } } },
    },
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const next = `${JSON.stringify(buildOpenApi(), null, 2)}\n`
  if (process.argv.includes('--check')) {
    const current = (await fs.readFile(output, 'utf8').catch(() => '')).replaceAll('\r\n', '\n')
    if (current !== next) { console.error('docs/openapi.json is out of date. Run: npm run api:openapi'); process.exitCode = 1 }
    else console.info('docs/openapi.json matches the endpoint policies.')
  } else {
    await fs.writeFile(output, next)
    console.info(`Wrote ${Object.keys(JSON.parse(next).paths).length} paths to docs/openapi.json`)
  }
}
