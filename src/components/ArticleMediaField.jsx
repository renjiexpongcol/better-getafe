import { useState } from 'react'
import { Film, ImageOff, Image as ImageIcon } from 'lucide-react'
import './ArticleMediaField.css'

// Cover image or article video: a preview, a short explanation and its actions.
export default function ArticleMediaField({ title, help, kind = 'image', value, src, onRemove, disabled, children }) {
  const [failedSrc, setFailedSrc] = useState('')
  const video = kind === 'video'
  const failed = Boolean(value) && (!src || failedSrc === src)
  const EmptyIcon = video ? Film : ImageIcon
  return <section className="article-media-card" aria-label={title}>
    <div className={`article-media-preview${value && !failed ? ' has-media' : ''}`}>
      {!value && <span className="article-media-placeholder"><EmptyIcon size={24} aria-hidden="true" />{video ? 'No video selected' : 'No cover selected'}</span>}
      {failed && <span className="article-media-placeholder is-missing" role="status"><ImageOff size={24} aria-hidden="true" />{video ? 'Video unavailable' : 'Image unavailable'}</span>}
      {value && !failed && (video
        ? <video key={src} src={src} controls preload="metadata" onError={() => setFailedSrc(src)} />
        : <img key={src} src={src} alt="Selected cover" onError={() => setFailedSrc(src)} />)}
    </div>
    <div className="article-media-body">
      <h3>{title}</h3>
      <p>{help}</p>
      <div className="article-media-actions">
        {children}
        {value && <button type="button" className="article-media-remove" disabled={disabled} onClick={onRemove}>Remove<span className="sr-only"> {title.toLowerCase()}</span></button>}
      </div>
    </div>
  </section>
}
