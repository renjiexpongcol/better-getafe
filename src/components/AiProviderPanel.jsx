import { useEffect, useState } from 'react'
import { CheckCircle2, CircleOff, KeyRound, RefreshCw, Star, Unplug } from 'lucide-react'
import { apiFetch } from '../services/apiTransport.js'

export async function aiRequest(path, options = {}) {
  const response = await apiFetch(`/api/admin/ai${path}`, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    ...options,
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.error || 'The AI request could not be completed.')
  return body
}

export const STATUS_LABELS = { connected: 'Connected', configured: 'Configured, not tested', degraded: 'Degraded', unavailable: 'Unavailable', not_configured: 'Not configured' }
const when = value => value ? new Date(value).toLocaleString() : 'Never'
const money = value => `$${Number(value || 0).toFixed(Number(value || 0) < 1 ? 4 : 2)}`

function ProviderCard({ provider, canManage, canConfigureSecret, busy, run, multiProviderReady }) {
  const [apiKey, setApiKey] = useState('')
  const [models, setModels] = useState(null)
  const [testModel, setTestModel] = useState(provider.defaultModel || '')
  const [test, setTest] = useState(null)
  const [pricing, setPricing] = useState(provider.modelPricing || {})
  useEffect(() => { setTestModel(provider.defaultModel || ''); setPricing(provider.modelPricing || {}) }, [provider.defaultModel, provider.modelPricing])
  const selectedIds = new Set(provider.selectedModels.map(model => model.id))
  const managed = !multiProviderReady && provider.key !== 'openai'

  const saveKey = () => run(async () => { await aiRequest(`/providers/${provider.key}/credential`, { method: 'PUT', body: JSON.stringify({ apiKey: apiKey.trim() }) }); setApiKey(''); setTest(null); setModels(null) }, `${provider.label} API key saved securely. Run a test to confirm it works.`)
  const disconnect = () => { if (window.confirm(`Disconnect ${provider.label}? Its saved API key will be removed and the provider disabled.`)) run(async () => { await aiRequest(`/providers/${provider.key}/credential`, { method: 'DELETE' }); setTest(null); setModels(null) }, `${provider.label} disconnected.`) }
  const patch = body => run(() => aiRequest(`/providers/${provider.key}`, { method: 'PUT', body: JSON.stringify(body) }), `${provider.label} updated.`)
  const discover = () => run(async () => { const body = await aiRequest(`/providers/${provider.key}/models`); setModels(body.models || []) }, null, false)
  const runTest = generation => run(async () => {
    setTest(null)
    const body = await aiRequest(`/providers/${provider.key}/test`, { method: 'POST', body: JSON.stringify({ model: testModel, generation }) })
    setTest(body)
  }, generation ? `${provider.label} test request succeeded.` : `${provider.label} credential verified (no tokens used).`)
  const toggleModel = model => {
    const next = selectedIds.has(model.id) ? provider.selectedModels.filter(item => item.id !== model.id) : [...provider.selectedModels, { id: model.id, name: model.name, structuredOutputs: model.structuredOutputs !== false, effort: model.effort === true }]
    patch({ selectedModels: next, defaultModel: next.some(item => item.id === provider.defaultModel) ? provider.defaultModel : next[0]?.id || null })
  }

  return (
    <article className={`ai-provider-card ${provider.status}`}>
      <div className="ai-card-heading">
        <div className="ai-card-icon"><KeyRound size={20} aria-hidden="true"/></div>
        <div>
          <h3>{provider.label} {provider.isDefault && <span className="ai-default-badge"><Star size={12} aria-hidden="true"/> Default</span>}</h3>
          <p><span className={`ai-provider-status ${provider.status}`}>{STATUS_LABELS[provider.status] || provider.status}</span> · {provider.enabled ? 'Enabled' : 'Disabled'}</p>
        </div>
      </div>
      <dl className="ai-provider-facts">
        <div><dt>API key</dt><dd>{provider.keyConfigured ? `${provider.keyMasked || 'Configured'}${provider.keyManagedByEnvironment ? ' (environment variable)' : ''}` : 'Not configured'}</dd></div>
        <div><dt>Default model</dt><dd>{provider.defaultModel || 'Not selected'}</dd></div>
        <div><dt>Last success</dt><dd>{when(provider.lastSuccessAt)}{provider.lastLatencyMs ? ` · ${provider.lastLatencyMs} ms` : ''}</dd></div>
        <div><dt>Last error</dt><dd>{provider.lastError ? `${provider.lastError} (${when(provider.lastFailureAt)})` : 'None'}</dd></div>
      </dl>
      {provider.statusDetail && <small className="ai-provider-detail">{provider.statusDetail}</small>}
      {!provider.supportsEmbeddings && <small className="ai-provider-detail">No embeddings API: the Knowledge Base keeps using OpenAI embeddings.</small>}
      {provider.key === 'vercel_gateway' && <small className="ai-provider-detail">Requests are billed to the AI Gateway credits of the Vercel team that owns this key. Token Pass credits are not assumed; check the balance below after a test.</small>}
      {provider.key === 'anthropic' && <small className="ai-provider-detail">Requires an Anthropic API key from the Claude Console. Claude.ai subscriptions and sign-in sessions cannot be used.</small>}
      {managed && <small className="ai-provider-detail">Apply database migration 076 to enable this provider.</small>}

      {canConfigureSecret && canManage && !provider.keyManagedByEnvironment && !managed && <div className="ai-control-fields ai-api-key-field">
        <label>{provider.keyConfigured ? 'Replace API key' : 'API key'}<input type="password" autoComplete="off" value={apiKey} disabled={busy} placeholder={provider.keyHint} onChange={event => setApiKey(event.target.value)}/></label>
        <button type="button" className="ai-secondary-button" disabled={busy || apiKey.trim().length < 20} onClick={saveKey}>{provider.keyConfigured ? 'Replace key' : 'Connect'}</button>
      </div>}

      {canManage && provider.keyConfigured && <div className="ai-provider-actions">
        <label>Test model<input value={testModel} disabled={busy} list={`ai-models-${provider.key}`} placeholder="Model id" onChange={event => setTestModel(event.target.value)}/></label>
        <datalist id={`ai-models-${provider.key}`}>{provider.selectedModels.map(model => <option key={model.id} value={model.id}/>)}</datalist>
        <button type="button" className="ai-secondary-button" disabled={busy} onClick={() => runTest(false)}><RefreshCw size={16} aria-hidden="true"/> Test key</button>
        <button type="button" className="ai-secondary-button" disabled={busy || !testModel} onClick={() => runTest(true)} title="Sends one tiny request (a few tokens) to the model">Test request</button>
        {!managed && <>
          <button type="button" className="ai-secondary-button" disabled={busy} onClick={discover}>Select models</button>
          <button type="button" className="ai-secondary-button" disabled={busy || (!provider.enabled && !provider.keyConfigured)} onClick={() => patch({ enabled: !provider.enabled })}>{provider.enabled ? <><CircleOff size={16} aria-hidden="true"/> Disable</> : <><CheckCircle2 size={16} aria-hidden="true"/> Enable</>}</button>
          {!provider.isDefault && <button type="button" className="ai-secondary-button" disabled={busy || !provider.enabled || !provider.defaultModel} onClick={() => run(() => aiRequest(`/providers/${provider.key}/default`, { method: 'POST', body: JSON.stringify({ model: provider.defaultModel }) }), `${provider.label} is now the default provider.`)}><Star size={16} aria-hidden="true"/> Set default</button>}
          {canConfigureSecret && !provider.keyManagedByEnvironment && <button type="button" className="ai-danger-button" disabled={busy || provider.isDefault} onClick={disconnect}><Unplug size={16} aria-hidden="true"/> Disconnect</button>}
        </>}
      </div>}

      {test && <div className="ai-provider-test" role="status">
        <strong>Test passed{test.latencyMs ? ` in ${test.latencyMs} ms` : ''}</strong>
        {Number.isFinite(test.modelCount) && <span>{test.modelCount} models visible to this key.</span>}
        {test.model && <span>Model {test.model}: {test.modelAvailable ? 'available' : 'not available'}.</span>}
        {test.response && <span>Reply: “{test.response}”{test.estimatedCost !== undefined ? ` · estimated ${money(test.estimatedCost)}` : ''}</span>}
        {test.credits && <span>Gateway balance {money(test.credits.balanceUsd)} · used {money(test.credits.totalUsedUsd)}{test.credits.tokenPass ? ` · Token Pass remaining ${money(test.credits.tokenPass.remainingUsd)}` : ' · no Token Pass on this key'}</span>}
      </div>}

      {!!provider.selectedModels.length && <div className="ai-provider-models">
        <h4>Selected models</h4>
        <ul>{provider.selectedModels.map(model => <li key={model.id}>
          <label className="ai-config-check"><input type="radio" name={`default-${provider.key}`} checked={provider.defaultModel === model.id} disabled={!canManage || busy} onChange={() => patch({ defaultModel: model.id })}/> {model.name || model.id}{model.structuredOutputs === false ? ' (no structured output)' : ''}</label>
          {canManage && <span className="ai-price-inputs">
            <input type="number" min="0" step="0.01" aria-label={`${model.id} input price per million tokens`} placeholder="In $/1M" value={pricing[model.id]?.inputPerMTok ?? ''} disabled={busy} onChange={event => setPricing(current => ({ ...current, [model.id]: { ...current[model.id], inputPerMTok: event.target.value } }))}/>
            <input type="number" min="0" step="0.01" aria-label={`${model.id} output price per million tokens`} placeholder="Out $/1M" value={pricing[model.id]?.outputPerMTok ?? ''} disabled={busy} onChange={event => setPricing(current => ({ ...current, [model.id]: { ...current[model.id], outputPerMTok: event.target.value } }))}/>
          </span>}
        </li>)}</ul>
        {canManage && <button type="button" className="ai-secondary-button" disabled={busy} onClick={() => patch({ modelPricing: Object.fromEntries(Object.entries(pricing).filter(([id, price]) => selectedIds.has(id) && price?.inputPerMTok !== '' && price?.outputPerMTok !== '' && price?.inputPerMTok !== undefined && price?.outputPerMTok !== undefined).map(([id, price]) => [id, { inputPerMTok: Number(price.inputPerMTok), outputPerMTok: Number(price.outputPerMTok) }])) })}>Save price overrides</button>}
        <small>Leave prices blank to estimate from public list prices. Estimates are not provider invoices.</small>
      </div>}

      {models && <div className="ai-provider-catalog">
        <h4>Models available to this key ({models.length})</h4>
        <div className="ai-provider-catalog-list">{models.map(model => <label key={model.id} className="ai-config-check">
          <input type="checkbox" checked={selectedIds.has(model.id)} disabled={!canManage || busy} onChange={() => toggleModel(model)}/>
          <span>{model.name || model.id}<small>{model.id}{model.listPrice ? ` · list ${money(model.listPrice.inputPerMTok)}/${money(model.listPrice.outputPerMTok)} per 1M` : ''}</small></span>
        </label>)}</div>
        <button type="button" className="ai-secondary-button" onClick={() => setModels(null)}>Close</button>
      </div>}
    </article>
  )
}

