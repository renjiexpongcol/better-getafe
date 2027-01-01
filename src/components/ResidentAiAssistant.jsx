import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { ArrowUpRight, ChevronDown, Copy, ExternalLink, Mic, Plus, RefreshCw, Send, Sparkles, Square, ThumbsDown, ThumbsUp, Volume2, X } from 'lucide-react'
import { apiFetch } from '../services/apiTransport.js'
import { usePublicConfig } from '../context/PublicConfig.jsx'
import AssistantMessage from './assistantMessageFormat.jsx'
import AssistantSources from './AssistantSources.jsx'
import AssistantStatus from './AssistantStatus.jsx'
import SeasonalAssistant from './seasonal/SeasonalAssistant.jsx'
import { plainAnswer } from './assistantLinks.js'
import './ResidentAiAssistant.css'

const copy = {
  en: { placeholder: 'Ask me about municipal services…', send: 'Send message', reset: 'New conversation', close: 'Close assistant', welcome: 'Ask me about Getafe municipal services and published information.', suggestions: ['How do I apply for a business permit?', 'Where can I find municipal services?', 'How do I pay municipal fees?', 'Where can I report a public concern?'], sources: 'Official portal sources', sourcesShort: 'Sources', sourcesCount: count => `${count} ${count === 1 ? 'source' : 'sources'}`, closeSources: 'Close sources', contact: 'Contact the Municipality', helpful: 'Helpful', notHelpful: 'Not helpful', working: 'Searching published information…', phaseSearching: 'Searching the portal…', phaseGovernment: 'Searching government websites…', phaseWeb: 'Searching the web…', outsideSource: 'Outside this portal', phaseReviewing: 'Reviewing sources…', phaseDirectory: 'Checking the emergency directory…', phaseComposing: 'Writing your answer…', unavailable: 'I can’t connect right now. Please try again or contact the Municipality.', privacy: 'AI responses can be incomplete. Do not enter personal or sensitive information.', listen: 'Read response aloud', stop: 'Stop reading', voice: 'Use voice input', retry: 'Try this question again', copy: 'Copy response', timestamp: 'Sent', basis: 'Answers from published portal information', suggested: 'Suggested questions', moreHelp: 'Still need help?' },
  fil: { placeholder: 'Magtanong tungkol sa serbisyo ng munisipyo…', send: 'Ipadala', reset: 'Bagong usapan', close: 'Isara ang assistant', welcome: 'Magtanong tungkol sa mga serbisyo at impormasyong inilathala ng Getafe.', suggestions: ['Paano mag-apply para sa business permit?', 'Saan makikita ang mga serbisyo ng munisipyo?', 'Paano magbayad ng bayarin sa munisipyo?', 'Saan mag-uulat ng problema sa komunidad?'], sources: 'Mga opisyal na sanggunian', sourcesShort: 'Sanggunian', sourcesCount: count => `${count} sanggunian`, closeSources: 'Isara ang mga sanggunian', contact: 'Makipag-ugnayan sa Munisipyo', helpful: 'Nakatulong', notHelpful: 'Hindi nakatulong', working: 'Naghahanap sa mga inilathalang impormasyon…', phaseSearching: 'Naghahanap sa portal…', phaseGovernment: 'Naghahanap sa mga website ng gobyerno…', phaseWeb: 'Naghahanap sa web…', outsideSource: 'Labas ng portal na ito', phaseReviewing: 'Sinusuri ang mga sanggunian…', phaseDirectory: 'Tinitingnan ang emergency directory…', phaseComposing: 'Isinusulat ang sagot…', unavailable: 'Hindi ako makakonekta ngayon. Subukan ulit o makipag-ugnayan sa Munisipyo.', privacy: 'Maaaring hindi kumpleto ang sagot ng AI. Huwag maglagay ng personal o sensitibong impormasyon.', listen: 'Basahin nang malakas', stop: 'Itigil ang pagbasa', voice: 'Gumamit ng boses', retry: 'Ulitin ang tanong', copy: 'Kopyahin ang sagot', timestamp: 'Ipinadala', basis: 'Sagot mula sa impormasyong nasa portal', suggested: 'Mga mungkahing tanong', moreHelp: 'Kailangan pa ng tulong?' },
  ceb: { placeholder: 'Pangutana bahin sa serbisyo sa munisipyo…', send: 'Ipadala', reset: 'Bag-ong panag-istorya', close: 'Sirad-i ang assistant', welcome: 'Pangutana bahin sa mga serbisyo ug gipatik nga impormasyon sa Getafe.', suggestions: ['Unsaon pag-apply og business permit?', 'Asa makita ang mga serbisyo sa munisipyo?', 'Unsaon pagbayad sa bayronon sa munisipyo?', 'Asa ireport ang problema sa komunidad?'], sources: 'Opisyal nga mga tinubdan', sourcesShort: 'Tinubdan', sourcesCount: count => `${count} ka tinubdan`, closeSources: 'Sirad-i ang mga tinubdan', contact: 'Kontaka ang Munisipyo', helpful: 'Makatabang', notHelpful: 'Dili makatabang', working: 'Nangita sa gipatik nga impormasyon…', phaseSearching: 'Nangita sa portal…', phaseGovernment: 'Nangita sa mga website sa gobyerno…', phaseWeb: 'Nangita sa web…', outsideSource: 'Gawas niining portal', phaseReviewing: 'Gisusi ang mga tinubdan…', phaseDirectory: 'Gisusi ang emergency directory…', phaseComposing: 'Gisulat ang tubag…', unavailable: 'Dili ko makakonekta karon. Sulayi pag-usab o kontaka ang Munisipyo.', privacy: 'Mahimong dili kompleto ang tubag sa AI. Ayaw pagbutang og personal o sensitibong impormasyon.', listen: 'Basaha og kusog', stop: 'Hunonga ang pagbasa', voice: 'Gamita ang tingog', retry: 'Sulayi pag-usab ang pangutana', copy: 'Kopyaha ang tubag', timestamp: 'Gipadala', basis: 'Tubag gikan sa impormasyon sa portal', suggested: 'Mga gisugyot nga pangutana', moreHelp: 'Nanginahanglan pa og tabang?' },
}

