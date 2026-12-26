/* global window, document, Image, Path2D */
// Getafe at dusk: municipal services travel from the hall to the island homes.
// render(L) draws the loop at phase L in [0,1). Every movement completes whole cycles, so L=1 equals L=0.
const W=2400,H=900,TAU=Math.PI*2,HZ=478
const cv=document.getElementById('c');cv.width=W;cv.height=H
const g=cv.getContext('2d')
const rng=s=>()=>{s|=0;s=s+0x6D2B79F5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}
const clamp=(x,a=0,b=1)=>Math.min(b,Math.max(a,x)),smooth=(a,b,x)=>{x=clamp((x-a)/(b-a));return x*x*(3-2*x)},mod1=x=>((x%1)+1)%1
const layer=draw=>{const c=document.createElement('canvas');c.width=W;c.height=H;const k=c.getContext('2d');draw(k);return c}
const grad=(k,x0,y0,x1,y1,s)=>{const q=k.createLinearGradient(x0,y0,x1,y1);s.forEach(([o,c])=>q.addColorStop(o,c));return q}
const glow=(k,x,y,r,rgb,a)=>{const q=k.createRadialGradient(x,y,0,x,y,r);q.addColorStop(0,`rgba(${rgb},${a})`);q.addColorStop(.45,`rgba(${rgb},${a*.32})`);q.addColorStop(1,`rgba(${rgb},0)`);k.fillStyle=q;k.fillRect(x-r,y-r,2*r,2*r)}

/* ---------- static layers ---------- */
const sky=layer(k=>{
  k.fillStyle=grad(k,0,0,0,HZ,[[0,'#123a68'],[.42,'#2f6d9f'],[.74,'#86a9bd'],[.92,'#efbf8f'],[1,'#f8d09a']]);k.fillRect(0,0,W,HZ+2)
  glow(k,1090,HZ-6,560,'255,205,140',.62);glow(k,1700,HZ,520,'255,205,140',.3)
  k.fillStyle='#ffe9c4';k.beginPath();k.arc(1062,HZ-14,50,0,TAU);k.fill()
})
const ridge=(k,x0,x1,base,h,seed,fill)=>{const r=rng(seed),a=[r()*6,r()*6,r()*6];k.fillStyle=fill;k.beginPath();k.moveTo(x0,base);for(let x=x0;x<=x1;x+=6){const u=(x-x0)/(x1-x0),e=Math.sin(Math.PI*u)**.7;k.lineTo(x,base-h*e*(.62+.2*Math.sin(u*7+a[0])+.12*Math.sin(u*17+a[1])+.05*Math.sin(u*41+a[2])))}k.lineTo(x1,base);k.fill()}
const far=layer(k=>{ridge(k,-80,900,HZ,58,3,'#5f8daa');ridge(k,760,1480,HZ,34,8,'#7d9fb2');ridge(k,1700,2520,HZ,96,5,'#5b86a2');ridge(k,1980,2600,HZ,140,12,'#447391')})
const sea=layer(k=>{
  k.fillStyle=grad(k,0,HZ,0,H,[[0,'#e9bd90'],[.06,'#a9b2b0'],[.2,'#4f8ba3'],[.5,'#1f6385'],[1,'#0c385c']]);k.fillRect(0,HZ,W,H-HZ)
})
const blobs=(k,r,cx,by,w,h,n,cols)=>{const b=Array.from({length:n},(_,i)=>{const u=i/(n-1)*2-1,e=Math.sqrt(Math.max(0,1-u*u*.86));return{x:cx+u*w/2+(r()-.5)*10,y:by-h*e*(.4+.3*r()),R:h*(.34+.2*r())*(.55+.45*e),q:r()}})
  for(let j=0;j<3;j++){k.fillStyle=cols[j];for(const o of b){if(j===2&&o.q<.35)continue;k.beginPath();k.ellipse(o.x-j*o.R*.16,o.y-j*o.R*.34,o.R*(1-j*.3),o.R*(1-j*.4),0,0,TAU);k.fill()}}}
