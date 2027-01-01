import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { withRequestScope } from '../server/src/services/requestScope.js';

const target = {};
let queries = 0;
const db = { exec: async () => { throw new Error('Runtime authorization must not seed or rebuild the database.'); },
  prepare(sql) {
    return {
      all: async (...ids) => {
        queries++;
        if (sql.includes('JOIN "auth_user_groups"')) return [{ id: ids[0] + '-1', name: 'Owner' }, { id: ids[0] + '-2', name: 'Restrictions' }];
        if (sql.includes('auth_group_permissions')) return ids.map(access_group_id => ({ access_group_id, id: 'documents.read', label: 'Read documents' }));
        if (sql.includes('auth_group_policies')) return ids.map((access_group_id, i) => ({ access_group_id, id: 'policy-' + i, permission_id: 'documents.read',
          effect: i ? 'deny' : 'allow', condition_json: i ? { resource_field: 'blocked', value_source: 'literal', value: true, operator: 'equals' } : { resource_field: 'ownerId', user_field: 'id' } }));
        // No extra permissions from a streaming group type or given to the account directly.
        if (/streaming_(?:group_type|user)_permissions/.test(sql)) return [];
        // The default permissions are installed and this account already has its groups.
        if (/FROM "(?:auth_permissions|auth_user_bootstrap)"/.test(sql)) return [{ present: 1 }];
        throw new Error(`Unexpected query: ${sql}`);
      },
    };
  },
};
mock.module('../server/src/services/database.js', { namedExports: { getActiveDatabaseConnectionOptions: () => target } });
mock.module('../server/src/repositories/postgresRuntime.js', { namedExports: { getPostgresRuntime: async () => db } });
const { effectiveAccessFor, hasAccess } = await import('../server/src/services/authorizationService.js');

test('permission reads are batched and memoized only inside their request', async () => {
  const user = { id: 'staff-a', role: 'staff' };
  // Prime only the read-only authorization availability check.
  await effectiveAccessFor(user);
  queries = 0;
  await withRequestScope({}, {}, async () => {
    const results = await Promise.all([effectiveAccessFor(user), effectiveAccessFor(user)]);
    assert.equal(results[0], results[1]);
    assert.equal(queries, 6, 'one membership read plus five batched access reads');
  });
  const results = await Promise.all(['staff-a','staff-b'].map(id => withRequestScope({}, {}, () => effectiveAccessFor({ id, role: 'staff' }))));
  assert.notEqual(results[0].groups[0].id, results[1].groups[0].id);
});
test('batched access retains owner restrictions and deny precedence across groups', async () => {
  const user = { id: 'staff-a', role: 'staff' };
  assert.equal(await hasAccess(user, 'documents.read', { ownerId: 'staff-a', blocked: false }), true);
  assert.equal(await hasAccess(user, 'documents.read', { ownerId: 'staff-b', blocked: false }), false);
  assert.equal(await hasAccess(user, 'documents.read', { ownerId: 'staff-a', blocked: true }), false);
});