const extraSuggestions = {
  en: ['How do I request a barangay clearance?', 'What documents do I need for civil registry services?', 'Where can I find health services?', 'How can I contact a municipal office?', 'How do I report a road or streetlight issue?', 'Where can I find disaster assistance?'],
  fil: ['Paano kumuha ng barangay clearance?', 'Anong mga dokumento ang kailangan sa civil registry?', 'Saan makakakuha ng serbisyong pangkalusugan?', 'Paano makikipag-ugnayan sa tanggapan ng munisipyo?', 'Saan iuulat ang problema sa kalsada o ilaw?', 'Saan hihingi ng tulong sa sakuna?'],
  ceb: ['Unsaon pagkuha og barangay clearance?', 'Unsa nga mga dokumento ang gikinahanglan sa civil registry?', 'Asa makakuha og serbisyong panglawas?', 'Unsaon pagkontak sa opisina sa munisipyo?', 'Asa ireport ang problema sa dalan o suga?', 'Asa mangayo og tabang panahon sa katalagman?'],
}

function questionsForRound(configured, fallback, extra, round) {
  const pool = [...new Set([...(configured || []), ...fallback, ...extra].filter(value => typeof value === 'string' && value.trim()))]
  if (pool.length <= 4) return pool
  const start = (round * 4) % pool.length
  return Array.from({ length: 4 }, (_, index) => pool[(start + index) % pool.length])
}

function initialLanguage() {
  const value = String(navigator.language || '').toLowerCase()
  return value.startsWith('fil') || value.startsWith('tl') ? 'fil' : value.startsWith('ceb') ? 'ceb' : 'en'
}

function availableLanguages(values = []) {
  const names = values.map(value => String(value).toLowerCase())
  return [
    ...(names.some(value => /english|^en$/.test(value)) ? ['en'] : []),
    ...(names.some(value => /filipino|tagalog|^fil$/.test(value)) ? ['fil'] : []),
    ...(names.some(value => /cebuano|bisaya|^ceb$/.test(value)) ? ['ceb'] : []),
  ]
}

function parseFrames(buffer, onEvent) {
  const frames = buffer.split('\n\n')
  for (const frame of frames.slice(0, -1)) {
    let event = 'message'
    const data = []
    for (const line of frame.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim()
      if (line.startsWith('data:')) data.push(line.slice(5).trim())
    }
    if (data.length) { try { onEvent(event, JSON.parse(data.join('\n'))) } catch { /* Ignore malformed stream frames. */ } }
  }
  return frames.at(-1) || ''
}

// The button shows where visitors look for help. Elsewhere it would cover maps,
// lists and articles. A conversation that has started stays reachable on every page.
const offersAssistant = pathname => pathname === '/' || /^\/(services|help|contact)(\/|$)/.test(pathname)

