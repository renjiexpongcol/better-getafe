import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Sparkles, X } from 'lucide-react'
import { usePublicConfig } from '../context/PublicConfig'
import { watchLiveContent } from '../services/liveContent'
import './LiveUpdateNotice.css'

export default function LiveUpdateNotice() {
  const settings = usePublicConfig()
  const enabled = settings.ready && settings['homepage.liveUpdates'] !== false
  const [item, setItem] = useState(null)
  useEffect(() => enabled ? watchLiveContent(setItem) : undefined, [enabled])
  const path = item && `${['event', 'meeting'].includes(item.content_type) ? '/events' : '/news'}/${encodeURIComponent(item.slug)}`
  return <div className="live-update-region" role="status">{enabled && item && <div className="live-update">
    <Sparkles size={18} aria-hidden="true" />
    <div><strong>New update</strong><Link to={path} onClick={() => setItem(null)}>{item.title}</Link></div>
    <button type="button" data-icon-button="ghost" aria-label="Dismiss new update" onClick={() => setItem(null)}><X size={17} /></button>
  </div>}</div>
}
