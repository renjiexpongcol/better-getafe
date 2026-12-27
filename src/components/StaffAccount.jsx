import { useRef, useState } from 'react'
import { useEservice, esApi, Feedback } from './EserviceUI'
import { routeRequest } from '../services/routeRequests'
import { PageHeader, Button, MetadataList } from './ui/Primitives'
import { roleLabels } from './roleLabels'
import AuthenticatorSettings from './AuthenticatorSettings'
import PasswordChangeModal from './PasswordChangeModal'
import './StaffOperations.css'

export default function StaffAccount({module}) {
  return module==='profile'?<StaffProfile/>:<StaffSecurity/>
}
function StaffProfile() {
  const state=useEservice(signal=>routeRequest('/api/staff/me',{signal,scope:'staff:self'}),[])
  const [phone,setPhone]=useState(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),pending=useRef(false)
  const save=async event=>{
    event.preventDefault();if(pending.current)return;pending.current=true;setBusy(true);setNotice('');state.setError('')
    try{await esApi('/staff/me','PATCH',{phone:phone??state.data?.phone??''});await state.refresh();setNotice('Contact number updated.');setPhone(null)}catch(error){state.setError(error.message)}finally{pending.current=false;setBusy(false)}
  }
  const profile=state.data
  return <div className="staff-account-grid staff-profile">
    <PageHeader title="My profile" description="Your employee identity and contact details."/>
    <Feedback loading={state.loading} error={state.error} notice={notice}/>
    {profile&&<section className="staff-panel">
      <MetadataList items={['name','email','eid','department','position','role'].map(key=>({label:key==='eid'?'Employee ID':key.replace(/\b\w/g,c=>c.toUpperCase()),value:key==='role'?(roleLabels[profile[key]]||profile[key]):profile[key]||'Not assigned'}))}/>
      <form className="staff-profile-contact" onSubmit={save}>
        <label htmlFor="staff-profile-phone">Contact number<input id="staff-profile-phone" type="tel" autoComplete="tel" maxLength={32} disabled={busy} value={phone??profile.phone??''} onChange={event=>setPhone(event.target.value)}/></label>
        <Button type="submit" busy={busy}>Save contact number</Button>
      </form>
      <p className="staff-scope">Employee identity and department assignments are maintained by your administrator.</p>
    </section>}
  </div>
}
function StaffSecurity() {
  const sessions=useEservice(signal=>routeRequest('/api/auth/sessions',{signal,scope:'staff:self'}),[])
  const [passwordOpen,setPasswordOpen]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),pending=useRef(false),passwordButton=useRef(null)
  const action=async(task)=>{
    if(pending.current)return;pending.current=true;setBusy(true);setNotice('');sessions.setError('')
    try{await task()}catch(error){sessions.setError(error.message)}finally{pending.current=false;setBusy(false)}
  }
  return <div className="staff-account-grid"><PageHeader title="Account security" description="Manage your password, authenticator, and active sessions."/><Feedback notice={notice}/>
    <section className="staff-panel"><h2>Password</h2><Button ref={passwordButton} variant="outline" onClick={()=>setPasswordOpen(true)}>Change password</Button></section>
    <section className="staff-panel"><h2>Authenticator verification</h2><AuthenticatorSettings onChange={sessions.refresh}/></section>
    <section className="staff-panel"><h2>Active sessions</h2><Feedback loading={sessions.loading} error={sessions.error}/><Button variant="outline" onClick={sessions.refresh} disabled={sessions.loading}>Refresh sessions</Button><ul className="staff-history">{sessions.data?.sessions?.map(session=><li key={session.id}><div><strong>{session.current?'This session':'Other signed-in session'}</strong><p>Session {session.id.slice(0,8)}</p>{!session.current&&<Button variant="outline" busy={busy} onClick={()=>action(async()=>{await esApi(`/auth/sessions/${encodeURIComponent(session.id)}`,'DELETE',{});await sessions.refresh();setNotice('Session signed out.')})}>Sign out session</Button>}</div></li>)}</ul></section>
    <section className="staff-panel"><h2>Remembered browsers</h2>
      {sessions.data?.rememberedBrowsers?.length ? <ul className="staff-history">
        {sessions.data.rememberedBrowsers.map(browser => <li key={browser.id}><div>
          <strong>{browser.current ? 'This browser' : 'Remembered browser'}</strong>
          <p>Expires {new Date(browser.expiresAt).toLocaleString()}</p>
          <Button variant="outline" disabled={busy} onClick={() => action(async () => {
            await esApi(`/auth/remembered-browsers/${encodeURIComponent(browser.id)}`, 'DELETE', {})
            await sessions.refresh()
            setNotice('Remembered browser removed.')
          })}>Forget browser</Button>
        </div></li>)}
      </ul> : !sessions.loading && !sessions.error && <p>No remembered browsers.</p>}
    </section>
    {passwordOpen&&<PasswordChangeModal onClose={()=>{setPasswordOpen(false);sessions.refresh()}} returnFocusRef={passwordButton}/>}
  </div>
}
