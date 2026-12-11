import { useId } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import ModalDialog from './ModalDialog'
import './ImageLightbox.css'

const FILENAME_PATTERN = /(?:^|[\\/])[^\\/]+\.(?:avif|bmp|gif|jpe?g|png|svg|webp)(?:[?#].*)?$/i

function readableMetadata(value) {
  if (typeof value !== 'string') return ''
  const text = value.trim()
  return text && !FILENAME_PATTERN.test(text) ? text : ''
}

export default function ImageLightbox({ images, currentIndex, articleTitle, contextLabel = 'News & Updates', onClose, onPrevious, onNext, returnFocusTo }) {
  const titleId = useId()
  const captionId = useId()
  const image = images[currentIndex] || images[0]
  const multi = images.length > 1
  const imageAlt = readableMetadata(image?.alt) || readableMetadata(articleTitle) || 'Article image'
  const altDescription = readableMetadata(image?.alt)
  const caption = readableMetadata(image?.caption) || readableMetadata(image?.description) || (altDescription !== articleTitle ? altDescription : '')
  const credit = readableMetadata(image?.photographer) || readableMetadata(image?.credit) || readableMetadata(image?.source)
  const hasFooter = Boolean(caption || credit || multi)

  if (!image || typeof document === 'undefined') return null

  const close = () => {
    onClose()
  }

  const closeFromBackground = event => {
    const target = event.target
    if (target === event.currentTarget || (target instanceof Element && target.closest('.article-gallery-lightbox-stage') && !target.closest('button, img, video'))) close()
  }

  const handleKeyDown = event => {
    if (multi && event.key === 'ArrowLeft') {
      event.preventDefault()
      onPrevious()
      return
    }
    if (multi && event.key === 'ArrowRight') {
      event.preventDefault()
      onNext()
      return
    }
  }

  return <ModalDialog surface={false} themeClass="public-modal" backdropClass="article-gallery-lightbox-backdrop" labelledBy={articleTitle ? titleId : undefined} describedBy={hasFooter ? captionId : undefined} label={articleTitle ? undefined : 'Article image preview'} onClose={close} returnFocusRef={{ current: returnFocusTo }}>
    <section
      className="article-gallery-lightbox"
      onClick={closeFromBackground}
      onKeyDown={handleKeyDown}
    >
      <header className="article-gallery-lightbox-header">
        <div className="article-gallery-lightbox-context">
          <p>{contextLabel}</p>
          {articleTitle && <h2 id={titleId}>{articleTitle}</h2>}
        </div>
      </header>
      <figure className="article-gallery-lightbox-figure">
        <div className="article-gallery-lightbox-stage">
          {multi && <button type="button" className="article-gallery-arrow previous" aria-label="Previous image" onClick={onPrevious} data-icon-button="ghost"><ChevronLeft size={24} aria-hidden="true" /></button>}
          {image.content_type?.startsWith('video/')
            ? <video className="article-gallery-lightbox-image" src={image.url} autoPlay muted loop playsInline preload="auto" controlsList="nodownload noplaybackrate" disablePictureInPicture disableRemotePlayback onContextMenu={event => event.preventDefault()} aria-label={`Article video: ${imageAlt}`} />
            : <img className="article-gallery-lightbox-image" src={image.url} alt={imageAlt} />}
          {multi && <button type="button" className="article-gallery-arrow next" aria-label="Next image" onClick={onNext} data-icon-button="ghost"><ChevronRight size={24} aria-hidden="true" /></button>}
        </div>
        {hasFooter && <figcaption className="article-gallery-lightbox-caption" id={captionId}>
          <span className="article-gallery-lightbox-caption-copy">
            {caption && <span>{caption}</span>}
            {credit && <small>{credit}</small>}
          </span>
          {multi && <span className="article-gallery-lightbox-count" aria-live="polite">Image {currentIndex + 1} of {images.length}</span>}
        </figcaption>}
      </figure>
    </section>
  </ModalDialog>
}
