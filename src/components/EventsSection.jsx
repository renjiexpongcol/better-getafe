import { useDataRevision } from '../hooks/usePublicResource'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, CalendarDays, ChevronLeft, ChevronRight, Clock3, Download, MapPin, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import ModalDialog from './ModalDialog'
import { publicApi } from '../services/apiClient'
import { barangays } from '../data/barangays'
import { municipalDate, municipalDayKey } from '../services/homepagePresentation'

const categoryLabels = {
  'national-holiday':'National holiday','provincial-holiday':'Provincial holiday','municipal-holiday':'Municipal holiday',
  'barangay-fiesta':'Barangay fiesta','municipal-event':'Municipal event','public-meeting':'Public meeting',
  'community-activity':'Community activity','commemorative-day':'Commemorative day',
}
const categoryKeys = Object.keys(categoryLabels)
const dateKey = date => `${date.getUTCFullYear()}-${String(date.getUTCMonth()+1).padStart(2,'0')}-${String(date.getUTCDate()).padStart(2,'0')}`
const localDate = key => { const [year,month,day]=key.split('-').map(Number); return new Date(Date.UTC(year,month-1,day)) }
const monthLabel = month => new Intl.DateTimeFormat('en-PH',{timeZone:'Asia/Manila',month:'long',year:'numeric'}).format(new Date(`${month}-01T00:00:00+08:00`))
const dateRangeForMonth = month => {
  const [year,monthNumber]=month.split('-').map(Number)
  const first=new Date(Date.UTC(year,monthNumber-1,1)),last=new Date(Date.UTC(year,monthNumber,0))
  const start=new Date(first);start.setUTCDate(1-first.getUTCDay())
  const end=new Date(last);end.setUTCDate(last.getUTCDate()+(6-last.getUTCDay()))
  return {start:dateKey(start),end:dateKey(end)}
}
const monthKey = key => key.slice(0,7)
const displayDay = key => new Intl.DateTimeFormat('en-PH',{timeZone:'Asia/Manila',weekday:'long',month:'long',day:'numeric',year:'numeric'}).format(new Date(`${key}T00:00:00+08:00`))

function expandDays(item) {
  const start=item.start_date || municipalDayKey(item.event_start_at)
  const end=item.end_date || municipalDayKey(item.event_end_at) || start
  if(!start)return []
  const days=[]
  const from=localDate(start),to=localDate(end || start)
  for(const date=new Date(from);date<=to;date.setUTCDate(date.getUTCDate()+1))days.push(dateKey(date))
  return days
}
function monthGrid(month) {
  const {start}=dateRangeForMonth(month),first=localDate(start)
  return Array.from({length:42},(_,index)=>{const date=new Date(first);date.setUTCDate(first.getUTCDate()+index);return dateKey(date)})
}
function moveDate(key, offset) { const date=localDate(key);date.setUTCDate(date.getUTCDate()+offset);return dateKey(date) }

