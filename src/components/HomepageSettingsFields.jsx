import { useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, Check, X } from 'lucide-react'
import { publicApi } from '../services/apiClient'
import { homepagePhotos, homepageSections, serializeHomepageSections } from '../services/homepageLayout'

export function HomepageSectionsField({ value, disabled, onChange }) {
  const sections = homepageSections(value)
  const move = (index, step) => {
    const next = [...sections]
    ;[next[index], next[index + step]] = [next[index + step], next[index]]
    onChange(serializeHomepageSections(next))
  }
  const toggle = id => onChange(serializeHomepageSections(sections.map(section => section.id === id ? { ...section, hidden: !section.hidden } : section)))
  return <ol className="settings-homepage-sections">{sections.map((section, index) => <li key={section.id}>
    <label><input type="checkbox" checked={!section.hidden} disabled={disabled} onChange={() => toggle(section.id)} /> <span>{section.label}</span></label>
    <button type="button" disabled={disabled || index === 0} aria-label={`Move ${section.label} up`} onClick={() => move(index, -1)}><ArrowUp size={16} aria-hidden="true" /></button>
    <button type="button" disabled={disabled || index === sections.length - 1} aria-label={`Move ${section.label} down`} onClick={() => move(index, 1)}><ArrowDown size={16} aria-hidden="true" /></button>
  </li>)}</ol>
}

export function HomepagePhotosField({ value, disabled, inputProps, onChange }) {
  const [available, setAvailable] = useState([])
  const chosen = homepagePhotos(value)
  // Published stories have permanent photo addresses; media library links expire.
  useEffect(() => {
    let active = true
    publicApi('/news?limit=24&public=true', { persist: false })
      .then(data => { if (active) setAvailable((data.items || []).filter(item => item.featured_image && !item.featured_media_type?.startsWith('video/')).map(item => ({ src: item.featured_image, title: item.title }))) })
      .catch(() => { /* Addresses can still be typed. */ })
    return () => { active = false }
  }, [])
  const toggle = src => onChange((chosen.includes(src) ? chosen.filter(item => item !== src) : [...chosen, src]).join('\n'))
  return <div className="settings-homepage-photos">
    {chosen.length > 0 && <ul aria-label="Chosen photos">{chosen.map((src, index) => <li key={src}><img src={src} alt="" /><button type="button" disabled={disabled} aria-label={`Remove photo ${index + 1}`} onClick={() => toggle(src)}><X size={16} aria-hidden="true" /></button></li>)}</ul>}
    {available.length > 0 && <details><summary>Choose from published stories</summary><div>{available.map(({ src, title }) => <button type="button" key={src} disabled={disabled || (!chosen.includes(src) && chosen.length >= 6)} aria-pressed={chosen.includes(src)} aria-label={title} title={title} onClick={() => toggle(src)}><img src={src} alt="" loading="lazy" />{chosen.includes(src) && <Check size={18} aria-hidden="true" />}</button>)}</div></details>}
    <textarea {...inputProps} rows={4} value={value ?? ''} onChange={event => onChange(event.target.value)} />
  </div>
}
