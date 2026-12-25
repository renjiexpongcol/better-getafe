import { useCallback, useEffect, useRef, useState } from 'react'
import { Copy, Eye, EyeOff, KeyRound, Link2, Radio, RefreshCw, Settings, Square, Users } from 'lucide-react'
import { requestJson } from '../services/apiTransport'
import './LiveStreaming.css'

// "Go Live" in the style of Facebook Live with streaming software: describe the
// broadcast, press Stream now, paste the server and key into OBS (or any RTMPS
// encoder), and the page switches to LIVE as soon as Cloudflare receives video.
const audiences = [
  ['public', 'Public', 'Anyone can watch on the Live page'],
  ['unlisted', 'Unlisted', 'Only people with the link can watch'],
  ['private', 'Staff only', 'Not shown to residents'],
]
const blankForm = { title: '', description: '', visibility: 'public', teamId: '' }
const elapsedSince = start => {
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(start).getTime()) / 1000))
  const h = Math.floor(seconds / 3600), m = Math.floor(seconds % 3600 / 60), s = seconds % 60
  return `${h ? `${h}:` : ''}${String(m).padStart(h ? 2 : 1, '0')}:${String(s).padStart(2, '0')}`
}
const post = (path, body = {}, headers = {}) => requestJson(path, { method: 'POST', headers, body: JSON.stringify(body) })

