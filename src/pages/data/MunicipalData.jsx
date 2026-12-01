import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { lazy, Suspense } from 'react'
import { ArrowRight, ExternalLink, MapPin, Search, ShieldCheck, Users, Send } from 'lucide-react'
import { requestJson } from '../../services/apiTransport.js'
import './publicData.css'
import './MunicipalData.css'

const initial = { overview: null, barangays: [], sources: [] }
const MunicipalDataMap = lazy(() => import('../../components/MunicipalDataMap.jsx'))

export default function MunicipalData() {
  const [data, setData] = useState({ ...initial, maps: null })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [matches, setMatches] = useState([])
  const [form, setForm] = useState({ entityId: '', description: '', explanation: '', sourceUrl: '', name: '', email: '' })
  const [sending, setSending] = useState(false)
  const [submission, setSubmission] = useState(null)
  const [formError, setFormError] = useState('')

  const load = useCallback(async signal => {
    setLoading(true); setError('')
    try {
      const [overview, geography, sources, maps] = await Promise.all([
        requestJson('/api/public/municipal-data/overview', { signal }),
        requestJson('/api/public/geography/barangays?limit=100', { signal }),
        requestJson('/api/public/geography/sources', { signal }),
        requestJson('/api/public/municipal-data/maps', { signal }),
      ])
      setData({ overview, barangays: geography.items || [], sources: Array.isArray(sources) ? sources : [], maps })
    } catch (failure) { if (!signal?.aborted) setError(failure.message || 'Municipal data is temporarily unavailable.') }
    finally { if (!signal?.aborted) setLoading(false) }
  }, [])

  useEffect(() => { const controller = new AbortController(); load(controller.signal); return () => controller.abort() }, [load])
  useEffect(() => {
    if (search.trim().length < 2) { setMatches([]); return }
    const controller = new AbortController()
    const timer = setTimeout(() => requestJson(`/api/public/geography/search?q=${encodeURIComponent(search.trim())}&limit=8`, { signal: controller.signal }).then(result => setMatches(result.items || [])).catch(() => { if (!controller.signal.aborted) setMatches([]) }), 250)
    return () => { clearTimeout(timer); controller.abort() }
  }, [search])

  const submit = async event => {
    event.preventDefault(); setFormError(''); setSubmission(null)
    if (form.explanation.trim().length < 10) { setFormError('Add at least 10 characters explaining the correction.'); return }
    setSending(true)
    try {
      const result = await requestJson('/api/public/municipal-data/contributions', { method: 'POST', body: JSON.stringify({ category: 'barangay_information', entityId: form.entityId || null, proposedData: { description: form.description.trim() }, explanation: form.explanation.trim(), sourceUrls: form.sourceUrl.trim() ? [form.sourceUrl.trim()] : [], name: form.name.trim(), email: form.email.trim() }) })
      setSubmission(result); setForm({ entityId: '', description: '', explanation: '', sourceUrl: '', name: '', email: '' })
    } catch (failure) { setFormError(failure.message || 'Your contribution could not be submitted.') }
    finally { setSending(false) }
  }

  const overview = data.overview || {}
  const philAtlasFallback = data.sources.find(source => source.source_key === 'philatlas_reference' && source.fallbackForBarangays)
  const items = data.barangays.filter(item => !search || `${item.name} ${item.official_code || ''}`.toLowerCase().includes(search.toLowerCase()))

  return <main className="public-data-page municipal-data-page">
    <section className="data-intro"><div className="container"><p className="data-eyebrow">BETTER GETAFE · MUNICIPAL INFORMATION</p><h1>Municipal Data Hub</h1><p>Explore official geographic records and published information about Getafe, Bohol. Every published observation includes its source and release details.</p><div className="municipal-data-search"><Search size={18} aria-hidden="true"/><label className="sr-only" htmlFor="municipal-search">Search municipal records</label><input id="municipal-search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search barangays and geographic records"/><Link to="/data/datasets">Open Data catalog <ArrowRight size={15}/></Link></div></div></section>
    <section className="container data-section municipal-data-overview"><div className="municipal-data-summary"><div><p className="data-eyebrow">MUNICIPAL OVERVIEW</p><h2>{overview.municipality?.name || 'Getafe'}, {overview.municipality?.province || 'Bohol'}</h2><p>{overview.municipality?.region || 'Central Visayas'} · Philippines</p><span><MapPin size={15}/> PSGC {overview.municipality?.psgcCode || '0701226000'}</span></div><div className="municipal-data-count"><strong>{overview.barangayCount ?? data.barangays.length}</strong><span>Barangays in the local snapshot</span></div></div>
      {loading && <p role="status">Loading official and published municipal data…</p>}{error && <p className="municipal-data-error" role="alert">{error} <button type="button" onClick={() => { const controller = new AbortController(); load(controller.signal) }}>Retry</button></p>}
      {!!overview.limitations?.length && <p className="municipal-data-limitation"><ShieldCheck size={17}/>{overview.limitations[0]}</p>}
      {philAtlasFallback && <aside className="municipal-data-reference-fallback"><div><strong>Using PhilAtlas fallback data</strong><p>The PSA source is disabled or unavailable. Barangay names and available population figures now use the authorized PhilAtlas profile; PSGC codes are retained only when matched with the last verified directory.</p></div><a href={philAtlasFallback.source_url} target="_blank" rel="noreferrer">Open PhilAtlas source <ExternalLink size={14}/></a></aside>}
      <div className="municipal-data-barangays"><div className="section-heading"><div><p className="data-eyebrow">GEOGRAPHY</p><h2>Getafe barangays</h2></div><span>{items.length} records shown</span></div>{items.length ? <div className="barangay-link-grid">{items.map(item => <Link key={item.id || item.official_code} to={`/data/barangays/${encodeURIComponent(item.slug || String(item.name).toLowerCase().replace(/\s+/g, '-'))}`}><strong>{item.name}</strong><span>PSGC {item.official_code || 'Code not available'} <ArrowRight size={14}/></span></Link>)}</div> : !loading && <p>No matching barangay records were found.</p>}</div>
      <Suspense fallback={<p role="status">Loading geographic map…</p>}><MunicipalDataMap data={data.maps}/></Suspense>
      {overview.observations?.length > 0 && <section className="municipal-data-observations"><h2>Published municipal observations</h2>{overview.observations.map((row, index) => <article key={`${row.field_key}-${row.reference_period}-${index}`}><strong>{row.field_key.replaceAll('_',' ')}</strong><span>{typeof row.value === 'object' ? JSON.stringify(row.value) : String(row.value)}</span><small>{row.source_name} · {row.source_version} · {row.reference_period || 'Period not specified'}</small>{row.source_url && <a href={row.source_url} target="_blank" rel="noreferrer">View source <ExternalLink size={13}/></a>}</article>)}</section>}
    </section>
    <section className="container data-section municipal-data-sources"><div className="section-heading"><div><p className="data-eyebrow">DATA PROVENANCE</p><h2>Sources and attribution</h2></div></div><div className="municipal-data-source-grid">{data.sources.map(source => <article key={source.source_key}><h3>{source.name}</h3><p>{source.reuse_policy || source.license_name || 'Source attribution details'}</p><span>{source.reference_only ? 'Reference links only' : source.enabled ? source.source_key === 'philatlas_reference' ? 'Enabled as PSGC fallback' : 'Configured source' : 'Not enabled for ingestion'}</span>{source.source_url && <a href={source.source_url} target="_blank" rel="noreferrer">Visit source <ExternalLink size={13}/></a>}</article>)}</div><p className="municipal-data-attribution">When enabled and PSA PSGC is unavailable, barangay fallback data is attributed to PhilAtlas under the Municipality’s granted permission. Map data, where shown, is © OpenStreetMap contributors under ODbL 1.0.</p></section>
    <section className="container data-section municipal-contribution-section" id="contribute"><div className="section-heading"><div><p className="data-eyebrow">COMMUNITY REVIEW</p><h2><Users size={22}/>Suggest a correction</h2><p>Help improve municipal information. Submissions are reviewed before anything appears publicly.</p></div></div>
      {submission ? <div className="municipal-contribution-success" role="status"><ShieldCheck size={22}/><div><strong>Contribution received</strong><p>Your reference number is <b>{submission.reference_number}</b>. The municipal team will review it before publication.{submission.acknowledgementStatus === 'sent' ? ' We sent an acknowledgement to your email address.' : submission.acknowledgementStatus === 'failed' ? ' We could not send the acknowledgement email.' : ''}</p></div><button type="button" onClick={() => setSubmission(null)}>Submit another</button></div> : <form className="municipal-contribution-form" onSubmit={submit}>
        <label>Related barangay<select value={form.entityId} onChange={event => setForm(current => ({ ...current, entityId: event.target.value }))}><option value="">Select a barangay (optional)</option>{data.barangays.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
        <label>Suggested information<textarea required minLength={10} maxLength={3000} value={form.description} onChange={event => setForm(current => ({ ...current, description: event.target.value }))} placeholder="Describe the correction or information to add"/></label>
        <label>Why should this be updated?<textarea required minLength={10} maxLength={5000} value={form.explanation} onChange={event => setForm(current => ({ ...current, explanation: event.target.value }))} placeholder="Explain how you know this information is accurate"/></label>
        <div className="municipal-contribution-two"><label>Your name {form.email && <span>(required for email follow-up)</span>}<input type="text" autoComplete="name" maxLength={120} required={Boolean(form.email.trim())} value={form.name} onChange={event => setForm(current => ({ ...current, name: event.target.value }))}/></label><label>Email for follow-up (optional)<input type="email" autoComplete="email" value={form.email} onChange={event => setForm(current => ({ ...current, email: event.target.value }))}/></label></div>
        <label>Supporting source URL (optional)<input type="url" value={form.sourceUrl} onChange={event => setForm(current => ({ ...current, sourceUrl: event.target.value }))} placeholder="https://"/></label>
        {formError && <p role="alert" className="municipal-data-error">{formError}</p>}<button className="data-primary-link" type="submit" disabled={sending}><Send size={16}/>{sending ? 'Submitting…' : 'Submit for review'}</button><p className="municipal-data-privacy">Do not include sensitive personal information. Community submissions are not published automatically.</p>
      </form>}
    </section>
    <div className="municipal-data-map-search" aria-live="polite">{matches.length > 0 && <span>{matches.length} matching records found in search.</span>}</div>
  </main>
}