const mangrove=(k,cx,by,w,h,seed,cols,root)=>{const r=rng(seed)
  k.strokeStyle=root;k.lineCap='round'
  const n=Math.round(w/15);for(let i=0;i<=n;i++){const x=cx-w*.47+w*.94*i/n+(r()-.5)*8,top=by-h*.42;k.lineWidth=2+r()*2.4;for(const d of [-1,1]){const s=d*(8+r()*17);k.beginPath();k.moveTo(x,top);k.quadraticCurveTo(x+s*.95,top+h*.06,x+s,by+3);k.stroke()}}
  k.fillStyle=cols[0];k.fillRect(cx-w*.45,by-h*.52,w*.9,h*.16);blobs(k,r,cx,by-h*.28,w,h*.72,Math.round(w/20),cols)}
const house=(k,x,y,s,wall,roof)=>{k.save();k.translate(x,y);k.scale(s,s)
  k.strokeStyle='#3d3f52';k.lineWidth=4;for(const q of [-32,-11,11,32]){k.beginPath();k.moveTo(q,-2);k.lineTo(q,26);k.stroke()}
  k.fillStyle=wall;k.fillRect(-38,-38,76,38);k.fillStyle='#0003';k.fillRect(-38,-38,76,7);k.fillStyle='#4b4a5c';k.fillRect(-44,-3,88,6)
  k.fillStyle=roof;k.beginPath();k.moveTo(-52,-34);k.lineTo(-26,-70);k.lineTo(26,-70);k.lineTo(52,-34);k.fill()
  k.fillStyle='#27324a';k.fillRect(-27,-26,20,17);k.fillRect(9,-26,20,17);k.restore()}
