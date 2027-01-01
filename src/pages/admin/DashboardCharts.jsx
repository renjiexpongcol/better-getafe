import { useState } from 'react'

// The charts of the admin dashboard. Every chart also has its figures as text,
// in a legend or in a table for screen readers, so no value needs hovering.

const number = value => Number(value || 0).toLocaleString('en-PH')
const color = index => `var(--chart-${index + 1})`

// Round axis steps for whole numbers: 1, 2, 5, 10, 20, 50 …
function axisTicks(most) {
  let step = 1
  for (let index = 0; most / step > 4; index++) step = [1, 2, 5][index % 3] * 10 ** Math.floor(index / 3)
  return Array.from({ length: Math.max(1, Math.ceil(most / step)) + 1 }, (_, index) => index * step)
}

function Figures({ label, columns, rows }) {
  return <div className="sr-only"><table><caption>{label}</caption>
    <thead><tr><td/>{columns.map(name => <th key={name} scope="col">{name}</th>)}</tr></thead>
    <tbody>{rows.map(row => <tr key={row.key}><th scope="row">{row.name}</th>{row.values.map((value, index) => <td key={columns[index]}>{number(value)}</td>)}</tr>)}</tbody></table></div>
}

// Horizontal bars for comparing one number between groups.
export function RowChart({ label, unit, rows }) {
  const ticks = axisTicks(Math.max(...rows.map(row => row.value))), top = ticks.at(-1)
  return <div className="dash-rows">
    <div aria-hidden="true">
      <div className="dash-rows-plot">
        <div className="dash-rows-grid">{ticks.map(tick => <i key={tick} style={{ left: `${tick / top * 100}%` }}/>)}</div>
        {rows.map(row => <div key={row.name} className="dash-rows-row"><span>{row.name}</span>
          <div><i style={{ width: `${row.value / top * 100}%` }}/><b>{number(row.value)}</b></div></div>)}
      </div>
      <div className="dash-rows-axis">{ticks.map(tick => <small key={tick} style={{ left: `${tick / top * 100}%` }}>{number(tick)}</small>)}</div>
    </div>
    <Figures label={label} columns={[unit]} rows={rows.map(row => ({ key: row.name, name: row.name, values: [row.value] }))}/>
  </div>
}

// Parts of a whole, with the total in the middle. Pointing at a part shows its share there.
export function DonutChart({ unit, parts }) {
  const [active, setActive] = useState(null)
  const total = parts.reduce((sum, part) => sum + part.value, 0)
  const share = value => `${Math.round(value / total * 100)}%`
  const radius = 42, length = 2 * Math.PI * radius
  const gap = parts.filter(part => part.value).length > 1 ? 1.6 : 0
  let start = 0
  const slices = parts.map((part, index) => {
    const size = part.value / total * length, offset = start
    start += size
    return { ...part, index, size, offset }
  }).filter(slice => slice.value)
  const shown = parts[active]
  return <div className="dash-donut" onPointerLeave={() => setActive(null)}>
    <div className="dash-donut-ring" aria-hidden="true">
      <svg viewBox="0 0 100 100">{slices.map(slice => <circle key={slice.key} cx="50" cy="50" r={radius} fill="none" stroke={color(slice.index)} strokeWidth={active === slice.index ? 16 : 14}
        strokeDasharray={`${Math.max(.6, slice.size - gap)} ${length}`} strokeDashoffset={-slice.offset} transform="rotate(-90 50 50)" onPointerEnter={() => setActive(slice.index)}/>)}</svg>
      <p><strong>{shown ? share(shown.value) : number(total)}</strong><small>{shown ? shown.name : unit}</small></p>
    </div>
    <ul className="dash-legend">{parts.map((part, index) => <li key={part.key} onPointerEnter={() => part.value && setActive(index)}>
      <i style={{ background: color(index) }} aria-hidden="true"/><span>{part.name}</span><b>{number(part.value)}</b><small>{share(part.value)}</small></li>)}</ul>
  </div>
}

function Tip({ name, values }) {
  return <span className="dash-tip"><small>{name}</small>{values.map(({ label, value, index }) => <span key={label}><i style={{ background: color(index) }}/><strong>{number(value)}</strong> {label}</span>)}</span>
}
function ValueAxis({ ticks }) {
  const top = ticks.at(-1)
  return <div className="dash-axis">{ticks.map(tick => <span key={tick} style={{ bottom: `${tick / top * 100}%` }}><small>{number(tick)}</small></span>)}</div>
}

// Amounts over time, split into groups. points: [{ key, name, short, values }], one value per group.
export function StackedChart({ label, groups, points }) {
  const sums = points.map(point => point.values.reduce((sum, value) => sum + value, 0))
  const ticks = axisTicks(Math.max(1, ...sums)), top = ticks.at(-1)
  return <div className="dash-plot-wrap">
    <ul className="dash-legend dash-legend--row" aria-hidden="true">{groups.map((name, index) => <li key={name}><i style={{ background: color(index) }}/><span>{name}</span></li>)}</ul>
    <div className="dash-plot" aria-hidden="true"><ValueAxis ticks={ticks}/>
      <div className="dash-columns">{points.map((point, at) => <div key={point.key} className="dash-column">
        <div className="dash-column-space"><div className="dash-stack" style={{ height: `${sums[at] / top * 100}%` }}>{point.values.map((value, index) => value > 0 && <i key={groups[index]} style={{ flexGrow: value, background: color(index) }}/>).reverse()}</div></div>
        <small>{point.short}</small>
        <Tip name={point.name} values={sums[at] ? point.values.map((value, index) => ({ label: groups[index], value, index })).filter(item => item.value) : [{ label: 'published', value: 0, index: 0 }]}/>
      </div>)}</div>
    </div>
    <Figures label={label} columns={groups} rows={points}/>
  </div>
}

// One number over time. points: [{ key, name, short, value }]
export function LineChart({ label, unit, points }) {
  const ticks = axisTicks(Math.max(1, ...points.map(point => point.value))), top = ticks.at(-1)
  const line = points.map((point, index) => `${(index + .5) / points.length * 100},${100 - point.value / top * 100}`)
  const edge = 50 / points.length
  return <div className="dash-plot-wrap">
    <div className="dash-plot" aria-hidden="true"><ValueAxis ticks={ticks}/>
      <svg className="dash-line" viewBox="0 0 100 100" preserveAspectRatio="none"><polygon points={`${edge},100 ${line.join(' ')} ${100 - edge},100`}/><polyline points={line.join(' ')}/></svg>
      <div className="dash-columns dash-columns--line">{points.map(point => <div key={point.key} className="dash-column">
        <div className="dash-column-space"><i className="dash-dot" style={{ bottom: `${point.value / top * 100}%` }}/></div>
        <small>{point.short}</small>
        <Tip name={point.name} values={[{ label: unit(point.value), value: point.value, index: 0 }]}/>
      </div>)}</div>
    </div>
    <Figures label={label} columns={['Total']} rows={points.map(point => ({ key: point.key, name: point.name, values: [point.value] }))}/>
  </div>
}