export default function GoLiveStudio({ user, dashboard, teams = [], onChanged, onOpenSetup }) {
  const config = dashboard?.configuration
  const [form, setForm] = useState(() => ({ ...blankForm, visibility: config?.default_visibility || 'public' }))
  const [broadcast, setBroadcast] = useState(dashboard?.activeBroadcast || null)
  const [credential, setCredential] = useState(null)
  const [showKey, setShowKey] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [statusError, setStatusError] = useState('')
  const [, setTick] = useState(0)
  const pollFailures = useRef(0)

  useEffect(() => { setBroadcast(dashboard?.activeBroadcast || null) }, [dashboard?.activeBroadcast])
  const administrator = ['admin', 'super_admin'].includes(user?.role)
  const can = permission => administrator || Boolean(user?.permissions?.includes(permission))
  const allowed = can('streaming.broadcasts.create') && can('streaming.broadcasts.operate') && can('streaming.credentials.view')
  const ready = Boolean(config?.is_active && config?.cloudflare_live_input_id && (config?.customer_code || (config?.accountConfigured && config?.tokenConfigured)))
  const activeTeams = teams.filter(team => team.is_active !== false)
  const live = broadcast && !broadcast.restricted && ['preparing', 'live', 'interrupted'].includes(broadcast.status)

  // Follow the broadcast until it ends: quickly while waiting for the encoder,
  // more slowly once live. Webhooks may also move it; this keeps the screen honest.
  useEffect(() => {
    if (!live) return undefined
    let stopped = false, timer
    const check = async () => {
      try {
        const result = await post(`/admin/streaming/broadcasts/${encodeURIComponent(broadcast.id)}/refresh-status`)
        if (stopped) return
        pollFailures.current = 0
        setStatusError('')
        setBroadcast(current => current && current.id === result.item.id ? { ...current, ...result.item } : current)
        if (!['preparing', 'live', 'interrupted'].includes(result.item.status)) { onChanged?.(); return }
      } catch (issue) {
        if (stopped) return
        pollFailures.current += 1
        if (pollFailures.current >= 3) setStatusError(issue.message || 'Live status could not be checked.')
      }
      timer = window.setTimeout(check, broadcast.status === 'live' ? 15000 : 5000)
    }
    timer = window.setTimeout(check, 2500)
    return () => { stopped = true; window.clearTimeout(timer) }
  }, [live, broadcast?.id, broadcast?.status, onChanged])
  useEffect(() => {
    if (broadcast?.status !== 'live') return undefined
    const timer = window.setInterval(() => setTick(value => value + 1), 1000)
    return () => window.clearInterval(timer)
  }, [broadcast?.status])

  const run = async work => {
    if (busy) return
    setBusy(true); setError(''); setNotice('')
    try { await work() } catch (issue) { setError(issue.message || 'That did not work. Try again.') } finally { setBusy(false) }
  }
  const streamNow = event => {
    event.preventDefault()
    return run(async () => {
      const body = { ...form, teamId: form.teamId || (activeTeams.length === 1 ? activeTeams[0].id : '') }
      const result = await post('/admin/streaming/go-live', body, { 'Idempotency-Key': crypto.randomUUID() })
      setBroadcast(result.item)
      setCredential(result.credential)
      setShowKey(false)
      setForm({ ...blankForm, visibility: config?.default_visibility || 'public' })
      setNotice(result.resumed ? 'You already have a broadcast in progress. It is shown below.' : result.published === false && body.visibility !== 'private' ? 'Your broadcast is ready. A publisher must publish it before residents can see it.' : 'Your broadcast is ready. Start streaming in your software to go live.')
      onChanged?.()
    })
  }
  const loadKey = () => run(async () => { const result = await requestJson('/streaming/credentials/persistent'); setCredential(result.credential) })
  const rotateKey = () => {
    if (!credential?.id || !window.confirm('Reset the stream key? Your streaming software will disconnect until you paste the new key.')) return
    return run(async () => { const result = await post(`/admin/streaming/credentials/${encodeURIComponent(credential.id)}/rotate`); setCredential(result.credential); setNotice('Stream key reset. Paste the new key into your streaming software.') })
  }
  const endLive = () => {
    if (!window.confirm(broadcast.status === 'live' ? 'End this live video? Stop streaming in your software as well.' : 'Cancel this broadcast?')) return
    return run(async () => {
      const result = await post(`/admin/streaming/broadcasts/${encodeURIComponent(broadcast.id)}/end`)
      setBroadcast(null); setCredential(null)
      setNotice(result.item.status === 'processing' ? 'Live video ended. The recording will appear in Video Archives after Cloudflare processes it. Stop streaming in your software.' : 'Broadcast cancelled.')
      onChanged?.()
    })
  }
  const copy = async (value, label) => {
    try { await navigator.clipboard.writeText(value); setNotice(`${label} copied.`) } catch { setError('Clipboard access was blocked. Select the text and copy it manually.') }
  }

  if (!allowed) return <section className="go-live-card"><h2><Radio size={20} />Go live</h2><p className="stream-state">Your account does not have permission to start broadcasts. Ask a streaming administrator to add you to a streaming group.</p></section>
  if (!ready) return <section className="go-live-card"><h2><Radio size={20} />Go live</h2><p className="stream-warning">Live streaming is not set up yet.</p>{onOpenSetup ? <button type="button" className="stream-button" onClick={onOpenSetup}><Settings size={16} />Open Streaming Setup</button> : <p className="stream-state">Ask a streaming administrator to finish Streaming Setup.</p>}</section>
  if (broadcast?.restricted) return <section className="go-live-card"><h2><Radio size={20} />Go live</h2><p className="stream-warning">“{broadcast.title}” is {broadcast.status === 'live' ? 'live now' : 'getting ready'}{broadcast.team_name ? ` by ${broadcast.team_name}` : ''}. You can go live after it ends.</p></section>

  if (live) {
    const playerUrl = config?.customer_code ? `https://customer-${config.customer_code}.cloudflarestream.com/${broadcast.live_input_id}/iframe?autoplay=true&muted=true` : null
    const shareUrl = broadcast.publication_status === 'published' && broadcast.visibility !== 'private' ? `${window.location.origin}/live/${encodeURIComponent(broadcast.slug)}` : null
    return <section className="go-live-studio" aria-labelledby="go-live-title">
      <div className="go-live-stage">
        {broadcast.status === 'live' && playerUrl
          ? <iframe src={playerUrl} title={`${broadcast.title} preview`} allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen />
          : <div className="go-live-waiting" role="status"><Radio size={34} /><strong>{broadcast.status === 'interrupted' ? 'Connection lost' : broadcast.status === 'live' ? 'You are live' : 'Waiting for your streaming software'}</strong><span>{broadcast.status === 'interrupted' ? 'Restart streaming in your software to resume.' : broadcast.status === 'live' ? 'Set the Cloudflare customer code in Streaming Setup to show a preview here.' : 'Paste the server and stream key into OBS, then select Start Streaming.'}</span></div>}
        <span className={`go-live-badge status-${broadcast.status}`}>{broadcast.status === 'live' ? <>LIVE · {broadcast.started_at ? elapsedSince(broadcast.started_at) : '0:00'}</> : broadcast.status === 'interrupted' ? 'RECONNECTING' : 'NOT LIVE YET'}</span>
      </div>
      <aside className="go-live-panel">
        <span className="live-eyebrow">{audiences.find(([id]) => id === broadcast.visibility)?.[1] || 'Broadcast'}{broadcast.team_name ? ` · ${broadcast.team_name}` : ''}</span>
        <h2 id="go-live-title">{broadcast.title}</h2>
        {notice && <p className="stream-notice" role="status">{notice}</p>}
        {error && <p className="stream-error" role="alert">{error}</p>}
        {statusError && <p className="stream-warning">{statusError}</p>}
        <div className="go-live-keys">
          <h3><KeyRound size={16} />Streaming software setup</h3>
          {credential ? <>
            <label>Server URL<span className="go-live-copy"><input readOnly value={credential.server} onFocus={event => event.target.select()} /><button type="button" className="stream-button secondary" onClick={() => copy(credential.server, 'Server URL')}><Copy size={15} />Copy</button></span></label>
            <label>Stream key<span className="go-live-copy"><input readOnly type={showKey ? 'text' : 'password'} value={credential.streamKey} onFocus={event => event.target.select()} /><button type="button" className="stream-button secondary" aria-label={showKey ? 'Hide stream key' : 'Show stream key'} onClick={() => setShowKey(value => !value)}>{showKey ? <EyeOff size={15} /> : <Eye size={15} />}</button><button type="button" className="stream-button secondary" onClick={() => copy(credential.streamKey, 'Stream key')}><Copy size={15} />Copy</button></span></label>
            <p className="stream-help">Never share the stream key. Anyone with it can broadcast as the municipality. {can('streaming.credentials.rotate') && config?.tokenConfigured && <button type="button" className="stream-link-button" disabled={busy} onClick={rotateKey}>Reset key</button>}</p>
          </> : <button type="button" className="stream-button secondary" disabled={busy} onClick={loadKey}><KeyRound size={15} />Show server and stream key</button>}
          <ol className="stream-obs-steps"><li>In OBS open <strong>Settings → Stream</strong> and choose <strong>Custom</strong>.</li><li>Paste the server URL and stream key, then select <strong>Apply</strong>.</li><li>Select <strong>Start Streaming</strong>. This page switches to LIVE automatically.</li></ol>
        </div>
        <div className="stream-actions">
          {shareUrl && <button type="button" className="stream-button secondary" onClick={() => copy(shareUrl, 'Viewer link')}><Link2 size={15} />Copy viewer link</button>}
          <button type="button" className="stream-button go-live-end" disabled={busy} onClick={endLive}><Square size={15} />{broadcast.status === 'preparing' && !broadcast.started_at ? 'Cancel broadcast' : 'End live video'}</button>
        </div>
      </aside>
    </section>
  }

  return <form className="go-live-card" onSubmit={streamNow} aria-labelledby="go-live-setup-title">
    <h2 id="go-live-setup-title"><Radio size={20} />Go live</h2>
    {notice && <p className="stream-notice" role="status">{notice}</p>}
    {error && <p className="stream-error" role="alert">{error}</p>}
    <label>Title<input maxLength="240" value={form.title} placeholder="Live from Getafe" onChange={event => setForm({ ...form, title: event.target.value })} /></label>
    <label>Description<textarea maxLength="5000" rows="3" value={form.description} placeholder="What is this broadcast about?" onChange={event => setForm({ ...form, description: event.target.value })} /></label>
    <fieldset className="go-live-audience"><legend>Who can watch</legend>{audiences.map(([id, label, hint]) => <label key={id} className={form.visibility === id ? 'selected' : ''}><input type="radio" name="go-live-audience" value={id} checked={form.visibility === id} onChange={() => setForm({ ...form, visibility: id })} /><span><strong>{label}</strong><small>{hint}</small></span></label>)}</fieldset>
    {activeTeams.length > 1 && <label><span><Users size={15} /> Streaming team</span><select required value={form.teamId} onChange={event => setForm({ ...form, teamId: event.target.value })}><option value="">Choose a team</option>{activeTeams.map(team => <option key={team.id} value={team.id}>{team.name}</option>)}</select></label>}
    {!activeTeams.length && <p className="stream-warning">{administrator ? 'Create a streaming team first, then go live for that team.' : 'You need to be on an active streaming team to go live.'}</p>}
    <button className="stream-button go-live-start" disabled={busy || !activeTeams.length}>{busy ? <RefreshCw size={18} className="spin" /> : <Radio size={18} />}Stream now</button>
    <p className="stream-help">You will get a server URL and stream key for OBS or any streaming app. The broadcast goes live when your software connects{config?.recording_enabled !== false ? ' and is recorded automatically' : ''}.</p>
  </form>
}
