import { useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import ArticleVideo from '../../components/ArticleVideo'
import { overview } from '../../data/getafe'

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

const ISLANDS = [
  { slug: 'pandanon-island', name: 'Pandanon Island', image: '/assets/tourism/pandanon-beach.webp', width: 1280, height: 854, alt: 'White sand and shallow blue water at Pandanon Island' },
  { slug: 'banacon-island-mangrove-forest', name: 'Banacon Island', image: '/assets/tourism/banacon-mangrove.jpg', width: 640, height: 480, alt: 'Mangrove trees along a calm channel at Banacon Island' },
  { slug: 'jandayan-island', name: 'Jandayan Island', alt: 'Jandayan Island and its green coast seen from the air' },
]

const FACTS = [
  { label: 'Barangays', value: overview.barangayCount },
  { label: 'People, 2020 Census', value: overview.population2020.toLocaleString('en-PH') },
  { label: 'Land area', value: `${overview.landAreaKm2} km²` },
]

// A photo opens its guide only while that guide is published.
function IslandPhoto({ island, destination }) {
  const [failed, setFailed] = useState(false)
  const image = island.image || destination?.imageUrl
  if (!image || failed) return null
  const content = <>
    <img src={image} alt={island.alt} width={island.width} height={island.height} loading="lazy" decoding="async" onError={() => setFailed(true)} />
    <span className="discover-island-name">{island.name}{destination && <ArrowRight size={16} aria-hidden="true" />}</span>
  </>
  return <li>{destination
    ? <Link className="discover-island" to={`/discover/${encodeURIComponent(destination.slug)}`}>{content}</Link>
    : <div className="discover-island">{content}</div>}</li>
}

function Overview({ destinations }) {
  return (
    <article className="discover-feature discover-overview">
      <div className="discover-feature-copy">
        <p className="discover-feature-eyebrow">Municipality of Getafe</p>
        <h2>Getafe, Bohol</h2>
        <p className="discover-feature-text">
          On the northern coast of Bohol lies Getafe, a municipality where island waters, mangrove
          forests and close-knit barangays meet. Its island communities, Pandanon, Banacon and
          Jandayan among them, each add to its character as a place of fishing, farming, faith and
          welcome.
        </p>
        <dl className="discover-facts">
          {FACTS.map(fact => <div key={fact.label}><dt>{fact.label}</dt><dd>{fact.value}</dd></div>)}
        </dl>
        <div className="discover-overview-actions">
          <Link className="discover-overview-primary" to="/info/about">About Getafe <ArrowRight size={16} aria-hidden="true" /></Link>
          <Link className="discover-feature-link" to="/barangays">See all barangays</Link>
        </div>
      </div>
      <ul className="discover-islands" aria-label="Islands of Getafe">
        {ISLANDS.map(island => <IslandPhoto key={island.slug} island={island} destination={destinations.find(item => item.slug === island.slug)} />)}
      </ul>
    </article>
  )
}

export default function DiscoverSpotlight({ destinations = [] }) {
  return (
    <section id="discover-spotlight" className="discover-spotlight" aria-labelledby="discover-spotlight-title">
      <h2 id="discover-spotlight-title" className="sr-only">About Getafe and its fiesta</h2>

      <Overview destinations={destinations} />

      <Feature
        eyebrow="Fiesta Señor"
        title="Sinulog sa Getafe"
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
