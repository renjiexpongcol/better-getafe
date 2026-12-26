/* global window, document, Image, Path2D */
import { Buffer } from 'node:buffer'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
export const D=path.dirname(fileURLToPath(import.meta.url)),ROOT=path.resolve(D,'../..')
const r=createRequire(ROOT+'/package.json');export const { chromium }=r('playwright')
const icons={}
for(const [n,f] of Object.entries({FileText:'file-text',HeartPulse:'heart-pulse',CalendarDays:'calendar-days',Megaphone:'megaphone'})){const s=fs.readFileSync(`${ROOT}/node_modules/lucide-react/dist/esm/icons/${f}.${fs.existsSync(`${ROOT}/node_modules/lucide-react/dist/esm/icons/${f}.mjs`)?'mjs':'js'}`,'utf8');icons[n]=[...s.matchAll(/\[\s*"(path|rect|circle|line)",\s*(\{[^}]*\})/g)].map(m=>[m[1],Function('return '+m[2])()])}
export async function open(b){const p=await b.newPage({viewport:{width:1200,height:500}});p.on('pageerror',e=>console.log('ERR',e.message))
 await p.setContent('<canvas id="c"></canvas>')
 await p.evaluate(([ic,seal])=>{window.SEAL=seal;window.ICONS=Object.fromEntries(Object.entries(ic).map(([k,v])=>[k,v.map(([t,a])=>{if(t==='path')return new Path2D(a.d);const q=new Path2D;if(t==='rect')q.roundRect(+a.x,+a.y,+a.width,+a.height,+a.rx||0);else if(t==='circle')q.arc(+a.cx,+a.cy,+a.r,0,7);else{q.moveTo(+a.x1,+a.y1);q.lineTo(+a.x2,+a.y2)}return q})]))},[icons,'data:image/png;base64,'+fs.readFileSync(ROOT+'/public/assets/getafe-seal.png').toString('base64')])
 await p.addScriptTag({content:fs.readFileSync(D+'/scene.js','utf8')});await p.evaluate(()=>window.ready);return p}
export const shot=async(p,L,type='image/jpeg',q=.93)=>Buffer.from((await p.evaluate(([L,t,q])=>{window.render(L);return document.getElementById('c').toDataURL(t,q)},[L,type,q])).split(',')[1],'base64')
