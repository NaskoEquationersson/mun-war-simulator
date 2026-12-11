'use strict';
// Terrain: c = move cost [foot,mounted,vehicle] (>=99 blocked), v = vision multiplier for an observer standing here,
// k = concealment (enemies standing here are seen only within sight*k), d = damage multiplier for units standing here.
const T=[
 {n:'plain',c:[1,1,1],v:1,k:1,d:1,col:'#c9c28f'},
 {n:'forest',c:[1.5,2.5,3],v:.6,k:.5,d:.75,col:'#5d7f45'},
 {n:'hills',c:[1.7,2,2.5],v:1.5,k:.9,d:.75,col:'#a38a58'},
 {n:'river',c:[3,4,99],v:1,k:1,d:1.25,col:'#5b8db5'},
 {n:'mud',c:[2,3,4],v:1,k:1,d:1,col:'#7d654c'},
 {n:'road',c:[.6,.5,.4],v:1,k:1,d:1,col:'#e3dcc0'},
 {n:'urban',c:[1.2,1.8,2],v:.5,k:.4,d:.6,col:'#8d8b88'},
 {n:'mountain',c:[3,99,99],v:2,k:1,d:.6,col:'#6a6862'}];
const CLS={foot:0,mounted:1,vehicle:2};
const RG={hills:1.25,forest:.7,urban:.8,mountain:1.3};for(const t of T)t.rg=RG[t.n]??1; // terrain range multiplier
const FT={Palisade:{hp:300,def:.8,cap:4,arm:20},Castle:{hp:2000,def:.4,cap:10,arm:70},Bunker:{hp:800,def:.5,cap:4,arm:50}}; // def = damage multiplier for defenders inside, cap = extra combat width, arm = siege resistance
const CAP=[10,6,6,3,6,8,8,3]; // default combat width per tile, by terrain id (wd points per side)
// Rates are per war-minute; spd is tiles per minute on cost-1 terrain.
const TPL={
 Spearmen:{era:'medieval',cls:'foot',hp:100,atk:8,arm:20,range:1.5,spd:6,vis:6},
 Archers:{era:'medieval',cls:'foot',hp:60,atk:10,arm:5,range:8,spd:7,vis:8},
 Knights:{era:'medieval',cls:'mounted',hp:120,atk:18,arm:40,range:1.5,spd:14,vis:7,wd:2,hider:true},
 Infantry:{era:'modern',cls:'foot',hp:100,atk:12,arm:15,range:10,spd:8,vis:10},
 Tank:{era:'modern',cls:'vehicle',hp:400,atk:35,arm:80,range:14,spd:14,vis:12,wd:3,hider:true,siege:2},
 Artillery:{era:'modern',cls:'vehicle',hp:80,atk:50,arm:5,range:40,spd:6,vis:8,wd:3,siege:4},
 Commander:{era:'any',cls:'mounted',hp:80,atk:5,arm:20,range:1.5,spd:14,vis:9,wd:1,star:true}};
const rnd=n=>Math.floor(Math.random()*n), clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
function genMap(w,h){
 const t=new Uint8Array(w*h),m=Math.min(w,h);
 const blob=(id,n,r)=>{for(let i=0;i<n;i++){const cx=rnd(w),cy=rnd(h),R=r*(.5+Math.random());
  for(let y=Math.max(0,cy-R|0);y<Math.min(h,cy+R+1);y++)for(let x=Math.max(0,cx-R|0);x<Math.min(w,cx+R+1);x++)if(Math.hypot(x-cx,y-cy)<=R*(.7+Math.random()*.3))t[y*w+x]=id}};
 blob(1,Math.ceil(m/10),m/9);blob(2,Math.ceil(m/14),m/10);blob(4,Math.ceil(m/20),m/12);blob(6,Math.ceil(m/25),m/20);blob(7,Math.ceil(m/30),m/14);
 let rx=w*(.35+Math.random()*.3);
 for(let y=0;y<h;y++){rx=clamp(rx+Math.random()*2-1,1,w-2);t[y*w+(rx|0)]=3;t[y*w+(rx|0)+1]=3}
 for(let x=0;x<w;x++)t[(h>>1)*w+x]=5; // road across the middle; it bridges the river
 return t}
function newState(w=80,h=60){
 const S={w,h,tiles:genMap(w,h),time:0,paused:true,speed:1,nid:1,units:[],tpl:JSON.parse(JSON.stringify(TPL)),
  sides:{A:{mod:{}},B:{mod:{}}},explored:{A:new Uint8Array(w*h),B:new Uint8Array(w*h)},
  fresh:{A:[],B:[]},draw:{A:[],B:[]},log:[],cap:CAP.slice(),ft:JSON.parse(JSON.stringify(FT)),forts:[],tspd:T.map(()=>100)};
 for(let i=0;i<3;i++){spawn(S,'Infantry','A',6+i*2,h>>1);spawn(S,'Infantry','B',w-7-i*2,h>>1)}
 spawn(S,'Commander','A',4,h>>1);spawn(S,'Commander','B',w-5,h>>1);
 return S}