export default function ResidentAiAssistant() {
  const { pathname } = useLocation()
  const [scrolled, setScrolled] = useState(false)
  const publicConfig = usePublicConfig()
  const [config, setConfig] = useState(null)
  const [language, setLanguage] = useState(initialLanguage)
  const [open, setOpen] = useState(false)
  const [message, setMessage] = useState('')
  const [messages, setMessages] = useState([])
  const [streaming, setStreaming] = useState(false)
  const [status, setStatus] = useState(null)
  const [error, setError] = useState('')
  const [failedAttempts, setFailedAttempts] = useState(0)
  const [suggestionRound, setSuggestionRound] = useState(0)
  const [suggestionsPaused, setSuggestionsPaused] = useState(false)
  const [listening, setListening] = useState(false)
  const [speakingId, setSpeakingId] = useState(null)
  // Which answer has its source list expanded; at most one at a time.
  const [openSources, setOpenSources] = useState(null)
  const panelRef = useRef(null)
  const inputRef = useRef(null)
  const launcherRef = useRef(null)
  const abortRef = useRef(null)
  const speechRef = useRef(null)
  const labels = copy[language]
  const portalLogo = publicConfig['general.logo'] || '/assets/getafe-seal.png'
  const handleLogoError = event => {
    if (event.currentTarget.getAttribute('src') !== '/assets/getafe-seal.png') event.currentTarget.src = '/assets/getafe-seal.png'
    else event.currentTarget.hidden = true
  }

  useEffect(() => {
    let active = true
    apiFetch('/api/ai/assistant/config', { timeoutMs: 5000 }).then(async response => {
      const body = await response.json().catch(() => ({}))
      if (active && response.ok && body.enabled) setConfig(body)
    }).catch(() => {})
    return () => { active = false; abortRef.current?.abort(); speechRef.current?.abort(); window.speechSynthesis?.cancel() }
  }, [])

  // Shrinks to its icon once the visitor starts reading.
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 160)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  useEffect(() => {
    if (!config) return
    const offered = availableLanguages(config.supportedLanguages)
    if (offered.length && !offered.includes(language)) setLanguage(offered[0])
  }, [config, language])

  useEffect(() => {
    if (!open) return undefined
    const timer = setTimeout(() => inputRef.current?.focus(), 50)
    const escape = event => { if (event.key === 'Escape') { setOpen(false); window.speechSynthesis?.cancel(); setSpeakingId(null) } }
    window.addEventListener('keydown', escape)
    // The button is hidden while the window is open, so it takes the focus back afterwards.
    return () => { clearTimeout(timer); window.removeEventListener('keydown', escape); launcherRef.current?.focus({ preventScroll: true }) }
  }, [open])

  useEffect(() => {
    if (!open || messages.length || suggestionsPaused) return undefined
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') setSuggestionRound(round => round + 1)
    }, 8000)
    return () => window.clearInterval(timer)
  }, [open, messages.length, suggestionsPaused])

  useEffect(() => {
    if (open && messages.length && panelRef.current) panelRef.current.scrollTop = panelRef.current.scrollHeight
  }, [messages, open])

  if (!config?.enabled) return null

  const updateMessage = (id, updater) => setMessages(current => current.map(item => item.id === id ? updater(item) : item))
  const submit = async (value, { historyOverride, existingUser } = {}) => {
    const question = String(value ?? message).trim()
    if (!question || streaming) return
    const history = (historyOverride || messages).slice(-16).map(item => ({ role: item.role, content: item.text }))
    setMessage(''); setError(''); setOpen(true)
    const userMessage = existingUser || { id: crypto.randomUUID(), role: 'user', text: question, createdAt: new Date().toISOString() }
    const assistantMessage = { id: crypto.randomUUID(), role: 'assistant', text: '', sources: [], recommendations: [], requestId: null, rating: null, createdAt: new Date().toISOString() }
    setMessages(current => existingUser ? [...current.filter(item => current.indexOf(item) <= current.indexOf(existingUser)), assistantMessage] : [...current, userMessage, assistantMessage])
    setStreaming(true)
    const controller = new AbortController(); abortRef.current = controller
    let attemptFailed = false
    try {
      const response = await apiFetch('/api/ai/assistant/chat', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' }, body: JSON.stringify({ question, language, history }), signal: controller.signal, timeoutMs: 60000 })
      if (!response.ok) {
        const body = await response.json().catch(() => ({}))
        throw new Error(body.error || labels.unavailable)
      }
      if (!response.body) throw new Error(labels.unavailable)
      const reader = response.body.getReader()
      const decoder = new window.TextDecoder()
      let buffer = ''
      let receivedText = ''
      const onEvent = (event, data) => {
        if (event === 'delta' && typeof data.text === 'string') { receivedText += data.text; updateMessage(assistantMessage.id, item => ({ ...item, text: item.text + data.text })) }
        if (event === 'replace' && typeof data.text === 'string') { receivedText = data.text; updateMessage(assistantMessage.id, item => ({ ...item, text: data.text })) }
        if (event === 'meta' && data.requestId) updateMessage(assistantMessage.id, item => ({ ...item, requestId: data.requestId }))
        // The phase disappears as soon as the answer starts arriving.
        if (event === 'status' && typeof data.phase === 'string') setStatus(current => ({ phase: data.phase, sites: Array.isArray(data.sites) ? data.sites : current?.sites }))
        if (event === 'delta') setStatus(current => (current ? null : current))
        if (event === 'sources' && Array.isArray(data)) updateMessage(assistantMessage.id, item => ({ ...item, sources: data }))
        if (event === 'recommendations' && Array.isArray(data)) updateMessage(assistantMessage.id, item => ({ ...item, recommendations: data.filter(value => typeof value === 'string').slice(0, 2) }))
        if (event === 'error') { attemptFailed = true; setError(data.error || labels.unavailable) }
      }
      while (true) {
        const { value: chunk, done } = await reader.read()
        buffer += decoder.decode(chunk || new Uint8Array(), { stream: !done })
        buffer = parseFrames(buffer, onEvent)
        if (done) break
      }
      const tail = buffer.trim()
      if (tail.startsWith('event:')) parseFrames(`${tail}\n\n`, onEvent)
      if (!receivedText) { attemptFailed = true; updateMessage(assistantMessage.id, item => ({ ...item, text: labels.unavailable })) }
    } catch (requestError) {
      if (requestError?.name !== 'AbortError') {
        attemptFailed = true
        setError(requestError.message || labels.unavailable)
        updateMessage(assistantMessage.id, item => ({ ...item, text: labels.unavailable }))
      }
    } finally { if (attemptFailed) setFailedAttempts(count => count + 1); setStreaming(false); setStatus(null); abortRef.current = null; inputRef.current?.focus() }
  }

  const reset = () => { abortRef.current?.abort(); speechRef.current?.abort(); window.speechSynthesis?.cancel(); setSpeakingId(null); setListening(false); setMessages([]); setError(''); setFailedAttempts(0); setOpenSources(null); setSuggestionRound(round => round + 1); setStreaming(false); setStatus(null); setMessage(''); inputRef.current?.focus() }
  const rate = async (item, rating) => {
    if (!item.requestId || item.rating) return
    updateMessage(item.id, current => ({ ...current, rating }))
    try { await apiFetch('/api/ai/assistant/feedback', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ requestId: item.requestId, rating }) }) } catch { /* Feedback is optional and must not interrupt the chat. */ }
  }
  const welcome = language === 'en' ? config.welcomeMessage || labels.welcome : labels.welcome
  const suggestions = questionsForRound(language === 'en' ? config.suggestedQuestions : [], labels.suggestions, extraSuggestions[language], suggestionRound)
  const locale = language === 'fil' ? 'fil-PH' : language === 'ceb' ? 'ceb-PH' : 'en-PH'
  const timestamp = value => value ? new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).format(new Date(value)) : ''
  const retry = item => {
    const index = messages.findIndex(messageItem => messageItem.id === item.id)
    const userItem = [...messages.slice(0, index)].reverse().find(messageItem => messageItem.role === 'user')
    if (userItem && !streaming) submit(userItem.text, { historyOverride: messages.slice(0, index), existingUser: userItem })
  }
  const toggleSpeech = item => {
    if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) return
    if (speakingId === item.id) { window.speechSynthesis.cancel(); setSpeakingId(null); return }
    window.speechSynthesis.cancel()
    const utterance = new window.SpeechSynthesisUtterance(plainAnswer(item.text))
    utterance.lang = language === 'fil' ? 'fil-PH' : language === 'ceb' ? 'ceb-PH' : 'en-PH'
    utterance.onend = utterance.onerror = () => setSpeakingId(null)
    setSpeakingId(item.id); window.speechSynthesis.speak(utterance)
  }
  const toggleVoice = () => {
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!Recognition) return
    if (speechRef.current) { speechRef.current.abort(); speechRef.current = null; setListening(false); return }
    const recognition = new Recognition()
    recognition.lang = language === 'fil' ? 'fil-PH' : language === 'ceb' ? 'ceb-PH' : 'en-PH'
    recognition.interimResults = false
    recognition.onresult = event => setMessage(current => `${current}${current ? ' ' : ''}${event.results[0][0].transcript}`)
    recognition.onerror = () => setListening(false)
    recognition.onend = () => { speechRef.current = null; setListening(false) }
    speechRef.current = recognition; setListening(true); recognition.start()
  }
  const latestAnswer = [...messages].reverse().find(item => item.role === 'assistant' && item.text)
  const phaseLabel = {
    searching: labels.phaseSearching,
    government: labels.phaseGovernment,
    web: labels.phaseWeb,
    reviewing: labels.phaseReviewing,
    directory: labels.phaseDirectory,
    composing: labels.phaseComposing,
  }[status?.phase] || labels.working
  const isPending = item => streaming && item.role === 'assistant' && !item.text && item === messages.at(-1)
  // A citation marker opens that answer's source list and moves to the entry it
  // names, so a resident can check the claim against the published page.
  const focusSource = (item, number) => {
    if (!item.sources?.[number - 1]) return
    setOpenSources(item.id)
    // The entry only exists once the window has rendered, and it is hidden
    // until its website is expanded.
    window.requestAnimationFrame(() => {
      const element = document.getElementById(`${item.id}-source-${number}`)
      if (!element) return
      element.closest('details').open = true
      element.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
      element.focus({ preventScroll: true })
    })
  }

  return <>
    {open && <section id="resident-ai-panel" className="resident-ai-panel" role="dialog" aria-modal="false" aria-labelledby="resident-ai-title">
      <header className="resident-ai-header"><SeasonalAssistant part="header" /><span className="resident-ai-avatar"><img src={portalLogo} alt="" onError={handleLogoError}/></span><div className="resident-ai-heading"><strong id="resident-ai-title">{config.assistantName || 'Getafe AI Assistant'}</strong><small>{labels.basis}</small></div>
        <label className="resident-ai-language"><span className="sr-only">Response language</span><select value={language} onChange={event => setLanguage(event.target.value)} aria-label="Response language">{availableLanguages(config.supportedLanguages).map(code => <option value={code} key={code}>{code === 'en' ? 'English' : code === 'fil' ? 'Filipino' : 'Cebuano'}</option>)}</select></label>
        <button type="button" className="resident-ai-icon-button" aria-label={labels.reset} title={labels.reset} onClick={reset}><Plus size={19}/></button>
        <button type="button" className="resident-ai-icon-button" aria-label={labels.close} onClick={() => setOpen(false)}><X size={19}/></button>
      </header>
      <div className="resident-ai-messages" ref={panelRef} aria-live="polite">
        {!messages.length && <div className="resident-ai-welcome"><SeasonalAssistant part="greeting" language={language} /><span className="resident-ai-welcome-icon" aria-hidden="true"><Sparkles size={20}/></span><p>{welcome}</p>
          {!!suggestions?.length && <div className="resident-ai-suggestions" role="group" aria-label={labels.suggested} onMouseEnter={() => setSuggestionsPaused(true)} onMouseLeave={() => setSuggestionsPaused(false)} onFocus={() => setSuggestionsPaused(true)} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setSuggestionsPaused(false) }}><span className="resident-ai-suggestions-title" aria-hidden="true">{labels.suggested}</span><div className="resident-ai-suggestion-list" key={suggestionRound}>{suggestions.map(question => <button type="button" key={question} disabled={streaming} onClick={() => submit(question)}><span>{question}</span><ArrowUpRight size={16} aria-hidden="true"/></button>)}</div></div>}
        </div>}
        {messages.map(item => <article className={`resident-ai-message ${item.role}${isPending(item) ? ' is-pending' : ''}`} key={item.id}>
          <div className="resident-ai-bubble">{item.text ? (item.role === 'assistant' ? <AssistantMessage text={item.text} sources={item.sources} onCitation={number => focusSource(item, number)} /> : <p>{item.text}</p>) : isPending(item) ? <AssistantStatus label={phaseLabel} sites={status?.sites} portalLogo={portalLogo} onLogoError={handleLogoError} /> : null}
            {item.role === 'assistant' && !!item.text && !streaming && <div className="resident-ai-actions"><AssistantSources sources={item.sources} portalLogo={portalLogo} label={labels.sourcesShort} fullLabel={item.sources?.every(source => source.url?.startsWith('/')) ? labels.sources : labels.sourcesShort} countLabel={labels.sourcesCount} closeLabel={labels.closeSources} outsideLabel={labels.outsideSource} anchorPrefix={item.id} open={openSources === item.id} onOpenChange={next => setOpenSources(next ? item.id : null)}/>{item.requestId && <div className="resident-ai-action-group"><button type="button" aria-label={labels.helpful} title={labels.helpful} aria-pressed={item.rating === 'helpful'} disabled={Boolean(item.rating) || streaming} onClick={() => rate(item, 'helpful')}><ThumbsUp size={14}/></button><button type="button" aria-label={labels.notHelpful} title={labels.notHelpful} aria-pressed={item.rating === 'not_helpful'} disabled={Boolean(item.rating) || streaming} onClick={() => rate(item, 'not_helpful')}><ThumbsDown size={14}/></button></div>}<div className="resident-ai-action-group"><button type="button" aria-label={labels.copy} title={labels.copy} onClick={() => navigator.clipboard?.writeText(plainAnswer(item.text))}><Copy size={14}/></button><button type="button" aria-label={speakingId === item.id ? labels.stop : labels.listen} title={speakingId === item.id ? labels.stop : labels.listen} aria-pressed={speakingId === item.id} onClick={() => toggleSpeech(item)}>{speakingId === item.id ? <Square size={13} fill="currentColor"/> : <Volume2 size={14}/>}</button><button type="button" aria-label={labels.retry} title={labels.retry} disabled={streaming} onClick={() => retry(item)}><RefreshCw size={14}/></button></div></div>}
          </div>
          {item.role === 'user' && <time className="resident-ai-timestamp resident-ai-user-timestamp" dateTime={item.createdAt}>{timestamp(item.createdAt)}</time>}
        </article>)}
        {!!latestAnswer?.recommendations?.length && !streaming && <div className="resident-ai-followups" aria-label="Suggested next questions">{latestAnswer.recommendations.map(question => <button type="button" key={question} onClick={() => submit(question)}>{question}</button>)}</div>}
        {error && <div className="resident-ai-error" role="alert">{error}<a href="/contact">{labels.contact}</a></div>}
      </div>
      {failedAttempts >= 2 && <div className="resident-ai-handoff"><span>{labels.moreHelp}</span><a href="/contact">{labels.contact} <ExternalLink size={13}/></a></div>}
      <form className="resident-ai-compose" onSubmit={event => { event.preventDefault(); submit() }}>
        {(window.SpeechRecognition || window.webkitSpeechRecognition) && <button type="button" className={`resident-ai-voice-button ${listening ? 'is-listening' : ''}`} aria-label={listening ? 'Stop voice input' : labels.voice} title={listening ? 'Stop voice input' : labels.voice} aria-pressed={listening} onClick={toggleVoice} disabled={streaming}><Mic size={18}/></button>}
        <textarea ref={inputRef} value={message} onChange={event => setMessage(event.target.value)} placeholder={copy[language].placeholder} maxLength={1200} rows={1} aria-label={copy[language].placeholder} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); submit() } }}/>
        <button type="submit" disabled={!message.trim() || streaming} aria-label={copy[language].send} title={copy[language].send}>{streaming ? <span className="resident-ai-spinner"/> : <Send size={17}/>}</button>
      </form>
      <footer className="resident-ai-disclaimer">{labels.privacy}</footer>
    </section>}
    {(open || messages.length > 0 || offersAssistant(pathname)) && <button ref={launcherRef} type="button" title={open ? undefined : 'Ask Getafe AI'} className={`resident-ai-launcher${open ? ' is-open' : ''}${scrolled ? ' is-compact' : ''}`} aria-label={open ? labels.close : `Open ${config.assistantName || 'Getafe AI Assistant'}`} aria-expanded={open} aria-controls="resident-ai-panel" onClick={() => setOpen(value => !value)}>
      {open ? <ChevronDown size={22}/> : <span className="resident-ai-launcher-mark" aria-hidden="true"><Sparkles size={18}/><SeasonalAssistant part="launcher" /></span>}<span className="resident-ai-launcher-label">{open ? 'Close' : 'Ask Getafe AI'}</span>
    </button>}
  </>
}
