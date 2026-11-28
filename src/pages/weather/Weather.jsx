import { requestWeather } from '../../services/weatherClient'
import ModalDialog from '../../components/ModalDialog'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Activity, AlertTriangle, ArrowRight, CalendarDays, ChevronDown, CircleHelp, Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudMoon, CloudRain, CloudSun, Droplets, Eye, Gauge, MapPin, Moon, Snowflake, Sun, Sunrise, Thermometer, Wind, X } from 'lucide-react'

const hasValue = value => value !== null && value !== undefined && Number.isFinite(Number(value))
const compactNumber = (value, digits = 1) => hasValue(value) ? String(Number(Number(value).toFixed(digits))) : null
const fixedNumber = (value, digits = 0) => hasValue(value) ? Number(value).toFixed(digits) : null
const unitValue = (value, unit, digits = 0) => hasValue(value) ? `${fixedNumber(value, digits)} ${unit}` : null

function localDateTime(value, timezone, options = {}) {
  if (!hasValue(value)) return null
  try {
    return new Intl.DateTimeFormat('en-PH', { timeZone: timezone || 'Asia/Manila', ...options }).format(new Date(Number(value) * 1000))
  } catch { return null }
}

function localNow(date, timezone, options = {}) {
  try { return new Intl.DateTimeFormat('en-PH', { timeZone: timezone || 'Asia/Manila', ...options }).format(date) } catch { return null }
}

function formatDuration(seconds) {
  if (!hasValue(seconds)) return null
  const minutes = Math.round(Number(seconds) / 60)
  const hours = Math.floor(minutes / 60)
  const remainder = minutes % 60
  return hours ? `${hours} hr${hours === 1 ? '' : 's'}${remainder ? ` ${remainder} min` : ''}` : `${remainder} min`
}

function forecastDate(value) {
  if (value === null || value === undefined || value === '') return null
  const text = String(value).trim()
  const isoDate = text.match(/^(\d{4}-\d{2}-\d{2})(?:$|T)/)
  const date = isoDate
    ? new Date(`${isoDate[1]}T12:00:00+08:00`)
    : /^\d+(?:\.\d+)?$/.test(text)
      ? new Date(Number(text) > 10_000_000_000 ? Number(text) : Number(text) * 1000)
      : new Date(text)
  return Number.isNaN(date.getTime()) ? null : date
}

function formatForecastDate(value, timezone, options) {
  const date = forecastDate(value)
  if (!date) return null
  try { return new Intl.DateTimeFormat('en-PH', { timeZone: timezone || 'Asia/Manila', ...options }).format(date) } catch { return null }
}

function phaseLabel(value) {
  if (!hasValue(value)) return null
  const phases = ['New moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous', 'Full moon', 'Waning gibbous', 'Last quarter', 'Waning crescent']
  return phases[Math.round((((Number(value) % 1) + 1) % 1) * phases.length) % phases.length]
}

function weatherIsDay(weather, timezone) {
  if (typeof weather?.isDay === 'boolean') return weather.isDay
  const time = Number(weather?.time ?? weather?.observationTime ?? weather?.modelValidAt)
  if (!Number.isFinite(time)) return true
  const sunrise = Number(weather?.sunrise ?? weather?.astronomy?.sunrise)
  const sunset = Number(weather?.sunset ?? weather?.astronomy?.sunset)
  if (Number.isFinite(time) && Number.isFinite(sunrise) && Number.isFinite(sunset) && sunset > sunrise) return time >= sunrise && time < sunset
  const hour = Number(localDateTime(time, timezone, { hour: '2-digit', hourCycle: 'h23' }))
  return Number.isFinite(hour) ? hour >= 6 && hour < 18 : true
}

function weatherIcon(weather) {
  const description = String(`${weather?.condition || ''} ${weather?.description || ''}`).toLowerCase()
  const code = Number(weather?.code)
  const isDay = weatherIsDay(weather, weather?.timezone)
  if ([95, 96, 99].includes(code) || /thunder|storm/.test(description)) return [CloudLightning, 'thunderstorm']
  if ([45, 48].includes(code) || /fog|mist|haze/.test(description)) return [CloudFog, 'fog']
  if ([71, 73, 75, 77, 85, 86].includes(code) || /snow|frost/.test(description)) return [Snowflake, 'snow']
  if ([51, 53, 55, 56, 57].includes(code) || /drizzle/.test(description)) return [CloudDrizzle, 'drizzle']
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code) || /rain|shower|monsoon/.test(description)) return [CloudRain, 'rain']
  if ([2].includes(code) || /partly|few clouds|scattered clouds/.test(description)) return [isDay ? CloudSun : CloudMoon, 'partly cloudy']
  if ([3].includes(code) || /overcast|cloudy/.test(description)) return [Cloud, 'cloudy']
  if (code === 0 || code === 1 || /clear|sun/.test(description)) return [isDay ? Sun : Moon, isDay ? 'clear daytime sky' : 'clear nighttime sky']
  return [Cloud, 'cloudy']
}

function weatherTone(current = {}) {
  const text = String(`${current.condition || ''} ${current.description || ''}`).toLowerCase()
  if (text.includes('thunder') || text.includes('storm')) return 'storm'
  if (text.includes('rain') || text.includes('drizzle') || text.includes('shower')) return 'rain'
  if (text.includes('clear') || text.includes('sun')) return 'clear'
  return 'cloud'
}

function WeatherIcon({ weather, timezone, className, alt = '' }) {
  const [Icon, condition] = weatherIcon({ ...weather, timezone: timezone || weather?.timezone })
  return <span className={`weather-icon${className ? ` ${className}` : ''}`} role="img" data-weather-icon={condition} aria-label={alt || weather?.description || condition}><Icon aria-hidden="true" /></span>
}

function hasAirQuality(weather) {
  const values = weather?.airQuality
  return Boolean(values && ['index', 'pm25', 'pm10', 'carbonMonoxide', 'nitrogenDioxide', 'ozone', 'sulfurDioxide'].some(key => hasValue(values[key])))
}

function hasAstronomy(weather) {
  const values = weather?.astronomy
  return Boolean(values && ['sunrise', 'sunset', 'daylightDuration', 'moonrise', 'moonset', 'moonPhase', 'moonIllumination'].some(key => hasValue(values[key])))
}

function hasAlerts(weather) { return Array.isArray(weather?.alerts) && weather.alerts.length > 0 }

function hasPrecipitation(weather) {
  const current = weather?.current || {}
  return ['precipitationProbability', 'precipitation', 'rain', 'snow', 'precipitationUntil'].some(key => hasValue(current[key])) || (weather?.hourly || []).some(hour => hasValue(hour.precipitationProbability) || hasValue(hour.precipitation) || hasValue(hour.rain) || hasValue(hour.snow))
}

function hasUV(weather) { return hasValue(weather?.current?.uvIndex) || (weather?.hourly || []).some(hour => hasValue(hour.uvIndex)) }
function hasVisibility(weather) { return hasValue(weather?.current?.visibility) || (weather?.hourly || []).some(hour => hasValue(hour.visibility)) }
function hasWindGust(weather) { return hasValue(weather?.current?.windGust) || (weather?.hourly || []).some(hour => hasValue(hour.windGust)) }
function hasHourlyForecast(weather) { return Array.isArray(weather?.hourly) && weather.hourly.length > 0 }
function hasWind(weather) { return hasValue(weather?.current?.windSpeed) || hasValue(weather?.current?.windDirection) || hasWindGust(weather) }