function spawn(S,tn,side,x,y,lg){const t=S.tpl[tn];if(!t||!S.sides[side])return;const id=S.nid++;
 S.units.push({id,side,tpl:tn,name:(lg||tn)+' '+id,cls:t.cls,wd:t.wd??1,siege:t.siege??1,star:!!t.star,hider:!!t.hider,morale:100,trn:50,boosts:[],legion:lg||'',f:0,hp:t.hp,maxhp:t.hp,atk:t.atk,arm:t.arm,range:t.range,spd:t.spd,vis:t.vis,
  x:clamp(x|0,0,S.w-1),y:clamp(y|0,0,S.h-1),path:[],mp:0,stance:'engage'})}
function spawnFort(S,tn,side,x,y){const t=S.ft[tn];if(!t||!S.sides[side])return;x=clamp(x,0,S.w-1);y=clamp(y,0,S.h-1);
 S.forts=S.forts.filter(f=>!(f.x===x&&f.y===y));S.forts.push({id:S.nid++,side,tpl:tn,name:tn,x,y,hp:t.hp,maxhp:t.hp,def:t.def,cap:t.cap,arm:t.arm})}
const fcap=(S,side,x,y)=>S.forts.reduce((a,f)=>a+(f.side===side&&f.x===x&&f.y===y?f.cap:0),0);
const fdef=(S,u)=>S.forts.reduce((a,f)=>f.side===u.side&&f.x===u.x&&f.y===u.y?Math.min(a,f.def):a,1);
function formation(S,ids,shape,a,b){const us=S.units.filter(u=>ids.has(u.id)),n=us.length;if(!n)return;
 const dx=b[0]-a[0],dy=b[1]-a[1],L=Math.hypot(dx,dy)||1,sl=[];let uk;
 if(shape==='circle'){for(let k=0;k<n;k++){const t=k/n*6.2832;sl.push({x:a[0]+Math.cos(t)*L,y:a[1]+Math.sin(t)*L,k:t})}uk=u=>Math.atan2(u.y-a[1],u.x-a[0])+3.1416}
 else{const m=Math.floor(L)+1;for(let k=0;k<n;k++){const r=Math.floor(k/m),i=k%m,c=Math.min(m,n-r*m),t=c>1?i/(c-1):.5;sl.push({x:a[0]+dx*t-dy/L*r,y:a[1]+dy*t+dx/L*r,k:t})}uk=u=>((u.x-a[0])*dx+(u.y-a[1])*dy)/(L*L)}
 us.sort((p,q)=>uk(p)-uk(q));sl.sort((p,q)=>p.k-q.k); // match by order along the shape so routes stay short and rarely cross
 us.forEach((u,i)=>{const s=sl[i];u.path=line([u.x,u.y],[clamp(Math.round(s.x),0,S.w-1),clamp(Math.round(s.y),0,S.h-1)]);u.mp=0})}
const bm=(u,k)=>u.boosts.reduce((a,b)=>b.k===k?a*b.m:a,1);
const tt=(S,x,y)=>T[S.tiles[y*S.w+x]];
// move cost = base cost x per-side multiplier, scaled by the global terrain speed % (50 = half speed). Blocked tiles stay blocked.
const cost=(S,u,x,y)=>{const t=tt(S,x,y),b=t.c[CLS[u.cls]];if(b>=99)return 99;return b*(S.sides[u.side].mod[t.n]??1)*100/(S.tspd?.[S.tiles[y*S.w+x]]||100)};
const vr=(S,u)=>u.vis*tt(S,u.x,u.y).v*(.7+.3*u.morale/100);
function line(a,b){const p=[];let [x,y]=a;const dx=Math.abs(b[0]-x),dy=Math.abs(b[1]-y),sx=x<b[0]?1:-1,sy=y<b[1]?1:-1;let e=dx-dy;
 while(x!==b[0]||y!==b[1]){const e2=2*e;if(e2>-dy){e-=dy;x+=sx}if(e2<dx){e+=dx;y+=sy}p.push([x,y])}return p}