const homes=[{x:1335,y:528,s:.86},{x:1492,y:496,s:.56},{x:2296,y:560,s:.98}]
const isles=layer(k=>{
  mangrove(k,1500,500,190,54,21,['#3a6b6a','#477c74','#5a8f7d'],'#3f5a62');house(k,homes[1].x,homes[1].y-6,homes[1].s,'#d7b491','#8b5a52')
  mangrove(k,1235,548,250,104,33,['#1f5552','#2d6d5f','#46876b'],'#33404c');mangrove(k,1430,546,96,62,37,['#235b55','#327263','#4b8b6e'],'#33404c');house(k,homes[0].x,homes[0].y-4,homes[0].s,'#e0bd97','#9a5a4b')
})
const HX=1905,HY=572 // hall: centre of the ground line
const arch=(k,x,y,w,h)=>{k.beginPath();k.moveTo(x-w/2,y);k.lineTo(x-w/2,y-h+w/2);k.arc(x,y-h+w/2,w/2,Math.PI,0);k.lineTo(x+w/2,y);k.closePath()}
const hall=(k,seal)=>{k.save();k.translate(HX,HY)
  // side wings
  for(const d of [-1,1]){k.save();k.scale(d,1)
    k.fillStyle=grad(k,96,0,270,0,[[0,'#d9b996'],[1,'#b99a86']]);k.fillRect(92,-166,172,166);k.fillStyle='#b77f58';k.fillRect(92,-78,172,78)
    k.fillStyle='#8c6a5b';k.fillRect(92,-86,176,9)
    k.fillStyle='#7b4b43';k.beginPath();k.moveTo(84,-206);k.lineTo(292,-172);k.lineTo(292,-160);k.lineTo(84,-170);k.fill()
    k.fillStyle='#e6cda6';k.beginPath();k.moveTo(84,-172);k.lineTo(292,-161);k.lineTo(292,-154);k.lineTo(84,-164);k.fill()
    k.fillStyle='#2b3a55';k.fillRect(128,-146,104,42);k.fillStyle='#e9d6b8';for(const q of [128,162,196,230])k.fillRect(q-2,-146,4,42);k.fillRect(124,-104,112,5)
    k.fillStyle='#2b3a55';k.fillRect(124,-58,112,42);k.fillStyle='#ffcf86';k.globalAlpha=.8;k.fillRect(127,-55,106,37);k.globalAlpha=1;k.fillStyle='#e9d6b8';for(const q of [124,152,180,208,236])k.fillRect(q-2,-58,4,42)
    k.fillRect(118,-16,124,5);k.restore()}
  // centre block
  k.fillStyle='#caa27c';k.fillRect(-104,-176,208,176)
  k.fillStyle='#7b4b43';k.beginPath();k.moveTo(-122,-176);k.lineTo(0,-232);k.lineTo(122,-176);k.lineTo(122,-168);k.lineTo(-122,-168);k.fill()
  k.fillStyle='#efdab4';k.beginPath();k.moveTo(-104,-176);k.lineTo(0,-223);k.lineTo(104,-176);k.fill()
  k.fillStyle='#93ab92';k.beginPath();k.moveTo(-82,-180);k.lineTo(0,-216);k.lineTo(82,-180);k.fill()
  k.drawImage(seal,-13,-207,26,26)
  for(const x of [-67,0,67]){k.fillStyle='#5a3f45';arch(k,x,-92,54,72);k.fill();k.fillStyle='#ffc877';k.globalAlpha=.55;arch(k,x,-94,34,54);k.fill();k.globalAlpha=1;k.fillStyle='#5a3f45';k.fillRect(x-1.5,-146,3,52);k.fillRect(x-17,-124,34,3)}
  k.fillStyle='#6f6470';for(const x of [-104,-39,28,93])k.fillRect(x,-168,11,168)
  k.fillStyle='#e9d6b8';k.fillRect(-112,-94,224,8);k.fillStyle='#7f7480';k.fillRect(-112,-86,224,5)
  k.strokeStyle='#e9d6b8';k.lineWidth=2.5;for(const y of [-114,-105]){k.beginPath();k.moveTo(-98,y);k.lineTo(98,y);k.stroke()}
  for(const x of [-67,67]){k.fillStyle='#7a4e3f';arch(k,x,-6,50,64);k.fill()}
  k.fillStyle='#5a3f45';arch(k,0,-2,54,76);k.fill();k.fillStyle='#ffd693';arch(k,0,-2,40,66);k.fill();k.fillStyle='#8a4a3c';k.fillRect(-20,-46,19,44)
  k.fillStyle='#d8c3a5';for(let i=0;i<3;i++)k.fillRect(-60-i*14,-2+i*5,120+i*28,5)
  k.strokeStyle='#d9dfe6';k.lineWidth=3;k.beginPath();k.moveTo(150,-184);k.lineTo(150,-292);k.stroke()
  k.restore()}
