import { useState } from 'react'

// The line shown while an answer is being prepared: the marks of the sites
// being read, overlapping when there are several, beside the current phase.

// Icons come from the agencies' own sites. Those that do not allow it (or whose
// file is too large for a mark this small) use initials.
const SITE_MARKS = {
  psa: { initials: 'PSA' },
  dilg: { initials: 'DILG', icon: 'https://www.dilg.gov.ph/favicon.ico' },
  dti: { initials: 'DTI', icon: 'https://www.dti.gov.ph/favicon.ico' },
  bir: { initials: 'BIR' },
  sss: { initials: 'SSS', icon: 'https://www.sss.gov.ph/favicon.ico' },
  philhealth: { initials: 'PH', icon: 'https://www.philhealth.gov.ph/favicon.ico' },
  dswd: { initials: 'SWD' },
  nbi: { initials: 'NBI', icon: 'https://nbi.gov.ph/favicon.ico' },
  pagasa: { initials: 'PAG', icon: 'https://pagasa.dost.gov.ph/themes/hiraia/assets/images/favicon.ico' },
  doh: { initials: 'DOH' },
  dfa: { initials: 'DFA' },
  lto: { initials: 'LTO' },
  pagibig: { initials: 'PIF' },
  web: { initials: 'WEB' },
  bettergov: { initials: 'BG', icon: 'https://statistics.bettergov.ph/icon.svg' },
}
const PORTAL_ONLY = [{ key: 'portal', name: 'Better Getafe' }]

function SiteMark({ site, portalLogo, onLogoError }) {
  const [failed, setFailed] = useState(false)
  if (site.key === 'portal') return <img className="resident-ai-status-mark" src={portalLogo} alt="" title={site.name} onError={onLogoError} />
  const mark = SITE_MARKS[site.key]
  if (!mark) return null
  if (mark.icon && !failed) return <img className="resident-ai-status-mark" src={mark.icon} alt="" title={site.name} referrerPolicy="no-referrer" onError={() => setFailed(true)} />
  return <span className="resident-ai-status-mark is-initials" title={site.name} aria-hidden="true">{mark.initials}</span>
}

export default function AssistantStatus({ label, sites, portalLogo, onLogoError }) {
  const shown = sites?.length ? sites.slice(0, 4) : PORTAL_ONLY
  return <p className="resident-ai-thinking" role="status">
    <span className="resident-ai-status-marks">{shown.map(site => <SiteMark key={site.key} site={site} portalLogo={portalLogo} onLogoError={onLogoError} />)}</span>
    <span className="resident-ai-shimmer">{label}</span>
  </p>
}