function currentDetailRows(weather) {
  const { current = {}, location = {} } = weather || {}
  const visibility = hasValue(current.visibility) ? `${compactNumber(Number(current.visibility) / 1000)} km` : null
  const rows = [
    ['Condition', current.condition], ['Description', current.description],
    ['Weather code', hasValue(current.code) ? String(current.code) : null], ['Icon code', current.icon],
    ['Day/night', typeof current.isDay === 'boolean' ? (current.isDay ? 'Day' : 'Night') : null],
    ['Cloud cover', unitValue(current.cloudCover, '%')], ['Humidity', unitValue(current.humidity, '%')],
    ['Dew point', unitValue(current.dewPoint, '°C', 1)], ['Sea-level pressure', unitValue(current.pressure, 'hPa', 2)],
    ['Surface pressure', unitValue(current.surfacePressure, 'hPa', 2)], ['Visibility', visibility],
    ['UV index', compactNumber(current.uvIndex)], ['Wind speed', unitValue(current.windSpeed, 'm/s', 1)],
    ['Wind direction', current.windDirection], ['Wind bearing', unitValue(current.windDegrees, '°')],
    ['Wind gust', unitValue(current.windGust, 'm/s', 1)], ['Precipitation', unitValue(current.precipitation, 'mm', 1)],
    ['Rain', unitValue(current.rain, 'mm', 1)],
    ['Snow', hasValue(current.snow) && Number(current.snow) > 0 ? unitValue(current.snow, 'mm', 1) : null],
    ['Precipitation type', current.precipitationType],
    ['Chance of precipitation', unitValue(current.precipitationProbability, '%')],
    ['Sunrise', localDateTime(current.sunrise, location.timezone, { hour: 'numeric', minute: '2-digit' })],
    ['Sunset', localDateTime(current.sunset, location.timezone, { hour: 'numeric', minute: '2-digit' })],
    ['Timezone', location.timezone],
    ['Observation time', localDateTime(current.observationTime, location.timezone, { dateStyle: 'medium', timeStyle: 'short' })],
  ]
  return rows.filter(([, value]) => value !== null && value !== undefined && value !== '')
}