const mast=(k,x,y,h,c,seed)=>{const r=rng(seed);k.fillStyle='#4a3b3d';k.fillRect(x-3,y-16,6,18);for(let i=0;i<15;i++){const u=i/14,w=h*.13*(1-u)**.62+3;k.fillStyle=c[i%2];k.beginPath();k.ellipse(x+(r()-.5)*4,y-14-u*(h-14),w,h*.055,0,0,TAU);k.fill()}}
let land
const buildLand=seal=>layer(k=>{
  k.fillStyle='#2f6a5c';k.beginPath();k.moveTo(1590,HY+14);for(let x=1590;x<=W;x+=10)k.lineTo(x,HY-22-26*smooth(1590,1760,x)-14*Math.sin(x*.011)-7*Math.sin(x*.043));k.lineTo(W,HY+14);k.fill()
  for(const [x,h,s] of [[1642,118,1],[1676,142,2],[2212,150,3],[2246,122,4],[2380,136,5]])mast(k,x,HY+2,h,['#1f5a50','#2c7060'],s)
  // sea wall
  k.fillStyle=grad(k,0,HY-4,0,HY+44,[[0,'#d5bd98'],[.3,'#b89d86'],[1,'#77717f']]);k.beginPath();k.moveTo(1560,HY+40);k.quadraticCurveTo(1574,HY+2,1612,HY);k.lineTo(W,HY);k.lineTo(W,HY+40);k.fill()
  k.fillStyle='#8a5148';for(let x=1640;x<W;x+=76){k.beginPath();k.moveTo(x-30,HY+8);k.quadraticCurveTo(x,HY+30,x+30,HY+8);k.lineTo(x+30,HY+2);k.quadraticCurveTo(x,HY+22,x-30,HY+2);k.fill()}
  k.fillStyle='#54566b';k.fillRect(1562,HY+38,W-1562,6)
  hall(k,seal);house(k,homes[2].x,homes[2].y-14,homes[2].s,'#dcb792','#93544a')
  const r=rng(77);for(const [x,w,h] of [[1724,72,40],[2084,78,42],[1610,46,28],[2350,80,44]])blobs(k,r,x,HY+2,w,h,7,['#245f52','#33775f','#4f9270'])
})
const front=layer(k=>{
  mangrove(k,150,918,620,190,51,['#0b3044','#0f3b4c','#154a55'],'#0a2437');mangrove(k,2330,930,420,176,57,['#0c3345','#12424f','#1b5559'],'#0a2437')
})
const grain=layer(k=>{const r=rng(9),d=k.createImageData(W,H);for(let i=0;i<d.data.length;i+=4){const v=r()<.5?0:255;d.data[i]=d.data[i+1]=d.data[i+2]=v;d.data[i+3]=r()*5}k.putImageData(d,0,0)})

/* ---------- moving parts ---------- */
const R=rng(4)
const clouds=[[1120,150,300,.0],[1700,212,360,.27],[2130,118,320,.55],[700,235,280,.4],[1420,292,240,.72],[2280,268,250,.12]]
const drawClouds=L=>{for(const [x,y,w,p] of clouds)for(const o of [0,.5]){const q=mod1(L+p+o),a=Math.sin(Math.PI*q)**2,cx=x+(q-.5)*170+(o?60:-60);g.globalAlpha=.34*a;g.fillStyle=y>200?'#ffdcb8':'#dbe7ee';g.beginPath();for(const [dx,dy,ww] of [[0,0,.92],[-.1,-15,.5],[.17,15,.62]]){g.roundRect(cx+dx*w-w*ww/2,y+dy-8,w*ww,16.5,8)}g.fill()}g.globalAlpha=1}
const glints=Array.from({length:230},()=>{const d=R()**1.5;return{x:R()*W,y:HZ+8+d*400,w:14+d*78,p:R(),n:1+Math.floor(R()*3),d}})
const drawSea=L=>{for(const q of glints){const s=.5+.5*Math.sin(TAU*(q.n*L+q.p));const sun=Math.exp(-(((q.x-1062)/(110+q.d*240))**2));g.globalAlpha=(.07+.3*sun)*s+.03;g.fillStyle=sun>.25?'#ffe0b0':'#bfe0ea';const w=q.w*(.45+.55*s);g.beginPath();g.ellipse(q.x+10*Math.sin(TAU*(L+q.p)),q.y,w/2,1.1+q.d*1.8,0,0,TAU);g.fill()}g.globalAlpha=1
  // slow swells: each moves by a whole number of wavelengths
  for(const [y,a,len,n,al] of [[628,3,300,1,.13],[704,5,480,1,.12],[790,6,600,1,.1]]){g.strokeStyle=`rgba(205,232,240,${al})`;g.lineWidth=2.4;g.beginPath();for(let x=0;x<=W;x+=12){const yy=y+a*Math.sin(TAU*(x/len-n*L))+2*Math.sin(TAU*(x/200+L));x?g.lineTo(x,yy):g.moveTo(x,yy)}g.stroke()}}