function segD(o,e,h){const dx=e.x-o.x,dy=e.y-o.y,t=clamp(((h.x-o.x)*dx+(h.y-o.y)*dy)/(dx*dx+dy*dy||1),0,1);return Math.hypot(o.x+t*dx-h.x,o.y+t*dy-h.y)}
function computeVis(S){const V={A:new Set(),B:new Set()},H=S.units.filter(u=>u.hider);
 for(const o of S.units){const r=vr(S,o);for(const e of S.units){if(e.side===o.side||V[o.side].has(e.id))continue;
  const d=Math.hypot(o.x-e.x,o.y-e.y);if(d>r*tt(S,e.x,e.y).k)continue;
  if(H.some(h=>h!==e&&h.side===e.side&&Math.hypot(o.x-h.x,o.y-h.y)<d&&segD(o,e,h)<1.2))continue; // a tall unit in front hides this one
  V[o.side].add(e.id)}
  for(const f of S.forts)if(f.side!==o.side&&!V[o.side].has(f.id)&&Math.hypot(o.x-f.x,o.y-f.y)<=r)V[o.side].add(f.id)}return V}
function explore(S){for(const u of S.units){const E=S.explored[u.side],r=vr(S,u),R=Math.ceil(r);
 for(let y=Math.max(0,u.y-R);y<=Math.min(S.h-1,u.y+R);y++)for(let x=Math.max(0,u.x-R);x<=Math.min(S.w-1,u.x+R);x++){
  const i=y*S.w+x;if(!E[i]&&Math.hypot(x-u.x,y-u.y)<=r){E[i]=1;S.fresh[u.side].push([i,S.tiles[i]])}}}}
// ---- how the stats interact ----
// hp: wounded units hit and move worse; below 30% hp morale drains; resting near a commander heals 1%/min
// morale: scales attack (50-100%), raises damage taken (up to 1.5x), shrinks vision (down to 70%)
// training: attack bonus, sets the morale a unit settles at (50 + 0.4*trn), cuts encirclement panic
// armor: reduces damage taken, but heavy armor slows movement (up to -40%)
// range: terrain changes effective range (hills +25%, forest -30%); ranged units fight at half strength in melee
// width: wider units are bigger targets (x0.9 + 0.1*wd) and fill a tile's combat width faster
// legion: units with 2+ legion mates within 6 tiles gain morale, lone units lose it
const hpf=u=>.5+.5*u.hp/u.maxhp;
const rng=(S,u)=>u.range*tt(S,u.x,u.y).rg;
function tick(S,real){
 S.hits=[];if(S.paused)return;const dt=real*S.speed,m=dt/60;S.time+=dt;
 for(const u of S.units)u.boosts=u.boosts.filter(b=>b.until>S.time);
 const V=S.V||computeVis(S),dm=new Map(),fm=new Map();
 for(const u of S.units){u.engaged=false;let b=null,bd=1e9;const R=rng(S,u);
  for(const e of S.units){if(e.side===u.side||!V[u.side].has(e.id))continue;const d=Math.hypot(u.x-e.x,u.y-e.y);if(d<=R&&d<bd){b=e;bd=d}}
  if(b){u.engaged=true;u.f=Math.atan2(b.y-u.y,b.x-u.x);S.hits.push([u.id,b.id]);
   dm.set(b,(dm.get(b)||0)+u.atk*(u.range>3&&bd<=1.5?.5:1)*hpf(u)*bm(u,'atk')*(.75+u.trn/200)*(.5+u.morale/200)*m*100/(100+b.arm)
    *tt(S,b.x,b.y).d*fdef(S,b)/bm(b,'def')*(1.5-b.morale/200)*(.9+.1*b.wd)*(.85+Math.random()*.3))}
  else{let bf=null,fd=1e9;for(const f of S.forts){if(f.side===u.side||!V[u.side].has(f.id))continue;const d=Math.hypot(u.x-f.x,u.y-f.y);if(d<=R&&d<fd){bf=f;fd=d}}
   if(bf){u.engaged=true;fm.set(bf,(fm.get(bf)||0)+u.atk*u.siege*hpf(u)*(.5+u.morale/200)*m*100/(100+bf.arm))}}}
 for(const [e,d] of dm)e.hp-=d;
 for(const [f,d] of fm)f.hp-=d;S.forts=S.forts.filter(f=>f.hp>0);
 for(const u of S.units)if(u.hp<=0&&u.star)for(const f of S.units)if(f.side===u.side&&f.hp>0)f.morale=Math.max(0,f.morale-40);
 S.units=S.units.filter(u=>u.hp>0);
 const stars=S.units.filter(u=>u.star);
 for(const u of S.units){
  const near=stars.some(s=>s.side===u.side&&Math.hypot(s.x-u.x,s.y-u.y)<=12),base=50+u.trn*.4;
  let nm=u.morale+(near?10:(u.morale>base?-2:5))*m;if(!near)nm=u.morale>base?Math.max(base,nm):Math.min(base,nm);
  let pen=0;if(u.hp<.3*u.maxhp)pen-=6;
  if(u.legion){let k=0;for(const f of S.units)if(f!==u&&f.side===u.side&&f.legion===u.legion&&Math.hypot(f.x-u.x,f.y-u.y)<=6&&++k>=2)break;pen+=k>=2?3:k===0?-3:0}
  const q=new Set();for(const e of S.units)if(e.side!==u.side){const dx=e.x-u.x,dy=e.y-u.y;if(dx*dx+dy*dy<=64)q.add(Math.floor((Math.atan2(dy,dx)+3.1416)/1.5708)%4)}
  u.enc=q.size>=3;if(u.enc)pen-=8*(1.5-u.trn/100);
  u.morale=clamp(nm+pen*m,0,100);
  if(!u.engaged&&near&&!u.enc)u.hp=Math.min(u.maxhp,u.hp+u.maxhp*.01*m)}
 const occ=new Map(),key=(u,i)=>u.side+i;
 for(const u of S.units){const k=key(u,u.y*S.w+u.x);occ.set(k,(occ.get(k)||0)+u.wd)}
 for(const u of S.units){if(!u.path.length||u.stance==='hold'||(u.engaged&&u.stance==='engage'))continue;
  u.mp+=u.spd*bm(u,'spd')*hpf(u)*(1-Math.min(.4,u.arm/300))*m;
  while(u.path.length){const [nx,ny]=u.path[0],c=cost(S,u,nx,ny);if(c>=99){u.path=[];break}if(u.mp<c)break;
   const ni=ny*S.w+nx,nk=key(u,ni);if((occ.get(nk)||0)+u.wd>((S.cap[S.tiles[ni]]??99)+fcap(S,u.side,nx,ny))){u.mp=Math.min(u.mp,c);break}
   const ok=key(u,u.y*S.w+u.x);occ.set(ok,occ.get(ok)-u.wd);occ.set(nk,(occ.get(nk)||0)+u.wd);u.mp-=c;u.f=Math.atan2(ny-u.y,nx-u.x);u.x=nx;u.y=ny;u.path.shift()}
  if(!u.path.length)u.mp=0}}
