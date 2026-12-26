import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { requestJson } from '../services/apiTransport.js'
import { Link } from 'react-router-dom'
import { ROUTES } from '../routeRegistry'
import { Button, PageHeader } from './ui/Primitives'
import useConfirmationDialog from './useConfirmationDialog'
import './AdminNewsletter.css'

const base = '/api/admin/newsletter'
const tabs = ['Overview', 'Subscribers', 'Campaigns', 'Automations', 'Email Templates', 'Delivery Logs', 'Settings']
const automationLabels = {
  enabled: 'Enable newsletter system',
  require_verification: 'Require email verification',
  send_welcome: 'Automatically send welcome emails',
  send_announcements: 'Automatically send announcements',
  send_news: 'Automatically send news and updates',
  send_events: 'Automatically send upcoming events',
  send_emergency_advisories: 'Automatically send emergency advisories',
}
const stamp = value => value ? new Date(value).toLocaleString('en-PH', { timeZone: 'Asia/Manila' }) : '—'
const manilaDateTimeInput = date => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date).reduce((result, part) => ({ ...result, [part.type]: part.value }), {})
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`
}
const manilaDateTimeToIso = value => new Date(`${value}:00+08:00`).toISOString()

export default function AdminNewsletter({ canManageEmail = false }) {
  const [tab, setTab] = useState('Overview')
  const [overview, setOverview] = useState(null)
  const [settings, setSettings] = useState(null)
  const [subscribers, setSubscribers] = useState({ items: [], total: 0 })
  const [campaigns, setCampaigns] = useState([])
  const [templates, setTemplates] = useState([])
  const [deliveries, setDeliveries] = useState([])
  const [deliveryWorkerStatus, setDeliveryWorkerStatus] = useState('unknown')
  const [filter, setFilter] = useState({ search: '', status: '' })
  const [subscriberOffset, setSubscriberOffset] = useState(0)
  const [campaignForm, setCampaignForm] = useState({ title: '', excerpt: '', imageUrl: '', readUrl: '', scheduledAt: '' })
  const [templateKey, setTemplateKey] = useState('news')
  const [templateForm, setTemplateForm] = useState({ subject: '', heading: '', body: '' })
  const [preview, setPreview] = useState(null)
  const [testEmail, setTestEmail] = useState('')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [batchSize, setBatchSize] = useState(40)
  const { confirm, confirmationDialog } = useConfirmationDialog({ busy })
  const loadTurn = useRef(0)
  const templateEdited = useRef(false)

  const load = useCallback(async () => {
    // Only the newest request may update the screen; a slow earlier search or
    // tab must not replace it.
    const turn = ++loadTurn.current
    const fetchJson = async path => {
      const result = await requestJson(path)
      if (turn !== loadTurn.current) throw Object.assign(new Error('Superseded.'), { superseded: true })
      return result
    }
    setError('')
    try {
      if (tab === 'Overview') {
        const [stats, settingsData, campaignData] = await Promise.all([
          fetchJson(`${base}/overview`), fetchJson(`${base}/settings`), fetchJson(`${base}/campaigns?limit=8`),
        ])
        setOverview(stats); setSettings(settingsData.settings); setCampaigns(stats.recent || campaignData.items || [])
      } else if (tab === 'Subscribers') {
        const query = new URLSearchParams({ limit: '50', offset: String(subscriberOffset), search: filter.search, status: filter.status })
        setSubscribers(await fetchJson(`${base}/subscribers?${query}`))
      } else if (tab === 'Campaigns') {
        const [campaignData, settingsData] = await Promise.all([fetchJson(`${base}/campaigns`), fetchJson(`${base}/settings`)])
        setCampaigns(campaignData.items); setSettings(settingsData.settings)
      } else if (tab === 'Automations') {
        const result = await fetchJson(`${base}/settings`); setSettings(result.settings)
      } else if (tab === 'Settings') {
        const result = await fetchJson(`${base}/settings`); setSettings(result.settings); setBatchSize(Number(result.settings.batch_size || 40))
      } else if (tab === 'Email Templates') {
        const result = await fetchJson(`${base}/templates`); setTemplates(result.items)
      } else if (tab === 'Delivery Logs') {
        const result = await fetchJson(`${base}/deliveries?limit=100`); setDeliveries(result.items); setDeliveryWorkerStatus(result.worker?.emailStatus || 'unknown')
      }
    } catch (failure) { if (turn === loadTurn.current && !failure.superseded) setError(failure.message || 'Newsletter information could not be loaded.') }
  }, [tab, filter.search, filter.status, subscriberOffset])

  useEffect(() => { load() }, [load])
  useEffect(() => {
    // A refresh must not discard template text that has not been saved yet.
    if (templateEdited.current) return
    const item = templates.find(value => value.template_key === templateKey)
    if (item) setTemplateForm({ subject: item.subject_template, heading: item.heading_template, body: item.body_template })
  }, [templates, templateKey])

  const editTemplate = patch => { templateEdited.current = true; setTemplateForm(value => ({ ...value, ...patch })) }
  const selectTemplate = async key => {
    if (key === templateKey) return
    if (templateEdited.current && !await confirm({ title: 'Discard unsaved template changes?', description: 'Your changes to this email template have not been saved.', confirmLabel: 'Discard changes' })) return
    templateEdited.current = false
    setTemplateKey(key); setPreview(null)
  }

  const run = async (work, { reload = true } = {}) => {
    setBusy(true); setError(''); setNotice('')
    try { await work(); if (reload) await load() }
    catch (failure) { setError(failure.message || 'The newsletter action could not be completed.') }
    finally { setBusy(false) }
  }
  const saveSettings = patch => run(async () => {
    const result = await requestJson(`${base}/settings`, { method: 'PATCH', body: JSON.stringify(patch) })
    setSettings(result.settings); setNotice('Newsletter settings saved.')
  })
  const createCampaign = async event => {
    event.preventDefault()
    const scheduledAt = campaignForm.scheduledAt ? manilaDateTimeToIso(campaignForm.scheduledAt) : ''
    if (scheduledAt && new Date(scheduledAt).getTime() <= Date.now()) {
      setError('Choose a future delivery time in Philippine time.')
      setNotice('')
      return
    }
    if (!scheduledAt && !await confirm({ title: 'Send this campaign now?', description: `“${campaignForm.title}” will be emailed to every active, verified subscriber. To send it later, go back and choose a delivery time.`, confirmLabel: 'Send now', tone: 'default' })) return
    run(async () => {
      const payload = { ...campaignForm, scheduledAt }
      await requestJson(`${base}/campaigns`, { method: 'POST', body: JSON.stringify(payload) })
      setCampaignForm({ title: '', excerpt: '', imageUrl: '', readUrl: '', scheduledAt: '' })
      setNotice(campaignForm.scheduledAt ? 'Campaign scheduled.' : 'Campaign queued for delivery.')
    })
  }
  const cancelCampaign = async item => {
    if (!await confirm({ title: 'Cancel this campaign?', description: `“${item.title}” will not be sent to subscribers who have not received it yet. This cannot be undone.`, confirmLabel: 'Cancel campaign' })) return
    run(async () => { await requestJson(`${base}/campaigns/${item.id}/cancel`, { method: 'POST', body: '{}' }); setNotice('Campaign cancelled.') })
  }
  const selectedTemplate = useMemo(() => templates.find(item => item.template_key === templateKey), [templates, templateKey])
  const previewTemplate = () => run(async () => {
    const result = await requestJson(`${base}/templates/preview`, { method: 'POST', body: JSON.stringify({ templateKey, ...templateForm, title: 'Getafe municipal update', excerpt: 'A sample update from the Municipality of Getafe.', readUrl: window.location.origin + '/news' }) })
    setPreview(result.message)
  }, { reload: false })
  const sendTest = () => run(async () => {
    await requestJson(`${base}/test-email`, { method: 'POST', body: JSON.stringify({ email: testEmail, templateKey, ...templateForm, title: 'Getafe municipal update', excerpt: 'A sample update from the Municipality of Getafe.', readUrl: window.location.origin + '/news' }) })
    setNotice('Test email queued.')
  }, { reload: false })
  const processDeliveryQueue = () => run(async () => {
    const result = await requestJson(`${base}/deliveries/process`, { method: 'POST', body: '{}' })
    if (result.paused) setNotice('The delivery worker is paused because the email provider is unavailable. Check Admin settings → Email.')
    else if (result.sent || result.failed) setNotice(`Worker run finished: ${result.sent} sent, ${result.failed} failed.`)
    else if (deliveryWorkerStatus !== 'healthy') setNotice('The delivery worker is paused because the email provider is not ready. Check Admin settings → Email.')
    else setNotice('The delivery worker ran. Refresh shortly to see updated delivery statuses.')
  })

  return <section className="admin-newsletter">
    <PageHeader title="Newsletter Management" description="Manage verified subscribers, campaigns, automations, templates, and email delivery." actions={<Button onClick={load} disabled={busy}>Refresh</Button>} />
    <nav className="admin-newsletter-tabs" aria-label="Newsletter tools">{tabs.map(item => <button type="button" key={item} aria-current={tab === item ? 'page' : undefined} className={tab === item ? 'active' : ''} onClick={() => { setTab(item); setNotice(''); setError('') }}>{item}</button>)}</nav>
    {notice && <p className="admin-newsletter-notice" role="status">{notice}</p>}{error && <p className="admin-newsletter-error" role="alert">{error}</p>}

    {tab === 'Overview' && <>
      {!overview ? !error && <p role="status">Loading newsletter statistics…</p> : <div className="admin-newsletter-metrics">
        {[
          ['Active subscribers', overview.subscriptions?.active], ['Pending confirmation', overview.subscriptions?.pending],
          ['Emails delivered', overview.deliveries?.sent], ['Queued', overview.deliveries?.queued],
          ['Failed deliveries', overview.deliveries?.failed], ['Campaigns', overview.campaigns?.total],
        ].map(([label, value]) => <article key={label}><span>{label}</span><strong>{Number(value || 0).toLocaleString()}</strong></article>)}
      </div>}
      <section className="admin-newsletter-panel"><h2>Recent campaigns</h2><CampaignTable items={campaigns} /></section>
    </>}

    {tab === 'Subscribers' && <section className="admin-newsletter-panel">
      <div className="admin-newsletter-toolbar"><label>Search email<input type="search" value={filter.search} onChange={event => { setSubscriberOffset(0); setFilter(value => ({ ...value, search: event.target.value })) }} placeholder="name@example.com" /></label><label>Status<select value={filter.status} onChange={event => { setSubscriberOffset(0); setFilter(value => ({ ...value, status: event.target.value })) }}><option value="">All subscribers</option><option value="active">Active</option><option value="pending">Pending</option><option value="unsubscribed">Unsubscribed</option><option value="suppressed">Suppressed</option></select></label><a className="admin-newsletter-button" href={`${base}/subscribers/export`}>Export CSV</a></div>
      <p className="admin-newsletter-muted">{subscribers.total.toLocaleString()} subscriber records</p>
      <div className="admin-newsletter-table-wrap"><table><thead><tr><th>Email</th><th>Status</th><th>Added</th><th>Confirmed</th><th>Source</th><th>Manage</th></tr></thead><tbody>{subscribers.items.map(item => <tr key={item.id}><td>{item.email}</td><td><span className={`newsletter-status ${item.suppressed_at ? 'suppressed' : item.status}`}>{item.suppressed_at ? 'suppressed' : item.status}</span></td><td>{stamp(item.created_at)}</td><td>{stamp(item.confirmed_at)}</td><td>{item.source}</td><td><select aria-label={`Change status for ${item.email}`} disabled={busy} value={item.suppressed_at ? 'suppressed' : item.status} onChange={event => run(async () => { await requestJson(`${base}/subscribers/${encodeURIComponent(item.id)}`, { method: 'PATCH', body: JSON.stringify({ status: event.target.value }) }); setNotice('Subscriber status updated.') })}><option value="pending" disabled>pending</option><option value="active" disabled={Boolean(item.unsubscribed_at || item.status === 'unsubscribed' || (item.suppressed_at && item.suppression_reason !== 'administrator'))}>active</option><option value="unsubscribed">unsubscribed</option><option value="suppressed">suppressed</option></select></td></tr>)}</tbody></table>{!subscribers.items.length && <p className="admin-newsletter-empty">No subscribers match this filter.</p>}</div>
      <div className="admin-newsletter-pagination"><span>Showing {subscribers.total ? subscriberOffset + 1 : 0}–{Math.min(subscriberOffset + subscribers.items.length, subscribers.total)} of {subscribers.total.toLocaleString()}</span><button type="button" disabled={busy || subscriberOffset === 0} onClick={() => setSubscriberOffset(value => Math.max(0, value - 50))}>Previous</button><button type="button" disabled={busy || subscriberOffset + 50 >= subscribers.total} onClick={() => setSubscriberOffset(value => value + 50)}>Next</button></div>
    </section>}

    {tab === 'Campaigns' && <>
      <section className="admin-newsletter-panel"><h2>Create a campaign</h2><p className="admin-newsletter-muted">Send an update to active, verified subscribers. Leave the delivery time blank to send it right away.</p>
        <form className="admin-newsletter-campaign-form" onSubmit={createCampaign}>
          <label>Subject and title<input required maxLength={255} value={campaignForm.title} onChange={event => setCampaignForm(value => ({ ...value, title: event.target.value }))} /></label>
          <label>Short message<textarea required maxLength={4000} value={campaignForm.excerpt} onChange={event => setCampaignForm(value => ({ ...value, excerpt: event.target.value }))} /></label>
          <label>Featured image URL<input type="url" value={campaignForm.imageUrl} onChange={event => setCampaignForm(value => ({ ...value, imageUrl: event.target.value }))} placeholder="Optional HTTPS image URL" /></label>
          <label>Read more link<input type="url" value={campaignForm.readUrl} onChange={event => setCampaignForm(value => ({ ...value, readUrl: event.target.value }))} placeholder="Portal page link (optional)" /></label>
          <label>Schedule delivery (Philippine time)<input type="datetime-local" min={manilaDateTimeInput(new Date())} value={campaignForm.scheduledAt} onChange={event => setCampaignForm(value => ({ ...value, scheduledAt: event.target.value }))} /></label>
          <div className="admin-newsletter-form-actions"><button type="submit" disabled={busy}>{campaignForm.scheduledAt ? 'Schedule campaign' : 'Send campaign now'}</button></div>
        </form>
      </section>
      <section className="admin-newsletter-panel"><h2>Campaign history</h2><CampaignTable items={campaigns} busy={busy} onCancel={cancelCampaign} /></section>
    </>}

    {tab === 'Automations' && <section className="admin-newsletter-panel"><h2>Automation settings</h2><p className="admin-newsletter-muted">Turning an automation off preserves subscribers, campaigns, and delivery history.</p><div className="admin-newsletter-toggles">{Object.entries(automationLabels).map(([key, label]) => <label key={key}><span>{label}</span><input type="checkbox" checked={settings?.[key] === true} disabled={!settings || busy} onChange={event => saveSettings({ [key]: event.target.checked })} /></label>)}</div></section>}

    {tab === 'Settings' && <section className="admin-newsletter-panel"><h2>Delivery settings</h2><p className="admin-newsletter-muted">Newsletter emails use the portal’s configured email provider. Provider credentials remain in protected system settings.</p><div className="admin-newsletter-settings-row"><label htmlFor="newsletter-batch-size">Emails per worker batch <strong>{batchSize}</strong><input id="newsletter-batch-size" type="range" min="1" max="100" value={batchSize} onChange={event => setBatchSize(Number(event.target.value))} disabled={busy} /></label><button type="button" disabled={busy || batchSize === Number(settings?.batch_size || 40)} onClick={() => saveSettings({ batch_size: batchSize })}>Save batch size</button></div>{canManageEmail && <Link className="admin-newsletter-provider-link" to={ROUTES.admin.setting('email')}>Manage email provider settings <span aria-hidden="true">→</span></Link>}<p className="admin-newsletter-muted">Test email delivery from the Email Templates tab. Subscriber campaigns continue to use the same SMTP provider already configured for the portal.</p></section>}

    {tab === 'Email Templates' && <section className="admin-newsletter-panel"><h2>Email templates</h2><p className="admin-newsletter-muted">Use plain text and these fields: <code>{'{{title}}'}</code>, <code>{'{{excerpt}}'}</code>, and <code>{'{{portalName}}'}</code>. The portal footer and unsubscribe link are added automatically where required.</p>
      <div className="admin-newsletter-template-layout"><div className="admin-newsletter-template-list">{templates.map(item => <button type="button" key={item.template_key} className={templateKey === item.template_key ? 'active' : ''} onClick={() => selectTemplate(item.template_key)}>{item.label}</button>)}</div>
        {selectedTemplate && <form className="admin-newsletter-template-form" onSubmit={event => { event.preventDefault(); run(async () => { await requestJson(`${base}/templates/${templateKey}`, { method: 'PUT', body: JSON.stringify(templateForm) }); templateEdited.current = false; setNotice('Email template saved.') }) }}>
          <label>Subject<input required maxLength={255} value={templateForm.subject} onChange={event => editTemplate({ subject: event.target.value })} /></label>
          <label>Heading<input required maxLength={255} value={templateForm.heading} onChange={event => editTemplate({ heading: event.target.value })} /></label>
          <label>Message<textarea required maxLength={4000} rows={5} value={templateForm.body} onChange={event => editTemplate({ body: event.target.value })} /></label>
          <div className="admin-newsletter-form-actions"><button type="button" className="secondary" onClick={previewTemplate} disabled={busy}>Preview</button><button type="submit" disabled={busy}>Save template</button></div>
          <div className="admin-newsletter-test"><label>Send test to<input type="email" value={testEmail} onChange={event => setTestEmail(event.target.value)} placeholder="you@example.com" /></label><button type="button" disabled={busy || !testEmail} onClick={sendTest}>Send test email</button></div>
          {preview && <iframe className="admin-newsletter-preview" title="Email template preview" sandbox="" srcDoc={preview.html} />}
        </form>}
      </div>
    </section>}

    {tab === 'Delivery Logs' && <section className="admin-newsletter-panel"><div className="admin-newsletter-delivery-heading"><div><h2>Delivery history</h2><p className="admin-newsletter-muted">Email provider: <strong className={`newsletter-provider-status ${deliveryWorkerStatus}`}>{deliveryWorkerStatus}</strong></p></div><button type="button" className="admin-newsletter-process-button" disabled={busy || !deliveries.some(item => item.status === 'queued')} onClick={processDeliveryQueue}>{busy ? 'Processing…' : 'Process queued deliveries'}</button></div>{deliveryWorkerStatus !== 'healthy' && <p className="admin-newsletter-delivery-paused" role="status">Queued deliveries will remain pending until SMTP is configured and available. Check Admin settings → Email.</p>}<div className="admin-newsletter-table-wrap"><table><thead><tr><th>Recipient</th><th>Campaign</th><th>Status</th><th>Attempts</th><th>Queued</th><th>Sent</th><th>Action</th></tr></thead><tbody>{deliveries.map(item => <tr key={item.id}><td>{item.recipient_email}</td><td>{item.campaign_title || item.delivery_kind}</td><td><span className={`newsletter-status ${item.status}`}>{item.status}</span>{item.error_code && <small className="admin-newsletter-error-code">{item.error_code}</small>}</td><td>{item.attempts}</td><td>{stamp(item.queued_at)}</td><td>{stamp(item.sent_at)}</td><td>{item.status === 'failed' && <button type="button" disabled={busy} onClick={() => run(async () => { await requestJson(`${base}/deliveries/${item.id}/retry`, { method: 'POST', body: '{}' }); setNotice('Delivery queued for retry.') })}>Retry</button>}</td></tr>)}</tbody></table>{!deliveries.length && <p className="admin-newsletter-empty">No email deliveries yet.</p>}</div></section>}
    {confirmationDialog}
  </section>
}

function CampaignTable({ items = [], busy = false, onCancel }) {
  return <div className="admin-newsletter-table-wrap"><table><thead><tr><th>Campaign</th><th>Type</th><th>Status</th><th>Recipients</th><th>Delivered</th><th>Failed</th><th>Scheduled / sent</th>{onCancel && <th>Action</th>}</tr></thead><tbody>{items.map(item => <tr key={item.id}><td>{item.title}</td><td>{item.campaign_type}</td><td><span className={`newsletter-status ${item.status}`}>{item.status}</span></td><td>{Number(item.recipient_count || 0)}</td><td>{Number(item.delivered_count || 0)}</td><td>{Number(item.failed_count || 0)}</td><td>{stamp(item.scheduled_at || item.sent_at || item.created_at)}</td>{onCancel && <td>{['draft', 'scheduled', 'queued'].includes(item.status) && <button type="button" disabled={busy} onClick={() => onCancel(item)}>Cancel</button>}</td>}</tr>)}</tbody></table>{!items.length && <p className="admin-newsletter-empty">No campaigns have been created.</p>}</div>
}