const reflect=L=>{ // warm light from the hall on the water
  for(let i=0;i<26;i++){const y=HY+50+i*9.5,u=i/26;for(const x of [-180,-67,0,67,180]){const w=(x?26:44)*(1-u*.35)*(.7+.3*Math.sin(TAU*(2*L+i*.23+x*.01)));g.globalAlpha=.42*(1-u)**1.5;g.fillStyle='#ffc983';g.beginPath();g.ellipse(HX+x+6*Math.sin(TAU*(L+i*.17)),y,w,2.3,0,0,TAU);g.fill()}}g.globalAlpha=1}
const palm=(x,y,h,lean,s,L,p,c)=>{const sw=Math.sin(TAU*(L+p))*7+Math.sin(TAU*(2*L+p*1.7))*2.5,tx=x+lean+sw,ty=y-h
  g.strokeStyle='#5b4644';g.lineCap='round';g.lineWidth=7*s;g.beginPath();g.moveTo(x,y);g.quadraticCurveTo(x+lean*.15,y-h*.6,tx,ty);g.stroke()
  for(let i=0;i<10;i++){const a=-Math.PI*1.12+i/9*Math.PI*1.24,l=78*s*(.86+.14*Math.sin(i*2.1)),w=Math.sin(TAU*(L+p+i*.06))*.05,ca=Math.cos(a+w),sa=Math.sin(a+w),ex=tx+ca*l,ey=ty+sa*l*.62+34*s*Math.abs(ca),mx=tx+ca*l*.55,my=ty+sa*l*.8-10*s
    g.fillStyle=c[i%2];g.beginPath();g.moveTo(tx,ty);g.quadraticCurveTo(mx,my-9*s,ex,ey);g.quadraticCurveTo(mx,my+11*s,tx,ty+5*s);g.fill()}
  g.fillStyle='#6b4b3e';for(const d of [-5,4]){g.beginPath();g.arc(tx+d*s,ty+7*s,4.5*s,0,TAU);g.fill()}}
const LANE=716,GAP=900
const boat=(x,L,p)=>{const y=LANE+3*Math.sin(TAU*(2*L+p)),r=.018*Math.sin(TAU*(2*L+p+.2));g.save();g.translate(x,y);g.scale(.8,.8)
  g.globalAlpha=.24;g.fillStyle='#f4e3c8';for(let i=0;i<6;i++){g.globalAlpha=.3*(1-i/6);g.beginPath();g.ellipse(14+5*Math.sin(TAU*(2*L+i*.21)),38+i*10,(34-i*3.4)*(.8+.2*Math.sin(TAU*(3*L+i*.3))),2.4,0,0,TAU);g.fill()}g.globalAlpha=.3;g.strokeStyle='#e8f4f6';g.lineWidth=2.5
  for(const d of [0,1,2]){g.beginPath();g.moveTo(-74-d*30,16+d*4);g.lineTo(-112-d*44,18+d*6);g.stroke()}g.globalAlpha=1;g.rotate(r)
  g.strokeStyle='#4b3f45';g.lineWidth=3.5;g.beginPath();g.moveTo(4,4);g.lineTo(4,-112);g.stroke()
  g.fillStyle='#fff3dc';g.beginPath();g.moveTo(10,-108);g.quadraticCurveTo(66,-54,60,-10);g.lineTo(10,-10);g.fill();g.fillStyle='#e3b57d';g.beginPath();g.moveTo(-2,-98);g.quadraticCurveTo(-30,-48,-42,-10);g.lineTo(-2,-10);g.fill()
  g.fillStyle='#234b73';g.beginPath();g.moveTo(-76,-4);g.quadraticCurveTo(0,8,86,-12);g.quadraticCurveTo(66,16,40,18);g.lineTo(-48,18);g.quadraticCurveTo(-68,14,-76,-4);g.fill();g.strokeStyle='#f1dcb6';g.lineWidth=3;g.beginPath();g.moveTo(-74,-2);g.quadraticCurveTo(0,10,84,-10);g.stroke()
  g.strokeStyle='#d9b98b';g.lineWidth=3;for(const q of [-34,34]){g.beginPath();g.moveTo(q,4);g.quadraticCurveTo(q+4,20,q+2,28);g.stroke()}g.lineWidth=4.5;g.beginPath();g.moveTo(-62,28);g.quadraticCurveTo(0,33,66,26);g.stroke();g.restore()}

