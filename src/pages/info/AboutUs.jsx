import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ArrowUpRight, Bird, ChevronDown, Flower2, Leaf, Music, Search, TreePine } from 'lucide-react'
import GetafeHymn from '../../components/GetafeHymn'
import {
  overview, barangayStats, barangayTotals, incomeData, householdData,
  ageData, ageGroupSummary, historicalPopulation, nearestTowns, nearestCities,
  manilaDistance, proportionalShares, notes, historyTimeline,
} from '../../data/getafe'
import './AboutUs.css'

const sections = [
  ['history', 'History'],
  ['seal', 'Seal and symbols'],
  ['hymn', 'Hymn'],
  ['mission', 'Mission and goals'],
  ['location', 'Location'],
  ['land', 'Climate and land'],
  ['people', 'People'],
  ['barangays', 'Barangays'],
  ['income', 'Income'],
]

const number = value => value.toLocaleString('en-PH')
const peso = value => '₱' + value.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

const facts = [
  ['Population', number(overview.population2020), '2020 census'],
  ['Barangays', String(overview.barangayCount), 'Islands, coast and uplands'],
  ['Land area', `${overview.landAreaKm2} km²`, `${overview.landAreaShareBohol} of Bohol`],
  ['People per km²', String(overview.densityPerKm2), `${overview.densityPerSqMi} per square mile`],
]

const sealSymbols = [
  ['Outer circle', '24 stars', 'The 24 barangays of the municipality. The words “Official Seal” and “Getafe, Bohol” run around the seal.'],
  ['Middle circle', 'Coconut and corn', 'The crops the town’s hardworking farmers grow for a living.'],
  ['Middle circle', 'Fish, shell and crab', 'The rich sea around Getafe and the livelihood it gives, especially in the island barangays.'],
  ['Middle circle', 'Mountains, rice field, boat and sea', 'The view of the municipality and its main sources of living, farming and fishing.'],
  ['Middle circle', 'Shovel and mattock', 'The hard work of the mainland people on their farms.'],
  ['Core circle', 'Crossed arms, dagger, blood spot and drinking cup', 'The Sandugo, or blood compact, between Rajah Sikatuna and Miguel López de Legazpi for friendship and unity. It is also in the seal of Bohol.'],
]

const municipalSymbols = [
  [TreePine, 'Tree', 'Lomboy', 'It grows widely in the town, and its fruit, leaves and wood give people a livelihood.'],
  [Flower2, 'Flower', 'Bandera Española', 'A tropical flower grown in Getafe, chosen to honor the sisterhood with Getafe, Spain.'],
  [Bird, 'Bird', 'Oriole (Antolihaw)', 'A colorful bird found in large numbers in the municipal woods. It sometimes visits the municipal plaza and perches in its trees.'],
  [Leaf, 'Plant', 'Banana (Saging)', 'It grows across the municipality, and its blossom, fruit and leaves help people earn a living.'],
  [Music, 'Dance', 'Kuratsa', 'The town’s favorite folk dance, often requested at fiestas and other special occasions.'],
]

const goals = [
  'Eradicate extreme poverty and hunger',
  'Promote gender equality',
  'Ensure environmental sustainability',
  'Sustain financial stability of the LGU',
  'Upgrade quality of service through human resource management',
  'Uplift education, health and nutrition status of all Getafenons',
  'Population management',
  'A well-coordinated executive-legislative agenda',
  'Expand employment generation activities and upgrade the capability of the labor sector',
  'Reduce crime incidence and eradicate all illegal activities',
  'Ensure strong government support to marketing network',
  'Provide livelihood opportunities through access to skills training and entrepreneurship',
  'Establish livelihood information and learning center and resource database',
  'Establish agro-industrial promotion center',
  'Develop tourism destination package',
  'Promote eco-tourism and cultural exchange tour program',
]

const MISSION =
  'A Physically and Mentally Participative and Empowered \u201cGetafenhon\u201d Possessing an Enterprising Spirit in Agro-Industrial Development Living in a Peaceful and Ecologically Managed and Sustained Environment.'

