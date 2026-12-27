import { useEffect,useState } from 'react'
import { securityFetch } from '../services/securityFetch.js'

const labels={repair:'Repair missing objects',migrate:'Apply pending migrations',seed:'Restore missing system records','rebuild-derived':'Rebuild available search data',reconcile:'Reconcile Azure metadata'}
async function request(body){
  const response=await securityFetch('/api/admin/settings/database-management',{credentials:'include',...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})})
  const result=await response.json().catch(()=>({}))
  // A schema check that finds problems answers 409 with its findings.
  if(body?.action==='validate'&&response.status===409&&result.state)return result
  if(!response.ok)throw new Error(result.error||'Database inspection is unavailable.')
  return result
}
// What the portal can do itself, and why not when it cannot.
function operatorReason(action,portal){
  if(!['migrate','seed'].includes(action))return 'This action always needs an operator.'
  if(!portal?.ready)return portal?.reason==='different_database'?'The update connection on the server belongs to another database.':'Applying updates from here is not switched on: the server has no update connection.'
  if(!portal.allowed)return 'Only a super administrator can apply updates from here.'
  if(portal.operatorOnly.length)return `${portal.operatorOnly.join(', ')} changes existing data structures.`
  return ''
}
export default function DatabaseManagementPanel(){
  const [report,setReport]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('')
  const [job,setJob]=useState(null)
  const [chosen,setAction]=useState(''),[mfa,setMfa]=useState(null),[code,setCode]=useState(''),[confirmed,setConfirmed]=useState(false)
  const action=chosen||(report?.pendingMigrations.length?'migrate':report?.missingObjects.length?'repair':report?.missingSystemRecords.length?'seed':'migrate')
  const reason=report?operatorReason(action,report.portal):'',runsHere=!reason
  const nothingToDo=action==='migrate'&&report?.pendingMigrations.length===0
  const inspect=async()=>{setBusy(true);setError('');try{setReport(await request())}catch(error){setError(error.message)}finally{setBusy(false)}}
  useEffect(()=>{let active=true;request().then(result=>{if(active)setReport(result)}).catch(error=>{if(active)setError(error.message)});securityFetch('/api/account/mfa',{credentials:'include'}).then(response=>response.ok?response.json():null).then(result=>{if(active)setMfa(result)}).catch(()=>{});return()=>{active=false}},[])
  const queue=async()=>{setBusy(true);setError('');setMessage('');try{const result=await request({action,code,confirmed});setJob(result);setMessage(result.message+(result.applied?.length?` Applied: ${result.applied.join(', ')}.`:''));setAction('');setCode('');setConfirmed(false);setReport(await request())}catch(error){setError(error.message);setCode('')}finally{setBusy(false)}}
  const exportReport=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));const link=document.createElement('a');link.href=url;link.download='database-health.json';link.click();URL.revokeObjectURL(url)}
  return <section className="settings-section" aria-labelledby="database-management-heading">
    <h2 id="database-management-heading">Database management</h2>
    <p>Check the database and apply the updates that come with a new release.</p>
    {error&&<p role="alert" className="settings-notice">{error}</p>}
    {message&&<p role="status" className="settings-notice">{message}</p>}
    {job?.command&&<details><summary>Operator execution command</summary><p>Run this in the configured operator checkout, then refresh the inspection to see completion.</p><code>{job.command}</code></details>}
    {!report&&!error&&<p role="status">Inspecting database…</p>}
    {report&&<>
      <dl className="database-health-grid">
        {[['Status',report.state],['Provider','Supabase PostgreSQL'],['Database identity',report.identity.instance||'Not initialized'],['Tables',report.tables],['Expected objects',report.expectedObjects??'Not verified'],['Existing objects',report.actualObjects],['Pending migrations',report.pendingMigrations.length],['Missing objects',report.missingObjects.length],['Missing system records',report.missingSystemRecords.length],['Discovered API handlers',report.discovery.handlers],['Verification',new Date(report.checkedAt).toLocaleString()]].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
      {report.lastOperation&&<p>Latest operation: {report.lastOperation.operation} — {report.lastOperation.state}. <small>{report.lastOperation.id}</small></p>}
      <div className="database-health-actions"><button type="button" className="settings-button secondary" disabled={busy} onClick={inspect}>{busy?'Checking…':'Inspect complete database'}</button><button type="button" className="settings-button secondary" disabled={busy} onClick={()=>request({action:'connection'}).then(result=>setMessage(result.connected?'Database connection verified.':'Database connection is unavailable.')).catch(error=>setError(error.message))}>Test connection</button><button type="button" className="settings-button secondary" disabled={busy} onClick={()=>request({action:'validate'}).then(result=>setMessage(`Schema validation: ${String(result.state).replaceAll('_',' ')}.${result.missingObjects?.length?` Missing objects: ${result.missingObjects.length}.`:''}${result.missingSystemRecords?.length?` Missing system records: ${result.missingSystemRecords.length}.`:''}`)).catch(error=>setError(error.message))}>Validate complete schema</button><button type="button" className="settings-button secondary" onClick={exportReport}>Export health report</button></div>
      {(report.missingObjects.length>0||report.schemaDrift.length>0)&&<details><summary>Schema findings</summary><ul>{[...report.missingObjects,...report.schemaDrift].map((item,index)=><li key={index}>{item.kind}: {item.table?`${item.table}.`:''}{item.name||'Access grants'}</li>)}</ul></details>}
      {report.missingSystemRecords.length>0&&<details><summary>Missing system records</summary><ul>{report.missingSystemRecords.map(item=><li key={`${item.table}.${item.key}`}>{item.table}: {item.key}</li>)}</ul></details>}
      {report.pendingMigrations.length>0&&<div className="database-pending-updates"><h3>{report.pendingMigrations.length===1?'1 update is waiting':`${report.pendingMigrations.length} updates are waiting`}</h3><ul>{report.pendingMigrations.map(version=><li key={version}><code>{version}</code></li>)}</ul></div>}
      <fieldset disabled={busy} className="database-maintenance-request"><legend>{runsHere?'Apply updates':'Request maintenance'}</legend>
        <p>{nothingToDo?'No updates are waiting.':runsHere?'This runs now, on the database shown above. Each update is undone if it fails.':`${reason} You can record a signed request, which an operator then runs.`}</p>
        {mfa?.enabled===false&&<p role="note"><strong>Set up an authenticator first.</strong> Open the account menu, then My Account.</p>}
        <label>Maintenance action<select value={action} onChange={event=>setAction(event.target.value)}>{Object.entries(labels).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
        <label>Authenticator code<input type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" value={code} onChange={event=>setCode(event.target.value.replace(/\D/g,'').slice(0,6))}/></label>
        <label><input type="checkbox" checked={confirmed} onChange={event=>setConfirmed(event.target.checked)}/>I confirm this for the database shown above.</label>
        <button type="button" className={runsHere?'settings-button':'settings-button secondary'} disabled={!confirmed||code.length!==6||nothingToDo} onClick={queue}>{busy?'Working…':runsHere?(action==='migrate'?'Apply updates now':'Restore records now'):'Request maintenance'}</button>
      </fieldset>
    </>}
  </section>
}
