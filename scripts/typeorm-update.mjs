// Moves simple SQL statements to TypeORM and refreshes the table definitions.
//
//   npm run typeorm:check    show what would change
//   npm run typeorm:update   make the changes
//
// Every Vercel build also runs it (see scripts/verify-deployment.mjs).
//
// A statement is changed only when PostgreSQL plans the old and new versions
// identically in an in-memory database built from the SQL migrations. Joins,
// queues, upserts and other special SQL are left alone and counted.
import { readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parse } from 'espree'
import { PGlite } from '@electric-sql/pglite'
import { expectedSchema, migrationFiles } from '../server/src/database/maintenance.js'

const root = fileURLToPath(new URL('..', import.meta.url))
const checkOnly = process.argv.includes('--check')
const tablesFile = path.join(root, 'server/src/entities/tables.js')
const helperFile = path.join(root, 'server/src/database/tableRepository.js')
// These manage the schema or the connection itself, so they stay on direct SQL.
const excluded = /^server\/src\/(database\/|config\/|services\/(database|databaseConnectionTest|postgres|postgresPool|databaseReadiness)\.js$|repositories\/postgres)/

// Tests of these files compare the exact SQL text. Update those tests first, then
// remove the file here and run the command again.
const waitingForTests = new Set([
  'server/src/repositories/barangaysRepository.js',
  'server/src/repositories/portalUserRepository.js',
  'server/src/services/aiExecution.js',
  'server/src/services/authorizationService.js',
  'server/src/services/newsletterDelivery.js',
  'server/src/services/newsletterRoutes.js',
  'server/src/services/psgcSyncService.js',
])

async function tableDefinitions() {
  const { catalog } = await expectedSchema()
  const keys = new Map(catalog.constraints.filter(item => item.schema === 'public' && item.type === 'p')
    .map(item => [item.table, item.definition.match(/\(([^)]*)\)/)[1].split(',').map(name => name.trim().replaceAll('"', ''))]))
  const tables = {}
  for (const { schema, name } of catalog.tables) {
    if (schema !== 'public' || !keys.has(name)) continue
    tables[name] = Object.fromEntries(catalog.columns.filter(column => column.schema === 'public' && column.table === name)
      .sort((a, b) => a.ordinal - b.ordinal).map(column => [column.name, keys.get(name).includes(column.name) ? 'key' : column.type]))
  }
  return tables
}

const tablesSource = tables => `// Written by npm run typeorm:update from database/schema-manifest.json. Do not edit.\nexport const tables = {\n${Object.entries(tables)
  .map(([name, columns]) => `  ${name}: ${JSON.stringify(columns).replaceAll('"', "'").replace(/'(\w+)':/g, ' $1: ').replace(/^\{/, '{').replace(/\}$/, ' }')},`).join('\n')}\n}\n`

// --- SQL -------------------------------------------------------------------

class Unsupported extends Error {}
const words = /\s*('(?:[^']|'')*'|[A-Za-z_]\w*|\d+|::|[?(),=*+;.<>]|\S)/gy

