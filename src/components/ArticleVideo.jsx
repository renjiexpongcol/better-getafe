import { useRef, useState } from 'react'
import { Volume2, VolumeX } from 'lucide-react'

// Autoplaying a looping video downloads the whole file on every visit. Skip
// autoplay when the visitor has Data Saver on or a slow (2G/3G) connection, and
// let them start it with the controls instead.
const constrainedConnection = () => {
  const connection = typeof navigator === 'undefined' ? null : navigator.connection
  return Boolean(connection?.saveData || /(^|-)(2g|3g)$/.test(connection?.effectiveType || ''))
}

export default function ArticleVideo({ src, title, className = '' }) {
  const videoRef = useRef(null)
  const [autoPlay] = useState(() => !constrainedConnection())
  const [soundEnabled, setSoundEnabled] = useState(false)

  const toggleSound = async () => {
    const video = videoRef.current
    if (!video) return

    if (soundEnabled) {
      video.muted = true
      setSoundEnabled(false)
      return
    }

    // Unmuting directly in the click handler lets browsers treat this as a
    // user gesture, which is required to start playback with audio.
    video.muted = false
    try {
      await video.play()
      setSoundEnabled(true)
    } catch {
      video.muted = true
      setSoundEnabled(false)
    }
  }

  return <div className="article-video-frame" onContextMenu={event => { if (event.target instanceof HTMLVideoElement) event.preventDefault() }}>
    <video
      ref={videoRef}
      className={className}
      src={src}
      autoPlay={autoPlay}
      controls={!autoPlay}
      muted={!soundEnabled}
      loop
      playsInline
      preload={autoPlay ? 'auto' : 'none'}
      controlsList="nodownload noplaybackrate"
      disablePictureInPicture
      disableRemotePlayback
      onContextMenu={event => event.preventDefault()}
      aria-label={`Video for ${title}`}
    />
    <button
      className="article-video-sound-toggle"
      type="button"
      onClick={toggleSound}
      aria-label={soundEnabled ? 'Mute video' : 'Turn video sound on'}
      title={soundEnabled ? 'Mute video' : 'Turn video sound on'}
      aria-pressed={soundEnabled}
    >
      {soundEnabled ? <Volume2 size={20} aria-hidden="true" /> : <VolumeX size={20} aria-hidden="true" />}
    </button>
  </div>
}
