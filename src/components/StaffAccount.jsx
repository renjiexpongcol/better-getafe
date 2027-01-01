import { useRef, useState } from 'react'
import { useEservice, esApi, Feedback } from './EserviceUI'
import { routeRequest } from '../services/routeRequests'
import { PageHeader, Button } from './ui/Primitives'
import AuthenticatorSettings from './AuthenticatorSettings'
import PasswordChangeModal from './PasswordChangeModal'
import './StaffOperations.css'

export default function StaffSecurity() {
  const sessions=useEservice(signal=>routeRequest('/api/auth/sessions',{signal,scope:'staff:self'}),[])
  const [passwordOpen,setPasswordOpen]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),pending=useRef(false),passwordButton=useRef(null)
  const action=async(task)=>{
    if(pending.current)return;pending.current=true;setBusy(true);setNotice('');sessions.setError('')
    try{await task()}catch(error){sessions.setError(error.message)}finally{pending.current=false;setBusy(false)}
  }
  return <div className="staff-account-grid"><PageHeader title="Account security" description="Manage your password, authenticator, and active sessions."/><Feedback notice={notice}/>
    <section className="staff-panel"><h2>Password</h2><Button ref={passwordButton} variant="outline" onClick={()=>setPasswordOpen(true)}>Change password</Button></section>
    <section className="staff-panel"><AuthenticatorSettings heading={<h2>Authenticator app</h2>} onChange={sessions.refresh}/></section>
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
