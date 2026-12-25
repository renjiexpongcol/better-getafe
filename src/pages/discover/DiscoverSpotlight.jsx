import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import ArticleVideo from '../../components/ArticleVideo'

const SINULOG_PATH = '/events/150th-fiesta-se-or-sinulog-sa-getafe-2026-a-celebration-of-faith-unity-and-thanksgiving-3'
// The event video is served by the published-article media route, which
// redirects to storage; no separate upload or copy of the file is needed.
const SINULOG_VIDEO = `/api/news/150th-fiesta-se-or-sinulog-sa-getafe-2026-a-celebration-of-faith-unity-and-thanksgiving-3?attachment=addce514-cfa7-4a2f-a1e7-af12962cbc91`

function Feature({ eyebrow, title, children, caption, media, to, linkLabel }) {
  return (
    <article className="discover-feature">
      <div className="discover-feature-copy">
        <p className="discover-feature-eyebrow">{eyebrow}</p>
        <h2>{title}</h2>
        <p className="discover-feature-text">{children}</p>
        {to && <Link className="discover-feature-link" to={to}>{linkLabel} <ArrowRight size={16} aria-hidden="true" /></Link>}
      </div>
      <figure className="discover-feature-media">
        {media}
        <figcaption>{caption}</figcaption>
      </figure>
    </article>
  )
}

export default function DiscoverSpotlight() {
  return (
    <section id="discover-spotlight" className="discover-spotlight" aria-labelledby="discover-spotlight-title">
      <h2 id="discover-spotlight-title" className="sr-only">About Getafe and its fiesta</h2>

      <Feature
        eyebrow="Municipality of Getafe"
        title="GETAFE, BOHOL"
        caption="Pandanon Island, Getafe, Bohol."
        media={<img src="/assets/tourism/pandanon-1.jpg" alt="White sand and shallow blue water at Pandanon Island in Getafe, Bohol" width="1200" height="675" loading="lazy" decoding="async" />}
      >
        On the northern coast of Bohol lies Getafe, a municipality where island waters, mangrove
        forests and close-knit barangays meet. Getafe is made up of 24 barangays, including the
        island communities of Pandanon, Banacon and Jandayan, each adding to its character as a
        place of fishing, farming, faith and welcome.
      </Feature>

      <Feature
        eyebrow="Fiesta Señor"
        title="SINULOG SA GETAFE"
        caption="Sinulog sa Getafe 2026."
        to={SINULOG_PATH}
        linkLabel="View the event story"
        media={<ArticleVideo className="discover-feature-video" src={SINULOG_VIDEO} title="Sinulog sa Getafe 2026" />}
      >
        Every January, Getafe celebrates the Fiesta Señor with Sinulog sa Getafe, a festival of
        dance, prayer and thanksgiving in honour of the Santo Niño. The 150th Fiesta Señor in 2026
        brought the whole municipality together in faith, unity and gratitude.
      </Feature>
    </section>
  )
}