function Calendar({month,selected,today,itemsByDate,onMonth,onSelect}) {
  const [year,monthNumber]=month.split('-').map(Number)
  const grid=monthGrid(month)
  const focusDay=key=>{if(monthKey(key)!==month)onMonth(monthKey(key));onSelect(key);requestAnimationFrame(()=>document.querySelector(`[data-calendar-date="${key}"]`)?.focus())}
  const onKeyDown=(event,key)=>{
    const offset={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7}[event.key]
    if(offset){event.preventDefault();focusDay(moveDate(key,offset))}
    else if(event.key==='Home'||event.key==='End'){event.preventDefault();const date=localDate(key),day=date.getUTCDay();focusDay(moveDate(key,event.key==='Home'?-day:6-day))}
    else if(event.key==='PageUp'||event.key==='PageDown'){event.preventDefault();onMonth(monthKey(new Date(year,monthNumber-1+(event.key==='PageUp'?-1:1),1)));const target=`${monthKey(new Date(year,monthNumber-1+(event.key==='PageUp'?-1:1),1))}-${key.slice(8,10)}`;onSelect(target)}
  }
  return <section className="home-calendar" aria-label={`${monthLabel(month)} calendar`}>
    <div className="public-calendar-heading"><div><h3>{monthLabel(month)}</h3><p className="public-calendar-hint">Select a date to explore scheduled items</p></div><div className="public-calendar-actions"><button type="button" onClick={()=>onMonth(monthKey(new Date(year,monthNumber-2,1)))} aria-label="Previous month" data-icon-button="ghost"><ChevronLeft size={18}/></button><button type="button" className="public-calendar-today" onClick={()=>{onMonth(monthKey(localDate(today)));onSelect(today)}}>Today</button><button type="button" onClick={()=>onMonth(monthKey(new Date(year,monthNumber,1)))} aria-label="Next month" data-icon-button="ghost"><ChevronRight size={18}/></button></div></div>
    <div className="home-calendar-weekdays" aria-hidden="true">{['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(day=><span key={day}>{day}</span>)}</div>
    <div className="home-calendar-days">{grid.map(key=>{const date=localDate(key),outside=monthKey(key)!==month,events=itemsByDate.get(key)||[],selectedDay=selected===key,todayFlag=today===key,label=`${displayDay(key)}${events.length?`, ${events.length} scheduled ${events.length===1?'item':'items'}`:''}`;return <button type="button" key={key} data-calendar-date={key} className={`home-calendar-day ${selectedDay?'selected':''} ${todayFlag?'today':''} ${outside?'outside-month':''} ${date.getUTCDay()===0||date.getUTCDay()===6?'weekend':''} ${events.length?'has-events':''}`} onClick={()=>{if(outside)onMonth(monthKey(key));onSelect(key)}} onKeyDown={event=>onKeyDown(event,key)} aria-label={label} aria-pressed={selectedDay} aria-current={todayFlag?'date':undefined}><span>{date.getUTCDate()}</span>{events.length>0&&<i aria-hidden="true"/>}</button>})}</div>
    <div className="public-calendar-legend" aria-label="Calendar date legend"><span><i className="legend-event"/>Scheduled event</span><span><i className="legend-today"/>Today</span><span><i className="legend-weekend"/>Weekend</span></div>
  </section>
}

function calendarDateRange(item) {
  const start=item.start_date||municipalDayKey(item.event_start_at),end=item.end_date||municipalDayKey(item.event_end_at)||start
  const next=new Date(`${end}T00:00:00Z`);next.setUTCDate(next.getUTCDate()+1)
  return {start,endExclusive:next.toISOString().slice(0,10)}
}
function exportIcs(item) {
  const {start,endExclusive}=calendarDateRange(item)
  const escape=value=>String(value||'').replace(/\\/g,'\\\\').replace(/\n/g,'\\n').replace(/,/g,'\\,').replace(/;/g,'\\;')
  const stamp=new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'')
  const content=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Better Getafe//Municipal Calendar//EN','CALSCALE:GREGORIAN','BEGIN:VEVENT',`UID:${encodeURIComponent(item.id)}@bettergetafe.local`,`DTSTAMP:${stamp}`,`DTSTART;VALUE=DATE:${start.replaceAll('-','')}`,`DTEND;VALUE=DATE:${endExclusive.replaceAll('-','')}`,`SUMMARY:${escape(item.title)}`,`DESCRIPTION:${escape(item.description||item.excerpt||item.category_label)}`,`LOCATION:${escape(item.location)}`,'END:VEVENT','END:VCALENDAR'].join('\r\n')
  const url=URL.createObjectURL(new Blob([content],{type:'text/calendar;charset=utf-8'})),anchor=document.createElement('a');anchor.href=url;anchor.download=`${String(item.title||'calendar-event').toLowerCase().replace(/[^a-z0-9]+/g,'-')}.ics`;anchor.click();URL.revokeObjectURL(url)
}
function AddToCalendar({item}) {
  const {start,endExclusive}=calendarDateRange(item),dates=`${start.replaceAll('-','')}/${endExclusive.replaceAll('-','')}`
  const google=new URL('https://calendar.google.com/calendar/render');google.searchParams.set('action','TEMPLATE');google.searchParams.set('text',item.title);google.searchParams.set('dates',dates);google.searchParams.set('details',item.description||item.excerpt||item.category_label);google.searchParams.set('location',item.location||'')
  const outlook=new URL('https://outlook.live.com/calendar/0/deeplink/compose');outlook.searchParams.set('subject',item.title);outlook.searchParams.set('startdt',`${start}T00:00:00+08:00`);outlook.searchParams.set('enddt',`${endExclusive}T00:00:00+08:00`);outlook.searchParams.set('allday','true');outlook.searchParams.set('body',item.description||item.excerpt||item.category_label);outlook.searchParams.set('location',item.location||'')
  return <div className="public-calendar-add-actions"><a href={google.toString()} target="_blank" rel="noreferrer">Google Calendar</a><a href={outlook.toString()} target="_blank" rel="noreferrer">Outlook</a><button type="button" onClick={()=>exportIcs(item)}><Download size={14} aria-hidden="true"/>Download .ics</button></div>
}
function EventDetails({item,onClose}) {
  return <ModalDialog labelledBy="public-calendar-detail-title" describedBy="public-calendar-detail-description" label="Calendar event details" onClose={onClose} size="medium" themeClass="public-calendar-detail-modal"><article className="public-calendar-detail"><p className={`public-calendar-category category-${item.category}`}>{item.category_label}</p><h2 id="public-calendar-detail-title">{item.title}</h2><p id="public-calendar-detail-description">{item.description||item.excerpt||'Details are available from the listed source.'}</p><dl><div><dt>Date</dt><dd>{municipalDate(`${item.start_date}T00:00:00+08:00`)}{item.end_date&&item.end_date!==item.start_date?` – ${municipalDate(`${item.end_date}T00:00:00+08:00`)}`:''}</dd></div>{item.location&&<div><dt>Location</dt><dd>{item.location}</dd></div>}{item.coverage_type&&<div><dt>Applies to</dt><dd>{item.coverage_name||item.barangay_id||'Getafe'}</dd></div>}{item.source_url&&<div><dt>Source</dt><dd><a href={item.source_url} target="_blank" rel="noreferrer">Official source <ArrowRight size={14}/></a></dd></div>}</dl><AddToCalendar item={item}/></article></ModalDialog>
}
function EventItem({item,date,onDetails}) {
  const cms=item.origin==='cms',start=item.event_start_at,time=item.all_day?'':start&&start.length>10?municipalDate(start,{hour:'numeric',minute:'2-digit'}):''
  const location=item.location||item.venue
  return <article className={`home-event-row public-calendar-event ${date===item.start_date?'is-start-date':''} ${item.category}`} data-event-date={date}>
    <time className="home-event-date" dateTime={date}><span>{new Intl.DateTimeFormat('en-PH',{month:'short',timeZone:'Asia/Manila'}).format(new Date(`${date}T00:00:00+08:00`)).toUpperCase()}</span><strong>{date.slice(8,10)}</strong></time>
    <div className="home-event-copy"><p className={`home-event-category category-${item.category}`}>{item.category_label||categoryLabels[item.category]||'Event'}</p><h4>{cms?<Link to={item.url||`/events/${item.slug}`}>{item.title}</Link>:<button className="public-calendar-detail-trigger" type="button" onClick={()=>onDetails(item)}>{item.title}</button>}</h4>{(location||time)&&<p className="home-event-meta">{location&&<><MapPin size={13} aria-hidden="true"/>{location}</>}{location&&time&&<span aria-hidden="true"> · </span>}{time&&<><Clock3 size={13} aria-hidden="true"/>{time} (Philippine time)</>}</p>}{item.excerpt&&<p className="home-event-description">{item.excerpt}</p>}{cms&&<Link to={item.url||`/events/${item.slug}`}>View details <ArrowRight size={14} aria-hidden="true"/></Link>}</div>
  </article>
}

export default function EventsSection() {
  const dataRevision=useDataRevision(),today=municipalDayKey()
  const [month,setMonth]=useState(monthKey(today)),[selected,setSelected]=useState(today),[items,setItems]=useState([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[retry,setRetry]=useState(0),[category,setCategory]=useState('all'),[barangay,setBarangay]=useState('all'),[detail,setDetail]=useState(null)
  const listRef=useRef(null)
  const {start,end}=useMemo(()=>dateRangeForMonth(month),[month])
  useEffect(()=>{let active=true;const controller=new AbortController();setLoading(true);setError('');publicApi(`/public/calendar?start=${start}&end=${end}`,{persist:false,cacheTtl:60000,signal:controller.signal}).then(data=>{if(active)setItems(data.items||[])}).catch(e=>{if(active&&e?.name!=='AbortError'){setItems([]);setError('The municipal calendar is temporarily unavailable.')}}).finally(()=>{if(active)setLoading(false)});return()=>{active=false;controller.abort()}},[start,end,retry,dataRevision])
  const filteredItems=useMemo(()=>items.filter(item=>(category==='all'||item.category===category)&&(barangay==='all'||!item.barangay_id||item.barangay_id===barangay)),[items,category,barangay])
  const itemsByDate=useMemo(()=>{const map=new Map();filteredItems.forEach(item=>expandDays(item).forEach(day=>map.set(day,[...(map.get(day)||[]),item])));return map},[filteredItems])
  useEffect(()=>{if(!selected||loading)return;const target=listRef.current?.querySelector(`[data-event-date="${selected}"]`);if(target)target.scrollIntoView({block:'nearest',behavior:'smooth'})},[selected,loading,filteredItems.length])
  const monthItems=useMemo(()=>[...itemsByDate.entries()].filter(([key])=>monthKey(key)===month).sort(([a],[b])=>a.localeCompare(b)).flatMap(([date,dayItems])=>dayItems.map(item=>({date,item}))),[itemsByDate,month])
  const selectedItems=itemsByDate.get(selected)||[]
  const changeMonth=target=>{setMonth(target);if(monthKey(selected)!==target)setSelected(`${target}-01`)}
  return <section className="section home-events-section"><div className="container"><div className="home-subsection-head"><div><p className="eyebrow">Mark your calendar</p><h2>Upcoming events &amp; meetings</h2></div><Link to="/events">View full calendar <ArrowRight size={15} aria-hidden="true"/></Link></div>
    <div className="home-events-layout"><div className="home-calendar-column"><Calendar month={month} selected={selected} today={today} itemsByDate={itemsByDate} onMonth={changeMonth} onSelect={setSelected}/></div>
      <section className="home-selected-events" aria-label="Events and holidays this month"><div className="home-events-list-head"><h3>Events &amp; holidays</h3><span className="public-calendar-month-label">{monthLabel(month)}</span></div>
        <div className="public-calendar-filters"><label>Category<select value={category} onChange={event=>setCategory(event.target.value)}><option value="all">All categories</option>{categoryKeys.map(key=><option value={key} key={key}>{categoryLabels[key]}</option>)}</select></label><label>Barangay<select value={barangay} onChange={event=>setBarangay(event.target.value)}><option value="all">All Getafe</option>{barangays.map(item=><option value={item.id} key={item.id}>{item.name}</option>)}</select></label></div>
        <div className="home-events-scroll" ref={listRef} tabIndex={0} role="region" aria-label={`${monthLabel(month)} events and holidays`} aria-live="polite"><p className="home-selected-date"><CalendarDays size={15} aria-hidden="true"/><time dateTime={selected}>{displayDay(selected)} · {selectedItems.length} {selectedItems.length===1?'item':'items'} selected</time></p>
          {loading?<p className="home-events-state" role="status">Loading calendar…</p>:error?<div className="home-selected-empty" role="alert"><strong>Calendar unavailable</strong><p>{error}</p><button type="button" onClick={()=>setRetry(value=>value+1)}>Try again</button></div>:monthItems.length?<div className="public-calendar-month-events">{monthItems.map(({item,date},index)=><div className={`public-calendar-event-wrap ${date===selected?'selected-date-event':''}`} key={`${item.id}:${date}:${index}`}><p className="public-calendar-date-heading">{date===selected?'Selected date · ':''}{displayDay(date)}</p><EventItem item={item} date={date} onDetails={setDetail}/></div>)}</div>:<div className="home-selected-empty"><strong>No events published this month</strong><p>There are no verified holidays, fiestas, or public events scheduled in {monthLabel(month)}.</p></div>}
          {!loading&&!error&&monthItems.length>0&&!selectedItems.length&&<p className="public-calendar-empty-selected">No items are scheduled for {displayDay(selected)}.</p>}
        </div>
      </section></div>{detail&&<EventDetails item={detail} onClose={()=>setDetail(null)}/>}</div></section>
}
