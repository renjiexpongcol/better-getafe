import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { securityFetch } from '../services/securityFetch.js'
import { ROUTES } from '../routeRegistry'
import { Alert } from './ui/Primitives'

// Tells administrators that a release brought database updates to apply.
export default function DatabaseUpdateNotice() {
  const [count, setCount] = useState(0)
  useEffect(() => {
    let active = true
    securityFetch('/api/admin/settings/database-management/pending', { credentials: 'include' })
      .then(response => response.ok ? response.json() : null)
      .then(result => { if (active) setCount(result?.pending?.length || 0) })
      .catch(() => {})
    return () => { active = false }
  }, [])
  if (!count) return null
  return <Alert tone="warning">{count === 1 ? 'A database update is' : `${count} database updates are`} waiting. <Link to={ROUTES.admin.setting('database')} style={{ textDecoration: 'underline', fontWeight: 600 }}>Review and apply</Link></Alert>
}
