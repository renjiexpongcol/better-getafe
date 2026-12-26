import { useCallback, useEffect, useState } from 'react';
import { Copy, KeyRound, Plus, RotateCw, ShieldCheck } from 'lucide-react';
import { requestJson } from '../services/apiTransport.js';
import useConfirmationDialog from './useConfirmationDialog'
import ModalDialog from './ModalDialog'
import ModalFrame from './ModalFrame'
import { Button, FormActions } from '@getafe/ui'

const base = '/api/admin/api-keys';
const scopes = [['employees.read', 'Read employee records'], ['departments.read', 'Read department names']];
const stamp = value => value ? new Date(value).toLocaleString('en-PH', { timeZone: 'Asia/Manila' }) : 'Never';

export default function AdminApiKeys({ permissions = [] }) {
  const [keys, setKeys] = useState([]), [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [dialog, setDialog] = useState(null), [form, setForm] = useState({ name: '', description: '', scopes: ['employees.read'], expiresAt: '', ipAllowlist: '' });
  const [copyState, setCopyState] = useState('');
  const { confirm, confirmationDialog } = useConfirmationDialog({ busy })
  const canManage = permissions.includes('integrations.api_keys.manage');
  const canView = permissions.includes('integrations.api_keys.view') || canManage;
  const load = useCallback(async () => { try { setKeys(await requestJson(base)); setError(''); } catch (failure) { setError(failure.message); } finally { setLoading(false); } }, []);
  useEffect(() => { if (canView) load(); else setLoading(false); }, [canView, load]);
  const run = async work => { setBusy(true); setError(''); setNotice(''); try { await work(); await load(); } catch (failure) { setError(failure.message); } finally { setBusy(false); } };
  const openCreate = () => { setError(''); setForm({ name: '', description: '', scopes: ['employees.read'], expiresAt: '', ipAllowlist: '' }); setDialog({ kind: 'create' }); };
  const create = event => { event.preventDefault(); run(async () => { const result = await requestJson(base, { method: 'POST', body: JSON.stringify({ ...form, ipAllowlist: form.ipAllowlist.split(/[\n,]+/).map(value => value.trim()).filter(Boolean) }) }); setCopyState(''); setDialog({ kind: 'secret', secret: result.secret, name: result.name }); setNotice('API key created. Copy the secret now; it will not be shown again.'); }); };
  const issueReplacement = key => run(async () => { const result = await requestJson(`${base}/${key.id}/rotate`, { method: 'POST', body: '{}' }); setCopyState(''); setDialog({ kind: 'secret', secret: result.secret, name: result.name }); setNotice('API key rotated. The previous secret is no longer valid.'); });
  // Rotating stops the current secret at once, so ask first like revoking does.
  const rotate = async key => {
    if (await confirm({
      title: 'Rotate API key?',
      description: `The current secret for “${key.name}” will stop working immediately. The connected system needs the new secret.`,
      confirmLabel: 'Rotate key',
    })) await issueReplacement(key)
  }
  const copySecret = async () => {
    try { await navigator.clipboard.writeText(dialog.secret); setCopyState('Secret copied.') }
    catch { setCopyState('The secret could not be copied. Select it and copy it yourself.') }
  }
  const revoke = async key => {
    await confirm({
      title: 'Revoke API key?',
      description: `External requests using “${key.name}” will stop immediately.`,
      confirmLabel: 'Revoke key',
      onConfirm: async () => {
        setBusy(true); setError(''); setNotice('')
        try { await requestJson(`${base}/${key.id}/revoke`, { method: 'POST', body: '{}' }); await load(); setNotice('API key revoked.') }
        finally { setBusy(false) }
      },
    })
  }
  if (!canView) return null;
  return <section className="api-key-management" aria-busy={loading || busy}>
    <header className="hub-heading"><div><h2><KeyRound size={20} aria-hidden="true" />API access</h2><p>Issue scoped credentials for approved external systems.</p></div>{canManage && <button type="button" onClick={openCreate} disabled={busy}><Plus size={16} aria-hidden="true" />Create API key</button>}</header>
    {error && !dialog && <p className="hub-error" role="alert">{error}</p>}<p className="hub-notice" role="status">{notice}</p>
    {loading ? <p role="status">Loading API keys…</p> : <div className="hub-table"><table><caption>Registered API clients</caption><thead><tr><th scope="col">Application</th><th scope="col">Scopes</th><th scope="col">Status</th><th scope="col">Last used</th><th scope="col">Actions</th></tr></thead><tbody>{keys.map(key => <tr key={key.id}><th scope="row"><strong>{key.name}</strong><small>{key.key_prefix}••••</small><small>Created {stamp(key.created_at)}</small></th><td>{(Array.isArray(key.scopes) ? key.scopes : []).join(', ')}</td><td><span className={`hub-status ${key.enabled && !key.revoked_at ? 'hub-status-connected' : 'hub-status-disabled'}`}>{key.revoked_at ? 'revoked' : key.enabled ? 'active' : 'disabled'}</span></td><td>{stamp(key.last_used_at)}</td><td><div className="hub-actions">{canManage && !key.revoked_at && <><button type="button" disabled={busy} onClick={() => rotate(key)}><RotateCw size={14} aria-hidden="true" />Rotate</button><button type="button" disabled={busy} onClick={() => revoke(key)}>Revoke</button></>}</div></td></tr>)}</tbody></table>{!keys.length && <p>No external API keys have been issued.</p>}</div>}
    <div className="api-key-docs"><ShieldCheck size={18} aria-hidden="true" /><div><strong>Employee API</strong><p>Send your key as a Bearer token over HTTPS. Available scopes are enforced per key.</p><code>GET /api/v1/employees</code><code>GET /api/v1/employees/:id</code><code>GET /api/v1/external/departments</code></div></div>
    {dialog?.kind === 'create' && <ModalDialog themeClass="cms admin-portal" labelledBy="api-key-create-title" describedBy="api-key-create-description" busy={busy} onClose={() => setDialog(null)}>
      <ModalFrame className="api-key-dialog" header={<div><h2 id="api-key-create-title">Create API key</h2><p id="api-key-create-description">Secrets are generated securely and shown once.</p></div>} footer={<FormActions
        secondary={<Button variant="secondary" disabled={busy} onClick={() => setDialog(null)}>Cancel</Button>}
        primary={<Button variant="primary" busy={busy} loadingLabel="Generating…" type="submit" form="api-key-create-form">Generate secret</Button>}
      />}>
        <form id="api-key-create-form" onSubmit={create}>
          {error && <p className="hub-error" role="alert">{error}</p>}
          <label>Name<input required maxLength={120} value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} /></label>
          <label>Description<textarea maxLength={500} value={form.description} onChange={event => setForm({ ...form, description: event.target.value })} /></label>
          <fieldset><legend>Scopes</legend>{scopes.map(([value, label]) => <label key={value}><input type="checkbox" checked={form.scopes.includes(value)} onChange={event => setForm({ ...form, scopes: event.target.checked ? [...form.scopes, value] : form.scopes.filter(item => item !== value) })} />{label}</label>)}</fieldset>
          <label>Expires on (optional)<input type="date" value={form.expiresAt} onChange={event => setForm({ ...form, expiresAt: event.target.value || '' })} /></label>
          <label>IP allowlist (optional)<textarea placeholder="One address or CIDR per line" value={form.ipAllowlist} onChange={event => setForm({ ...form, ipAllowlist: event.target.value })} /></label>
        </form>
      </ModalFrame>
    </ModalDialog>}
    {dialog?.kind === 'secret' && <ModalDialog themeClass="cms admin-portal" labelledBy="api-key-secret-title" describedBy="api-key-secret-description" onClose={() => setDialog(null)}>
      <ModalFrame className="api-key-dialog" header={<div><h2 id="api-key-secret-title">Secret for {dialog.name}</h2><p id="api-key-secret-description">Copy this secret now. It cannot be recovered later.</p></div>} footer={<FormActions
        secondary={<Button variant="secondary" onClick={() => setDialog(null)}>Done</Button>}
        primary={<Button variant="primary" onClick={copySecret}><Copy size={15} aria-hidden="true" />Copy secret</Button>}
      />}>
        <code className="api-key-secret-value">{dialog.secret}</code>
        <p role="status">{copyState}</p>
      </ModalFrame>
    </ModalDialog>}
    {confirmationDialog}
  </section>;
}
