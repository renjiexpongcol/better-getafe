// Moves simple SQL statements to TypeORM and refreshes the table definitions.
//
//   npm run typeorm:check    show what would change
//   npm run typeorm:update   make the changes
//
// Every Vercel build also runs it (see scripts/verify-deployment.mjs).
//
// A statement is changed only when PostgreSQL plans the old and new versions
// identically in an in-memory database built from the SQL migrations. The names
// of the result columns must match too. Statements that TypeORM cannot write, and SQL
// built at run time, are left alone and counted.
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

// Tests compare the exact text of these statements. Update those tests first, then
// remove the entry here and run the command again.
const waitingForTests = {
  'server/src/services/emergencyRoutes.js': /WHERE a\.published AND a\.archived_at IS NULL ORDER BY/,
  'server/src/services/newsletterRoutes.js': /^\s*INSERT INTO newsletter_subscriptions/,
}

// Local functions called as name(connection, sql, values) that return the rows,
// the first row, or the same result as connection.execute. The ones marked
// "query" are called as name(sql, values), and "read" as name.read(sql, values).
const rowFunctions = {
  'server/src/services/calendarRoutes.js': { rows: 'rows' },
  'server/src/services/calendarSyncService.js': { execute: 'rows' },
  'server/src/services/emergencyRoutes.js': { rows: 'rows', execute: 'execute' },
  'server/src/services/schoolAcademics.js': { rows: 'rows', first: 'first' },
  'server/src/services/schoolAccess.js': { rows: 'rows', first: 'first' },
  'server/src/services/schoolStaffRecords.js': { rows: 'rows', first: 'first' },
  'server/src/services/streamingRoutes.js': { rows: 'rows' },
  'server/src/services/businessBilling.js': { db: 'query', read: 'read' },
  'server/src/services/eserviceEngine.js': { db: 'query', read: 'read' },
  'server/src/services/eserviceRoutes.js': { db: 'query', read: 'read' },
  'server/src/services/staffNotifications.js': { db: 'query' },
  'server/src/services/staffOperations.js': { read: 'read' },
  'server/src/services/staffRoutes.js': { db: 'query', read: 'read' },
}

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
const tokenPattern = /'(?:[^']|'')*'|"[^"]*"|\$\d+|[A-Za-z_]\w*|\d+(?:\.\d+)?|::|[^\s]/g
const isName = token => /^[a-z_]\w*$/i.test(token || '')

