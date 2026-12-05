import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { securityFetch as fetch } from '../services/securityFetch.js'
import './NewsletterTokenAction.css'

export default function NewsletterTokenAction({ action }) {
  const { token = '' } = useParams()
  const isUnsubscribe = action === 'unsubscribe'
  const [state, setState] = useState({ status: isUnsubscribe ? 'loading' : 'ready', message: '' })

  useEffect(() => {
    const controller = new AbortController()
    if (!isUnsubscribe) return () => controller.abort()
    setState({ status: 'loading', message: '' })
    fetch(`/api/newsletter/unsubscribe/${encodeURIComponent(token)}`, {
      method: 'GET', credentials: 'omit', cache: 'no-store', signal: controller.signal,
    }).then(async response => {
      const message = await response.text()
      if (!response.ok) throw new Error(message || 'This newsletter link could not be used.')
      setState({ status: 'success', message })
    }).catch(error => {
      if (!controller.signal.aborted) setState({ status: 'error', message: error.message || 'This newsletter link could not be used.' })
    })
    return () => controller.abort()
  }, [isUnsubscribe, token])

  const confirm = async () => {
    if (state.status === 'submitting') return
    setState({ status: 'submitting', message: '' })
    try {
      const response = await fetch(`/api/newsletter/confirm/${encodeURIComponent(token)}`, { method: 'POST', credentials: 'omit', cache: 'no-store' })
      const message = await response.text()
      if (!response.ok) throw new Error(message || 'This confirmation link could not be used.')
      setState({ status: 'success', message })
    } catch (error) {
      setState({ status: 'error', message: error.message || 'This confirmation link could not be used.' })
    }
  }

  const title = state.status === 'loading'
    ? (isUnsubscribe ? 'Updating your subscription' : 'Confirm your subscription')
    : state.status === 'success'
      ? (isUnsubscribe ? 'You’re unsubscribed' : 'Subscription confirmed')
      : (isUnsubscribe ? 'Unsubscribe link unavailable' : 'Confirmation link unavailable')

  return (
    <main className="newsletter-token-page">
      <section className="newsletter-token-panel" aria-labelledby="newsletter-token-title">
        <span className="newsletter-token-eyebrow">Municipality of Getafe</span>
        <h1 id="newsletter-token-title">{title}</h1>
        <p role="status" aria-live="polite">
          {state.status === 'loading'
            ? 'Please wait while we update your newsletter preferences.'
            : state.message || (!isUnsubscribe && state.status === 'ready' ? 'Confirm your email address to start receiving municipal news and updates.' : '')}
        </p>
        {!isUnsubscribe && state.status === 'ready' && <button className="newsletter-token-home" type="button" onClick={confirm}>Confirm email</button>}
        {state.status === 'submitting' && <p role="status">Confirming your email address…</p>}
        {(isUnsubscribe ? state.status !== 'loading' : ['success', 'error'].includes(state.status)) && <Link className="newsletter-token-home" to="/">Return to Getafe</Link>}
      </section>
    </main>
  )
}
