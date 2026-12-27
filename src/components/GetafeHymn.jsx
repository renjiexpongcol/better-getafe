import { useEffect, useRef, useState } from 'react'

// The start times, in seconds, keep the words in step with the recording.
const stanzas = [
  [
    { text: 'Ang dapit nga unang gitawag', start: 7 },
    { text: 'Ambacon sa unang panahon', start: 14 },
    { text: 'Gikan sa subangan ngadto sa kasagpan', start: 21 },
    { text: 'Ka-islahan, kabukiran ang makit-an', start: 29 },
    { text: 'Dinayeg sa mga kastila', start: 37 },
    { text: 'Nahimong usa ka lig-ong katilingban', start: 45 },
    { text: 'Kadagatan, kabukiran maoy kapaninguha-an', start: 54 },
  ],
  [
    { text: 'Sa Hundumon kabayo sa dagat', start: 78 },
    { text: 'Bakhawan sa isla sa Banacon', start: 86 },
    { text: 'Guso, lambay sa ubang ka-islahan', start: 94 },
    { text: 'Kalubihan, kahumayan sa kabukiran', start: 102 },
    { text: 'Ug tungod sa programang lungsuranon', start: 110 },
    { text: 'Milambo ang kalikupan', start: 118 },
    { text: 'Busa’ng Getafe nagmalampuson', start: 126 },
    { text: 'Sa kinabuhi nagma-uswagon', start: 134 },
  ],
]
const lines = stanzas.flat()

export default function GetafeHymn() {
  const audioRef = useRef(null)
  const lyricsRef = useRef(null)
  const activeRef = useRef(null)
  const [active, setActive] = useState(-1)
  const sync = () => {
    const time = audioRef.current?.currentTime ?? 0
    setActive(lines.findLastIndex(line => time >= line.start))
  }

  // Follows the song inside the words box only; the page itself never moves.
  useEffect(() => {
    const box = lyricsRef.current
    const line = activeRef.current
    if (!box || !line || box.scrollHeight <= box.clientHeight) return
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const top = line.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop
    box.scrollTo({ top: Math.max(0, top - box.clientHeight * 0.35), behavior: reduceMotion ? 'auto' : 'smooth' })
  }, [active])

  return (
    <div className="town-hymn">
      <audio ref={audioRef} controls controlsList="nodownload" preload="metadata" src="/assets/getafe-hymn/getafeHymn.mp3" aria-label="Getafe Hymn recording" onTimeUpdate={sync} onSeeked={sync} onPlay={sync} onPause={sync} onEnded={() => setActive(-1)}>
        Your browser does not support the audio element.
      </audio>
      <div className="town-hymn-words" ref={lyricsRef} lang="ceb">
        {stanzas.map((stanza, index) => (
          <div key={index}>
            {stanza.map(line => {
              const isActive = lines[active] === line
              return <p key={line.start} ref={isActive ? activeRef : null} className={isActive ? 'is-active' : ''} aria-current={isActive ? 'true' : undefined}>{line.text}</p>
            })}
          </div>
        ))}
      </div>
    </div>
  )
}
