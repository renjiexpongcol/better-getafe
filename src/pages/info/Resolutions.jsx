import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { SearchInput, LoadingState, ErrorState, EmptyState } from '../../components/ui/Primitives'
import { publicApi } from '../../services/apiClient'
import { useDataRevision } from '../../hooks/usePublicResource'
import { usePublicConfig } from '../../context/PublicConfig'
import './Resolutions.css'

const monthFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit' })
const monthKey = value => {
  const parts = monthFormatter.formatToParts(new Date(value))
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]))
  return `${values.year}-${values.month}`
}
const monthLabel = value => new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', month: 'long', year: 'numeric' }).format(new Date(`${value}-01T00:00:00+08:00`))
const emptyPage = { items: [], archives: [], page: 1, pages: 1, total: 0 }

export default function Resolutions() {
  const [params, setParams] = useSearchParams()
  const archive = params.get('month') || ''
  const search = params.get('search') || ''
  const page = Math.max(1, Number(params.get('page')) || 1)
  const [searchText, setSearchText] = useState(search)
  const [data, setData] = useState(emptyPage)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  // Keep the published archive stable while it is open. Refresh only when the
  // application signals that content was changed; do not poll or refresh on focus.
  const revision = useDataRevision({ refreshOnFocus: false, refreshInterval: 0, scope: 'content' })
  const settings = usePublicConfig()
  const maintenance = settings['maintenance.enabled'] === true

  useEffect(() => { setSearchText(search) }, [search])
  const update = changes => {
    const next = new URLSearchParams(params)
    next.delete('page')
    for (const [key, value] of Object.entries(changes)) value ? next.set(key, String(value)) : next.delete(key)
    setParams(next)
  }
  useEffect(() => {
    if (maintenance) { setLoading(false); return undefined }
    let active = true
    setLoading(true)
    setError('')
    const query = new URLSearchParams({ public: 'true', type: 'resolution', limit: '20', page: String(page) })
    if (archive) query.set('published_month', archive)
    if (search) query.set('search', search)
    publicApi('/news?' + query, { force: retry > 0 || revision > 0, persist: false })
      .then(result => { if (active) setData(result) })
      .catch(() => { if (active) { setData(emptyPage); setError('We could not load the resolutions. Please try again.') } })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [archive, search, page, retry, revision, maintenance])

  const groups = new Map()
  for (const item of data.items) {
    const month = monthKey(item.published_at)
    if (!groups.has(month)) groups.set(month, [])
    groups.get(month).push(item)
  }
  return <main className="resolutions-page">
    <header className="page-header"><div className="container page-header-inner"><div>
      <h1 className="page-title">SB Resolutions</h1>
      <p className="page-subtitle">Resolutions of the Sangguniang Bayan of Getafe.</p>
    </div></div></header>
    <div className="container resolutions-layout section">
      <section className="resolutions-main" aria-label="Published resolutions">
        <form className="resolutions-search" onSubmit={event => { event.preventDefault(); update({ search: searchText.trim() }) }}>
          <SearchInput label="Search resolutions" placeholder="Search by title or keyword" value={searchText} onChange={event => setSearchText(event.target.value)} submitLabel="Search" />
        </form>
        {(archive || search) && <div className="resolutions-filter-summary">
          <span>{archive && /^[1-9]\d{3}-(?:0[1-9]|1[0-2])$/.test(archive) ? monthLabel(archive) : 'All dates'}{search && ` · “${search}”`}</span>
          <button type="button" onClick={() => { setSearchText(''); setParams({}) }}>Clear filters</button>
        </div>}
        <div aria-busy={loading} aria-live="polite">
          {loading ? <LoadingState label="Loading resolutions…" /> : error ? <ErrorState message={error} onRetry={() => setRetry(value => value + 1)} />
            : !data.items.length ? <EmptyState title={archive || search ? 'No matching resolutions' : 'No resolutions published yet'} description={archive || search ? 'Try another keyword or choose a different archive.' : 'Published SB resolutions will appear here.'} />
              : <>{[...groups].map(([month, items]) => <section className="resolutions-month" key={month} aria-label={monthLabel(month)}>
                <h2>{monthLabel(month)}</h2>
                <ul>{items.map(item => <li key={item.id}><Link to={`/resolutions/${encodeURIComponent(item.slug)}`}>{item.title}</Link></li>)}</ul>
              </section>)}<p className="resolutions-count">{data.total} {data.total === 1 ? 'resolution' : 'resolutions'}</p></>}
        </div>
        {!loading && !error && data.pages > 1 && <nav className="pagination" aria-label="Resolution pages">
          <button type="button" disabled={!data.hasPrevious} onClick={() => update({ page: data.page - 1 })}>Previous</button>
          <span>Page {data.page} of {data.pages}</span>
          <button type="button" disabled={!data.hasNext} onClick={() => update({ page: data.page + 1 })}>Next</button>
        </nav>}
      </section>
      <aside className="resolutions-sidebar">
        <section className="resolutions-note" aria-labelledby="resolution-note-title">
          <h2 id="resolution-note-title">Note</h2>
          <p>These documents are digital representations of the signed physical copies filed in the Office of the Sangguniang Bayan of Getafe. They are provided for public information.</p>
          <p>For a certified copy, please contact the Office of the Sangguniang Bayan.</p>
        </section>
        <nav className="resolutions-archives" aria-labelledby="resolution-archives-title">
          <h2 id="resolution-archives-title">Archives</h2>
          <Link to={search ? `?search=${encodeURIComponent(search)}` : '/resolutions'} aria-current={!archive ? 'page' : undefined}>All resolutions</Link>
          <ul>{(data.archives || []).map(item => {
            const next = new URLSearchParams({ month: item.month })
            if (search) next.set('search', search)
            return <li key={item.month}><Link to={`?${next}`} aria-current={archive === item.month ? 'page' : undefined}>
              <span>{monthLabel(item.month)}</span><span className="resolutions-archive-count">{item.count}</span>
            </Link></li>
          })}</ul>
        </nav>
      </aside>
    </div>
  </main>
}