// Reads one plain SELECT, INSERT, UPDATE or DELETE. Anything else is refused.
function readSql(sql, tables) {
  const tokens = [...sql.trim().matchAll(words)].map(match => match[1])
  let position = 0, parameter = 0
  const upper = () => tokens[position]?.toUpperCase()
  const accept = word => upper() === word ? Boolean(++position) : false
  const expect = word => { if (!accept(word)) throw new Unsupported('SQL form') }
  let table
  const column = () => {
    const name = tokens[position++]?.toLowerCase()
    if (!name || !Object.hasOwn(tables[table], name)) throw new Unsupported('column expression')
    return name
  }
  const readTable = () => {
    table = tokens[position++]?.toLowerCase()
    if (!Object.hasOwn(tables, table)) throw new Unsupported('table')
  }
  const value = () => {
    const token = tokens[position++]
    if (token === '?') {
      if (accept('::') && !['JSONB', 'UUID', 'TEXT', 'TIMESTAMPTZ', 'DATE'].includes(tokens[position++]?.toUpperCase())) throw new Unsupported('cast')
      return { parameter: parameter++ }
    }
    if (/^'/.test(token || '')) return { literal: token.slice(1, -1).replaceAll("''", "'") }
    if (/^\d+$/.test(token || '')) return { literal: Number(token) }
    const word = token?.toUpperCase()
    if (word === 'TRUE' || word === 'FALSE') return { literal: word === 'TRUE' }
    if (word === 'NULL') return { literal: null }
    if (word === 'CURRENT_TIMESTAMP') return { helper: 'sqlNow' }
    if (word === 'NOW' && accept('(')) { expect(')'); return { helper: 'sqlNow' } }
    throw new Unsupported('value expression')
  }
  const list = read => { const items = [read()]; while (accept(',')) items.push(read()); return items }
  const unique = entries => { if (new Set(entries.map(entry => entry[0])).size !== entries.length) throw new Unsupported('repeated column'); return entries }
  const where = () => {
    const entries = []
    do {
      const name = column()
      if (accept('IS')) { const not = accept('NOT'); expect('NULL'); entries.push([name, { helper: not ? 'sqlNotNull' : 'sqlNull' }]) }
      else {
        expect('=')
        const test = value()
        if (test.literal === null) throw new Unsupported('comparison with NULL')
        entries.push([name, test])
      }
    } while (accept('AND'))
    return unique(entries)
  }
  let result
  if (accept('SELECT')) {
    // SELECT * stays: it keeps working while a migration that adds a column is pending.
    const from = tokens.findIndex(token => token.toUpperCase() === 'FROM')
    if (from < 0) throw new Unsupported('SQL form')
    table = tokens[from + 1]?.toLowerCase()
    if (!Object.hasOwn(tables, table)) throw new Unsupported('table')
    if (upper() === '*') throw new Unsupported('SELECT *')
    const select = list(column)
    expect('FROM'); readTable()
    result = { kind: 'select', table, select, where: [], order: [] }
    if (new Set(select).size !== select.length) throw new Unsupported('repeated column')
    if (accept('WHERE')) result.where = where()
    if (accept('ORDER')) { expect('BY'); result.order = unique(list(() => { const name = column(); return [name, accept('DESC') ? 'DESC' : (accept('ASC'), 'ASC')] })) }
    if (accept('LIMIT')) result.take = value()
    if (accept('FOR')) { expect('UPDATE'); result.lock = true }
  } else if (accept('INSERT')) {
    expect('INTO'); readTable(); expect('(')
    const names = list(column)
    expect(')'); expect('VALUES'); expect('(')
    const values = list(value)
    expect(')')
    if (names.length !== values.length) throw new Unsupported('column count')
    result = { kind: 'insert', table, values: unique(names.map((name, index) => [name, values[index]])) }
  } else if (accept('UPDATE')) {
    readTable(); expect('SET')
    const values = unique(list(() => {
      const name = column()
      expect('=')
      if (tokens[position]?.toLowerCase() === name && tokens[position + 1] === '+' && /^\d+$/.test(tokens[position + 2] || '')) {
        position += 3
        return [name, { helper: 'sqlIncrement', by: tokens[position - 1] }]
      }
      return [name, value()]
    }))
    expect('WHERE')
    result = { kind: 'update', table, values, where: where() }
  } else if (accept('DELETE')) {
    expect('FROM'); readTable(); expect('WHERE')
    result = { kind: 'delete', table, where: where() }
  } else throw new Unsupported('SQL form')
  accept(';')
  if (position !== tokens.length) throw new Unsupported('SQL form')
  return { ...result, parameters: parameter, helpers: new Set([...(result.values || []), ...(result.where || [])].map(entry => entry[1].helper).filter(Boolean)) }
}

function callSource(query, receiver, argument, method) {
  const value = item => item.helper === 'sqlIncrement' ? `sqlIncrement(${item.by})` : item.helper
    || (item.parameter === undefined ? (typeof item.literal === 'string' ? `'${item.literal.replace(/[\\']/g, '\\$&').replaceAll('\n', '\\n')}'` : String(item.literal)) : argument(item.parameter))
  const object = entries => entries.length ? `{ ${entries.map(([name, item]) => { const text = value(item); return text === name ? name : `${name}: ${text}` }).join(', ')} }` : '{}'
  const repository = `tableRepository(${receiver}, '${query.table}')`
  if (query.kind === 'insert') return `${repository}.insert(${object(query.values)})`
  if (query.kind === 'update') return `${repository}.update(${object(query.where)}, ${object(query.values)})`
  if (query.kind === 'delete') return `${repository}.delete(${object(query.where)})`
  const options = [`select: [${query.select.map(name => `'${name}'`).join(', ')}]`]
  if (query.where.length) options.push(`where: ${object(query.where)}`)
  if (query.order.length) options.push(`order: { ${query.order.map(([name, direction]) => `${name}: '${direction}'`).join(', ')} }`)
  if (query.take) options.push(`take: ${value(query.take)}`)
  if (query.lock) options.push('lock: true')
  return `${repository}.${method}({ ${options.join(', ')} })`
}

// --- Proof -----------------------------------------------------------------

async function planner() {
  const db = new PGlite()
  await db.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth; CREATE SCHEMA storage; CREATE TABLE schema_migrations(version text primary key, applied_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP, checksum text)')
  for (const migration of await migrationFiles()) await db.exec(`BEGIN;${migration.sql};COMMIT;`)
  const plan = async sql => (await db.exec(`EXPLAIN (VERBOSE, COSTS OFF, GENERIC_PLAN) ${sql}`))[0].rows.map(row => row['QUERY PLAN']).join('\n')
  const helpers = await import(pathToFileURL(helperFile).href)
  return {
    async same(sql, query) {
      // Each argument becomes a numbered marker, so a swapped argument also shows.
      const limit = query.take?.parameter
      const markers = Array.from({ length: query.parameters }, (_, index) => index === limit ? 7 : { marker: index + 1 })
      const text = item => item?.marker ? `$${item.marker}` : typeof item === 'string' ? `'${item.replaceAll("'", "''")}'` : String(item)
      let rebuilt
      const recorder = { async execute(statement, values) { let index = 0; rebuilt = statement.replace(/\?/g, () => text(values[index++])); return [[], { rowCount: 0 }] } }
      const names = Object.keys(helpers)
      const source = callSource(query, 'recorder', index => `markers[${index}]`, 'find')
      await new Function('recorder', 'markers', ...names, `return ${source}`)(recorder, markers, ...names.map(name => helpers[name]))
      let index = 0
      const original = sql.replace(/'(?:[^']|'')*'|\?/g, token => token === '?' ? text(markers[index++]) : token)
      // now() and CURRENT_TIMESTAMP are the same value, but plans print them differently.
      const steps = async statement => (await plan(statement)).replaceAll('now()', 'CURRENT_TIMESTAMP')
      return await steps(original) === await steps(rebuilt)
    },
    close: () => db.close(),
  }
}

