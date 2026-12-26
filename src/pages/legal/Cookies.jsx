import { useEffect, useState } from 'react'
import { SlidersHorizontal } from 'lucide-react'
import LegalDocumentPage from '../../components/LegalDocumentPage'
import { POLICY_UPDATED } from './legalPolicyContent'
import { defaultPreferences, readPreferences } from '../../services/cookiePreferences'
import { PREFERENCES_CHANGED } from '../../services/visitorStatistics'

function CookieChoices() {
  const [preferences, setPreferences] = useState(() => readPreferences() || defaultPreferences)
  useEffect(() => {
    const refresh = () => setPreferences(readPreferences() || defaultPreferences)
    window.addEventListener(PREFERENCES_CHANGED, refresh)
    window.addEventListener('storage', refresh)
    return () => {
      window.removeEventListener(PREFERENCES_CHANGED, refresh)
      window.removeEventListener('storage', refresh)
    }
  }, [])
  return <>
    <p>You can change these at any time. Your choices apply to this browser on this device.</p>
    <dl className="legal-choice-list">
      <div><dt>Needed for the website</dt><dd>Always on</dd></div>
      <div><dt>Visitor statistics</dt><dd>{preferences.analytics ? 'On' : 'Off'}</dd></div>
      <div><dt>Faster loading</dt><dd>{preferences.publicCache ? 'On' : 'Off'}</dd></div>
    </dl>
    <button type="button" className="legal-choice-button" onClick={() => window.dispatchEvent(new Event('open-cookie-preferences'))}><SlidersHorizontal size={16} aria-hidden="true" />Change my choices</button>
  </>
}

const cookies = [
  ['Signing in', 'Keeps you signed in to your account.', 'Until you sign out or your session ends'],
  ['Security', 'Helps protect your account and the forms you send.', 'A short time'],
  ['Your choices', 'Remembers your cookie choices and display settings.', 'Up to 1 year, or until you clear your browser'],
  ['Faster loading (optional)', 'Keeps public pages ready so that they open faster.', 'Until you turn it off or clear your browser'],
]

const sections = [
  { title: 'Your choices', text: 'Change my choices. Needed for the website. Visitor statistics. Faster loading.', content: <CookieChoices /> },
  {
    title: 'What cookies are',
    text: `Cookies are small files that a website saves in your browser. In this policy, “cookies” also means similar information that your browser keeps for a website.

We use them to keep you signed in, protect your account and remember your settings. We do not use them for advertising.`,
  },
  {
    title: 'How we use cookies',
    text: cookies.flat().join(' '),
    content: <table className="legal-cookie-table">
      <thead><tr><th scope="col">Type</th><th scope="col">What it does</th><th scope="col">How long it lasts</th></tr></thead>
      <tbody>{cookies.map(([name, purpose, duration]) => <tr key={name}><th scope="row">{name}</th><td data-label="What it does">{purpose}</td><td data-label="How long it lasts">{duration}</td></tr>)}</tbody>
    </table>,
  },
  {
    title: 'Visitor statistics',
    text: `We count visits to our public pages so that we can improve them. These counts do not use a cookie and do not identify you. They are on unless you turn them off under “Your choices”.

Our [Privacy Policy](/legal/privacy) has more details.`,
  },
  {
    title: 'Content from other companies',
    text: `Some pages show content from other companies, such as Google and Facebook, or use their services for videos and form checks. When this content loads, those companies can see your internet address and may use their own cookies. Their own policies apply.

The choices on this page do not control them, but you can block their cookies in your browser settings.`,
  },
  {
    title: 'Blocking or clearing cookies',
    text: `You can block or clear cookies in your browser settings. You can still read our public pages, but you may not be able to sign in or send a form.

If you clear them, we will ask for your choices again.`,
  },
  {
    title: 'Changes and contact',
    text: `If we change this policy, we will post the new version and its date on this page.

For questions, email support@better-getafe.raiseaticket.com or visit the [Contact page](/contact).`,
  },
]

export default function Page() {
  return <LegalDocumentPage
    contentKey="page-cookies"
    title="Cookie Policy"
    summary="How we use cookies and how to change your choices."
    legalKey="legal.cookies"
    defaultSections={sections}
    pinnedSectionId="your-choices"
    staticUntilAdminChange
    lastUpdated={POLICY_UPDATED}
    showBreadcrumb={false}
    showCopyLinks={false}
    showSummary={false}
    showBackToTop={false}
  />
}
