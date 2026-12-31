import { tables } from '../entities/tables.js';

// Markers for values that the database works out itself.
export const sqlNow = Symbol('CURRENT_TIMESTAMP');
export const sqlNull = Symbol('IS NULL');
export const sqlNotNull = Symbol('IS NOT NULL');
export const sqlIncrement = by => ({ [incrementBy]: by });
const incrementBy = Symbol('increment');

const sources = new Map();
let typeorm;

// One small DataSource per table, built on first use. It only writes SQL and
// never connects, so it adds no database connections.
async function sourceFor(table) {
  // TypeORM is large, so it is loaded when the first statement needs it.
  const { DataSource, EntitySchema } = await (typeorm ||= import('typeorm'));
  if (!sources.has(table)) sources.set(table, (async () => {
    const columns = tables[table];
    if (!columns) throw new Error(`Unknown table: ${table}. Run npm run typeorm:update.`);
    const source = new DataSource({
      type: 'postgres', logging: false,
      entities: [new EntitySchema({
        name: table, tableName: table,
        columns: Object.fromEntries(Object.entries(columns).map(([name, options]) => [name, { type: 'text', primary: options === 'key' }])),
      })],
    });
    await source.buildMetadatas();
    return source;
  })());
  return sources.get(table);
}

function checkColumns(table, names) {
  const unknown = names.find(name => !Object.hasOwn(tables[table], name));
  if (unknown) throw new Error(`Unknown column: ${table}.${unknown}`);
}

// Values go to PostgreSQL exactly as given, as they do with direct SQL, so
// dates and JSON text are not converted a second time.
function valueSql(value, name, parameters) {
  if (value === sqlNow) return 'CURRENT_TIMESTAMP';
  parameters[name] = value === undefined ? null : value;
  return `:${name}`;
}

function assignments(values, parameters) {
  return Object.fromEntries(Object.entries(values).map(([column, value], index) => {
    const by = value?.[incrementBy];
    const sql = by === undefined ? valueSql(value, `v${index}`, parameters) : `"${column}" + ${Number(by)}`;
    return [column, () => sql];
  }));
}

function applyWhere(builder, table, where, parameters) {
  Object.entries(where).forEach(([column, value], index) => {
    // A null value matches nothing, as in SQL. Use sqlNull to look for empty values.
    const test = value === sqlNull ? 'IS NULL' : value === sqlNotNull ? 'IS NOT NULL' : `= ${valueSql(value, `w${index}`, parameters)}`;
    const target = builder.expressionMap.queryType === 'select' ? `"${table}"."${column}"` : `"${column}"`;
    builder.andWhere(`${target} ${test}`);
  });
}

async function send(executor, sql, parameters) {
  // The application's connections number their placeholders themselves.
  const ordered = [];
  const text = sql.replace(/\$(\d+)/g, (_match, number) => { ordered.push(parameters[number - 1]); return '?'; });
  if (typeof executor.execute === 'function') {
    const [rows, result] = await executor.execute(text, ordered);
    return { rows, rowCount: result?.rowCount ?? 0 };
  }
  const statement = executor.prepare(text);
  if (/^SELECT/.test(text)) return { rows: await statement.all(...ordered) };
  return { rowCount: (await statement.run(...ordered)).changes };
}

/**
 * A TypeORM query builder for one table, run on a pool, connection or runtime
 * that the caller already has. Transactions and the migration lock therefore
 * work as they do for direct SQL.
 */
export function tableRepository(executor, table) {
  const run = async (names, build) => {
    const source = await sourceFor(table);
    checkColumns(table, names);
    const parameters = {};
    const builder = build(source.createQueryBuilder(), parameters);
    return send(executor, ...builder.setParameters(parameters).getQueryAndParameters());
  };
  const write = async (...options) => { const { rowCount } = await run(...options); return { rowCount, changes: rowCount }; };
  const find = async ({ select, where = {}, order = {}, take, lock = false }) => (await run([...select, ...Object.keys(where), ...Object.keys(order)], (query, parameters) => {
    const builder = query.select(select.map(column => `"${table}"."${column}" AS "${column}"`)).from(table, table);
    applyWhere(builder, table, where, parameters);
    for (const [column, direction] of Object.entries(order)) builder.addOrderBy(`"${table}"."${column}"`, direction);
    if (take != null) builder.limit(Number(take));
    if (lock) builder.setLock('pessimistic_write');
    return builder;
  })).rows;
  return {
    find,
    async findOne(options) { return (await find(options))[0]; },
    insert: values => write(Object.keys(values), (query, parameters) => query.insert().into(table, Object.keys(values)).values(assignments(values, parameters)).updateEntity(false)),
    update: (where, values) => write([...Object.keys(where), ...Object.keys(values)], (query, parameters) => {
      const builder = query.update(table).set(assignments(values, parameters));
      applyWhere(builder, table, where, parameters);
      return builder;
    }),
    delete: where => write(Object.keys(where), (query, parameters) => {
      const builder = query.delete().from(table);
      applyWhere(builder, table, where, parameters);
      return builder;
    }),
  };
}