// --- Source files ----------------------------------------------------------

function walk(node, visit, parents = []) {
  if (Array.isArray(node)) { node.forEach(item => walk(item, visit, parents)); return }
  if (!node || typeof node.type !== 'string') return
  visit(node, parents)
  for (const key of Object.keys(node)) if (node[key] && typeof node[key] === 'object') walk(node[key], visit, [node, ...parents])
}
const staticText = node => node?.type === 'Literal' && typeof node.value === 'string' ? node.value
  : node?.type === 'TemplateLiteral' && !node.expressions.length ? node.quasis[0].value.cooked : null
const isCall = (node, name) => node?.type === 'CallExpression' && node.callee.type === 'MemberExpression' && !node.callee.computed && node.callee.property.name === name

// Finds the piece of source to replace, and how its result is used.
function usage(call, parents, query, source) {
  const awaited = parents[0]?.type === 'AwaitExpression' ? parents[0] : null
  if (!awaited) throw new Unsupported('result use')
  if (isCall(call, 'execute')) {
    const [, next] = parents
    if (next?.type === 'ExpressionStatement') return { node: call, method: 'find' }
    if (next?.type === 'VariableDeclarator' && next.id.type === 'ArrayPattern') {
      const { elements } = next.id
      if (query.kind === 'select' && elements.length === 1 && elements[0]) return { node: call, method: 'find', pattern: next.id, target: elements[0] }
      if (query.kind !== 'select' && elements.length === 2 && !elements[0] && elements[1]?.type === 'Identifier') return { node: call, pattern: next.id, target: elements[1] }
    }
    // (await pool.execute(...))[0] already means the rows, so the [0] goes.
    if (query.kind === 'select' && next?.type === 'MemberExpression' && /^\s*\)\s*\[0\]$/.test(source.slice(awaited.end, next.end))) return { node: call, method: 'find', remove: [source.indexOf(')', awaited.end) + 1, next.end] }
    throw new Unsupported('result use')
  }
  const method = call.callee.property.name
  if ((method === 'run') === (query.kind === 'select')) throw new Unsupported('result use')
  return { node: call, method: method === 'get' ? 'findOne' : 'find' }
}