export function AiProviderPanel({ data, canManage, canConfigureSecret, busy, run }) {
  return <>
    {!data.multiProviderReady && <div className="ai-notice" role="status">Only OpenAI is available until database migration 076 is applied. Existing OpenAI settings keep working.</div>}
    <div className="ai-provider-grid">{(data.providers || []).map(provider => <ProviderCard key={provider.key} provider={provider} canManage={canManage} canConfigureSecret={canConfigureSecret} busy={busy} run={run} multiProviderReady={data.multiProviderReady}/>)}</div>
    <p className="ai-provider-footnote">API keys are encrypted on the server and never sent back to the browser. A module uses its assigned provider, or the default provider. Requests never move to another provider unless an administrator sets a fallback for that module.</p>
  </>
}

const BREAKDOWNS = [['byProvider', 'Provider', row => row.provider], ['byModel', 'Model', row => `${row.model || '—'} (${row.provider})`], ['byModule', 'Module', row => row.module_key]]
export function AiUsagePanel({ data, moduleLabels }) {
  const [filters, setFilters] = useState({ from: '', to: '', provider: '', model: '', module: '' })
  const [usage, setUsage] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const load = async (next = filters) => {
    setLoading(true); setError('')
    try { setUsage(await aiRequest(`/usage?${new URLSearchParams(Object.entries(next).filter(([, value]) => value))}`)) }
    catch (err) { setError(err.message) }
    finally { setLoading(false) }
  }
  useEffect(() => { load() }, [])
  const totals = usage?.totals || {}
  return <>
    <form className="ai-usage-filters" onSubmit={event => { event.preventDefault(); load() }}>
      <label>From<input type="date" value={filters.from} onChange={event => setFilters(value => ({ ...value, from: event.target.value }))}/></label>
      <label>To<input type="date" value={filters.to} onChange={event => setFilters(value => ({ ...value, to: event.target.value }))}/></label>
      <label>Provider<select value={filters.provider} onChange={event => setFilters(value => ({ ...value, provider: event.target.value }))}><option value="">All</option>{(data.providers || []).map(provider => <option key={provider.key} value={provider.key}>{provider.label}</option>)}</select></label>
      <label>Model<input value={filters.model} placeholder="Any" onChange={event => setFilters(value => ({ ...value, model: event.target.value }))}/></label>
      <label>Module<select value={filters.module} onChange={event => setFilters(value => ({ ...value, module: event.target.value }))}><option value="">All</option>{Object.entries(moduleLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}<option value="connection_test">Connection tests</option></select></label>
      <button type="submit" className="ai-secondary-button" disabled={loading}>{loading ? 'Loading…' : 'Apply'}</button>
    </form>
    {error && <div className="ai-notice error" role="alert">{error}</div>}
    {usage && <>
      <div className="ai-stat-grid">
        <article><span><small>Requests</small><strong>{Number(totals.requests || 0).toLocaleString()}</strong></span></article>
        <article><span><small>Successful / failed</small><strong>{totals.successful || 0} / {totals.failed || 0}</strong></span></article>
        <article><span><small>Tokens in / out</small><strong>{Number(totals.input_tokens || 0).toLocaleString()} / {Number(totals.output_tokens || 0).toLocaleString()}</strong></span></article>
        <article><span><small>Estimated cost</small><strong>{money(totals.estimated_cost_usd)}</strong></span></article>
        <article><span><small>Average response time</small><strong>{totals.avg_duration_ms || 0} ms</strong></span></article>
      </div>
      <p className="ai-provider-footnote">{usage.costNote}{usage.unpricedRequests ? ` ${usage.unpricedRequests} successful requests had no known price and count as $0.` : ''}</p>
      {BREAKDOWNS.map(([key, label, name]) => <div className="ai-table-wrap" key={key}><h3>By {label.toLowerCase()}</h3><table><thead><tr><th>{label}</th><th>Requests</th><th>Failed</th><th>Tokens</th><th>Estimated cost</th><th>Avg time</th></tr></thead><tbody>{(usage[key] || []).map(row => <tr key={name(row)}><td>{key === 'byModule' ? moduleLabels[row.module_key] || row.module_key : name(row)}</td><td>{row.requests}</td><td>{row.failed}</td><td>{Number(row.total_tokens || 0).toLocaleString()}</td><td>{money(row.estimated_cost_usd)}</td><td>{row.avg_duration_ms} ms</td></tr>)}{!(usage[key] || []).length && <tr><td colSpan="6">No requests in this range.</td></tr>}</tbody></table></div>)}
      <div className="ai-table-wrap"><h3>Daily</h3><table><thead><tr><th>Day</th><th>Requests</th><th>Tokens</th><th>Estimated cost</th></tr></thead><tbody>{(usage.daily || []).map(row => <tr key={row.day}><td>{row.day}</td><td>{row.requests}</td><td>{Number(row.total_tokens || 0).toLocaleString()}</td><td>{money(row.estimated_cost_usd)}</td></tr>)}</tbody></table></div>
    </>}
  </>
}
