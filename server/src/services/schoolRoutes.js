import { accessReads, accessWrites, actorFor, entry, fail, fields, missing } from './schoolAccess.js';
import { academicReads, academicWrites } from './schoolAcademics.js';
import { staffReads, staffWrites } from './schoolStaffRecords.js';

const reads = { ...accessReads, ...academicReads, ...staffReads };
const writes = { ...accessWrites, ...academicWrites, ...staffWrites };
const lockKey = 87051126;

export async function schoolRequest(pool, method, resource, session, account, roleId, input) {
  if (!session || !account) throw fail(401,'Authentication required.');
  const writing = method === 'POST';
  const entryAction = writing && ['bootstrap','activate'].includes(resource);
  const workspace = method === 'GET' && resource === 'workspace';
  const actions = writing ? writes : reads;
  if (!entryAction && !workspace && !Object.hasOwn(actions,resource)) throw missing();

  const db = await pool.getConnection();
  try {
    await db.beginTransaction();
    // Serialize permission, assignment and grade writes against authorization checks.
    const lock = writing ? 'pg_advisory_xact_lock' : 'pg_advisory_xact_lock_shared';
    await db.execute('SELECT ' + lock + '(?::bigint)',[lockKey]);
    let data;
    if (entryAction) data = await entry(db,resource,session,account,input);
    else {
      const actor = await actorFor(db,session,account,roleId,workspace);
      if (!['class-record','academic-document','employee'].includes(resource) && !writing) fields(input);
      data = workspace ? {
        name:actor.full_name, id:actor.id, roles:actor.roles, role:actor.role,
        bootstrap:actor.bootstrap === true, activationAvailable:actor.activationAvailable === true,
        accessRequirement:actor.accessRequirement || null,
      } : await actions[resource](db,actor,input);
    }
    await db.commit();
    return data;
  } catch (error) {
    await db.rollback().catch(() => {});
    if (error.code === '23505') throw fail(409,'A matching school record already exists.');
    if (['23503','23514','22007','22008'].includes(error.code)) throw fail(422,'The selected records or values are invalid.');
    throw error;
  } finally {
    db.release();
  }
}

export function installSchoolRoutes(app, getPool) {
  const handler = method => async (req,res,next) => {
    try {
      const data = await schoolRequest(await getPool(),method,req.params.resource,req.apiSession,req.apiAccount,req.get('X-School-Role'),
        method === 'POST' ? req.body : req.query);
      res.json({ data });
    } catch (error) {
      if (error.status) return res.status(error.status).json({ error:error.message });
      next(error);
    }
  };
  app.get('/api/school/:resource',handler('GET'));
  app.post('/api/school/:resource',handler('POST'));
}