function MetricList({ rows, className = '' }) {
  const visibleRows = rows.filter(([, value]) => value !== null && value !== undefined && value !== '')
  if (!visibleRows.length) return null
  return <dl className={`weather-detail-list ${className}`}>{visibleRows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
}

const chartDefinitions = [
  { id: 'temperature', label: 'Temperature', lines: [{ key: 'temperature', label: 'Temperature', color: '#1e689e', unit: '°C' }, { key: 'feelsLike', label: 'Feels like', color: '#d38c3b', unit: '°C' }] },
  { id: 'rain', label: 'Rain', lines: [{ key: 'precipitationProbability', label: 'Rain chance', color: '#287ba9', unit: '%' }], bars: { key: 'precipitation', label: 'Rainfall', unit: 'mm' } },
  { id: 'wind', label: 'Wind', lines: [{ key: 'windSpeed', label: 'Wind', color: '#257d69', unit: 'm/s' }, { key: 'windGust', label: 'Gust', color: '#e19947', unit: 'm/s' }] },
  { id: 'humidity', label: 'Humidity', lines: [{ key: 'humidity', label: 'Humidity', color: '#4a83ba', unit: '%' }] },
  { id: 'pressure', label: 'Pressure', lines: [{ key: 'pressure', label: 'Pressure', color: '#765ca6', unit: 'hPa' }] },
  { id: 'cloudCover', label: 'Cloud cover', lines: [{ key: 'cloudCover', label: 'Cloud cover', color: '#627c96', unit: '%' }] },
]

function HourlyForecast({ hours = [], timezone, panelRef, requestedChart, onChartChange }) {
  const [activeChart, setActiveChart] = useState('temperature')
  const [activePoint, setActivePoint] = useState(null)
  const [selectedHour, setSelectedHour] = useState(null)
  const points = useMemo(() => hours.slice(0, 12), [hours])
  const availableCharts = useMemo(() => chartDefinitions.filter(chart => points.some(point => chart.lines.some(line => hasValue(point[line.key])) || (chart.bars && hasValue(point[chart.bars.key])))), [points])
  const selectedChart = availableCharts.find(chart => chart.id === activeChart) || availableCharts[0]
  const chart = useMemo(() => {
    if (!selectedChart || !points.length) return null
    const width = 900, left = 58, right = 832, top = 30, bottom = 138
    const values = points.flatMap(point => selectedChart.lines.map(line => point[line.key])).filter(hasValue).map(Number)
    if (!values.length) return null
    let min = Math.min(...values), max = Math.max(...values)
    if (selectedChart.id === 'rain') { min = 0; max = 100 }
    if (min === max) { min -= 1; max += 1 }
    const barValues = selectedChart.bars ? points.map(point => hasValue(point[selectedChart.bars.key]) ? Math.max(0, Number(point[selectedChart.bars.key])) : 0) : []
    const barMax = Math.max(0.1, ...barValues)
    const xAt = index => points.length === 1 ? width / 2 : left + (right - left) * index / (points.length - 1)
    const yAt = value => bottom - (Number(value) - min) / (max - min) * (bottom - top)
    const paths = selectedChart.lines.map(line => {
      let connected = false
      return { ...line, path: points.map((point, index) => {
        if (!hasValue(point[line.key])) { connected = false; return '' }
        const command = connected ? 'L' : 'M'
        connected = true
        return `${command} ${xAt(index)} ${yAt(point[line.key])}`
      }).filter(Boolean).join(' ') }
    })
    const barY = value => bottom - value / barMax * 38
    const axisValues = [min, (min + max) / 2, max]
    return { width, left, right, top, bottom, min, max, axisValues, xAt, yAt, paths, barValues, barY, barMax }
  }, [points, selectedChart])
  const tooltipPoint = activePoint === null ? null : points[activePoint]
  const selectedPointIndex = points.findIndex(point => point.time === selectedHour?.time)

  useEffect(() => {
    setSelectedHour(previous => previous ? points.find(point => point.time === previous.time) || null : null)
  }, [points])

  useEffect(() => {
    if (availableCharts.some(item => item.id === activeChart)) return
    setActiveChart(availableCharts[0]?.id || '')
  }, [activeChart, availableCharts])

  useEffect(() => {
    if (requestedChart && availableCharts.some(item => item.id === requestedChart)) setActiveChart(requestedChart)
  }, [requestedChart, availableCharts])

  function changeChart(id) {
    setActiveChart(id)
    onChartChange?.(id)
  }

  const selectedRows = selectedHour ? [
    ['Condition', selectedHour.description || selectedHour.condition],
    ['Temperature', unitValue(selectedHour.temperature, '°C')],
    ['Feels like', unitValue(selectedHour.feelsLike, '°C')],
    ['Rain chance', unitValue(selectedHour.precipitationProbability, '%')],
    ['Precipitation', unitValue(selectedHour.precipitation, 'mm', 1)],
    ['Rainfall', unitValue(selectedHour.rain, 'mm', 1)],
    ['Snowfall', hasValue(selectedHour.snow) && Number(selectedHour.snow) > 0 ? unitValue(selectedHour.snow, 'mm', 1) : null],
    ['Humidity', unitValue(selectedHour.humidity, '%')],
    ['Cloud cover', unitValue(selectedHour.cloudCover, '%')],
    ['Wind', unitValue(selectedHour.windSpeed, 'm/s', 1)],
    ['Wind direction', selectedHour.windDirection], ['Wind bearing', unitValue(selectedHour.windDegrees, '°')],
    ['Wind gust', unitValue(selectedHour.windGust, 'm/s', 1)],
    ['Pressure', unitValue(selectedHour.pressure, 'hPa', 2)],
    ['Visibility', hasVisibility({ hourly: hours }) && hasValue(selectedHour.visibility) ? `${compactNumber(Number(selectedHour.visibility) / 1000)} km` : null],
    ['UV index', hasUV({ hourly: hours }) && hasValue(selectedHour.uvIndex) ? compactNumber(selectedHour.uvIndex) : null],
    ['Weather code', hasValue(selectedHour.code) ? String(selectedHour.code) : null],
    ['Day/night', typeof selectedHour.isDay === 'boolean' ? (selectedHour.isDay ? 'Day' : 'Night') : null],
    ['Precipitation type', selectedHour.precipitationType],
  ] : []

  return <section className="weather-hourly" aria-labelledby="weather-hourly-title" ref={panelRef}>
    <div className="weather-panel-heading"><div><p className="eyebrow">Next several hours</p><h3 id="weather-hourly-title">Hourly forecast</h3></div><span className="weather-hourly-timezone">{timezone}</span></div>
    {availableCharts.length > 0 && <div className="weather-chart-tabs" role="tablist" aria-label="Hourly weather charts">{availableCharts.map(item => <button type="button" role="tab" aria-selected={selectedChart?.id === item.id} className={selectedChart?.id === item.id ? 'active' : ''} key={item.id} onClick={() => changeChart(item.id)}>{item.label}</button>)}</div>}
    {chart && selectedChart && <div className="weather-chart-area" onMouseLeave={() => setActivePoint(null)}>
      <div className="weather-chart-legend">{selectedChart.lines.map(line => <span key={line.key}><i style={{ background: line.color }} />{line.label}</span>)}{selectedChart.bars && <span><i className="weather-chart-legend-bar" />{selectedChart.bars.label}</span>}</div>
      {tooltipPoint && <div className={`weather-data-tooltip ${activePoint > points.length * .72 ? 'align-right' : activePoint < points.length * .28 ? 'align-left' : ''}`} style={{ left: `${activePoint / Math.max(1, points.length - 1) * 100}%` }} role="status">
        <strong>{localDateTime(tooltipPoint.time, timezone, { hour: 'numeric', minute: '2-digit' })}</strong>
        {[
          { key: 'temperature', label: 'Temperature', color: '#1e689e', unit: '°C' },
          { key: 'precipitationProbability', label: 'Rain chance', color: '#287ba9', unit: '%' },
          { key: 'precipitation', label: 'Rainfall', color: '#b5d8eb', unit: 'mm' },
        ].filter(item => hasValue(tooltipPoint[item.key])).map(item => <span key={item.key}><i className={item.key === 'precipitation' ? 'weather-chart-tooltip-bar' : ''} style={{ background: item.color }} />{item.label}<b>{unitValue(tooltipPoint[item.key], item.unit, item.key === 'precipitation' ? 1 : 0)}</b></span>)}
        {selectedChart.lines.filter(line => !['temperature', 'precipitationProbability'].includes(line.key) && hasValue(tooltipPoint[line.key])).map(line => <span key={line.key}><i style={{ background: line.color }} />{line.label}<b>{unitValue(tooltipPoint[line.key], line.unit, line.unit === 'hPa' ? 1 : 0)}</b></span>)}
        {selectedChart.bars && selectedChart.bars.key !== 'precipitation' && hasValue(tooltipPoint[selectedChart.bars.key]) && <span><i className="weather-chart-tooltip-bar" />{selectedChart.bars.label}<b>{unitValue(tooltipPoint[selectedChart.bars.key], selectedChart.bars.unit, 1)}</b></span>}
      </div>}
      <svg className="weather-chart" viewBox={`0 0 ${chart.width} 190`} preserveAspectRatio="xMidYMid meet" role="img" aria-label={`${selectedChart.label} hourly chart. Values use ${selectedChart.lines[0].unit}; rainfall bars use millimeters.`}>
        {chart.axisValues.map((value, index) => {
          const y = chart.bottom - (chart.bottom - chart.top) * index / 2
          return <g key={index}><line x1={chart.left} x2={chart.right} y1={y} y2={y} className="weather-chart-gridline" /><text x={chart.left - 8} y={y + 3} textAnchor="end" className="weather-chart-axis-label">{compactNumber(value, selectedChart.id === 'pressure' ? 0 : 1)}</text></g>
        })}
        <text x="8" y="16" className="weather-chart-axis-unit">{selectedChart.lines[0].unit}</text>
        {selectedChart.id === 'rain' && <><text x="884" y="16" textAnchor="end" className="weather-chart-axis-unit">mm</text>{[0, chart.barMax / 2, chart.barMax].map((value, index) => <text key={index} x={chart.right + 8} y={chart.bottom - 38 * index / 2 + 3} className="weather-chart-axis-label">{compactNumber(value, 1)}</text>)}</>}
        {selectedPointIndex >= 0 && <line x1={chart.xAt(selectedPointIndex)} x2={chart.xAt(selectedPointIndex)} y1={chart.top} y2={chart.bottom} className="weather-chart-selected-guide" />}
        {chart.barValues.map((amount, index) => <rect key={`bar-${points[index].time}`} x={chart.xAt(index) - 11} y={chart.barY(amount)} width="22" height={chart.bottom - chart.barY(amount)} rx="5" className="weather-chart-rainbar" />)}
        {chart.paths.map(line => <path key={line.key} d={line.path} fill="none" stroke={line.color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />)}
        {points.map((point, index) => <g key={point.time} className="weather-chart-point" onMouseEnter={() => setActivePoint(index)}>
          {selectedChart.lines.filter(line => hasValue(point[line.key])).map(line => <circle key={line.key} cx={chart.xAt(index)} cy={chart.yAt(point[line.key])} r={selectedPointIndex === index ? 6 : 4} fill={selectedPointIndex === index ? line.color : '#fff'} stroke={line.color} strokeWidth="2.5" vectorEffect="non-scaling-stroke" />)}
          <circle cx={chart.xAt(index)} cy={chart.bottom - 5} r="16" fill="transparent" tabIndex="0" role="button" aria-pressed={selectedPointIndex === index} aria-label={`Select ${localDateTime(point.time, timezone, { hour: 'numeric' })} forecast details`} onClick={() => setSelectedHour(point)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setSelectedHour(point) } }} onFocus={() => setActivePoint(index)} onBlur={() => setActivePoint(null)} />
        </g>)}
        {[0, Math.floor((points.length - 1) / 2), points.length - 1].filter((index, position, all) => all.indexOf(index) === position).map(index => <g key={index}><line x1={chart.xAt(index)} x2={chart.xAt(index)} y1={chart.top} y2={chart.bottom} className="weather-chart-gridline weather-chart-vertical-gridline" /><text x={chart.xAt(index)} y="169" textAnchor={index === 0 ? 'start' : index === points.length - 1 ? 'end' : 'middle'} className="weather-chart-axis-label">{localDateTime(points[index].time, timezone, { hour: 'numeric' })}</text></g>)}
      </svg>
    </div>}
    {points.length > 0 ? <>
      <div className="weather-hourly-scroll" aria-label="Upcoming hourly conditions">
        {points.map((point, index) => <button type="button" className={`weather-hour-cell ${selectedHour?.time === point.time ? 'selected' : ''}`} aria-expanded={selectedHour?.time === point.time} key={point.time} onClick={() => setSelectedHour(selectedHour?.time === point.time ? null : point)}>
          <time dateTime={new Date(point.time * 1000).toISOString()}>{localDateTime(point.time, timezone, { hour: 'numeric' })}</time>
          <WeatherIcon weather={point} timezone={timezone} alt={point.description || point.condition || 'Weather'} />
          {point.description && <span className="weather-hour-condition">{point.description}</span>}
          {hasValue(point.precipitationProbability) && <span className="weather-hour-rain"><Droplets size={12} aria-hidden="true" />{compactNumber(point.precipitationProbability, 0)}%</span>}
          {hasValue(point.temperature) && <strong>{compactNumber(point.temperature, 0)}°</strong>}
        </button>)}
      </div>
      {selectedHour && <div className="weather-hour-details"><div><strong>{localDateTime(selectedHour.time, timezone, { weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</strong><button type="button" onClick={() => setSelectedHour(null)} aria-label="Close hourly details" data-icon-button="ghost"><X size={15} /></button></div><MetricList rows={selectedRows} className="weather-hour-detail-grid" /></div>}
    </> : <p className="weather-hourly-empty">Hourly forecast is not available in the cached weather response.</p>}
  </section>
}

function PrecipitationCard({ weather, onRainChart }) {
  const current = weather.current
  const hours = weather.hourly || []
  const nextHours = hours.slice(0, 12)
  const rainfallValues = nextHours.map(hour => hour.precipitation).filter(hasValue).map(Number)
  const maxRain = Math.max(.1, ...rainfallValues)
  const forecastTotal = hours.map(hour => hour.precipitation).filter(hasValue).reduce((sum, value) => sum + Number(value), 0)
  const hasForecastTotal = hours.some(hour => hasValue(hour.precipitation))
  const wetHours = hours.filter(hour => hasValue(hour.precipitation) && Number(hour.precipitation) > 0)
  const rainChance = hasValue(current.precipitationProbability) ? current.precipitationProbability : hours.find(hour => hasValue(hour.precipitationProbability))?.precipitationProbability
  const rows = [
    ['Chance of rain', unitValue(rainChance, '%')],
    ['Current precipitation', unitValue(current.precipitation, 'mm', 1)],
    ['Rainfall amount', unitValue(current.rain, 'mm', 1)],
    ['Expected next 24 hours', hasForecastTotal ? `${compactNumber(forecastTotal)} mm` : null],
    ['Precipitation type', current.precipitationType],
    ['Next precipitation time', localDateTime(current.precipitationUntil, weather.location.timezone, { hour: 'numeric', minute: '2-digit' })],
    ['Forecast rain window', wetHours.length ? `${localDateTime(wetHours[0].time, weather.location.timezone, { hour: 'numeric' })}–${localDateTime(wetHours.at(-1).time, weather.location.timezone, { hour: 'numeric' })}` : null],
    ['Snowfall', hasValue(current.snow) && Number(current.snow) > 0 ? unitValue(current.snow, 'mm', 1) : null],
  ]
  return <article className="weather-insight-card weather-rain-card"><div className="weather-insight-title"><span className="weather-insight-icon"><CloudRain size={17} /></span><div><p className="eyebrow">Rain</p><h3>Precipitation</h3></div></div>
    {hasPrecipitation(weather) ? <>
      <MetricList rows={rows} className="weather-insight-list" />
      {nextHours.some(hour => hasValue(hour.precipitation)) && <div className="weather-rain-bars" aria-label="Hourly rainfall forecast">{nextHours.map(hour => <div key={hour.time} title={`${localDateTime(hour.time, weather.location.timezone, { hour: 'numeric' })}: ${unitValue(hour.precipitation, 'mm', 1) || 'no rainfall value'}`}><span style={{ height: `${Math.max(3, (Number(hour.precipitation || 0) / maxRain) * 100)}%` }} /><small>{localDateTime(hour.time, weather.location.timezone, { hour: 'numeric' })}</small></div>)}</div>}
      <button className="weather-insight-link" type="button" onClick={onRainChart}>View hourly rain chart</button>
    </> : <p className="weather-insight-empty">Precipitation details are not available.</p>}
  </article>
}

function WindCard({ weather, onWindChart }) {
  const current = weather.current
  const hours = (weather.hourly || []).slice(0, 8)
  const rows = [
    ['Wind speed', unitValue(current.windSpeed, 'm/s', 1)], ['Direction', current.windDirection],
    ['Bearing', unitValue(current.windDegrees, '°')], ['Gust speed', unitValue(current.windGust, 'm/s', 1)],
  ]
  return <article className="weather-insight-card weather-wind-card"><div className="weather-insight-title"><span className="weather-insight-icon"><Wind size={17} /></span><div><p className="eyebrow">Wind</p><h3>Wind conditions</h3></div></div>
    {hasWind(weather) ? <>
      <div className="weather-wind-summary">{hasValue(current.windDegrees) && <span className="weather-compass" aria-label={`Wind bearing ${compactNumber(current.windDegrees, 0)} degrees`}><span className="weather-compass-arrow" style={{ transform: `rotate(${Number(current.windDegrees)}deg)` }}>↑</span><small>N</small></span>}<MetricList rows={rows} className="weather-insight-list" /></div>
      {hours.some(hour => hasValue(hour.windSpeed)) && <div className="weather-wind-hourly"><span>Hourly wind</span><div>{hours.map(hour => <span key={hour.time} title={`${localDateTime(hour.time, weather.location.timezone, { hour: 'numeric' })}: ${unitValue(hour.windSpeed, 'm/s', 1) || '—'}${hasValue(hour.windGust) ? ` · gust ${unitValue(hour.windGust, 'm/s', 1)}` : ''}`}><b>{unitValue(hour.windSpeed, 'm/s', 1) || '—'}</b><small>{localDateTime(hour.time, weather.location.timezone, { hour: 'numeric' })}</small></span>)}</div></div>}
      <button className="weather-insight-link" type="button" onClick={onWindChart}>View hourly wind chart</button>
    </> : <p className="weather-insight-empty">Wind details are not available.</p>}
  </article>
}

function SunMoonCard({ weather, now }) {
  const { astronomy = {}, location = {} } = weather
  const sunrise = astronomy.sunrise
  const sunset = astronomy.sunset
  const hasProgress = hasValue(sunrise) && hasValue(sunset) && Number(sunset) > Number(sunrise)
  const nowSeconds = now.getTime() / 1000
  const progress = hasProgress ? Math.min(100, Math.max(0, (nowSeconds - Number(sunrise)) / (Number(sunset) - Number(sunrise)) * 100)) : null
  const daylightLabel = hasProgress && (nowSeconds < Number(sunrise) || nowSeconds >= Number(sunset)) ? 'Nighttime' : `${Math.round(progress || 0)}% daylight`
  const rows = [
    ['Sunrise', localDateTime(astronomy.sunrise, location.timezone, { hour: 'numeric', minute: '2-digit' })],
    ['Sunset', localDateTime(astronomy.sunset, location.timezone, { hour: 'numeric', minute: '2-digit' })],
    ['Daylight', formatDuration(astronomy.daylightDuration)],
    ['Moonrise', localDateTime(astronomy.moonrise, location.timezone, { hour: 'numeric', minute: '2-digit' })],
    ['Moonset', localDateTime(astronomy.moonset, location.timezone, { hour: 'numeric', minute: '2-digit' })],
    ['Moon phase', phaseLabel(astronomy.moonPhase)],
    ['Moon illumination', unitValue(astronomy.moonIllumination, '%')],
  ]
  return <article className="weather-insight-card"><div className="weather-insight-title"><span className="weather-insight-icon"><Sunrise size={17} /></span><div><p className="eyebrow">Daylight & lunar</p><h3>Sun & Moon</h3></div></div>
    {hasAstronomy(weather) ? <>
      <MetricList rows={rows} className="weather-insight-list" />
      {hasProgress && <div className="weather-daylight-progress"><div><span>Sunrise</span><b>{daylightLabel}</b><span>Sunset</span></div><div className="weather-daylight-track"><span style={{ width: `${progress}%` }} /></div></div>}
    </> : <p className="weather-insight-empty">Sun and moon data are not available.</p>}
  </article>
}

function AirQualityCard({ weather }) {
  const air = weather.airQuality
  const unit = air.unit ? ` ${air.unit}` : ''
  const rows = [
    ['Air quality index', compactNumber(air.index, 0)], ['PM2.5', hasValue(air.pm25) ? `${compactNumber(air.pm25)}${unit}` : null],
    ['PM10', hasValue(air.pm10) ? `${compactNumber(air.pm10)}${unit}` : null],
    ['Carbon monoxide', hasValue(air.carbonMonoxide) ? `${compactNumber(air.carbonMonoxide)}${unit}` : null],
    ['Nitrogen dioxide', hasValue(air.nitrogenDioxide) ? `${compactNumber(air.nitrogenDioxide)}${unit}` : null],
    ['Ozone', hasValue(air.ozone) ? `${compactNumber(air.ozone)}${unit}` : null],
    ['Sulfur dioxide', hasValue(air.sulfurDioxide) ? `${compactNumber(air.sulfurDioxide)}${unit}` : null],
  ]
  return <article className="weather-insight-card"><div className="weather-insight-title"><span className="weather-insight-icon"><Activity size={17} /></span><div><p className="eyebrow">Air quality</p><h3>Air quality</h3></div></div><MetricList rows={rows} className="weather-insight-list" />{air.provider && <small className="weather-insight-source">Source: {air.provider}</small>}</article>
}

function dailyRows(day, timezone) {
  const rows = [
    ['Date', day.date ? new Intl.DateTimeFormat('en-PH', { weekday: 'long', month: 'short', day: 'numeric', timeZone: timezone || 'Asia/Manila' }).format(new Date(`${day.date}T12:00:00+08:00`)) : null],
    ['Condition', day.condition], ['Maximum temperature', unitValue(day.temperatureMax, '°C')],
    ['Minimum temperature', unitValue(day.temperatureMin, '°C')], ['Average temperature', unitValue(day.temperatureMean, '°C', 1)],
    ['Maximum feels-like', unitValue(day.feelsLikeMax, '°C')], ['Rain probability', unitValue(day.precipitationProbabilityMax, '%')],
    ['Total precipitation', unitValue(day.precipitation, 'mm', 1)], ['Rainfall', unitValue(day.rain, 'mm', 1)],
    ['Snowfall', hasValue(day.snow) && Number(day.snow) > 0 ? unitValue(day.snow, 'mm', 1) : null],
    ['Maximum wind', unitValue(day.windSpeedMax, 'm/s', 1)], ['Wind gust', unitValue(day.windGustMax, 'm/s', 1)],
    ['Dominant wind direction', day.windDirection], ['Wind bearing', unitValue(day.windDegrees, '°')],
    ['Average humidity', unitValue(day.humidityMean, '%', 0)], ['Average cloud cover', unitValue(day.cloudCoverMean, '%', 0)],
    ['Visibility', hasValue(day.visibilityMean) ? `${compactNumber(Number(day.visibilityMean) / 1000)} km` : null],
    ['UV index', compactNumber(day.uvIndexMax)],
    ['Sunrise', localDateTime(day.sunrise, timezone, { hour: 'numeric', minute: '2-digit' })],
    ['Sunset', localDateTime(day.sunset, timezone, { hour: 'numeric', minute: '2-digit' })],
    ['Daylight duration', formatDuration(day.daylightDuration)], ['Moon phase', phaseLabel(day.moonPhase)],
    ['Moonrise', localDateTime(day.moonrise, timezone, { hour: 'numeric', minute: '2-digit' })],
    ['Moonset', localDateTime(day.moonset, timezone, { hour: 'numeric', minute: '2-digit' })],
    ['Moon illumination', unitValue(day.moonIllumination, '%')],
  ]
  return rows.filter(([, value]) => value !== null && value !== undefined && value !== '')
}

function SevenDayOutlook({ days = [], location }) {
  const [expandedDate, setExpandedDate] = useState(null)
  if (!days.length) return null
  return <section className="weather-outlook" aria-labelledby="weather-outlook-title"><div className="weather-outlook-heading"><div><p className="eyebrow">Plan ahead</p><h2 id="weather-outlook-title">{days.length}-day outlook for {location.name}</h2></div><span>Daily forecast</span></div>
    <div className="weather-outlook-grid">{days.slice(0, 7).map(day => {
      const expanded = expandedDate === day.date
      const weekday = formatForecastDate(day.date, location.timezone, { weekday: 'short' })
      const dateLabel = formatForecastDate(day.date, location.timezone, { month: 'short', day: 'numeric' })
      return <article className={`weather-outlook-card ${expanded ? 'expanded' : ''}`} key={day.date}>
        <button type="button" className="weather-day-toggle" aria-expanded={expanded} onClick={() => setExpandedDate(expanded ? null : day.date)}>
          <span className="weather-day-date">{weekday && <b>{weekday}</b>}{dateLabel && <small>{dateLabel}</small>}</span>
          <WeatherIcon weather={day} timezone={location.timezone} />
          <strong>{hasValue(day.temperatureMax) && <>{compactNumber(day.temperatureMax, 0)}°°</>}{hasValue(day.temperatureMax) && hasValue(day.temperatureMin) && <small> / </small>}{hasValue(day.temperatureMin) && <small>{compactNumber(day.temperatureMin, 0)}°°</small>}</strong>
          {day.condition && <span className="weather-day-condition">{day.condition}</span>}
          {hasValue(day.precipitationProbabilityMax) && <span className="weather-day-rain"><Droplets size={13} />{compactNumber(day.precipitationProbabilityMax, 0)}% rain chance</span>}
          <ChevronDown size={15} className="weather-day-chevron" aria-hidden="true" />
        </button>
        {expanded && <MetricList rows={dailyRows(day, location.timezone)} className="weather-day-details" />}
      </article>
    })}</div>
  </section>
}

function AlertDetails({ alerts, onClose, timezone }) {
  return <ModalDialog backdropClass="weather-modal-backdrop" labelledBy="weather-alert-modal-title" onClose={onClose}><section className="weather-modal weather-alert-modal"><button type="button" className="weather-modal-close" onClick={onClose} aria-label="Close weather alerts" data-icon-button="ghost"><X size={19} /></button><p className="eyebrow">Official weather advisories</p><h2 id="weather-alert-modal-title">Weather alerts ({alerts.length})</h2><div className="weather-alert-list">{alerts.map((alert, index) => <article className={`weather-alert-detail ${alert.severity ? `severity-${String(alert.severity).toLowerCase().replace(/[^a-z0-9]+/g, '-')}` : ''}`} key={`${alert.type || alert.headline || 'alert'}-${alert.effective || index}`}>
    <div className="weather-alert-detail-heading"><div>{alert.type && <span className="weather-alert-type">{alert.type}</span>}<h3>{alert.headline || alert.type || 'Weather alert'}</h3></div>{alert.severity && <b>{alert.severity}</b>}</div>
    <MetricList rows={[
      ['Urgency', alert.urgency], ['Certainty', alert.certainty], ['Effective', localDateTime(alert.effective, timezone, { dateStyle: 'medium', timeStyle: 'short' })],
      ['Expires', localDateTime(alert.expires, timezone, { dateStyle: 'medium', timeStyle: 'short' })], ['Affected areas', alert.areas], ['Source', alert.source],
    ]} className="weather-alert-meta" />
    {alert.description && <p>{alert.description}</p>}{alert.instructions && <p className="weather-alert-instructions"><strong>Instructions:</strong> {alert.instructions}</p>}
  </article>)}</div></section></ModalDialog>
}

function WeatherDetailsModal({ weather, onClose }) {
  if (weather.loading) return <ModalDialog backdropClass="weather-modal-backdrop" labelledBy="weather-details-title" onClose={onClose}><section className="weather-modal weather-details-modal" aria-busy="true"><button type="button" className="weather-modal-close" onClick={onClose} aria-label="Close weather details" data-icon-button="ghost"><X size={19} /></button><p className="eyebrow">Loading location forecast</p><h2 id="weather-details-title">{weather.location.name}</h2><div className="weather-skeleton"><span /><span /><span /></div></section></ModalDialog>
  if (weather.error) return <ModalDialog backdropClass="weather-modal-backdrop" labelledBy="weather-details-title" onClose={onClose}><section className="weather-modal weather-details-modal"><button type="button" className="weather-modal-close" onClick={onClose} aria-label="Close weather details" data-icon-button="ghost"><X size={19} /></button><p className="eyebrow">Location forecast</p><h2 id="weather-details-title">{weather.location.name}</h2><p role="status">Weather data for this location is temporarily unavailable. The Getafe forecast remains available.</p></section></ModalDialog>
  const { location, current } = weather
  return <ModalDialog backdropClass="weather-modal-backdrop" labelledBy="weather-details-title" onClose={onClose}><section className="weather-modal weather-details-modal"><button type="button" className="weather-modal-close" onClick={onClose} aria-label="Close weather details" data-icon-button="ghost"><X size={19} /></button><div className="weather-modal-heading"><div><p className="eyebrow">Current conditions</p><h2 id="weather-details-title">{location.name}</h2>{current.description && <p>{current.description}</p>}</div><WeatherIcon weather={current} timezone={location.timezone} /></div><div className="weather-modal-temp">{hasValue(current.temperature) && <strong>{compactNumber(current.temperature, 0)}°</strong>}{hasValue(current.feelsLike) && <span>Feels like {compactNumber(current.feelsLike, 0)}°C</span>}</div><MetricList rows={currentDetailRows(weather)} className="weather-modal-weather-list" />{weather.hourly?.length > 0 && <section><h3>Hourly forecast</h3><p>{weather.hourly.slice(0, 6).map(hour => `${localDateTime(hour.time, location.timezone, { hour: 'numeric' })}: ${compactNumber(hour.temperature, 0)}° ${hour.description || ''}`).join(' · ')}</p></section>}{weather.daily?.length > 0 && <section><h3>Seven-day outlook</h3><p>{weather.daily.slice(0, 7).map(day => `${formatForecastDate(day.date, location.timezone, { weekday: 'short' })} ${compactNumber(day.temperatureMax, 0)}°?/${compactNumber(day.temperatureMin, 0)}°?`).join(' · ')}</p></section>}<p className="weather-location-estimate">Forecasts for this selected area are model-based estimates; official PAGASA bulletins are shown separately.</p></section></ModalDialog>
}

function CurrentWeatherCard({ weather, now, onOpenAlerts }) {
  const { current, location } = weather
  const metrics = [
    { label: 'Wind', value: unitValue(current.windSpeed, 'm/s', 1), icon: Wind },
    { label: 'Humidity', value: unitValue(current.humidity, '%'), icon: Droplets },
    { label: 'Visibility', value: hasValue(current.visibility) ? `${compactNumber(Number(current.visibility) / 1000)} km` : null, icon: Eye },
    { label: 'Pressure', value: unitValue(current.pressure, 'hPa', 2), icon: Gauge },
    { label: 'UV index', value: compactNumber(current.uvIndex), icon: Sun },
    { label: 'Dew point', value: unitValue(current.dewPoint, '°C', 1), icon: Thermometer },
  ].filter(item => item.value !== null)
  return <article className={`weather-current weather-sky-${weatherTone(current)}`} aria-label={`Current weather for ${location.name}`}>
    <div className="weather-current-topline"><div><p className="weather-current-eyebrow">{weather.providers?.type === 'model_forecast' ? 'Model-based forecast' : 'Current conditions'}</p><p className="weather-location"><MapPin size={14} aria-hidden="true" />{location.name}</p>{(location.province || location.region) && <p className="weather-location-area">{[location.province, location.region].filter(Boolean).join(' · ')}</p>}</div>{hasAlerts(weather) && <button className="weather-alert-badge" type="button" onClick={onOpenAlerts}><AlertTriangle size={13} />{weather.alerts.length} {weather.alerts.length === 1 ? 'Alert' : 'Alerts'}</button>}</div>
    <div className="weather-current-time"><CalendarDays size={13} /><span>{localNow(now, location.timezone, { weekday: 'short', month: 'short', day: 'numeric' })}</span><b>{localNow(now, location.timezone, { hour: 'numeric', minute: '2-digit' })}</b></div>
    <div className="weather-current-summary"><div className="weather-current-reading">{hasValue(current.temperature) && <strong className="weather-temp" id="weather-current-title">{compactNumber(current.temperature, 0)}<sup>°C</sup></strong>}{current.description && <p className="weather-description">{current.description}</p>}{hasValue(current.feelsLike) && <p className="weather-feels-like"><Thermometer size={14} aria-hidden="true" /> Feels like {compactNumber(current.feelsLike, 0)}°C</p>}{typeof current.isDay === 'boolean' && <span className="weather-day-night">{current.isDay ? 'Daytime' : 'Nighttime'}</span>}</div><div className="weather-current-art"><WeatherIcon weather={current} timezone={location.timezone} className="weather-current-icon" alt={current.description || 'Current conditions'} /></div></div>
    {metrics.length > 0 && <div className="weather-current-metrics" aria-label="Current weather metrics">{metrics.map(({ label, value, icon: Icon }) => <div className="weather-metric" key={label}><Icon size={15} aria-hidden="true" /><span>{label}</span><strong>{value}</strong></div>)}</div>}
    <div className="weather-current-meta"><span>{location.timezone && `Timezone · ${location.timezone}`}</span>{hasValue(current.observationTime) && <span>Observed {localNow(new Date(Number(current.observationTime) * 1000), location.timezone, { hour: 'numeric', minute: '2-digit' })}</span>}{hasValue(current.modelValidAt) && <span>Forecast valid {localNow(new Date(Number(current.modelValidAt) * 1000), location.timezone, { hour: 'numeric', minute: '2-digit' })}</span>}</div>
    <details className="weather-more-details"><summary>More current details <ChevronDown size={15} /></summary><MetricList rows={currentDetailRows(weather)} className="weather-current-details" /></details>
  </article>
}

const featuredWeatherLocations = [
  { name: 'Angeles City', municipality: 'Angeles City', province: 'Pampanga', region: 'Central Luzon', latitude: 15.145, longitude: 120.5887 },
  { name: 'Antipolo City', municipality: 'Antipolo City', province: 'Rizal', region: 'Calabarzon', latitude: 14.5865, longitude: 121.176 },
  { name: 'Bacolod City', municipality: 'Bacolod City', province: 'Negros Occidental', region: 'Western Visayas', latitude: 10.6765, longitude: 122.9509 },
  { name: 'Batangas City', municipality: 'Batangas City', province: 'Batangas', region: 'Calabarzon', latitude: 13.7565, longitude: 121.0583 },
  { name: 'Butuan City', municipality: 'Butuan City', province: 'Agusan del Norte', region: 'Caraga', latitude: 8.9475, longitude: 125.5406 },
  { name: 'Cagayan de Oro City', municipality: 'Cagayan de Oro City', province: 'Misamis Oriental', region: 'Northern Mindanao', latitude: 8.4542, longitude: 124.6319 },
  { name: 'Caloocan', municipality: 'Caloocan', province: 'Metro Manila', region: 'National Capital Region', latitude: 14.6488, longitude: 120.9972 },
  { name: 'Cebu City', municipality: 'Cebu City', province: 'Cebu', region: 'Central Visayas', latitude: 10.3157, longitude: 123.8854 },
  { name: 'Davao City', municipality: 'Davao City', province: 'Davao del Sur', region: 'Davao Region', latitude: 7.1907, longitude: 125.4553 },
  { name: 'General Santos', municipality: 'General Santos', province: 'South Cotabato', region: 'Soccsksargen', latitude: 6.1164, longitude: 125.1716 },
  { name: 'Iloilo City', municipality: 'Iloilo City', province: 'Iloilo', region: 'Western Visayas', latitude: 10.7202, longitude: 122.5621 },
  { name: 'Lucena City', municipality: 'Lucena City', province: 'Quezon', region: 'Calabarzon', latitude: 13.9373, longitude: 121.6172 },
  { name: 'Malolos City', municipality: 'Malolos City', province: 'Bulacan', region: 'Central Luzon', latitude: 14.8434, longitude: 120.8114 },
  { name: 'Manila', municipality: 'Manila', province: 'Metro Manila', region: 'National Capital Region', latitude: 14.5995, longitude: 120.9842 },
  { name: 'Puerto Princesa City', municipality: 'Puerto Princesa City', province: 'Palawan', region: 'Mimaropa', latitude: 9.7392, longitude: 118.7353 },
  { name: 'Quezon City', municipality: 'Quezon City', province: 'Metro Manila', region: 'National Capital Region', latitude: 14.676, longitude: 121.0437 },
  { name: 'San Fernando City', municipality: 'San Fernando City', province: 'Pampanga', region: 'Central Luzon', latitude: 15.0286, longitude: 120.6898 },
  { name: 'Tagum City', municipality: 'Tagum City', province: 'Davao del Norte', region: 'Davao Region', latitude: 7.4478, longitude: 125.8078 },
  { name: 'Tarlac City', municipality: 'Tarlac City', province: 'Tarlac', region: 'Central Luzon', latitude: 15.4755, longitude: 120.5963 },
  { name: 'Zamboanga City', municipality: 'Zamboanga City', province: 'Zamboanga del Sur', region: 'Zamboanga Peninsula', latitude: 6.9214, longitude: 122.079 },
]

function WeatherLocations({ onSelect }) {
  const [query, setQuery] = useState('')
  const [items, setItems] = useState([])
  const [forecasts, setForecasts] = useState({})
  const [searching, setSearching] = useState(false)
  const [showMore, setShowMore] = useState(false)
  const [featuredLoading, setFeaturedLoading] = useState(true)
  useEffect(() => {
    const controller = new AbortController()
    let active = true
    let refreshing = false
    const refresh = async () => {
      if (refreshing) return
      refreshing = true
      const results = await Promise.allSettled(featuredWeatherLocations.map(location => requestWeather('current', { signal: controller.signal, location })))
      if (active) {
        setForecasts(Object.fromEntries(results.flatMap((result, index) => result.status === 'fulfilled' ? [[featuredWeatherLocations[index].name, result.value]] : [])))
        setFeaturedLoading(false)
      }
      refreshing = false
    }
    refresh()
    const timer = setInterval(refresh, 15 * 60 * 1000)
    return () => { active = false; controller.abort(); clearInterval(timer) }
  }, [])
  useEffect(() => {
    if (!showMore) return undefined
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      setSearching(true)
      try {
        const response = await fetch(`/api/public/weather/locations?q=${encodeURIComponent(query)}`, { signal: controller.signal })
        if (!response.ok) throw new Error('Location search unavailable')
        const data = await response.json()
        if (!controller.signal.aborted) setItems(data.locations || [])
      } catch { if (!controller.signal.aborted) setItems([]) }
      finally { if (!controller.signal.aborted) setSearching(false) }
    }, 250)
    return () => { clearTimeout(timer); controller.abort() }
  }, [query, showMore])
  function useMyLocation() {
    if (!navigator.geolocation) return
    navigator.geolocation.getCurrentPosition(position => onSelect({ name: 'My location', latitude: position.coords.latitude, longitude: position.coords.longitude }), () => {}, { timeout: 8000, maximumAge: 300000 })
  }
  return <section className="weather-locations" aria-labelledby="weather-locations-title">
    <div className="weather-locations-heading"><h3 id="weather-locations-title">Explore weather by location</h3><span>Model-based estimates are available for Philippine locations.</span></div>
    <div className="weather-featured-board">
      <div className="weather-featured-heading"><h4>Philippines weather conditions</h4><button type="button" aria-expanded={showMore} aria-controls="weather-location-more" onClick={() => setShowMore(value => !value)}>{showMore ? 'Show less' : 'See more'} <ArrowRight size={14} aria-hidden="true" /></button></div>
      <div className="weather-featured-grid" aria-label="Current weather in major Philippine cities">
        {featuredWeatherLocations.map(location => {
          const current = forecasts[location.name]?.current
          const temperature = hasValue(current?.temperature) ? `${compactNumber(current.temperature, 0)}°` : featuredLoading ? '···' : '—°'
          return <button type="button" className="weather-featured-row" key={location.name} onClick={() => onSelect(location)} aria-label={`View weather for ${location.name}: ${temperature}`}>
            <span className="weather-featured-name">{location.name}</span>
            <WeatherIcon weather={current} timezone="Asia/Manila" className="weather-featured-icon" alt={current?.description || (featuredLoading ? 'Weather loading' : 'Weather unavailable')} />
            <strong>{temperature}</strong>
          </button>
        })}
      </div>
    </div>
    {showMore && <div id="weather-location-more" className="weather-location-more">
      <label htmlFor="weather-location-search">Search barangay, municipality, or city</label>
      <div className="weather-location-picker"><input id="weather-location-search" type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="e.g. Buenavista, Bohol" autoComplete="off"/><button type="button" onClick={useMyLocation}>Use my location</button></div>
      {searching && <p role="status">Searching locations...</p>}
      {items.length > 0 && <div className="weather-location-results">{items.map(item => <button type="button" key={`${item.name}-${item.latitude}`} onClick={() => onSelect(item)}>{item.name}<MapPin size={15} aria-hidden="true" /></button>)}</div>}
      {!searching && query.length >= 2 && items.length === 0 && <p className="weather-location-no-results">No matching Philippine locations found.</p>}
      {!searching && query.length < 2 && items.length > 0 && <div className="weather-location-results">{items.slice(0, 12).map(item => <button type="button" key={`${item.name}-${item.latitude}`} onClick={() => onSelect(item)}>{item.name}<MapPin size={15} aria-hidden="true" /></button>)}</div>}
    </div>}
  </section>
}

export default function Weather() {
  const [locations, setLocations] = useState([])
  const [selectedLocation, setSelectedLocation] = useState(null)
  const [alertsOpen, setAlertsOpen] = useState(false)
  const [requestedChart, setRequestedChart] = useState('temperature')
  const [now, setNow] = useState(() => new Date())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [partialNotice, setPartialNotice] = useState('')
  const [officialData, setOfficialData] = useState(null)
  const hourlyPanelRef = useRef(null)
  const weatherController = useRef(null)
  const lastWeatherLoad = useRef(0)
  const lastWeather = useRef(null)
  const retryCount = useRef(0)
  const retryTimer = useRef(null)
  const loadRef = useRef(null)
  const load = async ({ force = false } = {}) => {
    if (document.visibilityState === 'hidden') return
    clearTimeout(retryTimer.current)
    weatherController.current?.abort()
    const controller = new AbortController()
    weatherController.current = controller
    setLoading(true)
    const results = await Promise.allSettled([
      requestWeather('current', { signal: controller.signal, force }),
      requestWeather('hourly', { signal: controller.signal, force }),
      requestWeather('forecast', { signal: controller.signal, force }),
      requestWeather('advisories', { signal: controller.signal, force }),
      requestWeather('bulletin', { signal: controller.signal, force }),
    ])
    if (controller.signal.aborted) return
    const [currentResult, hourlyResult, forecastResult, advisoriesResult, bulletinResult] = results
    const officialAdvisories = advisoriesResult.status === 'fulfilled' ? advisoriesResult.value : { status: 'unavailable', source: 'DOST-PAGASA', officialUrl: 'https://bagong.pagasa.dost.gov.ph/weather/weather-advisory', alerts: [] }
    const officialBulletin = bulletinResult.status === 'fulfilled' ? bulletinResult.value : { status: 'unavailable' }
    setOfficialData({ advisories: { ...officialAdvisories, bulletin: officialBulletin }, alerts: (officialAdvisories.alerts || []).filter(alert => !alert.expires || alert.expires > Math.floor(Date.now() / 1000)) })
    if (currentResult.status === 'rejected' || (currentResult.status === 'fulfilled' && !Number.isFinite(currentResult.value?.current?.temperature))) {
      if (lastWeather.current) {
        const stale = { ...lastWeather.current, stale: true }
        setLocations([stale])
        setPartialNotice('Live updates are delayed. Showing the last available weather information.')
        setError('')
      } else {
        setError('Weather providers are currently unreachable. Other municipal services remain available.')
      }
      if (retryCount.current < 4) {
        const delay = Math.min(30_000 * (2 ** retryCount.current++), 5 * 60 * 1000)
        retryTimer.current = setTimeout(() => loadRef.current?.({ force: true }), delay)
      }
    } else {
      const currentData = currentResult.value
      const hourly = hourlyResult.status === 'fulfilled' ? hourlyResult.value.hourly || [] : []
      const daily = forecastResult.status === 'fulfilled' ? forecastResult.value.daily || [] : []
      const advisories = advisoriesResult.status === 'fulfilled' ? advisoriesResult.value : { status: 'unavailable', source: 'DOST-PAGASA', officialUrl: 'https://bagong.pagasa.dost.gov.ph/weather/weather-advisory', alerts: [] }; advisories.bulletin = bulletinResult.status === 'fulfilled' ? bulletinResult.value : { status: 'unavailable' }
      const activeAlerts = (advisories.alerts || []).filter(alert => !alert.expires || alert.expires > Math.floor(Date.now() / 1000))
      const merged = {
        ...currentData, hourly, daily, advisories, alerts: activeAlerts,
        providers: { ...currentData.providers, sources: [...new Set([currentData.providers?.name, ...(hourlyResult.status === 'fulfilled' ? hourlyResult.value.providers?.sources || [] : []), ...(forecastResult.status === 'fulfilled' ? forecastResult.value.providers?.sources || [] : [])].filter(Boolean))] },
        stale: Boolean(
          currentData.stale || Date.now() / 1000 - currentData.fetchedAt > 5 * 60
          || hourlyResult.value?.stale || Date.now() / 1000 - (hourlyResult.value?.fetchedAt || 0) > 15 * 60
          || forecastResult.value?.stale || Date.now() / 1000 - (forecastResult.value?.fetchedAt || 0) > 30 * 60,
        ),
      }
      lastWeather.current = merged
      setLocations([merged])
      setError('')
      const missingDetails = hourlyResult.status === 'rejected' || forecastResult.status === 'rejected'
      setPartialNotice(merged.stale ? 'Live updates are delayed. Showing the last available weather information.' : missingDetails ? 'Some forecast details are temporarily delayed.' : '')
      if (!missingDetails && advisories.status === 'available') retryCount.current = 0
      else if (retryCount.current < 4) {
        const delay = Math.min(60_000 * (2 ** retryCount.current++), 5 * 60 * 1000)
        retryTimer.current = setTimeout(() => loadRef.current?.({ force: true }), delay)
      }
    }
    lastWeatherLoad.current = Date.now()
    setLoading(false)
  }
  loadRef.current = load

  useEffect(() => {
    loadRef.current?.()
    const refresh = setInterval(() => loadRef.current?.({ force: true }), 5 * 60 * 1000)
    const clock = setInterval(() => { if (document.visibilityState === 'visible') setNow(new Date()) }, 60 * 1000)
    const resume = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastWeatherLoad.current >= 5 * 60 * 1000) loadRef.current?.({ force: true })
    }
    document.addEventListener('visibilitychange', resume)
    return () => {
      weatherController.current?.abort()
      clearTimeout(retryTimer.current)
      document.removeEventListener('visibilitychange', resume)
      clearInterval(refresh)
      clearInterval(clock)
    }
  }, [])
  useEffect(() => {
    if (!selectedLocation?.loading) return undefined
    const controller = new AbortController()
    const location = selectedLocation.location
    Promise.all([
      requestWeather('current', { signal: controller.signal, location }),
      requestWeather('hourly', { signal: controller.signal, location }),
      requestWeather('forecast', { signal: controller.signal, location }),
    ]).then(([currentData, hourlyData, forecastData]) => {
      if (!controller.signal.aborted) setSelectedLocation({ ...currentData, hourly: hourlyData.hourly || [], daily: forecastData.daily || [], loading: false })
    }).catch(() => {
      if (!controller.signal.aborted) setSelectedLocation({ location, loading: false, error: true })
    })
    return () => controller.abort()
  }, [selectedLocation?.location?.latitude, selectedLocation?.location?.longitude, selectedLocation?.loading])
  useEffect(() => {
    if (!selectedLocation && !alertsOpen) return undefined
    const closeOnEscape = event => { if (event.key === 'Escape') { setSelectedLocation(null); setAlertsOpen(false) } }
    document.addEventListener('keydown', closeOnEscape)
    return () => document.removeEventListener('keydown', closeOnEscape)
  }, [selectedLocation, alertsOpen])

  const currentWeatherBase = locations.find(item => item.location?.municipality === 'Getafe') || locations[0]
  const currentWeather = currentWeatherBase ? {
    ...currentWeatherBase,
    alerts: (currentWeatherBase.alerts || []).filter(alert => !alert.expires || alert.expires > Math.floor(now.getTime() / 1000)),
  } : null
  const hourly = currentWeather?.hourly || []
  const daily = currentWeather?.daily || []
  const providerName = currentWeather?.providers?.name || currentWeather?.providers?.sources?.join(' · ') || null
  const current = currentWeather?.current

  function focusHourlyChart(mode) {
    setRequestedChart(mode)
    hourlyPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  return <main className="weather-page"><section className="section"><div className="container">
    <div className="weather-heading"><div><h2>Weather updates</h2><p className="weather-page-subtitle">Live public weather information for Getafe, Bohol</p></div><div className="weather-heading-actions"><a className="weather-heading-help" href="#weather-about-title" aria-label="Learn about weather data" data-icon-button="ghost"><CircleHelp size={16} aria-hidden="true" /></a></div></div>
    {partialNotice && currentWeather && <div className="weather-status-note" role="status"><span>{partialNotice}</span></div>}
    {error && !currentWeather && <div className="weather-unavailable" role="status"><div><strong>Live weather temporarily unavailable</strong><p>We will retry automatically. Other municipal services remain available.</p></div></div>}
    {currentWeather ? <>
      <div className={`weather-dashboard ${hasHourlyForecast(currentWeather) ? '' : 'solo'}`}><CurrentWeatherCard weather={currentWeather} now={now} onOpenAlerts={() => setAlertsOpen(true)} />{hasHourlyForecast(currentWeather) && <HourlyForecast hours={hourly} timezone={currentWeather.location.timezone} panelRef={hourlyPanelRef} requestedChart={requestedChart} onChartChange={setRequestedChart} />}</div>
      <div className="weather-insights-grid">
        {hasPrecipitation(currentWeather) && <PrecipitationCard weather={currentWeather} onRainChart={() => focusHourlyChart('rain')} />}
        {hasWind(currentWeather) && <WindCard weather={currentWeather} onWindChart={() => focusHourlyChart('wind')} />}
        {hasAstronomy(currentWeather) && <SunMoonCard weather={currentWeather} now={now} />}
        {hasAirQuality(currentWeather) && <AirQualityCard weather={currentWeather} />}
      </div>
      <SevenDayOutlook days={daily} location={currentWeather.location} />

      <WeatherLocations onSelect={item => setSelectedLocation({ location: item, loading: true })} />
      {hasValue(current.fetchedAt) && <p className="weather-data-footer">Weather data updated: {localDateTime(current.fetchedAt, currentWeather.location.timezone, { hour: 'numeric', minute: '2-digit' })}{providerName && <> · Source: {providerName}</>}{currentWeather.providers?.type === 'model_forecast' && ' · Model forecast, not a PAGASA warning'}</p>}
    </> : loading ? <div className="weather-skeleton" role="status" aria-label="Loading weather for Getafe"><span /><span /><span /></div> : null}
      {officialData && <section className="weather-alerts" aria-labelledby="weather-alerts-title"><div className="weather-outlook-heading"><div><p className="eyebrow">Official weather information from PAGASA</p><h2 id="weather-alerts-title">Weather advisories</h2></div>{officialData.alerts.length > 0 && <button className="weather-alert-badge" type="button" onClick={() => setAlertsOpen(true)}><AlertTriangle size={14} />{officialData.alerts.length} active {officialData.alerts.length === 1 ? 'alert' : 'alerts'}</button>}</div>{officialData?.advisories?.bulletin?.status === 'available' ? <article className="weather-pagasa-bulletin"><div className="weather-pagasa-bulletin-heading"><h3>Daily weather forecast</h3><span>{officialData.advisories.bulletin.issuedAt || 'Official issuance time not published'}</span></div>{officialData.advisories.bulletin.stale && <p role="status">Showing the last successfully retrieved bulletin; its displayed issuance time is unchanged.</p>}{officialData.advisories.bulletin.synopsis && <div><h4>Weather synopsis</h4><p>{officialData.advisories.bulletin.synopsis}</p></div>}{officialData.advisories.bulletin.forecastConditions?.length > 0 && <details open><summary>Forecast weather conditions and impacts</summary><div className="weather-pagasa-table-wrap"><table><thead><tr><th>Published forecast</th><th>Area / conditions / impacts</th></tr></thead><tbody>{officialData.advisories.bulletin.forecastConditions.map((row, index) => <tr key={index}><th scope="row">{row[0]}</th><td>{row.slice(1).join(' | ')}</td></tr>)}</tbody></table></div></details>}{officialData.advisories.bulletin.windAndCoastal?.length > 0 && <details><summary>Wind and coastal water conditions</summary><div className="weather-pagasa-table-wrap"><table><tbody>{officialData.advisories.bulletin.windAndCoastal.map((row, index) => <tr key={index}>{row.map((cell, i) => i === 0 ? <th scope="row" key={i}>{cell}</th> : <td key={i}>{cell}</td>)}</tr>)}</tbody></table></div></details>}<p>Source: <a href={officialData.advisories.bulletin.officialUrl} target="_blank" rel="noreferrer">DOST-PAGASA daily bulletin</a> | Retrieved {localDateTime(officialData.advisories.bulletin.fetchedAt, 'Asia/Manila', { dateStyle: 'medium', timeStyle: 'short' })}</p></article> : <p className="weather-advisory-empty">PAGASA's daily bulletin could not be verified just now. Check the <a href="https://bagong.pagasa.dost.gov.ph/weather" target="_blank" rel="noreferrer">official PAGASA weather page</a>.</p>}{officialData.alerts.length > 0 ? <div className="weather-alert-summary-list">{officialData.alerts.map((alert, index) => <button type="button" key={alert.headline || index} onClick={() => setAlertsOpen(true)}><b>{alert.headline || alert.type || 'Weather advisory'}</b><span>{alert.severity || alert.source}</span></button>)}</div> : officialData?.advisories?.status === 'available' ? <p className="weather-advisory-empty">The official alert feed is reachable and contains no current CAP alerts. Consult the daily bulletin above for general forecast conditions.</p> : <p className="weather-advisory-empty">Active advisories could not be verified. This does not mean there are none. <a href="https://bagong.pagasa.dost.gov.ph/weather/weather-advisory" target="_blank" rel="noreferrer">Check PAGASA advisories</a>.</p>}</section>}
    <section className="weather-about" aria-labelledby="weather-about-title"><h2 id="weather-about-title">About Weather Data</h2><p className="weather-about-intro">Current conditions, hourly trends, and the seven-day outlook use public weather forecast models for Getafe, Bohol. Model forecasts are estimates and are not official PAGASA warnings.</p><p className="weather-about-refresh-note"><strong>Refresh schedule:</strong> Current weather refreshes every 5 minutes; hourly forecasts every 15 minutes and daily forecasts every 30 minutes.</p><div className="weather-about-grid"><article className="weather-about-item"><h3>Forecast source</h3><p>Data is fetched from Open-Meteo, with MET Norway as a fallback. <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo data attribution</a>.</p></article><article className="weather-about-item"><h3>Official advisories</h3><p>Only alerts received from PAGASA’s official public feed are presented as official advisories. Visit <a href="https://bagong.pagasa.dost.gov.ph/" target="_blank" rel="noreferrer">PAGASA</a> for current bulletins and warnings.</p></article></div><p className="weather-about-source">Forecast sources: {currentWeather?.providers?.sources?.join(' · ') || currentWeather?.providers?.name || 'Open-Meteo'} · Advisory source: DOST-PAGASA</p></section>
  </div></section>
  {selectedLocation && <WeatherDetailsModal weather={selectedLocation} onClose={() => setSelectedLocation(null)} />}
  {alertsOpen && officialData && <AlertDetails alerts={officialData.alerts} timezone="Asia/Manila" onClose={() => setAlertsOpen(false)} />}
  </main>
}
