import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Languages, LoaderCircle } from 'lucide-react'
import { apiJson, requestJson } from '../services/apiClient'

const ERRORS = {
  422: 'This article is too long to translate here.',
  429: 'Translation is busy right now. Please try again in a few minutes.',
  503: 'Translation is not available right now. Please try again later.',
}

// Offers an AI translation of the whole article. Hidden while the
// "AI Translation" feature is off or has no working provider.
export default function ArticleTranslate({ slug, translation, onChange }) {
  const [languages, setLanguages] = useState([])
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(null)
  const [message, setMessage] = useState(null)
  const root = useRef(null)
  const trigger = useRef(null)
  const request = useRef(null)
  const done = useRef(new Map())

  useEffect(() => {
    let active = true
    apiJson('/ai/translation/config', { cacheTtl: 30000 })
      .then(data => { if (active && data?.enabled && Array.isArray(data.languages)) setLanguages(data.languages) })
      .catch(() => {})
    return () => { active = false; request.current?.abort() }
  }, [])

  useEffect(() => {
    if (!open) return undefined
    const outside = event => { if (!root.current?.contains(event.target)) setOpen(false) }
    const escape = event => { if (event.key === 'Escape') { setOpen(false); trigger.current?.focus() } }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape) }
  }, [open])

  if (!languages.length) return null

  const showOriginal = () => { onChange(null); setMessage({ text: 'Showing the original article.' }); trigger.current?.focus() }
  const choose = async language => {
    setOpen(false)
    trigger.current?.focus()
    if (translation?.language === language.code) return
    setMessage(null)
    const ready = done.current.get(language.code)
    if (ready) { onChange(ready); return }
    const controller = new AbortController()
    request.current?.abort()
    request.current = controller
    setBusy(language)
    try {
      const data = await requestJson('/api/ai/translation/article', { method: 'POST', body: JSON.stringify({ slug, language: language.code }), signal: controller.signal, timeoutMs: 150000 })
      if (controller.signal.aborted) return
      if (data.sameLanguage) { onChange(null); setMessage({ text: `This article is already in ${language.label}.` }); return }
      const result = { ...data, label: language.label }
      if (data.complete) done.current.set(language.code, result)
      onChange(result)
    } catch (error) {
      if (controller.signal.aborted) return
      setMessage({ error: true, text: ERRORS[error?.status] || 'The article could not be translated. Please try again.', retry: error?.status === 422 ? null : language })
    } finally {
      if (request.current === controller) setBusy(null)
    }
  }

  return <div className="article-translate" ref={root}>
    <div className="article-translate-menu">
      <button ref={trigger} type="button" className="article-translate-button" aria-expanded={open} aria-controls="article-translate-languages" aria-disabled={Boolean(busy)} onClick={() => { if (!busy) setOpen(value => !value) }}>
        {busy ? <LoaderCircle className="article-translate-spinner" size={18} aria-hidden="true" /> : <Languages size={18} aria-hidden="true" />}
        <span>{busy ? 'Translating…' : 'Translate'}</span>
        {!busy && <ChevronDown size={16} aria-hidden="true" />}
      </button>
      {open && <ul id="article-translate-languages" aria-label="Translate this article to">
        {languages.map(language => <li key={language.code}><button type="button" aria-current={translation?.language === language.code ? 'true' : undefined} onClick={() => choose(language)}>{language.label}</button></li>)}
      </ul>}
    </div>
    <div className={`article-translate-status${message?.error ? ' is-error' : ''}`} role="status">
      {busy ? `Translating to ${busy.label}. This can take up to a minute.`
        : message ? <>{message.text}{message.retry && <button type="button" onClick={() => choose(message.retry)}>Try again</button>}{message.error && translation && <button type="button" onClick={showOriginal}>Show original</button>}</>
          : translation ? <><span>Translated to {translation.label} by AI. It may contain mistakes{translation.complete ? '' : ', and some parts are still in the original language'}. The original article is the official version.</span><button type="button" onClick={showOriginal}>Show original</button></> : null}
    </div>
  </div>
}
