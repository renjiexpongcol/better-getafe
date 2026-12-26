import { useDataRevision } from '../hooks/usePublicResource'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, ChevronLeft, ChevronRight, Clock3, Download, MapPin } from 'lucide-react'
import { Link } from 'react-router-dom'
import ModalDialog from './ModalDialog'
import { publicApi } from '../services/apiClient'
import { useLiveRevision } from '../services/liveContent'
import { eventDateLabel, eventDates, eventTime, municipalDayKey, publicWebUrl } from '../services/homepagePresentation'

const categoryLabels = {
  'national-holiday':'National holiday','provincial-holiday':'Provincial holiday','municipal-holiday':'Municipal holiday',
  'barangay-fiesta':'Barangay fiesta','municipal-event':'Municipal event','public-meeting':'Public meeting',
  'community-activity':'Community activity','commemorative-day':'Commemorative day',
}
const dateKey = date => `${date.getUTCFullYear()}-${String(date.getUTCMonth()+1).padStart(2,'0')}-${String(date.getUTCDate()).padStart(2,'0')}`
const localDate = key => { const [year,month,day]=key.split('-').map(Number); return new Date(Date.UTC(year,month-1,day)) }
const monthLabel = month => new Intl.DateTimeFormat('en-PH',{timeZone:'Asia/Manila',month:'long',year:'numeric'}).format(new Date(`${month}-01T00:00:00+08:00`))
// Six full weeks, so every date the grid shows has its events loaded.
const dateRangeForMonth = month => {
  const first=localDate(`${month}-01`)
  const start=moveDate(`${month}-01`,-first.getUTCDay())
  return {start,end:moveDate(start,41)}
}
const monthKey = key => key.slice(0,7)
const shiftMonth = (month, offset) => {
  const [year, monthNumber] = month.split('-').map(Number)
  const date = new Date(Date.UTC(year, monthNumber - 1 + offset, 1))
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
}
const displayDay = key => new Intl.DateTimeFormat('en-PH',{timeZone:'Asia/Manila',weekday:'long',month:'long',day:'numeric',year:'numeric'}).format(new Date(`${key}T00:00:00+08:00`))

// Only the dates on screen: an event with a mistyped far-off end date must not freeze the page.
function expandDays(item, from, to) {
  const {start,end}=eventDates(item),days=[]
  if(!start)return days
  const last=end<to?end:to
  for(let day=start>from?start:from;day<=last;day=moveDate(day,1))days.push(day)
  return days
}
const rangeLabel = item => { const {start,end}=eventDates(item);return start===end?displayDay(start):eventDateLabel(item) }
function monthGrid(month) {
  const {start}=dateRangeForMonth(month)
  return Array.from({length:42},(_,index)=>moveDate(start,index))
}
function moveDate(key, offset) { const date=localDate(key);date.setUTCDate(date.getUTCDate()+offset);return dateKey(date) }

