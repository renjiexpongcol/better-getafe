import { useRef } from 'react'
import { Camera, KeyRound, LoaderCircle, ShieldCheck } from 'lucide-react'
import { Button } from '@getafe/ui'
import AuthenticatorSettings from '../../components/AuthenticatorSettings'
import ModalDialog from '../../components/ModalDialog'
import ModalFrame from '../../components/ModalFrame'
import SecureAdminAvatar from '../../components/SecureAdminAvatar'
import { roleLabels } from '../../components/roleLabels'
import './AdminAccountModal.css'

export default function AdminAccountModal({ user, avatar, onClose, onChangePassword, returnFocusRef, passwordButtonRef }) {
  const photoRef = useRef(null)
  const photoLabel = avatar.busy ? 'Uploading photo' : avatar.src ? 'Change photo' : 'Upload photo'
  const upload = event => {
    avatar.onUpload(event)
    // The photo uploads straight away, so closing must not ask about unsaved changes.
    event.target.dispatchEvent(new Event('reset'))
  }
  return <ModalDialog labelledBy="admin-account-title" returnFocusRef={returnFocusRef} themeClass="cms admin-portal" onClose={onClose}>
    <ModalFrame className="admin-account-modal" header={<h2 id="admin-account-title">My account</h2>}>
      <section className="admin-account-identity" aria-label="Profile">
        <div className="admin-account-avatar">
          <div className="admin-account-photo"><SecureAdminAvatar src={avatar.src} initials={avatar.initials} alt={`${user.name || 'Administrator'} profile`} onFailure={avatar.onFailure}/></div>
          <button type="button" className="admin-account-photo-button" aria-label={photoLabel} title={`${photoLabel} (JPG, PNG or WebP, up to 5 MB)`} aria-busy={avatar.busy} aria-disabled={avatar.busy} onClick={() => { if (!avatar.busy) photoRef.current?.click() }}>{avatar.busy ? <LoaderCircle size={16} aria-hidden="true"/> : <Camera size={16} aria-hidden="true"/>}</button>
          <input ref={photoRef} type="file" hidden aria-label="Profile photo" accept="image/jpeg,image/png,image/webp" onChange={upload} disabled={avatar.busy}/>
        </div>
        <div className="admin-account-name">
          <strong>{user.name || 'Administrator'}</strong>
          <span>{roleLabels[user.role] || user.role}</span>
          <dl className="admin-account-details">
            <div><dt>Employee ID</dt><dd>{user.eid || 'Not assigned'}</dd></div>
            <div><dt>Email</dt><dd>{user.email || 'Not available'}</dd></div>
          </dl>
          {avatar.error && <p role="alert">{avatar.error}</p>}
        </div>
      </section>
      <section aria-labelledby="admin-account-security-title">
        <h3 id="admin-account-security-title">Security</h3>
        <div className="admin-account-card admin-account-security">
          <div className="admin-account-item">
            <span className="admin-account-icon"><KeyRound size={19} aria-hidden="true"/></span>
            <div className="authenticator-settings-row">
              <div><h4>Password</h4><p>Use one you don’t use anywhere else.</p></div>
              <Button ref={passwordButtonRef} variant="outline" size="small" aria-label="Change password" onClick={onChangePassword}>Change</Button>
            </div>
          </div>
          <div className="admin-account-item">
            <span className="admin-account-icon"><ShieldCheck size={19} aria-hidden="true"/></span>
            <AuthenticatorSettings heading={<h4>Authenticator app</h4>}/>
          </div>
        </div>
      </section>
    </ModalFrame>
  </ModalDialog>
}