async function convertFile(file, tables, proof, report) {
  const original = await readFile(path.join(root, file), 'utf8')
  const program = parse(original, { ecmaVersion: 'latest', sourceType: 'module' })
  const found = []
  walk(program, (node, parents) => {
    if (isCall(node, 'execute')) found.push({ node, parents, sql: node.arguments[0], receiver: node.callee.object, values: node.arguments[1] })
    else if (['get', 'all', 'run'].some(name => isCall(node, name)) && isCall(node.callee.object, 'prepare')) {
      const prepared = node.callee.object
      found.push({ node, parents, sql: prepared.arguments[0], receiver: prepared.callee.object, values: { type: 'ArrayExpression', elements: node.arguments } })
    }
  })
  const edits = [], helpers = new Set()
  // A name the file already uses for something else would change what the new code means.
  const taken = new Set()
  if (!/\/tableRepository\.js'/.test(original)) walk(program, node => { if (node.type === 'Identifier') taken.add(node.name) })
  for (const item of found) {
    const line = original.slice(0, item.node.start).split('\n').length
    try {
      const sql = staticText(item.sql)
      if (sql === null) throw new Unsupported('SQL built at run time')
      const query = readSql(sql, tables)
      const values = item.values?.type === 'ArrayExpression' ? item.values.elements : item.values ? null : []
      if (!values || values.length !== query.parameters || values.some(value => !value || value.type === 'SpreadElement')) throw new Unsupported('argument list')
      if (['tableRepository', ...query.helpers].some(name => taken.has(name))) throw new Unsupported('name already used')
      const use = usage(item.node, item.parents, query, original)
      if (found.some(other => other !== item && other.node.start > item.node.start && other.node.end < item.node.end)) throw new Unsupported('nested statement')
      const text = node => original.slice(node.start, node.end)
      if (!await proof.same(sql, query)) throw new Unsupported('different plan')
      if (waitingForTests.has(file)) throw new Unsupported('ready, waiting for its tests to be updated')
      edits.push([use.node.start, use.node.end, callSource(query, text(item.receiver), index => text(values[index]), use.method)])
      if (use.pattern) edits.push([use.pattern.start, use.pattern.end, text(use.target)])
      if (use.remove) edits.push([...use.remove, ''])
      query.helpers.forEach(name => helpers.add(name))
      report.converted.push(`${file}:${line}`)
    } catch (error) {
      const reason = error instanceof Unsupported ? error.message : 'could not be compared'
      report.kept.set(reason, (report.kept.get(reason) || 0) + 1)
    }
  }
  if (!edits.length) return
  let source = original
  for (const [start, end, text] of edits.sort((a, b) => b[0] - a[0])) source = source.slice(0, start) + text + source.slice(end)
  let specifier = path.relative(path.dirname(file), 'server/src/database/tableRepository.js').replaceAll('\\', '/')
  if (!specifier.startsWith('.')) specifier = `./${specifier}`
  const existing = source.match(/^import \{ ([^}]*) \} from '[^']*\/tableRepository\.js'(;?)$/m)
  const names = [...new Set([...(existing ? existing[1].split(', ') : []), 'tableRepository', ...helpers])].sort()
  const newline = original.includes('\r\n') ? '\r\n' : '\n'
  const statement = `import { ${names.join(', ')} } from '${specifier}'`
  if (existing) source = source.replace(existing[0], statement + existing[2])
  else {
    const first = program.body.find(node => node.type === 'ImportDeclaration')
    const at = first ? first.start : 0
    source = `${source.slice(0, at)}${statement}${!first || original[first.end - 1] === ';' ? ';' : ''}${newline}${source.slice(at)}`
  }
  parse(source, { ecmaVersion: 'latest', sourceType: 'module' })
  report.writes.push([path.join(root, file), source])
}

const tables = await tableDefinitions()
const definitions = tablesSource(tables)
const outdated = (await readFile(tablesFile, 'utf8').catch(() => '')).replaceAll('\r\n', '\n') !== definitions
if (outdated && checkOnly) { console.error('Table definitions are out of date. Run npm run typeorm:update.'); process.exit(1) }

// Read from disk, because a Vercel build has no git history.
const files = (await readdir(path.join(root, 'server'), { recursive: true })).map(file => `server/${file.replaceAll('\\', '/')}`).sort()
  .filter(file => !/^server\/(node_modules|data|\.cache)\//.test(file))
  .filter(file => /\.m?js$/.test(file) && !excluded.test(file))
const proof = await planner()
const report = { converted: [], kept: new Map(), writes: outdated ? [[tablesFile, definitions]] : [] }
for (const file of files) await convertFile(file, tables, proof, report)
await proof.close()
// Written last, so a failure above leaves every file as it was.
if (!checkOnly) for (const [file, source] of report.writes) await writeFile(file, source)
console.log(`${Object.keys(tables).length} tables defined.`)
console.log(`${report.converted.length} statements ${checkOnly ? 'can be moved' : 'moved'} to TypeORM.`)
if (process.argv.includes('--list')) console.log(report.converted.join('\n'))
console.log(`${[...report.kept.values()].reduce((sum, count) => sum + count, 0)} statements left as SQL:`)
for (const [reason, count] of [...report.kept].sort((a, b) => b[1] - a[1])) console.log(`  ${count}  ${reason}`)