function Calendar({month,selected,today,itemsByDate,onMonth,onSelect}) {
  const grid=monthGrid(month)
  const focusDay=key=>{if(monthKey(key)!==month)onMonth(monthKey(key));onSelect(key);requestAnimationFrame(()=>document.querySelector(`[data-calendar-date="${key}"]`)?.focus())}
  const onKeyDown=(event,key)=>{
    const offset={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7}[event.key]
    if(offset){event.preventDefault();focusDay(moveDate(key,offset))}
    else if(event.key==='Home'||event.key==='End'){event.preventDefault();const date=localDate(key),day=date.getUTCDay();focusDay(moveDate(key,event.key==='Home'?-day:6-day))}
    else if(event.key==='PageUp'||event.key==='PageDown'){
      event.preventDefault()
      const target=shiftMonth(monthKey(key),event.key==='PageUp'?-1:1)
      const lastDay=moveDate(`${shiftMonth(target,1)}-01`,-1),sameDay=`${target}-${key.slice(8,10)}`
      focusDay(sameDay<lastDay?sameDay:lastDay)
    }
  }
  return <section className="home-calendar" aria-label={`${monthLabel(month)} calendar`}>
    <div className="public-calendar-heading"><h3>{monthLabel(month)}</h3><div className="public-calendar-actions"><button type="button" className="public-calendar-today" onClick={()=>{onMonth(monthKey(today));onSelect(today)}}>Today</button><button type="button" onClick={()=>onMonth(shiftMonth(month,-1))} aria-label="Previous month" data-icon-button="ghost"><ChevronLeft size={18} aria-hidden="true"/></button><button type="button" onClick={()=>onMonth(shiftMonth(month,1))} aria-label="Next month" data-icon-button="ghost"><ChevronRight size={18} aria-hidden="true"/></button></div></div>
    <p className="public-calendar-hint">Select a date to explore scheduled items</p>
    <div className="home-calendar-weekdays" aria-hidden="true">{['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(day=><span key={day}>{day}</span>)}</div>
    <div className="home-calendar-days">{grid.map(key=>{const date=localDate(key),outside=monthKey(key)!==month,events=itemsByDate.get(key)||[],selectedDay=selected===key,todayFlag=today===key,label=`${displayDay(key)}${events.length?`, ${events.length} scheduled ${events.length===1?'item':'items'}`:''}`;return <button type="button" key={key} data-calendar-date={key} tabIndex={selectedDay?0:-1} className={`home-calendar-day ${selectedDay?'selected':''} ${todayFlag?'today':''} ${outside?'outside-month':''} ${date.getUTCDay()===0||date.getUTCDay()===6?'weekend':''} ${events.length?'has-events':''}`} onClick={()=>{if(outside)onMonth(monthKey(key));onSelect(key)}} onKeyDown={event=>onKeyDown(event,key)} aria-label={label} aria-pressed={selectedDay} aria-current={todayFlag?'date':undefined}><span>{date.getUTCDate()}</span>{events.length>0&&<i aria-hidden="true"/>}</button>})}</div>
    <div className="public-calendar-legend" aria-hidden="true"><span><i className="legend-event"/>Scheduled item</span><span><i className="legend-today"/>Today</span><span><i className="legend-selected"/>Selected</span><span><i className="legend-weekend"/>Weekend</span></div>
  </section>
}

function calendarDateRange(item) {
  const {start,end}=eventDates(item)
  return {start,endExclusive:moveDate(end,1)}
}
// Calendar files allow 75 bytes a line; longer lines continue after a space.
function foldIcsLine(line) {
  const encoder=new TextEncoder(),lines=[]
  let current='',size=0
  for(const character of line){
    const bytes=encoder.encode(character).length
    if(size+bytes>75){lines.push(current);current=' ';size=1}
    current+=character;size+=bytes
  }
  return [...lines,current].join('\r\n')
}
function exportIcs(item) {
  const {start,endExclusive}=calendarDateRange(item)
  const escape=value=>String(value||'').replace(/\\/g,'\\\\').replace(/\r\n?|\n/g,'\\n').replace(/,/g,'\\,').replace(/;/g,'\\;')
  const stamp=new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'')
  const content=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Better Getafe//Municipal Calendar//EN','CALSCALE:GREGORIAN','BEGIN:VEVENT',`UID:${encodeURIComponent(item.id)}@bettergetafe.app`,`DTSTAMP:${stamp}`,`DTSTART;VALUE=DATE:${start.replaceAll('-','')}`,`DTEND;VALUE=DATE:${endExclusive.replaceAll('-','')}`,`SUMMARY:${escape(item.title)}`,`DESCRIPTION:${escape(item.description||item.excerpt||item.category_label)}`,`LOCATION:${escape(item.location)}`,'END:VEVENT','END:VCALENDAR'].map(foldIcsLine).join('\r\n')
  const url=URL.createObjectURL(new Blob([content],{type:'text/calendar;charset=utf-8'})),anchor=document.createElement('a');anchor.href=url;anchor.download=`${String(item.title||'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'calendar-event'}.ics`;anchor.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
}
function AddToCalendar({item}) {
  const {start,endExclusive}=calendarDateRange(item),dates=`${start.replaceAll('-','')}/${endExclusive.replaceAll('-','')}`
  const google=new URL('https://calendar.google.com/calendar/render');google.searchParams.set('action','TEMPLATE');google.searchParams.set('text',item.title);google.searchParams.set('dates',dates);google.searchParams.set('details',item.description||item.excerpt||item.category_label);google.searchParams.set('location',item.location||'')
  const outlook=new URL('https://outlook.live.com/calendar/0/deeplink/compose');outlook.searchParams.set('subject',item.title);outlook.searchParams.set('startdt',`${start}T00:00:00+08:00`);outlook.searchParams.set('enddt',`${endExclusive}T00:00:00+08:00`);outlook.searchParams.set('allday','true');outlook.searchParams.set('body',item.description||item.excerpt||item.category_label);outlook.searchParams.set('location',item.location||'')
  return <div className="public-calendar-add-to"><p className="public-calendar-add-label">Add to your calendar</p><div className="public-calendar-add-links"><a href={google.toString()} target="_blank" rel="noreferrer">Google Calendar</a><a href={outlook.toString()} target="_blank" rel="noreferrer">Outlook</a><button type="button" onClick={()=>exportIcs(item)}><Download size={14} aria-hidden="true"/>Download .ics</button></div></div>
}
function EventDetails({item,onClose}) {
  const sourceUrl=publicWebUrl(item.source_url)
  return <ModalDialog labelledBy="public-calendar-detail-title" describedBy="public-calendar-detail-description" label="Calendar event details" onClose={onClose} size="standard" themeClass="public-calendar-detail-modal"><article className="public-calendar-detail"><p className={`public-calendar-category category-${item.category}`}>{item.category_label}</p><h2 id="public-calendar-detail-title">{item.title}</h2><p id="public-calendar-detail-description">{item.description||item.excerpt||'Details are available from the listed source.'}</p><dl><div><dt>Date</dt><dd>{rangeLabel(item)}</dd></div>{item.location&&<div><dt>Location</dt><dd>{item.location}</dd></div>}{item.coverage_name&&<div><dt>Applies to</dt><dd>{item.coverage_name}</dd></div>}{sourceUrl&&<div><dt>Source</dt><dd><a href={sourceUrl} target="_blank" rel="noreferrer">Official source <ArrowRight size={14} aria-hidden="true"/></a></dd></div>}</dl><AddToCalendar item={item}/></article></ModalDialog>
}
function EventItem({item,start,onDetails}) {
  const cms=item.origin==='cms',time=eventTime(item),url=item.url||`/events/${encodeURIComponent(item.slug||'')}`
  const location=item.location||item.venue
  return <article className={`home-event-row public-calendar-event ${item.category}`}>
    <time className="home-event-date" dateTime={start}><span>{new Intl.DateTimeFormat('en-PH',{month:'short',timeZone:'Asia/Manila'}).format(new Date(`${start}T00:00:00+08:00`)).toUpperCase()}</span><strong>{Number(start.slice(8,10))}</strong></time>
    <div className="home-event-copy"><p className={`home-event-category category-${item.category}`}>{item.category_label||categoryLabels[item.category]||'Event'}</p><h4>{cms?<Link to={url}>{item.title}</Link>:<button className="public-calendar-detail-trigger" type="button" onClick={()=>onDetails(item)}>{item.title}</button>}</h4>{(location||time)&&<p className="home-event-meta">{location&&<><MapPin size={13} aria-hidden="true"/>{location}</>}{location&&time&&<span aria-hidden="true"> · </span>}{time&&<><Clock3 size={13} aria-hidden="true"/>{time} (Philippine time)</>}</p>}{item.excerpt&&<p className="home-event-description">{item.excerpt}</p>}{cms&&<Link to={url} aria-label={`View details: ${item.title}`}>View details <ArrowRight size={14} aria-hidden="true"/></Link>}</div>
  </article>
}

export default function EventsSection() {
  const dataRevision=useDataRevision(),live=useLiveRevision(),loadedRange=useRef(''),today=municipalDayKey()
  const [month,setMonth]=useState(monthKey(today)),[selected,setSelected]=useState(today),[items,setItems]=useState([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[retry,setRetry]=useState(0),[detail,setDetail]=useState(null),[showEnded,setShowEnded]=useState(false)
  const listRef=useRef(null)
  const {start,end}=useMemo(()=>dateRangeForMonth(month),[month])
  // The request may be shared with another reader, so it is ignored rather than cancelled when the month changes.
  useEffect(()=>{
    let active=true
    // A live refresh of the month on screen keeps the list in place.
    const range=`${start}:${end}`,quiet=loadedRange.current===range
    if(!quiet)setLoading(true)
    setError('')
    publicApi(`/public/calendar?start=${start}&end=${end}`,{persist:false,cacheTtl:60000,force:retry>0||dataRevision>0||live>0})
      .then(data=>{if(active){loadedRange.current=range;setItems(Array.isArray(data?.items)?data.items:[])}})
      .catch(()=>{if(active&&!quiet){loadedRange.current='';setItems([]);setError('The municipal calendar is temporarily unavailable.')}})
      .finally(()=>{if(active)setLoading(false)})
    return()=>{active=false}
  },[start,end,retry,dataRevision,live])
  const itemsByDate=useMemo(()=>{const map=new Map();items.forEach(item=>expandDays(item,start,end).forEach(day=>map.set(day,[...(map.get(day)||[]),item])));return map},[items,start,end])
  // Each item is listed once, however many days it runs.
  const allMonthItems=useMemo(()=>items.map(item=>({item,...eventDates(item)}))
    .filter(entry=>entry.start&&monthKey(entry.start)<=month&&monthKey(entry.end)>=month)
    .sort((a,b)=>a.start.localeCompare(b.start)),[items,month])
  // This month opens on what is still ahead; picking a past date brings the ended items back.
  const hideEnded=!showEnded&&month===monthKey(today)&&selected>=today
  const monthItems=hideEnded?allMonthItems.filter(entry=>entry.end>=today):allMonthItems
  const endedCount=allMonthItems.length-monthItems.length
  const isSelected=entry=>entry.start<=selected&&entry.end>=selected
  const selectedCount=monthItems.filter(isSelected).length
  const nextItem=monthItems.find(entry=>entry.start>selected)
  // The selected date's first item, or the next one after it.
  const targetIndex=selectedCount?monthItems.findIndex(isSelected):nextItem?monthItems.indexOf(nextItem):monthItems.length-1
  // Bring the selected date into view inside the events list only. scrollIntoView
  // would also scroll the page, jumping visitors down to the calendar on load.
  const userSelected=useRef(false)
  useEffect(()=>{
    if(loading)return
    const list=listRef.current,target=list?.querySelector(`[data-event-index="${targetIndex}"]`)
    if(!target)return
    const top=target.getBoundingClientRect().top-list.getBoundingClientRect().top+list.scrollTop
    const reduced=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    list.scrollTo({top:Math.max(0,top),behavior:userSelected.current&&!reduced?'smooth':'auto'})
  },[selected,loading,targetIndex])
  const selectDay=key=>{userSelected.current=true;setSelected(key)}
  const changeMonth=target=>{userSelected.current=true;setMonth(target);if(monthKey(selected)!==target)setSelected(target===monthKey(today)?today:`${target}-01`)}
  return <section className="section home-events-section"><div className="container"><div className="home-subsection-head"><div><p className="eyebrow">Mark your calendar</p><h2>Upcoming events &amp; meetings</h2></div><Link to="/events?view=calendar">View full calendar <ArrowRight size={15} aria-hidden="true"/></Link></div>
    <div className="home-events-layout"><div className="home-calendar-column"><Calendar month={month} selected={selected} today={today} itemsByDate={itemsByDate} onMonth={changeMonth} onSelect={selectDay}/></div>
      <section className="home-selected-events" aria-label="Events and holidays this month"><div className="home-events-list-head"><h3>Events &amp; holidays</h3><span className="public-calendar-month-label">{monthLabel(month)}</span></div>
        <p className="public-calendar-selection" role="status">{loading?'Loading calendar…':error||!allMonthItems.length?'':selectedCount?`${selectedCount} ${selectedCount===1?'item':'items'} on ${displayDay(selected)}.`:`Nothing scheduled on ${displayDay(selected)}.${nextItem?` Next: ${nextItem.item.title}.`:''}`}</p>
        <div className="home-events-scroll" ref={listRef} tabIndex={0} role="region" aria-label={`${monthLabel(month)} events and holidays`} aria-busy={loading}>
          {loading?null:error?<div className="home-selected-empty" role="alert"><strong>Calendar unavailable</strong><p>{error}</p><button type="button" onClick={()=>setRetry(value=>value+1)}>Try again</button></div>:allMonthItems.length?<div className="public-calendar-month-events">{monthItems.map((entry,index)=><div className={`public-calendar-event-wrap ${isSelected(entry)?'selected-date-event':''}`} data-event-index={index} key={entry.item.id}><p className="public-calendar-date-heading">{rangeLabel(entry.item)}{entry.end<today&&<span className="public-calendar-ended">Ended</span>}</p><EventItem {...entry} onDetails={setDetail}/></div>)}{!monthItems.length&&<p className="public-calendar-none-left">No more events or holidays this month.</p>}{endedCount>0&&<button type="button" className="public-calendar-show-ended" onClick={()=>{setShowEnded(true);listRef.current?.focus()}}>Show {endedCount} earlier {endedCount===1?'item':'items'}</button>}</div>:<div className="home-selected-empty"><strong>No events published this month</strong><p>There are no verified holidays, fiestas, or public events scheduled in {monthLabel(month)}.</p></div>}
        </div>
      </section></div>{detail&&<EventDetails item={detail} onClose={()=>setDetail(null)}/>}</div></section>
}
