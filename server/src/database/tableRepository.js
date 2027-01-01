import { tables } from '../entities/tables.js';

// Markers for values that the database works out itself.
export const sqlNow = Symbol('CURRENT_TIMESTAMP');
export const sqlNull = Symbol('IS NULL');
export const sqlNotNull = Symbol('IS NOT NULL');
export const sqlIncrement = by => ({ [incrementBy]: by });
const incrementBy = Symbol('increment');

// A calculated value or condition, such as sqlText`COALESCE(read_at, ${date})`.
// Everything in ${...} is sent as a parameter, never as SQL.
export const sqlText = (strings, ...values) => ({ [textParts]: { strings, values } });
const textParts = Symbol('text');
const isText = value => Boolean(value?.[textParts]);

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
  if (isText(value)) {
    const { strings, values } = value[textParts];
    return strings.slice(1).reduce((sql, part, index) => `${sql}${valueSql(values[index], `${name}_${index}`, parameters)}${part}`, strings[0]);
  }
  parameters[name] = value === undefined ? null : value;
  return `:${name}`;
}

// Without the quotes, TypeORM would rename m.title to m_title in the result.
const resultColumn = sql => sql.replace(/^(\w+)\.(\w+)(?:\s+AS\s+(\w+|"\w+"))?$/i, (_match, table, column, name = column) => `"${table}"."${column}" AS "${name.replaceAll('"', '')}"`);

function assignments(values, parameters, prefix = 'v') {
  return Object.fromEntries(Object.entries(values).map(([column, value], index) => {
    const by = value?.[incrementBy];
    const sql = by === undefined ? valueSql(value, `${prefix}${index}`, parameters) : `"${column}" + ${Number(by)}`;
    return [column, () => sql];
  }));
}

// Conditions are an object of column values, sqlText, or a list of both. All must match.
const conditions = where => (Array.isArray(where) ? where : [where]).flatMap(item => isText(item) ? [[null, item]] : Object.entries(item));
const columnsOf = where => conditions(where).map(([column]) => column).filter(column => column !== null);

function applyWhere(builder, table, where, parameters) {
  conditions(where).forEach(([column, value], index) => {
    if (column === null) { builder.andWhere(valueSql(value, `w${index}`, parameters)); return; }
    // A null value matches nothing, as in SQL. Use sqlNull to look for empty values.
    const test = value === sqlNull ? 'IS NULL' : value === sqlNotNull ? 'IS NOT NULL' : `= ${valueSql(value, `w${index}`, parameters)}`;
    const target = builder.expressionMap.queryType === 'select' ? `"${table}"."${column}"` : `"${column}"`;
    builder.andWhere(`${target} ${test}`);
  });
}

async function send(executor, sql, parameters, returnsRows) {
  // The application's connections number their placeholders themselves.
  const ordered = [];
  const text = sql.replace(/\$(\d+)/g, (_match, number) => { ordered.push(parameters[number - 1]); return '?'; });
  // A function, or an object with read(), runs the SQL and returns only the rows.
  if (typeof executor === 'function' || typeof executor.read === 'function') return { rows: await (executor.read ? executor.read(text, ordered) : executor(text, ordered)) };
  if (typeof executor.execute === 'function') {
    const [rows, result] = await executor.execute(text, ordered);
    return { rows, rowCount: result?.rowCount ?? 0 };
  }
  // A client of the pg driver, as the database maintenance tools use. It reads $1 itself.
  if (typeof executor.query === 'function') return executor.query(sql, parameters);
  const statement = executor.prepare(text);
  if (returnsRows) return { rows: await statement.all(...ordered) };
  return { rowCount: (await statement.run(...ordered)).changes };
}

/**
 * A TypeORM query builder for one table, run on a pool, connection or runtime
 * that the caller already has. Transactions and the migration lock therefore
 * work as they do for direct SQL.
 */
