import fs from 'node:fs/promises';
import { randomBytes, randomUUID } from 'node:crypto';
import dotenv from 'dotenv';
import { identifier } from './catalog.js';
import { databaseInstance,databaseOperations,withMigrationLock } from './maintenance.js';
import { sqlNotNull,sqlNow,sqlText,tableRepository } from './tableRepository.js';
import { hashPassword } from '../services/passwordHashing.js';
import { validatePasswordForStorage } from '../services/passwordPolicy.js';
import { generateTotpSecret,encryptMfaSecret,decryptMfaSecret,generateRecoveryCodes,hashRecoveryCode } from '../services/mfa.js';
import { CredentialVault } from '../integrationHub/security.js';
import { encryptInitialAdminPassword } from './firstAdminSetup.js';

export async function saveLocalEnvironment(values) {
  const file='.env.development.local';let text=await fs.readFile(file,'utf8').catch(error=>{if(error.code==='ENOENT')return '';throw error;});
  for(const [key,value] of Object.entries(values)) {
    if(!/^[A-Z][A-Z0-9_]*$/.test(key)||typeof value!=='string')throw new Error('Environment entries need a valid name and string value.');
    const delimiter=!value.includes("'")?"'":!value.includes('`')?'`':null;
    if(!delimiter)throw new Error('This value requires direct secret-store configuration because it contains both supported literal delimiters.');
    const entry=key+'='+delimiter+value+delimiter;
    const pattern=new RegExp('^'+key+'=.*$','m');
    text=pattern.test(text)?text.replace(pattern,()=>entry):text.trimEnd()+'\n'+entry+'\n';
    process.env[key]=value;
  }
  await fs.writeFile(file,text,{mode:0o600});
}
export async function configureFreshInstallation(client) {
  const existing=dotenv.parse(await fs.readFile('.env.development.local'));
  const identity=await databaseInstance(client);
  if(!identity)throw new Error('Initialize the database before configuring bootstrap settings.');
  const saved=(await tableRepository(client,'system_settings').findOne({select:[sqlText`count(*)::int AS count`],where:sqlText`jsonb_exists(value::jsonb,'encrypted')`})).count;
  if(!existing.SETTINGS_ENCRYPTION_KEY&&saved)throw new Error('Existing encrypted settings require their original key; no replacement was generated.');
  const values={DATABASE_INSTANCE_ID:identity};
  const usable=value=>typeof value==='string'&&value.length>=32&&!/SENSITIVE|replace-with|change-this|your-|fixture|example/i.test(value);
  if(!existing.SETTINGS_ENCRYPTION_KEY) {
    const fileKey=await fs.readFile('data/.settings-encryption-key','utf8').catch(()=>null);
    values.SETTINGS_ENCRYPTION_KEY=fileKey?.trim()||randomBytes(32).toString('base64');
  }
  if(!usable(existing.AUTH_SESSION_SECRET)&&!usable(existing.CMS_SESSION_SECRET)) {
    const accounts=await tableRepository(client,'users').find({select:['id','mfa_secret_encrypted'],where:{mfa_secret_encrypted:sqlNotNull}});
    const fresh=await databaseOperations(client).findOne({select:[sqlText`1`],where:sqlText`report->>'previousState'='empty'`,take:1});
    if(accounts.length&&!fresh)throw new Error('Existing MFA secrets require their original signing/encryption key.');
    const decoded=accounts.map(account=>({...account,secret:decryptMfaSecret(account.mfa_secret_encrypted)}));
    values.AUTH_SESSION_SECRET=randomBytes(48).toString('base64url');
    if(decoded.length&&!usable(existing.MFA_ENCRYPTION_KEY)) {
      values.MFA_ENCRYPTION_KEY=randomBytes(48).toString('base64url');
      const previous=process.env.MFA_ENCRYPTION_KEY;
      process.env.MFA_ENCRYPTION_KEY=values.MFA_ENCRYPTION_KEY;
      await client.query('BEGIN');
      try {for(const account of decoded)await tableRepository(client,'users').update({id:account.id},{mfa_secret_encrypted:encryptMfaSecret(account.secret),updated_at:sqlNow});await client.query('COMMIT');}
      catch(error){await client.query('ROLLBACK');if(previous===undefined)delete process.env.MFA_ENCRYPTION_KEY;else process.env.MFA_ENCRYPTION_KEY=previous;throw error;}
    }
  }
  if(!existing.CRON_SECRET)values.CRON_SECRET=randomBytes(40).toString('base64url');
  try{new CredentialVault(existing).keys();}catch{
    if(await tableRepository(client,'integration_installations').findOne({select:[sqlText`1`],where:{credential:sqlNotNull},take:1}))throw new Error('Existing integration credentials need their original vault keys; no replacement was generated.');
    values.INTEGRATION_VAULT_KEYS=JSON.stringify({'1':randomBytes(32).toString('base64')});values.INTEGRATION_VAULT_VERSION='1';
  }
  await saveLocalEnvironment(values);
  return {instance:identity,configured:Object.keys(values),file:'.env.development.local'};
}
export async function provisionInitialAdministrator(client,{name,email,projectRef,confirmed}) {
  if(!confirmed)throw new Error('Explicit --confirm-first-admin is required.');
  if(!name?.trim()||!/^\S+@\S+\.\S+$/.test(email||''))throw new Error('Provide the authorized operator name and email.');
  const password=randomBytes(36).toString('base64url')+'!Aa7';
  const passwordValidation=await validatePasswordForStorage(password);
  if(!passwordValidation.ok)throw new Error(passwordValidation.error);
  return withMigrationLock(client,async()=>{
    const exists=await client.query("SELECT id FROM users WHERE role IN ('admin','super_admin') LIMIT 1");
    if(exists.rowCount||await tableRepository(client,'getafe_administrator_setup').findOne({select:[sqlText`1`],take:1}))throw new Error('Initial administrator setup is already disabled; use existing account recovery.');
    const file='data/first-administrator-setup.json';
    await fs.mkdir('data',{recursive:true});
    const secret=generateTotpSecret(),recovery=generateRecoveryCodes();
    const issuer='Municipality of Getafe';
    const uri=`otpauth://totp/${encodeURIComponent(issuer+':'+email)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
    const setup={projectRef,name,email,passwordEncrypted:encryptInitialAdminPassword(password),authenticatorUri:uri,recoveryCodes:recovery,instructions:'The initial password is encrypted using the configured session secret. Keep this file private, use the authorized local verification scripts, then remove it after completing enrollment.'};
    await fs.writeFile(file,JSON.stringify(setup,null,2)+'\n',{mode:0o600,flag:'wx'});
    const id=randomUUID();
    await client.query('BEGIN');
    try {
      await tableRepository(client,'users').insert({id,name:name.trim(),email:email.trim().toLowerCase(),password:await hashPassword(password),role:'super_admin',created_at:sqlNow,updated_at:sqlNow,password_setup_required:true,mfa_enabled:true,mfa_secret_encrypted:encryptMfaSecret(secret),mfa_recovery_codes:JSON.stringify(recovery.map(code=>hashRecoveryCode(code)))});
      const group=await tableRepository(client,'auth_groups').findOne({select:['id'],where:{name:'System_Administrator'}});
      if(group)await tableRepository(client,'auth_user_groups').insert({user_id:id,group_id:group.id,created_at:sqlNow,created_by:'authorized-operator'});
      await tableRepository(client,'auth_user_bootstrap').insert({user_id:id,created_at:sqlNow});
      await tableRepository(client,'getafe_administrator_setup').insert({singleton:true,user_id:id});
      await tableRepository(client,'auth_audit_logs').insert({id:randomUUID(),actor_id:id,action:'INITIAL_ADMINISTRATOR_PROVISIONED',target_type:'user',target_id:id,new_value:JSON.stringify({name,email,mfaRequired:true,source:'authorized-operator-cli'}),correlation_id:randomUUID(),created_at:sqlNow});
      await client.query('COMMIT');
    }catch(error){await client.query('ROLLBACK');await fs.unlink(file).catch(()=>{});throw error;}
    return{id,name,email,mfaRequired:true,initialSetupDisabled:true,credentialFile:file};
  });
}

export async function provisionRuntimeRole(client,{projectRef}) {
  const identity=await databaseInstance(client);
  if(!identity)throw new Error('Database identity is missing.');
  const role='getafe_app_'+identity.replaceAll('-','').slice(0,10),quoted=identifier(role);
  const existing=await client.query('SELECT 1 FROM pg_roles WHERE rolname=$1',[role]);
  if(existing.rowCount) {
    const env=dotenv.parse(await fs.readFile('.env.development.local'));
    if(env.GETAFE_RUNTIME_ROLE===role){await ensureRuntimePrivileges(client,role);return{role,reused:true,unrestrictedDDL:false};}
    throw new Error('The runtime role already exists; recover its existing credentials or explicitly rotate them.');
  }
  const password=randomBytes(36).toString('base64url');
  const tables=(await client.query("SELECT tablename FROM pg_tables WHERE schemaname='public'")).rows;
  await client.query('BEGIN');
  try {
    await client.query(`CREATE ROLE ${quoted} LOGIN PASSWORD '${password}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS`);
    await ensureRuntimePrivileges(client,role,tables);
    await client.query('COMMIT');
  }catch(error){await client.query('ROLLBACK');throw error;}
  const env=dotenv.parse(await fs.readFile('.env.development.local'));
  const url=new URL(env.DIRECT_DATABASE_URL||env.DATABASE_URL);url.username=role+'.'+projectRef;url.password=password;
  await saveLocalEnvironment({DATABASE_URL:url.toString(),DATABASE_INSTANCE_ID:identity,GETAFE_RUNTIME_ROLE:role});
  return{role,unrestrictedDDL:false,connectionFile:'.env.development.local'};
}

export async function ensureRuntimePrivileges(client,role,providedTables) {
  if(!/^getafe_app_[a-f0-9]{10}$/.test(role||''))throw new Error('Unexpected runtime role.');
  const quoted=identifier(role);
  const tables=providedTables||(await client.query("SELECT tablename FROM pg_tables WHERE schemaname='public'")).rows;
  const existing=new Set((await client.query("SELECT tablename FROM pg_policies WHERE schemaname='public' AND policyname='getafe_backend'")).rows.map(row=>row.tablename));
  const policies=tables.filter(({tablename})=>!existing.has(tablename)).map(({tablename})=>`CREATE POLICY getafe_backend ON public.${identifier(tablename)} TO ${quoted} USING(TRUE) WITH CHECK(TRUE)`);
  if(policies.length)await client.query(policies.join(';'));
  await client.query(`GRANT USAGE ON SCHEMA public,portal_api,extensions TO ${quoted};GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO ${quoted};GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO ${quoted};GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO ${quoted};REVOKE INSERT,UPDATE,DELETE ON schema_migrations,getafe_database_identity,getafe_administrator_setup FROM ${quoted};REVOKE UPDATE,DELETE ON getafe_database_operations,audit_logs,auth_audit_logs,integration_audit,ai_audit_logs FROM ${quoted}`);
  const owner=(await client.query('SELECT current_user AS name')).rows[0]?.name;
  if(!owner)throw new Error('Could not determine the migration role for default runtime grants.');
  const ownerIdentifier=identifier(owner);
  await client.query(`ALTER DEFAULT PRIVILEGES FOR ROLE ${ownerIdentifier} IN SCHEMA public GRANT SELECT,INSERT,UPDATE,DELETE ON TABLES TO ${quoted};ALTER DEFAULT PRIVILEGES FOR ROLE ${ownerIdentifier} IN SCHEMA public GRANT USAGE,SELECT ON SEQUENCES TO ${quoted};ALTER DEFAULT PRIVILEGES FOR ROLE ${ownerIdentifier} IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO ${quoted}`);
  await client.query(`ALTER POLICY getafe_backend ON getafe_database_operations WITH CHECK(state='requested' AND operation IN ('repair','seed','rebuild-derived','reconcile','migrate'))`);
  if(tables.some(({tablename})=>tablename==='school_audit'))await client.query(`REVOKE UPDATE,DELETE ON school_audit FROM ${quoted}`);
}
