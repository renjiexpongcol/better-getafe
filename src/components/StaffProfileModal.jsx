import { useRef, useState } from 'react'
import { Button, FormActions } from '@getafe/ui'
import { useEservice, esApi, Feedback } from './EserviceUI'
import { routeRequest } from '../services/routeRequests'
import { MetadataList } from './ui/Primitives'
import { roleLabels } from './roleLabels'
import ModalDialog from './ModalDialog'
import ModalFrame from './ModalFrame'
import './StaffOperations.css'

const fields = [['name', 'Name'], ['email', 'Email'], ['eid', 'Employee ID'], ['department', 'Department'], ['position', 'Position']]

export default function StaffProfileModal({ role, onClose, returnFocusRef }) {
  const state = useEservice(signal => routeRequest('/api/staff/me', { signal, scope: 'staff:self' }), [])
  const [phone, setPhone] = useState(null), [busy, setBusy] = useState(false), [notice, setNotice] = useState('')
  const pending = useRef(false)
  const profile = state.data
  const save = async event => {
    event.preventDefault()
    if (pending.current || !profile) return
    pending.current = true
    setBusy(true); setNotice(''); state.setError('')
    try {
      await esApi('/staff/me', 'PATCH', { phone: phone ?? profile.phone ?? '' })
      if (await state.refresh()) setPhone(null)
      setNotice('Contact number updated.')
    } catch (error) { state.setError(error.message) } finally { pending.current = false; setBusy(false) }
  }
  return <ModalDialog labelledBy="staff-profile-title" describedBy="staff-profile-description" busy={busy} returnFocusRef={returnFocusRef} onClose={onClose}>
    <ModalFrame as="form" className="staff-profile-modal" onSubmit={save}
      header={<div><h2 id="staff-profile-title">My profile</h2><p id="staff-profile-description">Your employee identity and contact details.</p></div>}
      footer={profile && <FormActions primary={<Button type="submit" busy={busy}>Save contact number</Button>}/>}>
      <Feedback loading={state.loading && !profile} error={state.error} notice={notice}/>
      {profile && <>
        <MetadataList items={[...fields.map(([key, label]) => ({ label, value: profile[key] || 'Not assigned' })), { label: 'Role', value: roleLabels[role] || role || 'Not assigned' }]}/>
        <p className="staff-profile-note">Employee identity and department assignments are maintained by your administrator.</p>
        <label htmlFor="staff-profile-phone">Contact number<input id="staff-profile-phone" type="tel" autoComplete="tel" maxLength={32} disabled={busy} value={phone ?? profile.phone ?? ''} onChange={event => { setPhone(event.target.value); setNotice('') }}/></label>
      </>}
    </ModalFrame>
  </ModalDialog>
}