export function tableRepository(executor, table) {
  const run = async (names, build, returnsRows) => {
    const source = await sourceFor(table);
    checkColumns(table, names);
    const parameters = {};
    const builder = build(source.createQueryBuilder(), parameters);
    return send(executor, ...builder.setParameters(parameters).getQueryAndParameters(), returnsRows);
  };
  // With returning, a change gives back its rows. Otherwise it gives the number of changed rows.
  const write = async (names, build, returning) => {
    const list = returning && (Array.isArray(returning) ? returning : [returning]);
    const { rows, rowCount } = await run([...names, ...(list || []).filter(item => item !== '*' && !isText(item))], (query, parameters) => {
      const builder = build(query, parameters);
      return list ? builder.returning(list.map((item, index) => item === '*' ? '*' : isText(item) ? valueSql(item, `r${index}`, parameters) : `"${item}"`).join(', ')) : builder;
    }, Boolean(list));
    return list ? rows : { rowCount, changes: rowCount };
  };
  // as and join: `join: [{ left: 'media', as: 'm', on: sqlText\`m.id = cm.media_id\` }]`, or inner in place of left.
  // lock: true, 'skip' to pass over locked rows, 'share', or { of: 'alias', skip: true } for one table of a join.
  const find = async ({ select, as = table, join = [], distinct = false, where = {}, group, order = {}, take, skip, lock = false }) => {
    const items = Array.isArray(select) ? select : [select];
    const names = [...items.filter(item => item !== '*' && !isText(item)), ...columnsOf(where), ...(isText(order) ? [] : Object.keys(order))];
    return (await run(names, (query, parameters) => {
      const builder = query.select(items.map((item, index) => item === '*' ? `"${as}".*` : isText(item) ? resultColumn(valueSql(item, `s${index}`, parameters)) : `"${as}"."${item}" AS "${item}"`)).from(table, as);
      join.forEach((item, index) => {
        const joined = item.left || item.inner;
        if (!tables[joined]) throw new Error(`Unknown table: ${joined}`);
        builder[item.left ? 'leftJoin' : 'innerJoin'](joined, item.as, valueSql(item.on, `j${index}`, parameters));
      });
      if (isText(distinct)) builder.distinctOn([valueSql(distinct, 'd', parameters)]);
      else if (distinct) builder.distinct(true);
      applyWhere(builder, as, where, parameters);
      if (group) builder.groupBy(valueSql(group, 'g', parameters));
      if (isText(order)) {
        // TypeORM adds the last direction itself.
        const [, text, direction = 'ASC', nulls] = valueSql(order, 'o', parameters).match(/^(.*?)(?:\s+(ASC|DESC))?(?:\s+(NULLS (?:FIRST|LAST)))?$/i);
        builder.orderBy(text, direction.toUpperCase(), nulls?.toUpperCase());
      }
      else for (const [column, direction] of Object.entries(order)) builder.addOrderBy(`"${as}"."${column}"`, direction);
      if (take != null) builder.limit(Number(take));
      if (skip != null) builder.offset(Number(skip));
      if (lock) builder.setLock(lock === 'share' ? 'pessimistic_read' : 'pessimistic_write', undefined, lock.of && [lock.of]);
      if (lock === 'skip' || lock.skip) builder.setOnLocked('skip_locked');
      return builder;
    }, true)).rows;
  };
  return {
    find,
    async findOne(options) { return (await find(options))[0]; },
    // conflict: true or a list of columns. An existing row is kept, or gets the new values of the overwrite columns.
    // conflictWhere is the condition of a partial unique index.
    // A list of values adds many rows in one statement. Every row needs the same columns.
    insert: async (values, { conflict, conflictWhere, overwrite = [], returning } = {}) => {
      const entries = Array.isArray(values) ? values : [values];
      if (!entries.length) return returning ? [] : { rowCount: 0, changes: 0 };
      const columns = Object.keys(entries[0]);
      if (entries.some(entry => Object.keys(entry).length !== columns.length || columns.some(column => !Object.hasOwn(entry, column)))) throw new Error(`Every new row of ${table} needs the same columns.`);
      return write([...columns, ...(Array.isArray(conflict) ? conflict : []), ...overwrite], (query, parameters) => {
        const builder = query.insert().into(table, columns).values(entries.map((entry, row) => assignments(entry, parameters, `v${row}_`))).updateEntity(false);
        if (conflict === true) builder.orIgnore();
        else if (conflict) builder.orUpdate(overwrite, conflict, { indexPredicate: conflictWhere && valueSql(conflictWhere, 'c', parameters) });
        return builder;
      }, returning);
    },
    update: (where, values, { returning } = {}) => write([...columnsOf(where), ...Object.keys(values)], (query, parameters) => {
      const builder = query.update(table).set(assignments(values, parameters));
      applyWhere(builder, table, where, parameters);
      return builder;
    }, returning),
    delete: (where, { returning } = {}) => write(columnsOf(where), (query, parameters) => {
      const builder = query.delete().from(table);
      applyWhere(builder, table, where, parameters);
      return builder;
    }, returning),
  };
}
