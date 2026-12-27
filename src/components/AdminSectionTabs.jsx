import { useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { ADMIN_MODULE_PATHS } from '../routeRegistry'
import './AdminSectionTabs.css'

// Pages that belong together share one sidebar entry and switch here.
export default function AdminSectionTabs({ label, tabs, active }) {
  const bar = useRef(null)
  useEffect(() => {
    const nav = bar.current, current = nav?.querySelector('[aria-current=page]')
    if (current) nav.scrollLeft = current.offsetLeft - nav.offsetLeft - (nav.clientWidth - current.offsetWidth) / 2
  }, [active])
  if (tabs.length < 2) return null
  return <nav ref={bar} className="admin-section-tabs" aria-label={`${label} sections`}>
    {tabs.map(tab => <Link key={tab.module} to={ADMIN_MODULE_PATHS[tab.module]} aria-current={tab.module === active ? 'page' : undefined}>{tab.label}</Link>)}
  </nav>
}
