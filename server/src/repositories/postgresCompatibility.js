// Compatibility exports for repository modules while the application moves to
// the PostgreSQL runtime. No SQLite driver or local SQL database is used.
import crypto from 'node:crypto';
import { getPostgresRuntime } from './postgresRuntime.js';

/** @deprecated Raw SQL access. New code uses withRepository or withTransaction from database/orm.js. See docs/TYPEORM_MIGRATION.md. */
export const getLocalSqlite = () => getPostgresRuntime('portal');
/** @deprecated Raw SQL access. New code uses withRepository or withTransaction from database/orm.js. See docs/TYPEORM_MIGRATION.md. */
export const getLocalDb = () => getPostgresRuntime('portal');
/** @deprecated Raw SQL access. New code uses withRepository or withTransaction from database/orm.js. See docs/TYPEORM_MIGRATION.md. */
export const saveLocalDb = async () => {};
/** @deprecated Raw SQL access. New code uses withRepository or withTransaction from database/orm.js. See docs/TYPEORM_MIGRATION.md. */
export const isGcp = () => true;
/** @deprecated Raw SQL access. New code uses withRepository or withTransaction from database/orm.js. See docs/TYPEORM_MIGRATION.md. */
export const isPortalGcp = () => true;
export const id = () => crypto.randomUUID();
export const slugify = (value = '') => value.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const now = () => new Date().toISOString().replace('T', ' ').substring(0, 23);