function view(S,role){const V=S.V||{A:new Set(),B:new Set()},out=[];
 for(const u of S.units){
  if(role==='admin'||u.side===role)out.push({id:u.id,side:u.side,tpl:u.tpl,name:u.name,x:u.x,y:u.y,hp:Math.round(u.hp),maxhp:u.maxhp,
   vr:vr(S,u),stance:u.stance,dest:u.path.length?u.path[u.path.length-1]:null,eng:u.engaged,own:1,mor:Math.round(u.morale),star:u.star,f:+u.f.toFixed(2),enc:u.enc,trn:u.trn,lg:u.legion,atk:u.atk,arm:u.arm,range:u.range,spd:u.spd,bo:u.boosts.map(b=>b.k+' x'+b.m+(b.label?' '+b.label:'')).join(', ')});
  else if(V[role].has(u.id))out.push({id:u.id,side:u.side,tpl:u.tpl,x:u.x,y:u.y,f:+u.f.toFixed(2)})}
 const fo=[];for(const f of S.forts){
  if(role==='admin'||f.side===role)fo.push({id:f.id,side:f.side,tpl:f.tpl,name:f.name,x:f.x,y:f.y,hp:Math.round(f.hp),maxhp:f.maxhp,def:f.def,own:1,isF:1});
  else if(V[role].has(f.id))fo.push({id:f.id,side:f.side,tpl:f.tpl,x:f.x,y:f.y,isF:1})}
 // attack vectors [ax,ay,vx,vy,ranged,kind]: kind 0 = your fire (or all fire for the referee), 1 = incoming from a visible unit,
 // 2 = incoming from an unseen unit (only a 3-tile stub pointing the right way, so fog is not broken)
 const by=new Map(S.units.map(u=>[u.id,u])),hits=[];
 for(const [a,v] of S.hits||[]){const A=by.get(a),B=by.get(v);if(!A||!B||hits.length>=400)continue;const r=A.range>3?1:0;
  if(role==='admin'||A.side===role)hits.push([A.x,A.y,B.x,B.y,r,0]);
  else if(B.side===role){if(V[role].has(A.id))hits.push([A.x,A.y,B.x,B.y,r,1]);
   else{const d=Math.hypot(A.x-B.x,A.y-B.y)||1;hits.push([+(B.x+(A.x-B.x)/d*3).toFixed(1),+(B.y+(A.y-B.y)/d*3).toFixed(1),B.x,B.y,r,2])}}}
 return {t:'snap',time:S.time,paused:S.paused,speed:S.speed,units:out,forts:fo,hits}}
module.exports={T,CAP,FT,formation,spawnFort,CLS,genMap,newState,spawn,line,computeVis,explore,tick,view,clamp};