const VISION = 'To accelerate the Economic, Social and Political Gains Getafe has sustained.'

const profile = [
  ['Province', overview.province],
  ['Region', overview.region],
  ['Island group', overview.islandGroup],
  ['Postal code', overview.postalCode],
  ['Coordinates', overview.coordinates],
  ['Elevation', `${overview.elevationM} m (${overview.elevationFt} ft) above sea level`],
  ['Surrounding waters', overview.marineWaterbodies],
  ['South', 'Buenavista'],
  ['East', 'Talibon'],
  ['North and west', 'Bohol Strait'],
]

const soilTypes = [
  ['Ubay clay loam', 'Covers the most area, 42.82% of the land'],
  ['Candijay clay loam', 'Common across the municipality'],
  ['Baluarte clay', 'Common across the municipality'],
  ['Corte clay', 'Common across the municipality'],
  ['Beach sand', 'Coastal areas'],
  ['Stony sand', 'Coastal and hilly areas'],
]

const islandBarangays = [
  { name: 'Alumar', area: '351.50' },
  { name: 'Banacon & Jagoliao', area: '1,775.00' },
  { name: 'Handumon', area: '456.00' },
  { name: 'Jandayan Norte', area: '510.10' },
  { name: 'Jandayan Sur', area: '538.00' },
  { name: 'Mahanay', area: '826.50' },
  { name: 'Nasingin', area: '1,625.80' },
  { name: 'Pandanon', area: '149.00' },
]

const uplandBarangays = [
  { name: 'Buyog', area: '678.00' },
  { name: 'Cabasakan', area: '522.40' },
  { name: 'Cangmundo', area: '2,542.50' },
  { name: 'Campao Oriental', area: '370.40' },
  { name: 'Sto. Niño', area: '1,762.60' },
]

const coastalBarangays = [
  { name: 'Campao Occidental', area: '103.00' },
  { name: 'Corte Baud', area: '165.20' },
  { name: 'Poblacion', area: '279.40' },
  { name: 'Saguise', area: '330.20' },
  { name: 'Salog & CPG', area: '419.50' },
  { name: 'San Jose', area: '627.90' },
  { name: 'Taytay', area: '248.60' },
  { name: 'Tugas', area: '214.10' },
  { name: 'Tulang', area: '1,088.30' },
]

const hazardMaps = [
  ['Landslide from earthquakes', 'earthquake-induced-landslide'],
  ['Ground shaking', 'ground-shaking'],
  ['Liquefaction', 'liquefaction'],
  ['Landslide from rain', 'rain-induced-landslide'],
  ['Tsunami', 'tsunami'],
]

const barangayColumns = [
  ['name', 'Barangay'],
  ['pop2020', '2020'],
  ['pop2015', '2015'],
  ['change', 'Change'],
  ['growth', 'Yearly growth'],
]
const barangayId = name => name.toLowerCase().replace(/[^a-z0-9]+/g, '-')

function Section({ id, title, lead, children }) {
  return (
    <section className="town-section" id={id} aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{title}</h2>
      {lead && <p className="town-lead">{lead}</p>}
      {children}
    </section>
  )
}

function More({ title, children }) {
  return (
    <details className="town-more">
      <summary><span>{title}</span><ChevronDown size={18} aria-hidden="true" /></summary>
      <div>{children}</div>
    </details>
  )
}

// A table whose last column draws the value, so the figures and the chart are
// read once and never disagree.
function BarTable({ caption, labelHead, valueHead, rows }) {
  const most = Math.max(...rows.map(row => row.value))
  return (
    <table className="town-bars">
      <caption>{caption}</caption>
      <thead className="sr-only"><tr><th scope="col">{labelHead}</th><th scope="col">{valueHead}</th></tr></thead>
      <tbody>
        {rows.map(row => (
          <tr key={row.label}>
            <th scope="row">{row.label}</th>
            <td>
              <span className="town-bar" aria-hidden="true"><span style={{ width: `${row.value / most * 100}%` }} /></span>
              <span className="town-bar-value">{row.shown}{row.note && <small>{row.note}</small>}</span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function AreaTable({ title, rows }) {
  return (
    <table className="town-table">
      <thead><tr><th scope="col">{title}</th><th scope="col" className="is-number">Hectares</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.name}><th scope="row">{row.name}</th><td className="is-number">{row.area}</td></tr>)}</tbody>
    </table>
  )
}

function DistanceTable({ title, rows }) {
  return (
    <table className="town-table">
      <thead><tr><th scope="col">{title}</th><th scope="col">Direction</th><th scope="col" className="is-number">Distance</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.name}><th scope="row">{row.name}</th><td>{row.dir} ({row.bearing})</td><td className="is-number">{row.km} km<small>{row.mi} mi</small></td></tr>)}</tbody>
    </table>
  )
}

