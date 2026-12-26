import { useEffect, useState } from 'react'
import { Activity, Bot, BrainCircuit, CheckCircle2, CircleOff, Database, Gauge, KeyRound, RefreshCw, ShieldCheck, Wrench } from 'lucide-react'
import { AiProviderPanel, AiUsagePanel, STATUS_LABELS, aiRequest } from './AiProviderPanel.jsx'
import './AdminAiManagement.css'

const MODULE_LABELS = {
  resident_assistant: 'Resident AI Assistant',
  cms_content: 'CMS Content Generation',
  writing_assistant: 'AI Writing Assistant',
  translation: 'AI Translation',
  smart_search: 'AI Smart Search',
  knowledge_base: 'AI Knowledge Base',
  analytics_insights: 'AI Analytics Insights',
  document_assistance: 'AI Document Assistance',
  accessibility_assistance: 'AI Accessibility Assistance',
  moderation_assistance: 'AI Moderation Assistance',
  administrative_assistant: 'AI Administrative Assistant',
  workflow_automation: 'AI Workflow Automation',
  barangay_geographic_analysis: 'Barangay Geographic Data Analysis',
}
const draftFrom = body => ({ enabled: body.enabled, defaultProvider: body.defaultProvider || 'openai', defaultModel: body.defaultModel, monthlyBudgetUsd: body.monthlyBudgetUsd })
// Fields save when left. Skip the save when nothing was typed.
const edited = event => event.target.value !== event.target.defaultValue
const KNOWLEDGE_WORKER_LABELS = { starting: 'Starting', waiting: 'Waiting for dependencies', running: 'Processing', ready: 'Ready', scheduled: 'Scheduled worker', disabled: 'Disabled', degraded: 'Degraded', stopped: 'Stopped' }

// Names each setting that uses a model OpenAI is about to shut down.
function RetiringModelNotice({ items, providerLabel }) {
  if (!items?.length) return null
  const place = ({ setting, key }) => setting === 'default' ? 'Default model' : setting === 'provider' ? `${providerLabel(key)} default model` : `${MODULE_LABELS[key] || key}${setting === 'fallback' ? ' fallback model' : ''}`
  const date = new Date(`${items[0].date}T00:00:00`).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })
  return <div className="ai-notice error" role="status"><strong>OpenAI shuts down {[...new Set(items.map(item => item.model))].join(' and ')} on {date}.</strong> AI features using it will stop working. Change it to {items[0].replacement} in: {items.map(place).join(', ')}.</div>
}

// Live web search, used only when the portal has no answer.
function WebSearchSettings({ options, configuration, provider, model, disabled, onSave }) {
  const oldModel = provider === 'openai' && String(model || '').startsWith(options.unsupportedOpenAiPrefix)
  const wider = configuration.webSearchWider !== false
  const supported = options.providers.includes(provider) && (!oldModel || wider)
  const enabled = configuration.webSearchEnabled === true
  const selected = Array.isArray(configuration.webSearchSites) ? configuration.webSearchSites : options.defaultSites
  const toggle = (key, checked) => onSave({ webSearchSites: checked ? [...selected, key] : selected.filter(item => item !== key) })
  return <fieldset className="ai-government-search">
    <legend>Web search</legend>
    <label className="ai-config-check"><input type="checkbox" checked={enabled} disabled={disabled || (!supported && !enabled)} onChange={event => onSave({ webSearchEnabled: event.target.checked })}/> Search the web when the portal has no answer</label>
    <small>{!options.providers.includes(provider) ? 'Search works with OpenAI or Claude. Choose one of them as this module\'s provider to use it.' : !supported ? `${model} cannot limit a search to one website. Choose a newer model, such as gpt-6-luna, or turn on the wider web.` : 'Local permits, taxes and fees are always answered from the portal only. The provider charges about $10 per 1,000 searches plus tokens, with up to 2 searches per question. Search terms based on the question are sent to the provider.'}</small>
    {enabled && <>
      <label className="ai-config-check"><input type="checkbox" checked={wider} disabled={disabled} onChange={event => onSave({ webSearchWider: event.target.checked })}/> Use the wider web for other public questions, such as who the mayor is</label>
      <small>Government pages are preferred. Answers show their sources and say that they are not from the Municipality&apos;s records. Social media and forums are not used.</small>
      <label>Daily question limit<input type="number" min="1" max="1000" defaultValue={configuration.webSearchDailyLimit ?? options.defaultDailyLimit} disabled={disabled} onBlur={event => edited(event) && onSave({ webSearchDailyLimit: event.target.value === '' ? null : Number(event.target.value) })}/></label>
      <small>{oldModel ? `${model} cannot limit a search to one website, so questions about these agencies use the wider web.` : 'A question that names one of these agencies is searched on its own website only.'}</small>
      <div className="ai-government-sites" role="group" aria-label="Approved government websites">{options.sites.map(site => <label className="ai-config-check" key={site.key} title={site.domains.join(', ')}><input type="checkbox" checked={selected.includes(site.key)} disabled={disabled} onChange={event => toggle(site.key, event.target.checked)}/> {site.name}{!site.tested && ' *'}</label>)}</div>
      <small>* This site blocks automated access, so results may be poor. Try it before relying on it.</small>
    </>}
  </fieldset>
}

