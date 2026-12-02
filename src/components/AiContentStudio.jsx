import { useEffect, useRef, useState } from 'react'
import { Check, Copy, RefreshCw, Sparkles, WandSparkles, X } from 'lucide-react'
import ModalDialog from './ModalDialog'
import useConfirmationDialog from './useConfirmationDialog'
import { apiFetch } from '../services/apiTransport.js'
import './AiContentStudio.css'

const ACTIONS = [
  ['draft', 'Generate draft'],
  ['titles', 'Suggest titles'],
  ['excerpt', 'Generate excerpt'],
  ['improve', 'Improve grammar'],
  ['rewrite', 'Rewrite'],
  ['expand', 'Expand'],
  ['shorten', 'Shorten'],
  ['readability', 'Improve readability'],
  ['bullets', 'Convert bullets'],
  ['seo', 'Suggest SEO metadata'],
  ['slug', 'Suggest slug'],
  ['translate', 'Translate'],
  ['summary', 'Summarize'],
  ['faq', 'Suggest FAQs'],
  ['caption', 'Social caption'],
]

export default function AiContentStudio({ form, setForm, contentRef, canGenerate, canTranslate, contentType = 'municipal content', onFaqSuggestions, defaultAction = 'draft', allowedActions }) {
  const [open, setOpen] = useState(false)
  const [action, setAction] = useState(defaultAction)
  const [tone, setTone] = useState('Formal Government')
  const [facts, setFacts] = useState('')
  const [targetLanguage, setTargetLanguage] = useState('English')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)
  const [selection, setSelection] = useState({ start: 0, end: 0, text: '' })
  const [copied, setCopied] = useState(false)
  const factsRef = useRef(null)
  const { confirm, confirmationDialog } = useConfirmationDialog({ busy })

  const openPanel = () => {
    const node = contentRef?.current
    const editorSelection = node?.state?.selection
    setSelection(editorSelection
      ? { start: editorSelection.from, end: editorSelection.to, text: node.state.doc.textBetween(editorSelection.from, editorSelection.to, '\n') }
      : node ? { start: node.selectionStart, end: node.selectionEnd, text: String(form.content || '').slice(node.selectionStart, node.selectionEnd) }
        : { start: 0, end: 0, text: '' })
    setFacts(form.title ? `${form.title}\n${form.excerpt || ''}\n${form.content ? form.content.replace(/<[^>]+>/g, ' ') : ''}`.trim() : '')
    setOpen(true)
  }

  useEffect(() => {
    if (open) requestAnimationFrame(() => factsRef.current?.focus())
  }, [open])

  const generate = async () => {
    if (!canGenerate && action !== 'translate') return
    if (!canTranslate && action === 'translate') return
    setBusy(true)
    setError('')
    setCopied(false)
    try {
      const response = await apiFetch('/api/admin/ai/content/generate', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          tone,
          facts,
          selectedText: selection.text,
          title: form.title,
          excerpt: form.excerpt,
          targetLanguage,
          contentType,
        }),
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error || 'AI content generation failed.')
      setResult(body)
    } catch (failure) {
      setError(failure.message)
    } finally {
      setBusy(false)
    }
  }

  const copy = async () => {
    const text = result?.content || result?.output || result?.summary || result?.caption || result?.excerpt || ''
    await navigator.clipboard?.writeText(text)
    setCopied(true)
  }

  const appendContent = value => setForm(current => ({ ...current, content_origin: 'ai_assisted', ai_generation_id: result.generationId || current.ai_generation_id || '', content: `${current.content || ''}${current.content ? '\n' : ''}${value}` }))
  const insertDraft = async () => {
    const overwrites = ['title', 'slug', 'excerpt', 'content'].filter(key => result[key] && form[key] && String(result[key]) !== String(form[key]))
    if (overwrites.length && !await confirm({ title: 'Replace existing draft content?', description: `This will replace ${overwrites.join(', ')} with the generated values. Your editor autosave history remains available.`, confirmLabel: 'Replace content', tone: 'primary' })) return
    setForm(current => ({
      ...current,
      content_origin: 'ai_assisted',
      title: result.title || current.title,
      slug: result.slug || current.slug,
      excerpt: result.excerpt || current.excerpt,
      content: result.content || current.content,
      ai_generation_id: result.generationId || current.ai_generation_id || '',
    }))
  }
  const insertOutput = async () => {
    if (action === 'faq' && onFaqSuggestions) { onFaqSuggestions(result.faq || []); return }
    if (action === 'titles') { if (form.title && !await confirm({ title: 'Replace the current title?', description: 'The generated title will replace the existing value.', confirmLabel: 'Replace title', tone: 'primary' })) return; return setForm(current => ({ ...current, content_origin: 'ai_assisted', ai_generation_id: result.generationId || current.ai_generation_id || '', title: result.output || result.title || current.title })) }
    if (action === 'excerpt') { if (form.excerpt && !await confirm({ title: 'Replace the current excerpt?', description: 'The generated excerpt will replace the existing value.', confirmLabel: 'Replace excerpt', tone: 'primary' })) return; return setForm(current => ({ ...current, content_origin: 'ai_assisted', ai_generation_id: result.generationId || current.ai_generation_id || '', excerpt: result.output || result.excerpt || current.excerpt })) }
    if (action === 'slug') { if (form.slug && !await confirm({ title: 'Replace the current URL slug?', description: 'The generated slug will replace the existing value.', confirmLabel: 'Replace slug', tone: 'primary' })) return; return setForm(current => ({ ...current, content_origin: 'ai_assisted', ai_generation_id: result.generationId || current.ai_generation_id || '', slug: result.slug || result.output || current.slug })) }
    appendContent(result.output || result.content || result.summary || '')
  }
  const replaceSelected = async () => {
    if (!selection.text) return
    if (!await confirm({ title: 'Replace selected text?', description: 'The AI result will replace the selected text in your draft.', confirmLabel: 'Replace text', tone: 'primary' })) return
    const value = result.output || result.content || ''
    const editor = contentRef?.current
    if (editor?.commands?.insertContentAt && editor.state?.selection) {
      editor.chain().focus().insertContentAt({ from: selection.start, to: selection.end }, value).run()
      setForm(current => ({ ...current, content_origin: 'ai_assisted', ai_generation_id: result.generationId || current.ai_generation_id || '' }))
      return
    }
    setForm(current => ({
      ...current,
      content_origin: 'ai_assisted',
      ai_generation_id: result.generationId || current.ai_generation_id || '',
      content: `${current.content.slice(0, selection.start)}${value}${current.content.slice(selection.end)}`,
    }))
  }

  const actionAllowed = action === 'translate' ? canTranslate : canGenerate

  return (
    <>
      <button type="button" className="ai-assist-button" onClick={openPanel}><WandSparkles size={16} aria-hidden="true"/>AI Assist</button>
      {open && <ModalDialog onClose={() => setOpen(false)} label="AI Content Studio" size="large" themeClass="ai-content-modal" backdropClass="ai-content-backdrop">
        <div className="ai-content-studio">
          <aside className="ai-content-controls">
            <label>Action<select value={action} onChange={event => { setAction(event.target.value); setResult(null) }}>{ACTIONS.filter(([key]) => !allowedActions || allowedActions.includes(key)).filter(([key]) => key !== 'translate' || canTranslate).filter(([key]) => key === 'translate' || canGenerate).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
            <label>Writing tone<select value={tone} onChange={event => setTone(event.target.value)}><option>Formal Government</option><option>Professional</option><option>Community-Friendly</option><option>Informative</option><option>Emergency Advisory</option><option>Public Announcement</option><option>Social Media</option></select></label>
            {action === 'translate' && <label>Target language<select value={targetLanguage} onChange={event => setTargetLanguage(event.target.value)}><option>English</option><option>Filipino / Tagalog</option><option>Cebuano / Bisaya</option></select></label>}
            <label>Verified details<textarea ref={factsRef} value={facts} maxLength={12000} onChange={event => setFacts(event.target.value)} placeholder="Enter only verified names, dates, locations, steps and source facts." /></label>
            {selection.text && <p className="ai-selection-note">Selected text: {selection.text.slice(0, 120)}{selection.text.length > 120 ? '…' : ''}</p>}
            <button type="button" className="ai-content-generate" disabled={!actionAllowed || busy || (!facts.trim() && !selection.text)} onClick={generate}>{busy ? <RefreshCw className="ai-spin" size={16}/> : <Sparkles size={16}/>} {busy ? 'Generating…' : 'Generate'}</button>
          </aside>
          <div className="ai-content-preview" aria-live="polite">
            {error && <div className="ai-content-error" role="alert">{error}</div>}
            {!result && !error && <div className="ai-content-empty"><WandSparkles size={28}/><p>Review the {contentType} result before adding it to the draft. AI output is never published automatically.</p></div>}
            {result && <>
              <div className="ai-content-result">
                {result.title && <div><small>Title</small><h3>{result.title}</h3></div>}
                {result.excerpt && <div><small>Excerpt</small><p>{result.excerpt}</p></div>}
                {(result.output || result.summary || result.caption) && <div><small>Result</small><p>{result.output || result.summary || result.caption}</p></div>}
                {result.content && <div><small>Article content</small><div className="ai-content-html" dangerouslySetInnerHTML={{ __html: result.content }} /></div>}
                {result.faq?.length > 0 && <div><small>Suggested FAQ questions</small><ul>{result.faq.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul></div>}
              </div>
              <div className="ai-content-actions">
                {action === 'draft' ? <button type="button" onClick={insertDraft}><Check size={15}/>Insert draft</button> : <button type="button" onClick={insertOutput}>{action === 'faq' && onFaqSuggestions ? 'Add FAQ suggestions' : 'Insert output'}</button>}
                {selection.text && <button type="button" disabled={!result.output && !result.content} onClick={replaceSelected}>Replace selected text</button>}
                <button type="button" onClick={() => appendContent(result.output || result.content || result.summary || '')}>Append</button>
                <button type="button" onClick={copy}>{copied ? <Check size={15}/> : <Copy size={15}/>}{copied ? 'Copied' : 'Copy'}</button>
                <button type="button" onClick={generate} disabled={busy}><RefreshCw size={15}/>Regenerate</button>
                <button type="button" onClick={() => setResult(null)}><X size={15}/>Discard</button>
              </div>
            </>}
          </div>
        </div>
      </ModalDialog>}
      {confirmationDialog}
    </>
  )
}