// Service journeys. "at" is the phase when an icon leaves the hall; each lasts "len" of the loop.
const ICON=window.ICONS
const trips=[{h:0,icon:'FileText',at:.02,peak:205},{h:2,icon:'HeartPulse',at:.27,peak:270},{h:1,icon:'CalendarDays',at:.45,peak:235},{h:0,icon:'Megaphone',at:.7,peak:205}],LEN=.42
const start=[HX,HY-126]
const bez=(tr,u)=>{const h=homes[tr.h],e=[h.x,h.y-64*h.s],c1=[start[0]+(e[0]-start[0])*.18,tr.peak-62],c2=[start[0]+(e[0]-start[0])*.72,tr.peak-46],v=1-u;return[0,1].map(i=>v*v*v*start[i]+3*v*v*u*c1[i]+3*v*u*u*c2[i]+u*u*u*e[i])}
const travel=q=>{const x=clamp((q-.08)/.84);return x*x*x*(x*(x*6-15)+10)*.35+x*.65>1?1:smooth(0,1,x)*.55+x*.45}
const lit=(h,L)=>Math.max(...trips.filter(t=>t.h===h).map(t=>{const s=mod1(L-t.at-LEN*.93);return smooth(0,.03,s)*(1-smooth(.3,.5,s))}))
const badge=(x,y,s,icon,a)=>{g.save();g.globalAlpha=a;glow(g,x,y,62*s,'255,214,150',.55*a);g.translate(x,y);g.scale(s,s);g.fillStyle='#0a2b4d33';g.beginPath();g.arc(0,5,29,0,TAU);g.fill();g.fillStyle='#fffaf0';g.beginPath();g.arc(0,0,28,0,TAU);g.fill();g.strokeStyle='#1b5c91';g.lineWidth=2.1;g.lineCap=g.lineJoin='round';g.scale(1.36,1.36);g.translate(-12,-12);for(const p of ICON[icon])g.stroke(p);g.restore()}
const drawTrips=L=>{for(const t of trips){const q=mod1(L-t.at)/LEN;if(q>1.16)continue
    const u=travel(Math.min(q,1)),fade=1-smooth(1,1.16,q)
    // dotted route behind the icon
    for(let i=1;i<40;i++){const v=i/40;if(v>u)break;const [x,y]=bez(t,v);g.globalAlpha=fade*(.25+.6*smooth(u-.5,u,v))*smooth(0,.06,v);g.fillStyle='#fff0cf';g.beginPath();g.arc(x,y,2.7,0,TAU);g.fill()}
    g.globalAlpha=1;const [x,y]=bez(t,u),end=homes[t.h].s,sc=smooth(0,.11,q)*(1.02+(Math.min(1,end*.9+.08)-1.02)*u)*(1-smooth(.93,1.02,q))
    if(sc>.01)badge(x,y,sc,t.icon,1)
    const r=clamp((q-.95)/.2);if(r>0&&r<1){const h=homes[t.h];g.strokeStyle=`rgba(255,226,170,${.8*(1-r)})`;g.lineWidth=3;g.beginPath();g.arc(h.x,h.y-28*h.s,(20+62*r)*h.s,0,TAU);g.stroke()}}g.globalAlpha=1}