export default function AdminAiManagement({ canManage = false, canManageKnowledge = canManage, canConfigureSecret = false }) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState(null)
  const [draft, setDraft] = useState({ enabled: false, defaultProvider: 'openai', defaultModel: 'gpt-6-luna', monthlyBudgetUsd: 0 })
  const [section, setSection] = useState('Overview')
  const [expandedModule, setExpandedModule] = useState(null)
  const [knowledge, setKnowledge] = useState(null)
  const [knowledgeLoading, setKnowledgeLoading] = useState(false)
  const [knowledgeDoc, setKnowledgeDoc] = useState({ sourceKey: 'approved_municipal_documents', title: '', sourceUrl: '', content: '', visibility: 'public', publicationStatus: 'draft', approved: false })
  const sections = ['Overview', 'AI Assistant', 'Content Studio', 'Smart Search', 'Knowledge Base', 'AI Automations', 'Models & Providers', 'Usage & Analytics', 'Safety & Policies', 'Settings', 'Audit Logs']

  const load = async () => {
    setLoading(true)
    try {
      const body = await aiRequest('/overview')
      setData(body)
      setDraft(draftFrom(body))
    } catch (error) {
      setMessage({ error: true, text: error.message })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])
  const loadKnowledge = async () => { if (!canManageKnowledge) return; setKnowledgeLoading(true); try { setKnowledge(await aiRequest('/knowledge')) } catch (error) { setMessage({ error: true, text: error.message }) } finally { setKnowledgeLoading(false) } }
  useEffect(() => { if (section === 'Knowledge Base') loadKnowledge() }, [section])
  const saveKnowledgeSource = async (source, patch) => { setBusy(true); try { setKnowledge(await aiRequest(`/knowledge/sources/${encodeURIComponent(source.sourceKey)}`, { method: 'PUT', body: JSON.stringify({ enabled: patch.enabled ?? source.enabled, approved: patch.approved ?? source.approved, visibility: patch.visibility ?? source.visibility }) })) } catch (error) { setMessage({ error: true, text: error.message }) } finally { setBusy(false) } }
  const reindexKnowledge = async (sourceKeys) => { setBusy(true); try { const result = await aiRequest('/knowledge/sync', { method: 'POST', body: JSON.stringify({ action: 'rebuild', sourceKeys }) }); setKnowledge(result.knowledge); setMessage({ text: `${result.queued} indexing jobs queued.` }); setTimeout(loadKnowledge, 1500) } catch (error) { setMessage({ error: true, text: error.message }) } finally { setBusy(false) } }
  const saveKnowledgeDocument = async (event) => { event.preventDefault(); setBusy(true); try { setKnowledge(await aiRequest('/knowledge/documents', { method: 'POST', body: JSON.stringify(knowledgeDoc) })); setKnowledgeDoc({ sourceKey: 'approved_municipal_documents', title: '', sourceUrl: '', content: '', visibility: 'public', publicationStatus: 'draft', approved: false }); setMessage({ text: 'Municipal knowledge document saved.' }) } catch (error) { setMessage({ error: true, text: error.message }) } finally { setBusy(false) } }

  const saveSettings = async (settings = draft) => {
    setBusy(true)
    setMessage(null)
    try {
      const body = await aiRequest('/settings', { method: 'PUT', body: JSON.stringify(settings) })
      setData(body)
      setDraft(draftFrom(body))
      setMessage({ text: 'AI settings saved.' })
    } catch (error) {
      setMessage({ error: true, text: error.message })
    } finally {
      setBusy(false)
    }
  }

  // Runs an admin action, then reloads the overview so cards show fresh status.
  const run = async (action, successText, reload = true) => {
    setBusy(true); setMessage(null)
    try { await action(); if (reload) await load(); if (successText) setMessage({ text: successText }) }
    catch (error) { setMessage({ error: true, text: error.message }); if (reload) await load() }
    finally { setBusy(false) }
  }

  const toggleModule = async (key, enabled) => {
    setBusy(true)
    setMessage(null)
    try {
      const body = await aiRequest(`/modules/${encodeURIComponent(key)}`, {
        method: 'PUT',
        body: JSON.stringify({ enabled, provider: data.modules[key]?.provider || null, model: data.modules[key]?.model || '', configuration: data.modules[key]?.configuration || {} }),
      })
      setData(body)
    } catch (error) {
      setMessage({ error: true, text: error.message })
    } finally {
      setBusy(false)
    }
  }

  const saveModuleConfiguration = async (key, patch) => {
    const module = data.modules[key] || {}
    const model = patch.model ?? module.model ?? ''
    const provider = patch.provider === undefined ? module.provider || null : patch.provider || null
    const { model: _model, provider: _provider, ...configurationPatch } = patch
    setBusy(true); setMessage(null)
    try {
      const body = await aiRequest(`/modules/${encodeURIComponent(key)}`, { method: 'PUT', body: JSON.stringify({ enabled: module.enabled, provider, model, configuration: { ...(module.configuration || {}), ...configurationPatch } }) })
      setData(body); setMessage({ text: `${MODULE_LABELS[key]} settings saved.` })
    } catch (error) { setMessage({ error: true, text: error.message }) }
    finally { setBusy(false) }
  }

  // Refreshes keep the page in place, so test results and typed keys stay visible.
  if (loading && !data) return <section className="ai-management" aria-busy="true"><div className="settings-skeleton" /><div className="settings-skeleton tall" /></section>

  if (!data) return <section className="ai-management"><h1>AI Management</h1><div className="ai-notice error" role="alert">{message?.text || 'AI settings could not be loaded.'}</div><button type="button" className="ai-secondary-button" onClick={load}>Try again</button></section>

  const providers = data?.providers || []
  const providerLabel = key => providers.find(item => item.key === key)?.label || key
  const usableProviders = providers.filter(item => item.enabled && item.keyConfigured)
  const modelsOf = key => providers.find(item => item.key === key)?.selectedModels || []
  const effectiveProvider = module => module?.provider || data?.defaultProvider || 'openai'
  const defaultModelOf = key => providers.find(item => item.key === key)?.defaultModel || (key === data?.defaultProvider ? data?.defaultModel : '')
  const modelList = key => <datalist id={`ai-model-options-${key}`}>{modelsOf(key).map(model => <option key={model.id} value={model.id}>{model.name}</option>)}</datalist>
  const defaultProviderFields = <>
    <label>Default provider<select value={draft.defaultProvider} disabled={!canManage || busy} onChange={event => { const next = event.target.value; setDraft(value => ({ ...value, defaultProvider: next, defaultModel: defaultModelOf(next) || value.defaultModel })) }}>{providers.map(item => { const ready = item.key === 'openai' || (item.enabled && item.keyConfigured); return <option key={item.key} value={item.key} disabled={!ready}>{item.label}{ready ? '' : ' (connect first)'}</option> })}</select></label>
    <label>Default model<input value={draft.defaultModel} list={`ai-model-options-${draft.defaultProvider}`} disabled={!canManage || busy} onChange={event => setDraft(value => ({ ...value, defaultModel: event.target.value }))}/>{modelList(draft.defaultProvider)}</label>
    <label>Monthly budget (USD)<input type="number" min="0" step="0.01" value={draft.monthlyBudgetUsd} disabled={!canManage || busy} onChange={event => setDraft(value => ({ ...value, monthlyBudgetUsd: Number(event.target.value) }))}/></label>
  </>

  return (
    <section className="ai-management" aria-labelledby="ai-management-title">
      <header className="ai-management-header">
        <div>
          <h1 id="ai-management-title">AI Management</h1>
          <p>Central controls for AI providers, modules, usage and governance.</p>
        </div>
        <div className={`ai-system-status ${draft.enabled ? 'enabled' : 'disabled'}`}>
          {draft.enabled ? <CheckCircle2 size={18} aria-hidden="true"/> : <CircleOff size={18} aria-hidden="true"/>}
          <span><small>AI System</small>{draft.enabled ? 'Enabled' : 'Disabled'}</span>
        </div>
      </header>

      <nav className="ai-section-nav" aria-label="AI Management sections">{sections.map(item => <button type="button" key={item} className={section === item ? 'active' : ''} aria-current={section === item ? 'page' : undefined} onClick={() => setSection(item)}>{item}</button>)}</nav>

      {data?.turnedOffByFlag && <div className="ai-notice error" role="status"><strong>Every AI feature is off.</strong> The AI features flag is off, so the switches on this page have no effect. See Settings, then Feature Flags.</div>}
      <RetiringModelNotice items={data?.retiringModels} providerLabel={providerLabel}/>
      {message && <div className={message.error ? 'ai-notice error' : 'ai-notice'} role={message.error ? 'alert' : 'status'}>{message.text}</div>}

      {section === 'Overview' && <>
      <div className="ai-overview-grid">
        <article className="ai-control-card">
          <div className="ai-card-heading"><div className="ai-card-icon"><Bot size={20}/></div><div><h2>Global AI control</h2><p>Enable only approved AI operations.</p></div></div>
          <label className="ai-toggle-row">
            <span><strong>Enable Artificial Intelligence</strong><small>Public and administrative AI operations</small></span>
            <input type="checkbox" checked={draft.enabled} disabled={!canManage || busy} onChange={event => saveSettings({ ...draft, enabled: event.target.checked })}/>
          </label>
          <div className="ai-control-fields">{defaultProviderFields}</div>
          <small>A monthly budget of 0 means no global limit. Costs are estimates from token counts.</small>
          {canManage && <button type="button" className="ai-primary-button" disabled={busy} onClick={() => saveSettings()}>{busy ? 'Saving…' : 'Save AI settings'}</button>}
        </article>

        <article className="ai-health-card">
          <div className="ai-card-heading"><div className="ai-card-icon"><KeyRound size={20}/></div><div><h2>AI providers</h2><p>Server-side connections. Keys are never shown.</p></div></div>
          <ul className="ai-provider-summary">{providers.map(item => <li key={item.key}><span><strong>{item.label}</strong>{item.isDefault && <small> · default</small>}</span><span className={`ai-provider-status ${item.status}`}>{item.enabled ? STATUS_LABELS[item.status] || item.status : 'Disabled'}</span></li>)}</ul>
          <button type="button" className="ai-secondary-button" onClick={() => setSection('Models & Providers')}><RefreshCw size={16} aria-hidden="true"/> Manage providers</button>
        </article>
      </div>

      <div className="ai-stat-grid" aria-label="AI usage summary">
        <article><Activity size={18}/><span><small>Requests this month</small><strong>{Number(data?.usage?.requests || 0).toLocaleString()}</strong></span></article>
        <article><Gauge size={18}/><span><small>Monthly estimate</small><strong>${Number(data?.usage?.estimated_cost || 0).toFixed(2)}</strong></span></article>
        <article><Database size={18}/><span><small>Enabled modules</small><strong>{Object.values(data?.modules || {}).filter(module => module.enabled).length}</strong></span></article>
        <article><ShieldCheck size={18}/><span><small>Input / output tokens</small><strong>{Number(data?.usage?.input_tokens || 0).toLocaleString()} / {Number(data?.usage?.output_tokens || 0).toLocaleString()}</strong></span></article>
      </div>

      <section className="ai-modules-section" aria-labelledby="ai-modules-title">
        <div className="ai-section-heading"><div><h2 id="ai-modules-title">AI modules</h2><p>New modules remain disabled until configured and approved.</p></div></div>
        <div className="ai-module-grid">
          {Object.entries(MODULE_LABELS).map(([key, label]) => {
            const module = data?.modules?.[key] || { enabled: false }
            return (
              <article className={`ai-module-card ${expandedModule === key && draft.enabled && module.enabled ? 'expanded' : ''}`} key={key}>
                <div className="ai-module-icon">{key === 'knowledge_base' ? <BrainCircuit size={18}/> : key === 'workflow_automation' ? <Wrench size={18}/> : <Bot size={18}/>}</div>
                <button type="button" className="ai-module-copy" onClick={() => setExpandedModule(expandedModule === key ? null : key)} aria-expanded={expandedModule === key && draft.enabled && module.enabled}><h3>{label}</h3><span className={module.enabled ? 'module-enabled' : 'module-disabled'}>{module.enabled ? 'Enabled' : 'Disabled'}</span></button>
                <label className="ai-switch" aria-label={`${module.enabled ? 'Disable' : 'Enable'} ${label}`}>
                  <input type="checkbox" checked={module.enabled} disabled={!draft.enabled || !canManage || busy} onChange={event => toggleModule(key, event.target.checked)}/>
                  <span/>
                </label>
                {expandedModule === key && draft.enabled && module.enabled && <div className="ai-module-settings">
                  <label>Provider<select value={module.provider || ''} disabled={!canManage || busy} onChange={event => saveModuleConfiguration(key, { provider: event.target.value || null, model: '' })}><option value="">Default ({providerLabel(data.defaultProvider)})</option>{usableProviders.filter(item => !module.embeddingsOnly || item.supportsEmbeddings).map(item => <option key={item.key} value={item.key}>{item.label}</option>)}</select></label>
                  <label>Model<input key={`${module.provider || ''}:${module.model || ''}`} defaultValue={module.model || ''} placeholder={defaultModelOf(effectiveProvider(module)) || 'Provider default'} list={`ai-model-options-${effectiveProvider(module)}`} disabled={!canManage || busy} onBlur={event => edited(event) && saveModuleConfiguration(key, { model: event.target.value })}/>{modelList(effectiveProvider(module))}</label>
                  {key === 'translation' && <small>While this is on, visitors also see a Translate button on news and event articles. Each translation is reused for up to a day. Use the limits below to control the cost.</small>}
                  {module.embeddingsOnly && <small>The Knowledge Base builds its search index with OpenAI embeddings. Anthropic has no embeddings API.</small>}
                  {!module.embeddingsOnly && <>
                    <label>Additional system instructions<textarea maxLength={4000} defaultValue={module.configuration?.systemInstructions || ''} placeholder="Optional. Added after the built-in safety rules, which they cannot override." disabled={!canManage || busy} onBlur={event => edited(event) && saveModuleConfiguration(key, { systemInstructions: event.target.value })}/></label>
                    <div className="ai-module-limits">
                      <label>Monthly request limit<input type="number" min="0" defaultValue={module.configuration?.monthlyRequestLimit ?? ''} placeholder="No limit" disabled={!canManage || busy} onBlur={event => edited(event) && saveModuleConfiguration(key, { monthlyRequestLimit: event.target.value === '' ? null : Number(event.target.value) })}/></label>
                      <label>Monthly budget (USD)<input type="number" min="0" step="0.01" defaultValue={module.configuration?.monthlyBudgetUsd ?? ''} placeholder="No limit" disabled={!canManage || busy} onBlur={event => edited(event) && saveModuleConfiguration(key, { monthlyBudgetUsd: event.target.value === '' ? null : Number(event.target.value) })}/></label>
                      {effectiveProvider(module) === 'anthropic' && <label>Claude effort<select defaultValue={module.configuration?.effort || ''} disabled={!canManage || busy} onChange={event => saveModuleConfiguration(key, { effort: event.target.value })}><option value="">Low (default)</option><option value="medium">Medium</option><option value="high">High</option></select></label>}
                    </div>
                    <div className="ai-module-limits">
                      <label>Fallback provider<select defaultValue={module.configuration?.fallbackProvider || ''} disabled={!canManage || busy} onChange={event => saveModuleConfiguration(key, { fallbackProvider: event.target.value })}><option value="">None (fail clearly)</option>{usableProviders.filter(item => item.key !== effectiveProvider(module)).map(item => <option key={item.key} value={item.key}>{item.label}</option>)}</select></label>
                      <label>Fallback model<input defaultValue={module.configuration?.fallbackModel || ''} list={`ai-model-options-${module.configuration?.fallbackProvider || 'none'}`} disabled={!canManage || busy || !module.configuration?.fallbackProvider} onBlur={event => edited(event) && saveModuleConfiguration(key, { fallbackModel: event.target.value })}/>{module.configuration?.fallbackProvider && modelList(module.configuration.fallbackProvider)}</label>
                    </div>
                    <small>A fallback runs only after a rate limit, timeout or outage, and is billed by that provider.</small>
                  </>}
                  {key === 'resident_assistant' && <>
                    <label>Assistant name<input defaultValue={module.configuration?.assistantName || 'Getafe Assistant'} disabled={!canManage || busy} onBlur={event => edited(event) && saveModuleConfiguration(key, { assistantName: event.target.value })}/></label>
                    <label>Welcome message<textarea defaultValue={module.configuration?.welcomeMessage || ''} placeholder="Welcome residents and explain what the assistant can help with." disabled={!canManage || busy} onBlur={event => edited(event) && saveModuleConfiguration(key, { welcomeMessage: event.target.value })}/></label>
                    <label>Supported languages<input defaultValue={(module.configuration?.supportedLanguages || ['English', 'Filipino', 'Cebuano']).join(', ')} disabled={!canManage || busy} onBlur={event => edited(event) && saveModuleConfiguration(key, { supportedLanguages: event.target.value.split(',').map(value => value.trim()).filter(Boolean) })}/></label>
                    <label>Suggested questions<textarea defaultValue={(module.configuration?.suggestedQuestions || ['How do I apply for a business permit?', 'Where can I find municipal services?', 'What are the latest announcements?']).join('\n')} placeholder="One suggested question per line" disabled={!canManage || busy} onBlur={event => edited(event) && saveModuleConfiguration(key, { suggestedQuestions: event.target.value.split('\n').map(value => value.trim()).filter(Boolean).slice(0, 4) })}/></label>
                    <label>Maximum conversation turns<input type="number" min="1" max="100" defaultValue={module.configuration?.maxConversationLength || 20} disabled={!canManage || busy} onBlur={event => edited(event) && saveModuleConfiguration(key, { maxConversationLength: Number(event.target.value) })}/></label>
                    <label>Maximum response tokens<input type="number" min="100" max="1200" defaultValue={module.configuration?.maxOutputTokens || 700} disabled={!canManage || busy} onBlur={event => edited(event) && saveModuleConfiguration(key, { maxOutputTokens: Number(event.target.value) })}/></label>
                    <label>Escalation instructions<textarea defaultValue={module.configuration?.escalationSettings || ''} placeholder="When and how to direct residents to municipal staff." disabled={!canManage || busy} onBlur={event => edited(event) && saveModuleConfiguration(key, { escalationSettings: event.target.value })}/></label>
                    <label className="ai-config-check"><input type="checkbox" defaultChecked={module.configuration?.publicVisibility ?? false} disabled={!canManage || busy} onChange={event => saveModuleConfiguration(key, { publicVisibility: event.target.checked })}/> Public visibility</label>
                    {data.webSearch && <WebSearchSettings options={data.webSearch} configuration={module.configuration || {}} provider={effectiveProvider(module)} model={module.model || defaultModelOf(effectiveProvider(module))} disabled={!canManage || busy} onSave={patch => saveModuleConfiguration(key, patch)}/>}
                  </>}
                  {key !== 'resident_assistant' && <label>Module limits (JSON)<textarea defaultValue={JSON.stringify(module.configuration || {}, null, 2)} disabled={!canManage || busy} onBlur={event => { if (!edited(event)) return; try { const value = JSON.parse(event.target.value || '{}'); if (value && typeof value === 'object' && !Array.isArray(value)) saveModuleConfiguration(key, value); else setMessage({ error: true, text: 'Module settings must be a JSON object.' }) } catch { setMessage({ error: true, text: 'Enter valid JSON module settings.' }) } }}/></label>}
                  <small>Module controls are stored immediately and applied by the server without a restart.</small>
                </div>}
              </article>
            )
          })}
        </div>
      </section>
      </>}
      {section !== 'Overview' && <section className="ai-section-panel"><h2>{section}</h2><p>{section === 'Audit Logs' ? 'Recent administrator actions and AI operation records.' : section === 'Usage & Analytics' ? 'Requests, tokens and estimated cost by provider, model, module and day.' : section === 'Safety & Policies' ? 'Configure module-level safeguards and review rules.' : section === 'Settings' ? 'Global defaults and platform controls.' : 'Configure AI capabilities and their assigned modules.'}</p>
        {section === 'AI Assistant' && <div className="ai-module-grid">{['resident_assistant','administrative_assistant'].map(key => <button className="ai-nav-card" key={key} onClick={() => { setExpandedModule(key); setSection('Overview') }}>{MODULE_LABELS[key]} · {data.modules[key]?.enabled ? 'Enabled' : 'Disabled'}</button>)}</div>}
        {section === 'Content Studio' && <div className="ai-section-link"><p>AI content generation is controlled by CMS Content Generation, AI Writing Assistant, and AI Translation.</p><button type="button" onClick={() => { setExpandedModule('cms_content'); setSection('Overview') }}>Configure content generation</button></div>}
        {section === 'Smart Search' && <button type="button" className="ai-nav-card" onClick={() => { setExpandedModule('smart_search'); setSection('Overview') }}>Configure AI Smart Search · {data.modules.smart_search?.enabled ? 'Enabled' : 'Disabled'}</button>}
        {section === 'Knowledge Base' && <><p>Sources are indexed only after explicit municipal approval. Unpublished or restricted content is excluded from public retrieval.</p>{knowledgeLoading && <p role="status">Loading index status…</p>}{knowledge && <><div className={`ai-worker-status ${knowledge.worker?.state || 'unknown'}`} role="status"><strong>Knowledge worker: {KNOWLEDGE_WORKER_LABELS[knowledge.worker?.state] || 'Status unavailable'}</strong>{knowledge.worker?.reason && knowledge.worker.reason !== 'feature_disabled' && <small>Diagnostic: {knowledge.worker.reason}</small>}{knowledge.worker?.lastRunAt && <small>Last worker check: {new Date(knowledge.worker.lastRunAt).toLocaleString()}</small>}</div><div className="ai-stat-grid"><article><span><small>Indexed documents</small><strong>{knowledge.metrics?.indexedDocuments || 0}</strong></span></article><article><span><small>Pending jobs</small><strong>{knowledge.metrics?.pendingJobs || 0}</strong></span></article><article><span><small>Failed jobs</small><strong>{knowledge.metrics?.failedJobs || 0}</strong></span></article><article><span><small>Retrieval</small><strong>{knowledge.metrics?.vectorAvailable ? 'pgvector + text search' : 'PostgreSQL text search'}</strong></span></article></div><p>Last successful synchronization: {knowledge.metrics?.lastSuccessfulSync ? new Date(knowledge.metrics.lastSuccessfulSync).toLocaleString() : 'Not yet synchronized'}</p><button className="ai-primary-button" disabled={!canManage || busy} onClick={() => reindexKnowledge((knowledge.sources || []).map(source => source.sourceKey))}><RefreshCw size={16}/> Rebuild approved sources</button><button className="ai-secondary-button" onClick={loadKnowledge}>Refresh diagnostics</button><div className="ai-module-grid">{(knowledge.sources || []).map(source => <article className="ai-control-card" key={source.sourceKey}><h3>{source.label}</h3><p>{source.description}</p><p>{source.documentCount} documents</p><label className="ai-toggle-row"><span><strong>Approved</strong></span><input type="checkbox" checked={source.approved} disabled={!canManage || busy} onChange={event => saveKnowledgeSource(source, { approved: event.target.checked })}/></label><label className="ai-toggle-row"><span><strong>Enabled</strong></span><input type="checkbox" checked={source.enabled} disabled={!canManageKnowledge || busy || !source.approved} onChange={event => saveKnowledgeSource(source, { enabled: event.target.checked })}/></label><div className="ai-source-actions"><label>Visibility<select value={source.visibility} disabled={!canManage || busy} onChange={event => saveKnowledgeSource(source, { visibility: event.target.value })}><option value="public">Public</option><option value="internal">Internal</option><option value="private">Private</option></select></label><button type="button" className="ai-secondary-button" disabled={!canManageKnowledge || busy || !source.approved || source.visibility !== 'public'} onClick={() => reindexKnowledge([source.sourceKey])}>Reindex source</button></div></article>)}</div>{!!knowledge.failures?.length && <div className="ai-table-wrap"><h3>Failed indexing jobs</h3><table><thead><tr><th>Source</th><th>Record</th><th>Attempts</th><th>Diagnostic</th></tr></thead><tbody>{knowledge.failures.map(job => <tr key={job.id}><td>{job.sourceKey}</td><td>{job.sourceRecordId}</td><td>{job.attempts}</td><td>{job.lastError}</td></tr>)}</tbody></table></div>}</>}</>}
        {section === 'AI Automations' && <button type="button" className="ai-nav-card" onClick={() => { setExpandedModule('workflow_automation'); setSection('Overview') }}>Configure AI Workflow Automation · {data.modules.workflow_automation?.enabled ? 'Enabled' : 'Disabled'}</button>}
        {section === 'Models & Providers' && <AiProviderPanel data={data} canManage={canManage} canConfigureSecret={canConfigureSecret} busy={busy} run={run}/>}
        {section === 'Usage & Analytics' && <AiUsagePanel data={data} moduleLabels={MODULE_LABELS}/>}
        {section === 'Safety & Policies' && <div className="ai-safety-note"><ShieldCheck size={20}/><p>All modules default to disabled. Content generation requires authorized CMS permissions and generated content remains a draft for staff review. Configure additional per-module safeguards in each enabled module’s settings.</p></div>}
        {section === 'Settings' && <div className="ai-control-fields">{defaultProviderFields}{canManage && <button className="ai-primary-button" type="button" disabled={busy} onClick={() => saveSettings()}>Save settings</button>}</div>}
        {section === 'Audit Logs' && <div className="ai-table-wrap"><table><thead><tr><th>Time</th><th>Action</th><th>Module</th><th>Actor</th><th>Details</th></tr></thead><tbody>{(data.auditLogs || []).map(row => <tr key={row.id}><td>{new Date(row.created_at).toLocaleString()}</td><td>{row.action}</td><td>{row.module_key || '—'}</td><td>{row.user_id || '—'}</td><td><code>{JSON.stringify(row.details || {})}</code></td></tr>)}</tbody></table></div>}
      </section>}
    </section>
  )
}

