import { useEffect, useRef, useState } from 'react'
import { destinationRequest } from '../services/destinations'
import MediaFolderPicker from './MediaFolderBrowser'
import useConfirmationDialog from './useConfirmationDialog'
import RichContentEditor from './news/RichContentEditor'
import './DiscoverGetafe.css'
const blank = { title: '', slug: '', shortDescription: '', fullDescription: '', featuredImage: '', imageAlt: '', galleryImages: [], location: '', category: '', latitude: '', longitude: '', elevationMeters: '', coordinateSource: '', sources: [], published: false, featured: false, displayOrder: 0 }
const escapeHtml = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const editorContent = value => {
  const text = String(value || '')
  if (!text) return '<p></p>'
  if (/<\/?[a-z][^>]*>/i.test(text)) return text
  return `<p>${escapeHtml(text).replace(/\r?\n/g, '<br>')}</p>`
}
export default function AdminDestinations({ canManageMedia, onNotice }) {
  const [items, setItems] = useState([])
  const [form, setForm] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [offset, setOffset] = useState(0)
  const [total, setTotal] = useState(0)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [galleryPickerOpen, setGalleryPickerOpen] = useState(false)
  const [inlineImagePickerOpen, setInlineImagePickerOpen] = useState(false)
  const [selected, setSelected] = useState(null)
  const destinationContentRef = useRef(null)
  const { confirm, confirmationDialog } = useConfirmationDialog({ busy })
  const load = async () => { const data = await destinationRequest(`/api/admin/destinations?offset=${offset}`); setItems(data.items); setTotal(data.total) }
  useEffect(() => {
    const controller = new AbortController()
    setLoading(true); setLoadError('')
    destinationRequest(`/api/admin/destinations?offset=${offset}`, { signal: controller.signal }).then(data => { setItems(data.items); setTotal(data.total) }).catch(error => { if (error.name !== 'AbortError') setLoadError(error.message) }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [offset, attempt])
  const field = key => ({ value: form[key], onChange: event => setForm({ ...form, [key]: event.target.value }) })
  const save = async event => {
    event.preventDefault()
    if (form.published && !form.featuredImage) { onNotice('Select a verified Media Library image before publishing.', 'error'); return }
    if (form.published && !String(form.imageAlt || '').trim()) { onNotice('Write meaningful alt text before publishing.', 'error'); return }
    setBusy(true)
    try { await destinationRequest(`/api/admin/destinations${form.id ? `/${encodeURIComponent(form.id)}` : ''}`, { method: form.id ? 'PUT' : 'POST', body: JSON.stringify(form) }); setForm(null); await load(); onNotice('Destination saved.') }
    catch (error) { onNotice(error.message, 'error') } finally { setBusy(false) }
  }
  const remove = async item => {
    await confirm({
      title: 'Delete destination?',
      description: `Delete “${item.title}”? This cannot be undone.`,
      confirmLabel: 'Delete destination',
      onConfirm: async () => {
        setBusy(true)
        try { await destinationRequest(`/api/admin/destinations/${encodeURIComponent(item.id)}`, { method: 'DELETE' }); if (items.length === 1 && offset > 0) setOffset(value => Math.max(0, value - 100)); else await load(); onNotice('Destination deleted.') }
        finally { setBusy(false) }
      },
    })
  }
  return <section><div className="cms-title"><h1>Discover Getafe</h1><button onClick={() => { setForm({ ...blank }) }} disabled={busy}>Create destination</button></div><p>Review destination information and choose a verified Media Library photo before publishing. Lower display orders appear first.</p>
    {form ? <form className="cms-editor" onSubmit={save}><h2>{form.id ? 'Edit destination' : 'New destination'}</h2><fieldset disabled={busy} style={{ border: 0, padding: 0 }}>
      <label>Title<input required maxLength={200} {...field('title')}/></label>
      <label>Slug<input required pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={200} {...field('slug')}/></label>
      <label>Short description<textarea required maxLength={1200} {...field('shortDescription')}/></label>
      <div className="destination-description-editor"><strong>Full description</strong><RichContentEditor value={editorContent(form.fullDescription)} editorRef={destinationContentRef} onChange={value => setForm(current => ({ ...current, fullDescription: value }))} disabled={busy} allowMedia={false} figureImages onBrowseLibrary={canManageMedia ? () => setInlineImagePickerOpen(true) : undefined} />
        {inlineImagePickerOpen && <MediaFolderPicker title="Insert a numbered figure" kind="images" onClose={() => setInlineImagePickerOpen(false)} onSelect={([item]) => {
          const editor = destinationContentRef.current
          if (!editor || !item?.id || !item.content_type?.startsWith('image/')) { onNotice('Choose an image from the Media Library to insert it into the description.', 'error'); setInlineImagePickerOpen(false); return }
          let figureNumber = 1
          editor.state.doc.descendants(node => { if (node.type.name === 'destinationFigure') figureNumber += 1 })
          editor.chain().focus().insertContent([{ type: 'destinationFigure', attrs: { src: item.preview_url || item.url || '', alt: item.original_filename || '', 'data-news-media': item.id, figureNumber, caption: '' } }, { type: 'paragraph' }]).run()
          setInlineImagePickerOpen(false)
        }} />}
        <small>Place the cursor where the image belongs, then choose Insert figure. Edit each caption below its image; figure numbers follow reading order.</small>
      </div>
      <div><strong>Featured image</strong> {canManageMedia && <button type="button" onClick={() => setPickerOpen(true)}>Choose featured image</button>}</div>
      {form.featuredImage && <p>{form.featuredImage.split('/').at(-1)}</p>}
      {selected?.storage_path === form.featuredImage && selected?.preview_url && <img className="cms-preview" src={selected.preview_url} alt="Selected featured image preview"/>}
      {pickerOpen && <MediaFolderPicker title="Choose destination image" onClose={() => setPickerOpen(false)} onSelect={([item]) => {
        setSelected(item); setForm(current => ({ ...current, featuredImage: item.storage_path })); setPickerOpen(false)
      }} />}
      <label>Image alt text<input required={form.published} maxLength={500} {...field('imageAlt')}/></label>
      <div className="destination-gallery-editor">
        <div className="destination-gallery-heading"><strong>Additional photos</strong><span>{(form.galleryImages || []).length} / 30</span></div>
        <p>Add more photos of this tourist spot. The featured image remains the cover image.</p>
        {canManageMedia && <button type="button" disabled={(form.galleryImages || []).length >= 30} onClick={() => setGalleryPickerOpen(true)}>Add photos</button>}
        {galleryPickerOpen && <MediaFolderPicker title="Add destination photos" multiple attached={[form.featuredImage, ...(form.galleryImages || []).map(image => image.storage_path)].filter(Boolean)} onClose={() => setGalleryPickerOpen(false)} onSelect={selectedItems => {
          setForm(current => {
            const existingPaths = new Set((current.galleryImages || []).map(image => image.storage_path))
            const additions = selectedItems.filter(item => !existingPaths.has(item.storage_path)).map(item => ({ storage_path: item.storage_path, alt: '', caption: '', previewUrl: item.preview_url || '' }))
            return { ...current, galleryImages: [...(current.galleryImages || []), ...additions].slice(0, 30) }
          })
          setGalleryPickerOpen(false)
        }} />}
        {(form.galleryImages || []).length > 0 && <div className="destination-gallery-list">
          {form.galleryImages.map((image, index) => <article className="destination-gallery-item" key={image.storage_path}>
            <img src={image.url || image.previewUrl || ''} alt="" />
            <div><strong>{image.storage_path.split('/').at(-1)}</strong>
              <label>Photo alt text<input value={image.alt || ''} maxLength={500} required={form.published} onChange={event => setForm(current => ({ ...current, galleryImages: current.galleryImages.map((photo, photoIndex) => photoIndex === index ? { ...photo, alt: event.target.value } : photo) }))} /></label>
              <label>Caption (optional)<input value={image.caption || ''} maxLength={500} onChange={event => setForm(current => ({ ...current, galleryImages: current.galleryImages.map((photo, photoIndex) => photoIndex === index ? { ...photo, caption: event.target.value } : photo) }))} /></label>
            </div>
            <button type="button" aria-label={`Remove ${image.storage_path.split('/').at(-1)}`} onClick={() => setForm(current => ({ ...current, galleryImages: current.galleryImages.filter((_, photoIndex) => photoIndex !== index) }))}>Remove</button>
          </article>)}
        </div>}
      </div>
      <label>Location / area<input maxLength={300} {...field('location')}/></label>
      <fieldset className="destination-facts-editor"><legend>Verified geographic facts</legend>
        <p>Leave unknown facts blank. Coordinates control the public map.</p>
        <div className="destination-coordinate-fields">
          <label>Latitude<input type="number" min="-90" max="90" step="any" value={form.latitude ?? ''} onChange={event => setForm(current => ({ ...current, latitude: event.target.value }))} /></label>
          <label>Longitude<input type="number" min="-180" max="180" step="any" value={form.longitude ?? ''} onChange={event => setForm(current => ({ ...current, longitude: event.target.value }))} /></label>
          <label>Elevation (meters)<input type="number" min="-500" max="10000" step="any" value={form.elevationMeters ?? ''} onChange={event => setForm(current => ({ ...current, elevationMeters: event.target.value }))} /></label>
          <label>Coordinate source<input maxLength={160} value={form.coordinateSource || ''} onChange={event => setForm(current => ({ ...current, coordinateSource: event.target.value }))} placeholder="e.g. Municipal survey" /></label>
        </div>
        <div className="destination-sources-editor">
          <div className="destination-sources-heading"><strong>Sources and further reading</strong><button type="button" disabled={(form.sources || []).length >= 10} onClick={() => setForm(current => ({ ...current, sources: [...(current.sources || []), { label: '', url: '' }] }))}>Add source</button></div>
          {(form.sources || []).map((source, index) => <div className="destination-source-row" key={index}>
            <label>Source title<input required maxLength={160} value={source.label || ''} onChange={event => setForm(current => ({ ...current, sources: current.sources.map((item, itemIndex) => itemIndex === index ? { ...item, label: event.target.value } : item) }))} /></label>
            <label>Source URL<input required type="url" maxLength={2048} value={source.url || ''} onChange={event => setForm(current => ({ ...current, sources: current.sources.map((item, itemIndex) => itemIndex === index ? { ...item, url: event.target.value } : item) }))} placeholder="https://" /></label>
            <button type="button" aria-label={`Remove source ${source.label || index + 1}`} onClick={() => setForm(current => ({ ...current, sources: current.sources.filter((_, itemIndex) => itemIndex !== index) }))}>Remove</button>
          </div>)}
        </div>
      </fieldset>
      <label>Category<input maxLength={100} list="destination-categories" {...field('category')}/></label><datalist id="destination-categories">{['Islands', 'Marine & Coastal', 'Nature', 'Culture & Heritage', 'Community'].map(value => <option key={value} value={value}/>)}</datalist>
      <label>Display order<input type="number" min="0" max="100000" required value={form.displayOrder} onChange={event => setForm({ ...form, displayOrder: Number(event.target.value) })}/></label>
      <label><span><input type="checkbox" checked={form.featured} onChange={event => setForm({ ...form, featured: event.target.checked })}/> Featured on homepage</span></label>
      <label><span><input type="checkbox" checked={form.published} onChange={event => setForm({ ...form, published: event.target.checked })}/> Published</span></label>
      <div className="discover-admin-actions"><button type="submit">Save destination</button><button type="button" onClick={() => setForm(null)}>Cancel</button></div>
    </fieldset></form> : loading ? <p role="status">Loading destinations…</p> : loadError ? <div role="alert"><p>{loadError}</p><button type="button" onClick={() => setAttempt(value => value + 1)}>Try again</button></div> : <><div className="discover-admin-list">{items.map(item => <article key={item.id}><div><strong>{item.title}</strong><small>{item.published ? 'Published' : 'Draft'} · Order {item.displayOrder}{item.featured ? ' · Featured' : ''}</small></div><div className="discover-admin-actions"><button disabled={busy} onClick={() => setForm({ ...item })} aria-label={`Edit ${item.title}`}>Edit</button><button disabled={busy} onClick={() => remove(item)} aria-label={`Delete ${item.title}`}>Delete</button></div></article>)}</div>{!items.length && <p>No destinations yet. Create one to get started.</p>}<div className="discover-admin-actions">{offset > 0 && <button onClick={() => setOffset(offset - 100)}>Previous</button>}{offset + items.length < total && <button onClick={() => setOffset(offset + 100)}>Next</button>}</div></>}
  {confirmationDialog}</section>
}