function BarangayTable() {
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState({ key: 'pop2020', direction: 'descending' })
  const rows = useMemo(() => {
    const words = query.trim().toLowerCase()
    const turn = sort.direction === 'ascending' ? 1 : -1
    return barangayStats.filter(item => item.name.toLowerCase().includes(words)).sort((a, b) => turn * (sort.key === 'name'
      ? a.name.localeCompare(b.name)
      : parseFloat(a[sort.key]) - parseFloat(b[sort.key])))
  }, [query, sort])
  const sortBy = key => setSort(current => current.key === key
    ? { key, direction: current.direction === 'ascending' ? 'descending' : 'ascending' }
    : { key, direction: key === 'name' ? 'ascending' : 'descending' })

  return (
    <>
      <div className="town-search">
        <label htmlFor="barangay-filter">Find a barangay</label>
        <div><Search size={17} aria-hidden="true" /><input id="barangay-filter" type="search" value={query} onChange={event => setQuery(event.target.value)} /></div>
        <p role="status">{rows.length} of {barangayStats.length} barangays</p>
      </div>
      <div className="town-scroll">
        <table className="town-table town-barangays">
          <thead>
            <tr>
              {barangayColumns.map(([key, title]) => (
                <th scope="col" key={key} className={key === 'name' ? '' : 'is-number'} aria-sort={sort.key === key ? sort.direction : undefined}>
                  <button type="button" onClick={() => sortBy(key)}>{title}<span aria-hidden="true">{sort.key === key ? (sort.direction === 'ascending' ? '↑' : '↓') : '↕'}</span></button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(item => (
              <tr key={item.name}>
                <th scope="row"><Link to={`/barangays?brgy=${barangayId(item.name)}`}>{item.name}</Link></th>
                <td className="is-number">{number(item.pop2020)}</td>
                <td className="is-number">{number(item.pop2015)}</td>
                <td className="is-number">{item.change}</td>
                <td className="is-number">{item.growth}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={5}>No barangay matches “{query.trim()}”.</td></tr>}
          </tbody>
          {rows.length === barangayStats.length && (
            <tfoot>
              <tr>
                <th scope="row">All of Getafe</th>
                <td className="is-number">{number(barangayTotals.pop2020)}</td>
                <td className="is-number">{number(barangayTotals.pop2015)}</td>
                <td className="is-number">{barangayTotals.change}</td>
                <td className="is-number">{barangayTotals.growth}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </>
  )
}

function SectionMenu() {
  const [current, setCurrent] = useState(sections[0][0])

  useEffect(() => {
    let frame = 0
    const update = () => {
      frame = 0
      const atEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4
      const passed = sections.filter(([id]) => document.getElementById(id)?.getBoundingClientRect().top <= 180)
      setCurrent((atEnd ? sections : passed).at(-1)?.[0] || sections[0][0])
    }
    const request = () => { frame ||= window.requestAnimationFrame(update) }
    request()
    window.addEventListener('scroll', request, { passive: true })
    return () => { window.removeEventListener('scroll', request); window.cancelAnimationFrame(frame) }
  }, [])

  return (
    <nav className="town-menu" aria-label="On this page">
      <p>On this page</p>
      <ul>
        {sections.map(([id, title]) => <li key={id}><a href={`#${id}`} aria-current={current === id ? 'location' : undefined}>{title}</a></li>)}
      </ul>
    </nav>
  )
}

export default function AboutUs() {
  const { hash, key } = useLocation()
  // App scrolls to the section when the page first opens. This covers a menu
  // link to another section of the page that is already open.
  useEffect(() => {
    if (sections.some(([id]) => `#${id}` === hash)) document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: 'instant' })
  }, [hash, key])

  const ages = [ageGroupSummary.youngDependents, ageGroupSummary.economicallyActive, ageGroupSummary.seniorCitizens]
  return (
    <main id="about-us">
      <header className="town-hero">
        <img src="/assets/pages/bg/about-municipality.webp" alt="" />
        <div className="container">
          <h1>About Getafe, Bohol</h1>
          <p>Getafe is a coastal town in northern Bohol, Philippines. Its 24 barangays include Banacon Island, home of a well-known man-made mangrove forest.</p>
        </div>
      </header>

      <div className="container">
        <dl className="town-facts">
          {facts.map(([label, value, detail]) => <div key={label}><dt>{label}</dt><dd>{value}<small>{detail}</small></dd></div>)}
        </dl>

        <div className="town-layout">
          <SectionMenu />
          <div className="town-content">

            <Section id="history" title="History" lead="From the fishing village of Ambacon to the town of Getafe.">
              <div className="town-history">
                <div className="town-prose">
                  <p>During the Spanish occupation, Getafe was a small fishing village by the sea known as <strong>Ambacon</strong>. The name is probably older than the arrival of the first Spaniards, and it appears in a rare Spanish geographic dictionary dated 1850. It most likely comes from <em>ambak</em>, a Visayan word meaning “to go down”, because people from the highlands had to go down to reach the settlement on the coast.</p>
                  <p>The Spaniards, especially the priests, found the highland settlement too hilly for a town and urged the people to move to the plain along the coast. They were not easy to persuade, but in time they settled again in Ambacon. It became the <strong>Visita de Ambacon</strong>, under the political and church authority of Inabanga.</p>
                  <p>By the Royal Decree of October 12, 1874, Ambacon became an independent town with its new name, <strong>Getafe</strong>. It was named after the hometown in Spain of its parish priests, Fray Valentin Garcia and Fray Lino Mateo. The town was also known before as Jetafe.</p>
                </div>
                <ol className="town-timeline">
                  {historyTimeline.map(item => <li key={item.date}><strong>{item.date}</strong><p>{item.text}</p></li>)}
                </ol>
              </div>
            </Section>

            <Section id="seal" title="Seal and symbols" lead="The official seal is registered with the Department of the Interior and Local Government (DILG). Its three circles tell the story of the town.">
              <img className="town-seal" src="/assets/imgSealSymbols.jpg" width="598" height="300" loading="lazy" alt="The official seal of Getafe with a label for each of its symbols" />
              <dl className="town-meanings">
                {sealSymbols.map(([circle, name, text]) => <div key={name}><dt>{name}<small>{circle}</small></dt><dd>{text}</dd></div>)}
              </dl>
              <h3 id="symbols">Municipal symbols</h3>
              <ul className="town-symbols">
                {municipalSymbols.map(([Icon, kind, name, text]) => <li key={kind}><Icon size={22} aria-hidden="true" /><div><h4>{name}<small>Municipal {kind.toLowerCase()}</small></h4><p>{text}</p></div></li>)}
              </ul>
            </Section>

            <Section id="hymn" title="Getafe Hymn" lead="Press play to listen. The words light up as they are sung.">
              <GetafeHymn />
            </Section>

            <Section id="mission" title="Mission and goals">
              <dl className="town-mission">
                <div><dt>Mission</dt><dd>{MISSION}</dd></div>
                <div><dt>Vision</dt><dd>{VISION}</dd></div>
              </dl>
              <h3>Development goals</h3>
              <ol className="town-goals">{goals.map(goal => <li key={goal}>{goal}</li>)}</ol>
            </Section>

            <Section id="location" title="Location" lead="A port town on the northern coast of Bohol, facing Cebu.">
              <img className="town-photo" src="/assets/getafe-default/about-getafe.jpg" width="1280" height="720" loading="lazy" alt="The town proper of Getafe and the sea, seen from the air" />
              <div className="town-prose">
                <p>Getafe is about <strong>92 kilometers</strong> from Tagbilaran, the capital of Bohol, along a fully cemented highway. It is the point of Bohol nearest to Cebu City. On a clear day you can see the tall buildings of Cebu, and at night the lights of Metropolitan Cebu, best of all from the top of Verador Hill.</p>
                <p>The town is known for its man-made mangrove forest on <strong>Banacon Island</strong>, the largest in the country and in Asia, which is now an eco-tourist destination. The people are friendly and deeply religious. Their patron is <strong>Señor Santo Niño</strong>, whose feast day is in January.</p>
              </div>
              <dl className="town-profile">{profile.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
              <p className="town-links">
                <Link to="/barangays">See the barangay map</Link>
                <a href="https://www.getafe.gov.ph/_asset/map/mapGetafeL.pdf" target="_blank" rel="noopener noreferrer">Road map (PDF)<ArrowUpRight size={16} aria-hidden="true" /><span className="sr-only"> opens in a new tab</span></a>
              </p>
              <More title="Distances to nearby towns and cities">
                <div className="town-columns">
                  <DistanceTable title="Nearest towns" rows={nearestTowns} />
                  <DistanceTable title="Nearest cities" rows={nearestCities} />
                </div>
                <p>Manila is {manilaDistance.km} km ({manilaDistance.mi} mi) to the {manilaDistance.dir.toLowerCase()} ({manilaDistance.bearing}). Lauis Point, a nearby landmark on Bohol Island, is 13.48 km (8.38 mi) to the southwest (S48°W). Distances are measured in a straight line over the earth’s surface.</p>
              </More>
            </Section>

            <Section id="land" title="Climate and land" lead="Moderately warm days, cool nights, and no pronounced wet or dry season.">
              <dl className="town-profile">
                <div><dt>Climate type</dt><dd>Type IV</dd></div>
                <div><dt>Average temperature</dt><dd>28.6 °C</dd></div>
                <div><dt>Coldest months</dt><dd>November to January, about 26.5 °C</dd></div>
                <div><dt>Humidity</dt><dd>More or less even all year</dd></div>
              </dl>
              <div className="town-prose">
                <p>Winds come from the north and east in October to January, from the east and southeast in February to April, and from the south in May to September. They come from the northeast monsoon, the Pacific trade winds and the southwest monsoon.</p>
                <p>About half of the land (50.37%) is level or nearly level, with slopes of 0 to 3%, mostly in the northern coastal barangays. Moderate to rolling land, with slopes of 8 to 15%, covers 20.65% and lies in the inland barangays. Campao Oriental, Corte Baud and Tugas on the western coast are generally hilly.</p>
              </div>
              <More title="Soil types">
                <dl className="town-profile">{soilTypes.map(([name, text]) => <div key={name}><dt>{name}</dt><dd>{text}</dd></div>)}</dl>
                <p>Because of its soil and slopes, 37.33% of the municipality is likely to erode.</p>
              </More>
              <More title="Land area by barangay">
                <p>The municipality’s own list adds up to a land area of 15,584 hectares, about 3.78% of Bohol. The Philippine Statistics Authority gives {overview.landAreaKm2} km² ({overview.landAreaSqMi} square miles).</p>
                <div className="town-columns is-three">
                  <AreaTable title="Island" rows={islandBarangays} />
                  <AreaTable title="Upland" rows={uplandBarangays} />
                  <AreaTable title="Coastal" rows={coastalBarangays} />
                </div>
              </More>
              <More title="Hazard maps">
                <p>These maps are on the website of the Bohol Provincial Planning and Development Office.</p>
                <ul className="town-link-list">{hazardMaps.map(([name, slug]) => <li key={slug}><a href={`http://www.ppdobohol.lgu.ph/maps/hazard-maps/${slug}/getafe/`} target="_blank" rel="noopener noreferrer">{name}<ArrowUpRight size={16} aria-hidden="true" /><span className="sr-only"> opens in a new tab</span></a></li>)}</ul>
              </More>
            </Section>

            <Section id="people" title="People" lead="Getafe grew from 4,331 people in 1903 to 33,422 in 2020.">
              <BarTable caption="Population by census year" labelHead="Year" valueHead="Population and yearly growth" rows={historicalPopulation.map(item => ({ label: item.census.split(' ')[0], value: item.population, shown: number(item.population), note: item.growth && `${item.growth} a year` }))} />

              <h3>Age groups in 2015</h3>
              <div className="town-split" aria-hidden="true">{ages.map(item => <span key={item.label} style={{ flexGrow: item.count }} />)}</div>
              <dl className="town-ages">{ages.map(item => <div key={item.label}><dt>{item.label}</dt><dd>{item.pct}<small>{number(item.count)} people</small></dd></div>)}</dl>
              <p className="town-note">The median age was {ageGroupSummary.medianAge}. For every 100 people of working age there were {ageGroupSummary.totalDependencyRatio} dependents: {ageGroupSummary.youthDependencyRatio} children and {ageGroupSummary.oldAgeDependencyRatio} older people.</p>
              <More title="All age groups">
                <BarTable caption="Population by age, 2015 census" labelHead="Age" valueHead="People and share" rows={ageData.map(item => ({ label: item.group, value: item.population, shown: number(item.population), note: item.pct }))} />
              </More>
              <More title="Households">
                <p>In 2015 Getafe had 6,487 households with an average of 4.77 members.</p>
                <table className="town-table">
                  <thead><tr><th scope="col">Census</th><th scope="col" className="is-number">People in households</th><th scope="col" className="is-number">Households</th><th scope="col" className="is-number">Average size</th></tr></thead>
                  <tbody>{householdData.map(item => <tr key={item.census}><th scope="row">{item.census.split(' ')[0]}</th><td className="is-number">{number(item.population)}</td><td className="is-number">{number(item.households)}</td><td className="is-number">{item.size.toFixed(2)}</td></tr>)}</tbody>
                </table>
              </More>
              <More title="Registered voters">
                <p>Getafe had {number(overview.voters2019)} registered voters in 2019: {number(overview.votersMale2019)} men and {number(overview.votersFemale2019)} women.</p>
              </More>
              <More title="Share of the province, region and country">
                <div className="town-columns">
                  {[['Population', proportionalShares.population], ['Barangays', proportionalShares.barangays]].map(([title, rows]) => (
                    <table className="town-table" key={title}>
                      <thead><tr><th scope="col">{title}</th><th scope="col" className="is-number">Getafe’s share</th></tr></thead>
                      <tbody>{rows.map(row => <tr key={row.label}><th scope="row">{row.label.match(/\((.+)\)/)[1]}</th><td className="is-number">{row.share}<small>of {row.of}</small></td></tr>)}</tbody>
                    </table>
                  ))}
                </div>
              </More>
            </Section>

            <Section id="barangays" title="Barangays" lead="Population of each barangay in the last two censuses. Select a heading to sort, or a name to see it on the map.">
              <BarangayTable />
            </Section>

            <Section id="income" title="Municipal income" lead={`The municipality’s regular income reached ${peso(overview.income2016)} in 2016.`}>
              <BarTable caption="Annual regular income by fiscal year" labelHead="Year" valueHead="Income and change" rows={incomeData.map(item => ({ label: String(item.year), value: item.income, shown: peso(item.income), note: item.change && (item.change.startsWith('-') ? item.change : `+${item.change}`) }))} />
              <More title="What counts as regular income">
                <p>Annual regular income is locally sourced revenue, plus the Internal Revenue Allotment (IRA) for the current year, plus other shares from national tax collection.</p>
                <p>Locally sourced revenue is real property tax (general fund), tax on business, other taxes, regulatory fees, service and user charges, and receipts from economic enterprises.</p>
              </More>
            </Section>

            <aside className="town-sources" aria-labelledby="sources-title">
              <h2 id="sources-title">Where the figures come from</h2>
              <ul>{notes.map(note => <li key={note}>{note}</li>)}</ul>
            </aside>
          </div>
        </div>
      </div>
    </main>
  )
}