const windows=(h,i,L)=>{const a=lit(i,L);g.save();if(a>0)glow(g,h.x,h.y-20*h.s,96*h.s,'255,200,120',.5*a);g.translate(h.x,h.y-(i===2?14:i===1?6:4));g.scale(h.s,h.s);g.globalAlpha=.16+.84*a;g.fillStyle='#ffd98f';g.fillRect(-25,-24,16,13);g.fillRect(11,-24,16,13);g.restore();g.globalAlpha=1}
const hallLights=L=>{g.save();g.translate(HX,HY);const out=Math.max(...trips.map(t=>{const s=mod1(L-t.at+.03);return smooth(0,.03,s)*(1-smooth(.04,.16,s))}));glow(g,0,-80,300,'255,196,112',.2+.12*out)
  g.strokeStyle='#ffe2a6';g.lineCap='round';g.shadowColor='#ffb95a';g.shadowBlur=12+10*out;g.lineWidth=3.4;for(const x of [-67,0,67]){g.beginPath();g.moveTo(x-26,-96);g.lineTo(x-26,-137);g.arc(x,-137,26,Math.PI,0);g.lineTo(x+26,-96);g.stroke()}g.beginPath();g.moveTo(-26,-6);g.lineTo(-26,-51);g.arc(0,-51,26,Math.PI,0);g.lineTo(26,-6);g.stroke();g.restore()
  // flag
  const fx=HX+151,fy=HY-290;for(let i=0;i<22;i++){const y=v=>v+3.4*(i/22)*Math.sin(TAU*(i/20-3*L));g.fillStyle='#2b62a8';g.fillRect(fx+i*2.2,y(fy),2.7,15);g.fillStyle='#c93e44';g.fillRect(fx+i*2.2,y(fy)+15,2.7,14)}
  g.fillStyle='#fff';g.beginPath();g.moveTo(fx,fy);g.lineTo(fx+22,fy+14.5+1.4*Math.sin(TAU*(.5-3*L)));g.lineTo(fx,fy+29);g.fill();g.fillStyle='#f3c23c';g.beginPath();g.arc(fx+7.5,fy+14.5,3.1,0,TAU);g.fill()}
const birds=L=>{for(const [i,p] of [0,.5].entries()){const q=mod1(L+p),a=Math.sin(Math.PI*q)**.6;g.globalAlpha=.6*a;g.strokeStyle='#24476a';g.lineWidth=2.6;g.lineCap='round';for(const [dx,dy,f] of [[0,0,0],[-34,14,.3],[-62,2,.62],[-88,24,.15]]){const x=1180+q*430+dx,y=200+i*46-q*36+dy,w=6*Math.sin(TAU*(12*L+f));g.beginPath();g.moveTo(x-12,y-w);g.quadraticCurveTo(x-5,y-3,x,y);g.quadraticCurveTo(x+5,y-3,x+12,y-w);g.stroke()}}g.globalAlpha=1}

window.render=L=>{L=mod1(L);g.setTransform(1,0,0,1,0,0);g.globalAlpha=1
  g.drawImage(sky,0,0);drawClouds(L);birds(L);g.drawImage(far,0,0);g.drawImage(sea,0,0);drawSea(L)
  g.drawImage(isles,0,0);windows(homes[1],1,L);windows(homes[0],0,L);palm(1392,528,112,18,.72,L,.3,['#1f5a50','#337463'])
  palm(1604,HY+2,150,-34,.95,L,.1,['#1d574d','#2f7260']);g.drawImage(land,0,0);reflect(L);hallLights(L);windows(homes[2],2,L);palm(2176,HY+2,196,26,1.05,L,.62,['#1d574d','#32765f']);palm(2372,HY+4,168,-22,.95,L,.85,['#1f5b50','#357a63'])
  for(let i=-1;i<3;i++)boat(170+(i+L)*GAP,L,0)
  g.drawImage(front,0,0);drawTrips(L);g.drawImage(grain,0,0)}
window.ready=(async()=>{const im=new Image();im.src=window.SEAL;await im.decode();land=buildLand(im)})()