// Reads one SELECT, INSERT, UPDATE or DELETE on one table. Calculated parts are
// kept word for word. Anything else is refused.
function readSql(source, tables) {
  const sql = source.trim().replace(/;$/, '')
  if (/--|\/\*|\\/.test(sql)) throw new Unsupported('SQL form')
  const tokens = [...sql.matchAll(tokenPattern)].map(match => ({ text: match[0], word: match[0].toUpperCase(), start: match.index, end: match.index + match[0].length }))
  if (tokens.some(token => /^['"].*[?$]/.test(token.text))) throw new Unsupported('SQL form')
  let count = 0
  for (const token of tokens) if (token.text === '?') token.parameter = count++
  const numbered = tokens.filter(token => /^\$/.test(token.text))
  if (numbered.length && count) throw new Unsupported('argument list')
  for (const token of numbered) { token.parameter = Number(token.text.slice(1)) - 1; count = Math.max(count, token.parameter + 1) }
  let depth = 0
  for (const token of tokens) {
    if (/^(\)|\]|END)$/.test(token.word)) depth--
    token.depth = depth
    if (/^(\(|\[|CASE)$/.test(token.word)) depth++
  }

  let table
  const at = (index, ...expected) => expected.every((word, offset) => tokens[index + offset]?.word === word)
  const nextClause = (from, word) => { const index = tokens.findIndex((token, position) => position >= from && token.depth === 0 && token.word === word && !(word === 'FROM' && tokens[position - 1]?.word === 'DISTINCT')); return index < 0 ? tokens.length : index }
  const split = (range, word) => {
    const parts = [[]]
    let between = false
    for (const token of range) {
      if (token.depth === range[0].depth && token.word === 'BETWEEN') between = true
      else if (token.depth === range[0].depth && token.word === word && between) between = false
      else if (token.depth === range[0].depth && token.word === word) { parts.push([]); continue }
      parts.at(-1).push(token)
    }
    if (parts.some(part => !part.length)) throw new Unsupported('SQL form')
    return parts
  }
  let alias = null
  const isColumn = range => !alias && range.length === 1 && isName(range[0].text) && Object.hasOwn(tables[table], range[0].text.toLowerCase())
  const text = range => {
    const strings = ['']
    const parameters = []
    let end = range[0].start
    for (const token of range) {
      strings[strings.length - 1] += sql.slice(end, token.start).replace(/\s+/g, ' ')
      if (token.parameter === undefined) strings[strings.length - 1] += token.text
      else { parameters.push(token.parameter); strings.push('') }
      end = token.end
    }
    return { text: strings, parameters }
  }
  const value = range => {
    const [first, ...rest] = range
    const tail = rest.map(token => token.word).join('')
    if (first.parameter !== undefined && (!tail || /^::(JSONB|UUID|TEXT|TIMESTAMPTZ|DATE)$/.test(tail))) return { parameter: first.parameter }
    if (first.word === 'CURRENT_TIMESTAMP' && !tail || first.word === 'NOW' && tail === '()') return { helper: 'sqlNow' }
    if (tail) return text(range)
    if (/^'/.test(first.text)) return { literal: first.text.slice(1, -1).replaceAll("''", "'") }
    if (/^\d+$/.test(first.text)) return { literal: Number(first.text) }
    if (first.word === 'TRUE' || first.word === 'FALSE') return { literal: first.word === 'TRUE' }
    if (first.word === 'NULL') return { literal: null }
    return text(range)
  }
  const list = range => split(range, ',').map(part => isColumn(part) ? part[0].text.toLowerCase() : part.length === 1 && part[0].text === '*' ? '*' : text(part))
  const names = range => list(range).map(name => { if (typeof name !== 'string' || name === '*') throw new Unsupported('SQL form'); return name })
  const unique = entries => { if (new Set(entries.map(entry => entry[0])).size !== entries.length) throw new Unsupported('repeated column'); return entries }
  // A list of column values and calculated conditions, in their original order.
  const where = range => {
    if (range.some(token => token.depth === 0 && token.word === 'OR')) return [text(range)]
    const parts = []
    for (const part of split(range, 'AND')) {
      const words = part.slice(1).map(token => token.word).join(' ')
      let entry
      if (isColumn(part.slice(0, 1))) {
        if (words === 'IS NULL' || words === 'IS NOT NULL') entry = { helper: words === 'IS NULL' ? 'sqlNull' : 'sqlNotNull' }
        else if (part[1]?.text === '=' && part.length > 2) { entry = value(part.slice(2)); if (entry.text || entry.literal === null) entry = null }
      }
      if (!entry) { parts.push(text(part)); continue }
      const name = part[0].text.toLowerCase()
      if (!Array.isArray(parts.at(-1)) || parts.at(-1).some(([other]) => other === name)) parts.push([])
      parts.at(-1).push([name, entry])
    }
    return parts
  }
  const readTable = index => {
    table = tokens[index]?.text.toLowerCase()
    if (!isName(table) || !Object.hasOwn(tables, table)) throw new Unsupported('table')
  }
  const single = range => { const result = range.length ? value(range) : {}; if (result.parameter === undefined && typeof result.literal !== 'number') throw new Unsupported('SQL form'); return result }
  // Splits the rest of a statement at its clauses, which must come in this order.
  const clauses = (from, order) => {
    const result = {}
    let index = from
    while (index < tokens.length) {
      const name = order.find(clause => at(index, ...clause.split(' ')))
      if (!name) throw new Unsupported(tokens.some(token => token.depth === 0 && token.word === 'JOIN') ? 'several tables' : 'SQL form')
      order = order.slice(order.indexOf(name) + 1)
      const start = index + name.split(' ').length
      const end = Math.min(...order.map(clause => { for (let next = nextClause(start, clause.split(' ')[0]); ; next = nextClause(next + 1, clause.split(' ')[0])) if (next === tokens.length || at(next, ...clause.split(' '))) return next }), tokens.length)
      result[name] = tokens.slice(start, end)
      if (!result[name].length && !name.startsWith('FOR ')) throw new Unsupported('SQL form')
      index = end
    }
    return result
  }

  let result
  if (at(0, 'SELECT')) {
    const from = nextClause(1, 'FROM')
    if (from === tokens.length) throw new Unsupported('SQL form')
    readTable(from + 1)
    let next = from + 2
    const clause = /^(JOIN|LEFT|INNER|CROSS|RIGHT|FULL|NATURAL|WHERE|GROUP|ORDER|LIMIT|OFFSET|FOR|ON|USING|HAVING|UNION|INTERSECT|EXCEPT|WINDOW)$/
    const readAlias = fallback => { if (tokens[next]?.word === 'AS') next++; return isName(tokens[next]?.text) && !clause.test(tokens[next].word) ? tokens[next++].text.toLowerCase() : fallback }
    alias = readAlias(null)
    const join = []
    const main = table
    while (['JOIN', 'INNER', 'LEFT', 'CROSS'].includes(tokens[next]?.word)) {
      const type = tokens[next].word
      if (type !== 'JOIN') next++
      if (type === 'LEFT' && at(next, 'OUTER')) next++
      if (!at(next++, 'JOIN')) throw new Unsupported('SQL form')
      const previous = join.at(-1)?.as || alias || main
      readTable(next++)
      const item = { type: type === 'LEFT' ? 'left' : 'inner', table, as: readAlias(table) }
      if (type === 'CROSS') item.on = { text: ['TRUE'], parameters: [] }
      else if (at(next, 'USING', '(') && tokens[next + 3]?.text === ')' && join.length === 0) {
        const name = tokens[next + 2].text
        item.on = { text: [`${previous}.${name} = ${item.as}.${name}`], parameters: [] }
        next += 4
      } else {
        if (!at(next, 'ON')) throw new Unsupported('several tables')
        const end = tokens.findIndex((token, index) => index > next && token.depth === 0 && clause.test(token.word) && token.word !== 'ON')
        item.on = text(tokens.slice(next + 1, end < 0 ? tokens.length : end))
        next = end < 0 ? tokens.length : end
      }
      join.push(item)
    }
    table = main
    if (join.length) alias ||= main
    if (alias && [alias, ...join.map(item => item.as)].some((name, index, all) => all.indexOf(name) !== index)) throw new Unsupported('SQL form')
    let distinct = at(1, 'DISTINCT')
    let fields = distinct ? 2 : 1
    if (distinct && at(2, 'ON', '(')) {
      const close = tokens.findIndex((token, index) => index > 3 && token.text === ')' && token.depth === 0)
      distinct = text(tokens.slice(4, close))
      fields = close + 1
    }
    const found = clauses(next, ['WHERE', 'GROUP BY', 'ORDER BY', 'LIMIT', 'OFFSET', 'FOR UPDATE', 'FOR SHARE'])
    if (tokens.some(token => token.depth === 0 && /^(HAVING|UNION|INTERSECT|EXCEPT|WINDOW)$/.test(token.word))) throw new Unsupported('SQL form')
    result = { kind: 'select', select: list(tokens.slice(fields, from)), as: alias, join, distinct, where: found.WHERE ? where(found.WHERE) : [], order: [] }
    if (found['GROUP BY']) result.group = text(found['GROUP BY'])
    if (found['ORDER BY']) {
      const parts = split(found['ORDER BY'], ',')
      const simple = parts.every(part => isColumn(part.slice(0, 1)) && (part.length === 1 || part.length === 2 && /^(ASC|DESC)$/.test(part[1].word)))
      result.order = simple && new Set(parts.map(part => part[0].word)).size === parts.length ? parts.map(part => [part[0].text.toLowerCase(), part[1]?.word || 'ASC']) : text(found['ORDER BY'])
    }
    if (found.LIMIT) result.take = single(found.LIMIT)
    if (found.OFFSET) result.skip = single(found.OFFSET)
  } else if (at(0, 'INSERT', 'INTO')) {
    readTable(2)
    const close = tokens.findIndex((token, index) => index > 3 && token.text === ')' && token.depth === 0)
    if (!at(3, '(') || !at(close + 1, 'VALUES', '(')) throw new Unsupported('SQL form')
    const end = tokens.findIndex((token, index) => index > close + 2 && token.text === ')' && token.depth === 0)
    const columns = names(tokens.slice(4, close))
    const values = split(tokens.slice(close + 3, end), ',').map(value)
    if (columns.length !== values.length) throw new Unsupported('column count')
    const found = clauses(end + 1, ['ON CONFLICT', 'RETURNING'])
    result = { kind: 'insert', values: unique(columns.map((name, index) => [name, values[index]])), returning: found.RETURNING && list(found.RETURNING) }
    let conflict = found['ON CONFLICT']
    if (conflict) {
      result.conflict = true
      if (conflict[0].text === '(') {
        const nested = conflict.findIndex((token, index) => token.word === 'WHERE' && token.depth === 0 && conflict[index - 1].text === ')')
        const action = conflict.findIndex(token => token.word === 'DO' && token.depth === 0)
        if (nested > 0 && nested < action) {
          result.conflictWhere = text(conflict.slice(nested + 1, action))
          if (result.conflictWhere.parameters.length) throw new Unsupported('special upsert')
          conflict = [...conflict.slice(0, nested), ...conflict.slice(action)]
        }
        const last = conflict.findIndex(token => token.text === ')' && token.depth === 0)
        result.conflict = names(conflict.slice(1, last))
        conflict = conflict.slice(last + 1)
      }
      const action = conflict.map(token => token.word).join(' ')
      if (/^DO UPDATE SET /.test(action) && Array.isArray(result.conflict)) {
        result.overwrite = split(conflict.slice(3), ',').map(part => {
          const name = part[0].text.toLowerCase()
          if (part.map(token => token.text.toLowerCase()).join(' ') !== `${name} = excluded . ${name}`) throw new Unsupported('special upsert')
          return name
        })
      } else if (action !== 'DO NOTHING') throw new Unsupported('special upsert')
    }
  } else if (at(0, 'UPDATE')) {
    readTable(1)
    const found = clauses(2, ['SET', 'FROM', 'WHERE', 'RETURNING'])
    if (found.FROM) throw new Unsupported('several tables')
    if (!found.SET || !found.WHERE) throw new Unsupported('SQL form')
    const values = unique(split(found.SET, ',').map(part => {
      if (!isColumn(part.slice(0, 1)) || part[1]?.text !== '=' || part.length < 3) throw new Unsupported('SQL form')
      const name = part[0].text.toLowerCase()
      const increment = part.slice(2).map(token => token.text.toLowerCase())
      if (increment.length === 3 && increment[0] === name && increment[1] === '+' && /^\d+$/.test(increment[2])) return [name, { helper: 'sqlIncrement', by: increment[2] }]
      return [name, value(part.slice(2))]
    }))
    result = { kind: 'update', values, where: where(found.WHERE), returning: found.RETURNING && list(found.RETURNING) }
  } else if (at(0, 'DELETE', 'FROM')) {
    readTable(2)
    const found = clauses(3, ['WHERE', 'RETURNING'])
    if (!found.WHERE) throw new Unsupported('SQL form')
    result = { kind: 'delete', where: where(found.WHERE), returning: found.RETURNING && list(found.RETURNING) }
  } else throw new Unsupported('SQL form')

  const lock = tokens.findIndex((token, index) => token.depth === 0 && at(index, 'FOR'))
  if (lock >= 0) {
    const words = tokens.slice(lock).map(token => token.word).join(' ')
    const only = words.match(/^FOR UPDATE OF ([A-Z_]\w*)$/)
    if (only && alias) result.lock = { of: only[1].toLowerCase() }
    else if (['FOR UPDATE', 'FOR UPDATE SKIP LOCKED', 'FOR SHARE'].includes(words)) result.lock = words === 'FOR UPDATE' ? true : words === 'FOR SHARE' ? 'share' : 'skip'
    else throw new Unsupported('SQL form')
  }
  const pieces = [...(result.values || []).map(entry => entry[1]), ...(result.where || []).flatMap(part => Array.isArray(part) ? part.map(entry => entry[1]) : part), ...(result.select || []), ...(result.returning || []), ...(result.group ? [result.group] : []), ...(result.order?.text ? [result.order] : []), ...(result.join || []).map(item => item.on), ...(result.distinct?.text ? [result.distinct] : []), ...(result.conflictWhere ? [result.conflictWhere] : [])]
  const used = tokens.filter(token => token.parameter !== undefined).map(token => token.parameter)
  if (new Set(used).size !== count) throw new Unsupported('argument list')
  return {
    ...result, table, parameters: count, repeated: new Set(used.filter((item, index) => used.indexOf(item) !== index)),
    helpers: new Set(pieces.map(piece => piece.text ? 'sqlText' : piece.helper).filter(Boolean)),
  }
}

function callSource(query, receiver, argument, method) {
  const text = item => `sqlText\`${item.text.map((part, index) => part.replace(/[`\\]|\$\{/g, '\\$&') + (index < item.parameters.length ? `\${${argument(item.parameters[index])}}` : '')).join('')}\``
  const quote = value => `'${value.replace(/[\\']/g, '\\$&').replaceAll('\n', '\\n')}'`
  const value = item => item.text ? text(item) : item.helper === 'sqlIncrement' ? `sqlIncrement(${item.by})` : item.helper
    || (item.parameter === undefined ? (typeof item.literal === 'string' ? quote(item.literal) : String(item.literal)) : argument(item.parameter))
  const object = entries => entries.length ? `{ ${entries.map(([name, item]) => { const source = value(item); return source === name ? name : `${name}: ${source}` }).join(', ')} }` : '{}'
  const list = items => `[${items.map(item => typeof item === 'string' ? `'${item}'` : text(item)).join(', ')}]`
  const fields = items => items.length === 1 && items[0] === '*' ? "'*'" : list(items)
  const where = () => { const parts = query.where.map(part => Array.isArray(part) ? object(part) : text(part)); return parts.length === 1 ? parts[0] : `[${parts.join(', ')}]` }
  const options = []
  if (query.kind !== 'select') {
    if (query.conflict) options.push(`conflict: ${query.conflict === true ? true : list(query.conflict)}`)
    if (query.conflictWhere) options.push(`conflictWhere: ${text(query.conflictWhere)}`)
    if (query.overwrite) options.push(`overwrite: ${list(query.overwrite)}`)
    if (query.returning) options.push(`returning: ${fields(query.returning)}`)
  }
  const last = options.length ? `, { ${options.join(', ')} }` : ''
  const repository = `tableRepository(${receiver}, '${query.table}')`
  if (query.kind === 'insert') return `${repository}.insert(${object(query.values)}${last})`
  if (query.kind === 'update') return `${repository}.update(${where()}, ${object(query.values)}${last})`
  if (query.kind === 'delete') return `${repository}.delete(${where()}${last})`
  options.push(`select: ${fields(query.select)}`)
  if (query.as) options.unshift(`as: '${query.as}'`)
  if (query.join.length) options.push(`join: [${query.join.map(item => `{ ${item.type}: '${item.table}', as: '${item.as}', on: ${text(item.on)} }`).join(', ')}]`)
  if (query.distinct) options.push(`distinct: ${query.distinct === true ? true : text(query.distinct)}`)
  if (query.where.length) options.push(`where: ${where()}`)
  if (query.group) options.push(`group: ${text(query.group)}`)
  if (query.order.text) options.push(`order: ${text(query.order)}`)
  else if (query.order.length) options.push(`order: { ${query.order.map(([name, direction]) => `${name}: '${direction}'`).join(', ')} }`)
  if (query.take) options.push(`take: ${value(query.take)}`)
  if (query.skip) options.push(`skip: ${value(query.skip)}`)
  if (query.lock) options.push(`lock: ${query.lock === true ? true : query.lock.of ? `{ of: '${query.lock.of}' }` : `'${query.lock}'`}`)
  return `${repository}.${method}({ ${options.join(', ')} })`
}

// --- Proof -----------------------------------------------------------------

async function planner() {
  const db = new PGlite()
  await db.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth; CREATE SCHEMA storage; CREATE TABLE schema_migrations(version text primary key, applied_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP, checksum text)')
  for (const migration of await migrationFiles()) await db.exec(`BEGIN;${migration.sql};COMMIT;`)
  const plan = async sql => (await db.exec(`EXPLAIN (VERBOSE, COSTS OFF, GENERIC_PLAN) ${sql}`))[0].rows.map(row => row['QUERY PLAN']).join('\n')
  // The stored form of a statement. It also shows upserts, row locks and the names of
  // the result columns, which plans do not.
  const stored = async (sql, types) => {
    await db.exec(`CREATE FUNCTION typeorm_check(${types.join(', ')}) RETURNS void LANGUAGE sql BEGIN ATOMIC ${sql}; END`)
    const { rows } = await db.query("SELECT pg_get_functiondef('typeorm_check'::regproc) AS source")
    await db.exec('DROP FUNCTION typeorm_check')
    return rows[0].source
  }
  const helpers = await import(pathToFileURL(helperFile).href)
  return {
    async same(sql, query) {
      // Each argument becomes a numbered marker, so a swapped argument also shows.
      const limits = [query.take?.parameter, query.skip?.parameter]
      const markers = Array.from({ length: query.parameters }, (_, index) => limits.includes(index) ? 7 + limits.indexOf(index) : { marker: index + 1 })
      const text = item => item?.marker ? `$${item.marker}` : typeof item === 'string' ? `'${item.replaceAll("'", "''")}'` : String(item)
      let rebuilt
      const recorder = { async execute(statement, values) { let index = 0; rebuilt = statement.replace(/\?/g, () => text(values[index++])); return [[], { rowCount: 0 }] } }
      const names = Object.keys(helpers)
      const source = callSource(query, 'recorder', index => `markers[${index}]`, 'find')
      await new Function('recorder', 'markers', ...names, `return ${source}`)(recorder, markers, ...names.map(name => helpers[name]))
      let index = 0
      const original = sql.trim().replace(/;$/, '').replace(/'(?:[^']|'')*'|\?|\$\d+/g, token => token === '?' ? text(markers[index++]) : token[0] === '$' ? text(markers[token.slice(1) - 1]) : token)
      // now() and CURRENT_TIMESTAMP are the same value, but plans print them differently.
      const same = (one, other) => one.replaceAll('now()', 'CURRENT_TIMESTAMP') === other.replaceAll('now()', 'CURRENT_TIMESTAMP')
      if (!same(await plan(original), await plan(rebuilt))) { if (process.env.SHOW) console.log('DIFF', original, '\n   =>', rebuilt); return false }
      if (query.kind !== 'select' && !query.conflict && !query.returning) return true
      await db.exec(`PREPARE typeorm_types AS ${original}`)
      const { rows } = await db.query("SELECT parameter_types::text[] AS types FROM pg_prepared_statements WHERE name = 'typeorm_types'")
      await db.exec('DEALLOCATE typeorm_types')
      // TypeORM repeats the table name as its alias, which means the same. The plan has
      // already compared the inserted values and the conditions of the joins.
      const tidy = source => source.replace(/\s+/g, ' ').replace(/\b(FROM|JOIN) (\w+) \2\b/g, '$1 $2')
        .replace(/(INSERT INTO \w+) .*?(?= ON CONFLICT| RETURNING|; END)/, '$1')
        .replace(/ USING \(\w+\)| ON \(\(\w+\.(\w+) = \w+\.\1\)\)| ON \(true\)/g, '').replaceAll('CROSS JOIN', 'JOIN')
      const [one, other] = [tidy(await stored(original, rows[0].types)), tidy(await stored(rebuilt, rows[0].types))]
      if (process.env.SHOW && !same(one, other)) console.log('DIFF', one, '\n   =>', other)
      return same(one, other)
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

// Finds the pieces of source to replace. `method` is the call that returns the same result.
function usage({ node: call, parents, form }, query, source) {
  const returnsRows = query.kind === 'select' || Boolean(query.returning)
  const awaited = parents[0]?.type === 'AwaitExpression' ? parents[0] : null
  const unused = awaited && parents[1]?.type === 'ExpressionStatement'
  if (form !== 'execute') {
    if (returnsRows ? form === 'run' : form !== 'run' && !unused) throw new Unsupported('result use')
    if (form !== 'get' && form !== 'first' || !returnsRows) return { node: call, method: 'find' }
    if (query.kind === 'select') return { node: call, method: 'findOne' }
    if (!awaited || unused) throw new Unsupported('result use')
    return { node: awaited, wrap: text => `(await ${text})[0]` }
  }
  if (unused) return { node: call, method: 'find' }
  // The first item of the result is the rows, the second one has the number of changed rows.
  const target = pattern => {
    if (pattern?.type !== 'ArrayPattern') return null
    const { elements } = pattern
    const item = returnsRows && elements.length === 1 ? elements[0] : !returnsRows && elements.length === 2 && !elements[0] && elements[1]?.type === 'Identifier' ? elements[1] : null
    return item && !['AssignmentPattern', 'RestElement'].includes(item.type) ? { node: call, method: 'find', pattern, target: item } : null
  }
  let found = null
  if (awaited) {
    const next = parents[1]
    if (next?.type === 'VariableDeclarator') found = target(next.id)
    else if (next?.type === 'AssignmentExpression' && parents[2]?.type === 'ExpressionStatement') found = target(next.left)
    // (await pool.execute(...))[0] already means the rows, so the [0] goes.
    else if (returnsRows && next?.type === 'MemberExpression' && /^\s*\)\s*\[0\]$/.test(source.slice(awaited.end, next.end))) found = { node: call, method: 'find', remove: [source.indexOf(')', awaited.end) + 1, next.end] }
  } else if (parents[0]?.type === 'ArrayExpression' && isCall(parents[1], 'all') && parents[1].callee.object.name === 'Promise' && parents[2]?.type === 'AwaitExpression' && parents[3]?.type === 'VariableDeclarator' && parents[3].id.type === 'ArrayPattern') {
    found = target(parents[3].id.elements[parents[0].elements.indexOf(call)])
  }
  if (!found) throw new Unsupported('result use')
  return found
}

async function convertFile(file, tables, proof, report) {
  const original = await readFile(path.join(root, file), 'utf8')
  const program = parse(original, { ecmaVersion: 'latest', sourceType: 'module' })
  const found = []
  walk(program, (node, parents) => {
    if (isCall(node, 'execute')) found.push({ node, parents, form: 'execute', sql: node.arguments[0], receiver: node.callee.object, values: node.arguments[1] })
    else if (['get', 'all', 'run'].some(name => isCall(node, name)) && isCall(node.callee.object, 'prepare')) {
      const prepared = node.callee.object
      found.push({ node, parents, form: node.callee.property.name, sql: prepared.arguments[0], receiver: prepared.callee.object, values: { type: 'ArrayExpression', elements: node.arguments } })
    } else if (node.type === 'CallExpression' && Object.hasOwn(rowFunctions[file] || {}, node.callee.name)) {
      const form = rowFunctions[file][node.callee.name]
      const [receiver, sql, values] = form === 'query' ? [node.callee, ...node.arguments] : node.arguments
      found.push({ node, parents, form, sql, receiver, values })
    } else if (rowFunctions[file]?.read && isCall(node, 'read') && /^\s*(SELECT|INSERT|UPDATE|DELETE)\b/.test(staticText(node.arguments[0]) || '')) {
      found.push({ node, parents, form: 'read', sql: node.arguments[0], receiver: node.callee.object, values: node.arguments[1] })
    }
  })
  const edits = [], helpers = new Set()
  // A name the file already uses for something else would change what the new code means.
  const taken = new Set()
  if (!/\/tableRepository\.js'/.test(original)) walk(program, node => { if (node.type === 'Identifier') taken.add(node.name) })
  for (const item of found) {
    const line = original.slice(0, item.node.start).split('\n').length
    try {
      // The connection code makes the same replacement.
      const sql = staticText(item.sql)?.replace(/UTC_TIMESTAMP\(\d+\)/gi, 'CURRENT_TIMESTAMP')
      if (sql === undefined) throw new Unsupported('SQL built at run time')
      const query = readSql(sql, tables)
      const values = item.values?.type === 'ArrayExpression' ? item.values.elements : item.values ? null : []
      if (!values || values.length !== query.parameters || values.some(value => !value || value.type === 'SpreadElement')) throw new Unsupported('argument list')
      if ([...query.repeated].some(index => !/^[\w.]+$/.test(original.slice(values[index].start, values[index].end)))) throw new Unsupported('argument list')
      if (['tableRepository', ...query.helpers].some(name => taken.has(name))) throw new Unsupported('name already used')
      const use = usage(item, query, original)
      if (found.some(other => other !== item && other.node.start > item.node.start && other.node.end < item.node.end)) throw new Unsupported('nested statement')
      const text = node => original.slice(node.start, node.end)
      if (!await proof.same(sql, query)) throw new Unsupported('different plan')
      if (waitingForTests[file]?.test(sql)) throw new Unsupported('ready, waiting for its tests to be updated')
      const replacement = callSource(query, text(item.receiver), index => text(values[index]), use.method)
      edits.push([use.node.start, use.node.end, use.wrap ? use.wrap(replacement) : replacement])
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
