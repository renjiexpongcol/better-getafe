import { useRef, useState } from 'react'
import { Volume2, VolumeX } from 'lucide-react'

export default function ArticleVideo({ src, title, className = '' }) {
  const videoRef = useRef(null)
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

  return <div className="article-video-frame">
    <video
      ref={videoRef}
      className={className}
      src={src}
      autoPlay
      muted={!soundEnabled}
      loop
      playsInline
      preload="auto"
      controlsList="nodownload noplaybackrate"
      disablePictureInPicture
      disableRemotePlayback
      onContextMenu={event => event.preventDefault()}
      aria-label={`Video for ${title}`}
    />
    <button className="article-video-sound-toggle" type="button" onClick={toggleSound} aria-pressed={soundEnabled}>
      {soundEnabled ? <Volume2 size={16} aria-hidden="true" /> : <VolumeX size={16} aria-hidden="true" />}
      {soundEnabled ? 'Mute video' : 'Turn sound on'}
    </button>
  </div>
}
