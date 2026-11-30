import { useEffect, useState } from 'react'
import { AlertTriangle, ArrowUpRight, Phone, X } from 'lucide-react'
import { routeRequest } from '../services/routeRequests.js'
import './EmergencyPublicBanner.css'

export default function EmergencyPublicBanner() {
  const [item,setItem]=useState(null),[dismissed,setDismissed]=useState(false)
  useEffect(()=>{let active=true;routeRequest('/api/public/emergency-banner',{scope:'public'}).then(data=>{if(active&&data.item?.homepage_visible)setItem(data.item)}).catch(()=>{});return()=>{active=false}},[])
  if(!item||dismissed)return null
  const call=item.contact_tel?item.contact_tel:item.action_destination
  return <aside className={`emergency-site-banner emergency-site-banner--${item.severity}`} aria-label="Emergency assistance notice"><AlertTriangle size={20} aria-hidden="true"/><div><strong>{item.title}</strong><p>{item.message}</p>{item.agency_name&&<small>{item.agency_name}</small>}</div>{item.contact_value&&call?.startsWith('tel:')?<a href={call}><Phone size={16}/>{item.contact_value}</a>:item.action_destination&&item.action_label?<a href={item.action_destination}>{item.action_label}<ArrowUpRight size={15}/></a>:null}{item.dismissible&&<button type="button" className="emergency-banner-dismiss" aria-label="Dismiss emergency notice" onClick={()=>setDismissed(true)}><X size={18}/></button>}</aside>
}
