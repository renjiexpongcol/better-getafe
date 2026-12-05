import { PGlite } from '@electric-sql/pglite'
import express from 'express'
import { readFile } from 'node:fs/promises'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { installSchoolRoutes } from '../server/src/services/schoolRoutes.js'
import { createApiSecurityMiddleware, installApiRegistrationGuard } from '../server/src/services/apiRoutePolicy.js'

export async function schoolHarness({ runtimeRoles = false } = {}) {
  const db = new PGlite()
  const migration = await readFile(new URL('../database/migrations/postgresql/069_school_management.sql',import.meta.url),'utf8')
  if (runtimeRoles) await db.exec("CREATE ROLE authenticated; CREATE ROLE getafe_app_1111111111; ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT ON TABLES TO authenticated; CREATE TABLE getafe_database_identity(id uuid,singleton boolean); INSERT INTO getafe_database_identity VALUES ('11111111-1111-1111-1111-111111111111',TRUE)")
  await db.exec('BEGIN')
  await db.exec(migration)
  await db.exec('COMMIT')
  const identities = new Map()
  function identity(id, kind = 'portal', authenticatorVerified = false, iat = Date.now(), {
    role = kind === 'cms' ? 'super_admin' : 'resident', mfaEnabled = authenticatorVerified,
  } = {}) {
    identities.set(id,{
      session:{ id,kind,iat,authenticatorVerified,role },
      account:{ id,role,name:id,email:id + '@example.test',mfa_enabled:mfaEnabled },
    })
    return id
  }
  function identityFor(req) {
    return identities.get(req.headers['x-test-identity'])
  }
  let transaction = Promise.resolve()
  const pool = {
    async getConnection() {
      const previous = transaction
      let release
      transaction = new Promise(resolve => { release = resolve })
      await previous
      return {
        async beginTransaction() { await db.exec('BEGIN') },
        async execute(sql,params) {
          let index = 0
          const result = await db.query(sql.replace(/\?/g,() => '$' + ++index),params)
          return [result.rows]
        },
        async commit() { await db.exec('COMMIT') },
        async rollback() { await db.exec('ROLLBACK') },
        release,
      }
    },
  }
  const app = express()
  installApiRegistrationGuard(app)
  app.use(express.json({ limit:'100kb' }))
  app.use('/api',createApiSecurityMiddleware({
    authenticate:req => identityFor(req)?.session,
    isRevoked:async () => false,
    validateAccount:async req => {
      req.apiAccount = identityFor(req)?.account
      return Boolean(req.apiAccount)
    },
  }))
  installSchoolRoutes(app,async () => pool)
  app.use((error,_req,res,next) => {
    if (res.headersSent) return next(error)
    res.status(500).json({ error:error.message,code:error.code })
  })
  const server = app.listen(0,'127.0.0.1')
  await once(server,'listening')
  const base = 'http://127.0.0.1:' + server.address().port
  async function request(resource,{user,role,body,status = 200} = {}) {
    const response = await fetch(base + '/api/school/' + resource,{
      ...(body === undefined ? {} : {method:'POST',body:JSON.stringify(body)}),
      headers:{'Content-Type':'application/json',...(user ? {'X-Test-Identity':user} : {}),...(role ? {'X-School-Role':role} : {})},
    })
    const result = await response.json()
    assert.equal(response.status,status,resource + ' ' + JSON.stringify(result))
    return status === 200 ? result.data : result
  }
  return { db,base,identity,request,close:async () => { await new Promise(resolve => server.close(resolve)); await db.close() } }
}

export async function schoolScenario(harness) {
  const { identity,request } = harness
  const admin = identity('admin','cms',true)
  await request('bootstrap',{user:admin,body:{}})
  const adminRole = (await request('workspace',{user:admin})).role.id
  const asAdmin = (resource,body) => request(resource,{user:admin,role:adminRole,body})
  const roleData = await asAdmin('roles')
  const role = key => roleData.roles.find(item => item.key === key).id
  const department = (await asAdmin('departments',{name:'Academic services'})).id
  async function create(key,entity,name,extra = {}) {
    const user = identity(name,'portal',entity === 'administrator')
    const account = await asAdmin('accounts',{entity,name,email:name + '@example.test',roleId:role(key),departmentId:department,...extra})
    await request('activate',{user,body:{token:account.invitation.token}})
    return { user,role:role(key),id:account.id,invitation:account.invitation.token }
  }
  const registrar = await create('registrar','staff','registrar')
  const teacher = await create('teacher','teacher','teacher',{employeeId:'EMP-1',employmentStatus:'Active'})
  const outsider = await create('teacher','teacher','another-teacher',{employeeId:'EMP-2',employmentStatus:'Active'})
  const learner = await create('learner','learner','learner',{studentId:'STU-1'})
  const anotherLearner = await create('learner','learner','another-learner',{studentId:'STU-2'})
  const as = (actor,resource,body,status = 200) => request(resource,{user:actor.user,role:actor.role,body,status})
  const term = (await as(registrar,'catalog',{type:'term',name:'First semester',academicYear:'2026–2027',startsOn:'2026-06-01',endsOn:'2026-10-31'})).id
  const section = (await as(registrar,'catalog',{type:'section',departmentId:department,gradeLevel:'Grade 10',name:'A'})).id
  const subject = (await as(registrar,'catalog',{type:'subject',code:'MATH10',name:'Mathematics'})).id
  const schoolClass = (await as(registrar,'catalog',{type:'class',termId:term,sectionId:section,subjectId:subject,schedule:'Monday 08:00',gradingPolicy:{Coursework:40,Exam:60}})).id
  await as(registrar,'catalog',{type:'assignment',classId:schoolClass,teacherId:teacher.id,advisory:true})
  await as(registrar,'enrollment',{learnerId:learner.id,termId:term,sectionId:section,status:'enrolled'})
  return { admin,adminRole,asAdmin,as,create,registrar,teacher,outsider,learner,anotherLearner,schoolClass,department,term,section,subject }
}
