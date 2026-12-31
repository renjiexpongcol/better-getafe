import { getCmsPool, getPortalPool } from '../services/database.js';
import { observeQuery } from '../services/diagnostics.js';
import * as entities from '../entities/index.js';

const pools = { database: getCmsPool, portalDatabase: getPortalPool };
const sources = new Map();

// TypeORM borrows connections from the application's own pool instead of opening
// a second one. That keeps the connection limit, TLS checks, retries, settings
// changes at runtime and the lock that pauses writes during a migration.
function borrowedPool(category) {
  return class {
    on() { return this; }
    connect(callback) {
      pools[category]().then(pool => pool.getConnection()).then(connection => {
        // Transactions use the application's own commands, because those hold
        // the migration lock until the transaction ends.
        const transaction = {
          'START TRANSACTION': () => connection.beginTransaction(),
          COMMIT: () => connection.commit(),
          ROLLBACK: () => connection.rollback(),
        };
        const client = {
          query: (sql, parameters) => observeQuery(category, sql, () => transaction[sql]?.() ?? connection.query(sql, parameters)),
          // The pool already handles errors on its connections.
          on() { return client; },
          removeListener() { return client; },
        };
        callback(null, client, () => connection.release());
      }, error => callback(error));
    }
    end(callback) { callback(); }
  };
}

async function connect(category) {
  // Loaded on first use: TypeORM is large and most requests do not need it yet.
  const { DataSource, EntitySchema } = await import('typeorm');
  const source = new DataSource({
    type: 'postgres',
    driver: { Pool: borrowedPool(category) },
    entities: Object.values(entities).map(options => new EntitySchema(options)),
    // The numbered SQL migrations own the schema.
    synchronize: false, migrationsRun: false, installExtensions: false,
    logging: false,
  });
  return source.initialize();
}

function getDataSource(category) {
  if (!pools[category]) throw new Error(`Unknown database: ${category}`);
  if (!sources.has(category)) {
    const pending = connect(category);
    sources.set(category, pending);
    // An outage at startup must not be remembered.
    pending.catch(() => sources.delete(category));
  }
  return sources.get(category);
}

// TypeORM attaches the parameters to a failed query. They can hold personal
// data, so callers get the original PostgreSQL error, as they did before.
async function plainErrors(work) {
  try { return await work(); }
  catch (error) { throw error?.name === 'QueryFailedError' && error.driverError ? error.driverError : error; }
}

/** Run work with the TypeORM repository of an entity. */
export async function withRepository(entity, work, category = 'database') {
  const source = await getDataSource(category);
  return plainErrors(() => work(source.getRepository(entity.name)));
}

/**
 * Run work in one transaction. Use only the given manager inside it: a serverless
 * instance has a single connection, so asking for a second one would never finish.
 */
export async function withTransaction(work, category = 'database') {
  const source = await getDataSource(category);
  return plainErrors(() => source.transaction(work));
}
