import { useId, useState } from 'react'
import { label } from './schoolData.js'

export function Load({ state, children }) {
  if (state.loading) return <p role="status">Loading school records…</p>
  if (state.error) return <p role="alert" className="school-error">{state.error}</p>
  return children(state.data)
}

export function Panel({ title, children, className = '' }) {
  return <section className={'school-panel ' + className}><h2>{title}</h2>{children}</section>
}

export function Field({ name, title, choices, type = 'text', initial, optional = false, min, max, step, prompt = 'Choose an option' }) {
  const labelId = useId()
  return <label className={type === 'checkbox' ? 'school-checkbox' : 'school-field'}>
    <span id={labelId}>{title || label(name)}</span>
    {choices ? <select aria-labelledby={labelId} name={name} required={!optional} defaultValue={initial || ''}>
      <option value="">{prompt}</option>
      {choices.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select> : type === 'textarea' ? <textarea aria-labelledby={labelId} name={name} required={!optional} defaultValue={initial} rows={3} maxLength={max || 5000} />
      : <input aria-labelledby={labelId} name={name} type={type} required={!optional && type !== 'checkbox'} defaultValue={type === 'checkbox' ? undefined : initial}
        defaultChecked={type === 'checkbox' && Boolean(initial)} min={min} max={max} step={step} autoComplete="off" />}
  </label>
}

export function SchoolForm({ submit, button, children, reset = false, onSuccess }) {
  const [state,setState] = useState({})
  return <form className="school-form" onSubmit={async event => {
    event.preventDefault()
    const form = event.currentTarget
    setState({ busy:true })
    try {
      const result = await submit(Object.fromEntries(new FormData(form)), form)
      if (reset) form.reset()
      onSuccess?.(result)
      setState({ saved:true })
    } catch (error) {
      setState({ error:error.message })
    }
  }}>
    <div className="school-form-fields">{children}</div>
    <div className="school-form-actions">
      <button className="ui-button ui-button--primary" disabled={state.busy}>{state.busy ? 'Saving…' : button}</button>
      {state.error && <span role="alert" className="school-error">{state.error}</span>}
      {state.saved && <span role="status">Saved</span>}
    </div>
  </form>
}

export function Rows({ columns, items, empty = 'No records to display.', caption }) {
  if (!items?.length) return <p className="school-muted">{empty}</p>
  return <div className="school-table-scroll" tabIndex={0} role="region" aria-label={caption || 'School records'}>
    <table className="school-table" role="table">
      {caption && <caption>{caption}</caption>}
      <thead role="rowgroup"><tr role="row">{columns.map(([title]) => <th scope="col" key={title}>{title}</th>)}</tr></thead>
      <tbody role="rowgroup">{items.map((row,index) => <tr role="row" key={row.id || index}>{columns.map(([title,render]) => <td role="cell" data-label={title} key={title}>
        {typeof render === 'function' ? render(row) : row[render] ?? '—'}
      </td>)}</tr>)}</tbody>
    </table>
  </div>
}
