'use strict';
const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto');
const {WebSocketServer}=require('ws');const sim=require('./sim');const {clamp}=sim;
const CFG=path.join(__dirname,'config.json'),SAVE=path.join(__dirname,'state.json');
let cfg;const rp=()=>crypto.randomBytes(3).toString('hex');
if(fs.existsSync(CFG)){try{cfg=JSON.parse(fs.readFileSync(CFG,'utf8').replace(/[\u00a0\u200b\ufeff]/g,' '))}catch(e){console.error('config.json is not valid JSON, so it was NOT overwritten. Fix it and restart:',e.message);process.exit(1)}}
else{cfg={port:3000,pw:{admin:rp(),A:rp(),B:rp()},names:{A:'Side A',B:'Side B'}};fs.writeFileSync(CFG,JSON.stringify(cfg,null,2));console.log('Generated passwords (also in config.json):',cfg.pw)}
cfg.pw={admin:rp(),A:rp(),B:rp(),...cfg.pw};cfg.names={A:'Side A',B:'Side B',...cfg.names};
const writeCfg=()=>fs.writeFileSync(CFG,JSON.stringify(cfg,null,2));
const b64=a=>Buffer.from(a).toString('base64'),un64=s=>new Uint8Array(Buffer.from(s,'base64'));
let S;const wars=new Map(),WARS=path.join(__dirname,'wars');fs.mkdirSync(WARS,{recursive:true});
function migrate(){S.cap=S.cap||sim.CAP.slice();S.ft=S.ft||JSON.parse(JSON.stringify(sim.FT));S.forts=S.forts||[];S.tspd=S.tspd||sim.T.map(()=>100);
 S.names=S.names||{...cfg.names};S.pw=S.pw||{A:cfg.pw.A,B:cfg.pw.B};S.title=S.title||S.id;
 for(const u of S.units){u.morale??=100;u.wd??=1;u.star??=false;u.hider??=false;u.boosts??=[];u.trn??=50;u.legion??='';u.f??=0;u.siege??=1}}
function hydrate(d,id){S={...d,tiles:un64(d.tiles),explored:{A:un64(d.explored.A),B:un64(d.explored.B)},fresh:{A:[],B:[]}};S.id=id;migrate();wars.set(id,S)}
for(const f of fs.readdirSync(WARS))if(f.endsWith('.json')){try{hydrate(JSON.parse(fs.readFileSync(path.join(WARS,f))),f.slice(0,-5))}catch(e){console.error('skipping',f,e.message)}}
if(!wars.size){try{hydrate(JSON.parse(fs.readFileSync(SAVE)),'main')}catch{S=sim.newState();S.id='main';S.title='Main war';migrate();wars.set('main',S)}}
const SAVES=path.join(__dirname,'saves');fs.mkdirSync(SAVES,{recursive:true});
const ser=(W=S)=>JSON.stringify({...W,V:undefined,fresh:undefined,tiles:b64(W.tiles),explored:{A:b64(W.explored.A),B:b64(W.explored.B)}});
function save(){for(const W of wars.values()){const f=path.join(WARS,W.id+'.json');fs.writeFileSync(f+'.tmp',ser(W));fs.renameSync(f+'.tmp',f)}}
const snapName=n=>String(n||'').replace(/[^\w\- ]/g,'').trim().slice(0,40);
const snaps=()=>fs.readdirSync(SAVES).filter(f=>f.endsWith('.json')).map(f=>f.slice(0,-5)).sort();
const sendSnaps=()=>{for(const ws of wss.clients)if(ws.role==='admin'&&ws.war===S.id)send(ws,{t:'snaps',list:snaps()})};
const slug=t=>String(t||'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,24);
const warList=()=>[...wars.values()].map(w=>({id:w.id,title:w.title}));
function warCmd(ws,m){
 if(m.t==='newwar'){const id=slug(m.name)||'war'+(wars.size+1);if(wars.has(id))return;const src=wars.get(ws.war);
  S=sim.newState(clamp(+m.w||80,10,2000),clamp(+m.h||60,10,2000));S.id=id;S.title=String(m.name).trim().slice(0,40)||id;S.pw={A:rp(),B:rp()};
  S.tpl=JSON.parse(JSON.stringify(src.tpl));S.ft=JSON.parse(JSON.stringify(src.ft));migrate();wars.set(id,S);ws.war=id}
 else if(m.t==='delwar'&&wars.size>1&&wars.has(m.id)){wars.delete(m.id);try{fs.unlinkSync(path.join(WARS,m.id+'.json'))}catch{}
  const first=wars.keys().next().value;for(const c of wss.clients)if(c.war===m.id){if(c.role==='admin'){c.war=first;S=wars.get(first);sendInit(c)}else c.close()}}
 else if(m.t==='switchwar'&&wars.has(m.id))ws.war=m.id;
 S=wars.get(ws.war);sendInit(ws);for(const c of wss.clients)if(c.role==='admin')send(c,{t:'wars',list:warList()})}
const server=http.createServer((q,r)=>{if(q.url==='/wars'){r.writeHead(200,{'content-type':'application/json'});return r.end(JSON.stringify(warList()))}r.writeHead(200,{'content-type':'text/html;charset=utf-8'});r.end(fs.readFileSync(path.join(__dirname,'public/index.html')))});
const wss=new WebSocketServer({server});
const send=(ws,m)=>ws.readyState===1&&ws.send(JSON.stringify(m));
const each=(role,f)=>{for(const ws of wss.clients)if(ws.role&&ws.war===S.id&&(role==null||ws.role===role||ws.role==='admin'))f(ws)};
const drawFor=role=>({t:'draw',d:role==='admin'?S.draw:{A:role==='A'?S.draw.A:[],B:role==='B'?S.draw.B:[]}});
const icons=()=>Object.fromEntries(Object.entries(S.tpl).filter(([,t])=>t.icon).map(([n,t])=>[n,t.icon]));
function sendInit(ws){
 const m={t:'init',role:ws.role,w:S.w,h:S.h,T:sim.T.map(t=>({n:t.n,col:t.col})),icons:icons(),names:S.names,war:S.id,title:S.title};
 if(ws.role==='admin'){m.tiles=b64(S.tiles);m.log=S.log;m.tpl=S.tpl;m.cap=S.cap;m.ft=S.ft;m.tspd=S.tspd;m.snaps=snaps();m.pw=S.pw;m.wars=warList()}
 send(ws,m);
 if(ws.role!=='admin'){const E=S.explored[ws.role],list=[];for(let i=0;i<E.length;i++)if(E[i])list.push([i,S.tiles[i]]);send(ws,{t:'tiles',list})}
 send(ws,drawFor(ws.role))}
const num=(v,d,a=0,b=1e6)=>clamp(+v||d,a,b);
function admin(m){
 switch(m.t){
 case'pause':S.paused=!!m.v;break;
 case'speed':S.speed=num(m.v,1,.1,3600);break;
 case'spawn':{const n=num(m.n,1,1,500)|0;for(let i=0;i<n;i++)sim.spawn(S,m.tpl,m.side,m.x+i%10-5,m.y+(i/10|0),String(m.legion||'').slice(0,40));break}
 case'order':{const ids=new Set(m.ids||[]),wps=(m.wps||[]).slice(0,50).map(p=>[clamp(p[0]|0,0,S.w-1),clamp(p[1]|0,0,S.h-1)]);
  for(const u of S.units){if(!ids.has(u.id))continue;
   if(['engage','advance','hold'].includes(m.stance))u.stance=m.stance;
   if(!wps.length)continue;let cur=m.append&&u.path.length?u.path[u.path.length-1]:[u.x,u.y];const np=[];
   for(const w of wps){for(const p of sim.line(cur,w))np.push(p);cur=w}
   if(m.append)u.path=u.path.concat(np);else{u.path=np;u.mp=0}}break}
 case'remove':{const ids=new Set(m.ids||[]);S.units=S.units.filter(u=>!ids.has(u.id));S.forts=S.forts.filter(f=>!ids.has(f.id));break}
 case'paint':{const t=m.terrain|0;if(t<0||t>=sim.T.length)break;const ch=[];
  for(const [x,y] of (m.cells||[]).slice(0,3000)){if(x<0||y<0||x>=S.w||y>=S.h)continue;const i=(y|0)*S.w+(x|0);S.tiles[i]=t;ch.push([i,t]);
   for(const s of['A','B'])if(S.explored[s][i])S.fresh[s].push([i,t])}
  each('admin',ws=>ws.role==='admin'&&send(ws,{t:'tiles',list:ch}));break}
 case'tpl':{const n=String(m.name||'').slice(0,24).trim();if(!n||!(m.cls in sim.CLS))break;
  S.tpl[n]={era:String(m.era||'custom').slice(0,16),cls:m.cls,hp:num(m.hp,100,1),atk:num(m.atk,10),arm:num(m.arm,0),range:num(m.range,1,.5),spd:num(m.spd,6,.1),vis:num(m.vis,6,1),wd:num(m.wd,1,.1,100),siege:num(m.siege,1,0,50),star:!!m.star,hider:!!m.hider,icon:typeof m.icon==='string'&&m.icon.startsWith('data:image/')&&m.icon.length<30000?m.icon:undefined};
  each(null,ws=>send(ws,ws.role==='admin'?{t:'tpl',tpl:S.tpl,icons:icons()}:{t:'tpl',icons:icons()}));break}
 case'directive':S.log.unshift({time:S.time,side:m.side,text:String(m.text||'').slice(0,2000)});S.log=S.log.slice(0,300);
  each('admin',ws=>ws.role==='admin'&&send(ws,{t:'log',log:S.log}));break;
 case'stat':{const R={hp:[0,1e5],maxhp:[1,1e5],morale:[0,100],trn:[0,100],atk:[0,1e4],arm:[0,1e4],range:[.5,200],spd:[0,500],vis:[1,100],wd:[.1,100]},ids=new Set(m.ids||[]);
  for(const u of S.units){if(!ids.has(u.id))continue;
   if(m.k==='name'||m.k==='legion')u[m.k]=String(m.v).slice(0,40);
   else if(R[m.k]&&String(m.v).trim()!==''&&Number.isFinite(+m.v))u[m.k]=clamp(+m.v,...R[m.k])}break}
 case'boost':{const ids=new Set(m.ids||[]);if(!['atk','def','spd'].includes(m.k))break;
  const b={k:m.k,m:clamp(+m.m||1,.1,10),until:S.time+clamp(+m.mins||30,.1,1e5)*60,label:String(m.label||'').slice(0,30)};
  for(const u of S.units)if(ids.has(u.id))u.boosts.push(b);break}
 case'clearboost':{const ids=new Set(m.ids||[]);for(const u of S.units)if(ids.has(u.id))u.boosts=[];break}
 case'formation':{const P=p=>[clamp(+p[0]|0,0,S.w-1),clamp(+p[1]|0,0,S.h-1)];sim.formation(S,new Set(m.ids||[]),m.shape==='circle'?'circle':'line',P(m.a||[0,0]),P(m.b||[0,0]));break}
 case'setpw':if(['admin','A','B'].includes(m.role)&&typeof m.pw==='string'&&m.pw.length>=4&&m.pw.length<=64){if(m.role==='admin'){cfg.pw.admin=m.pw;writeCfg()}else S.pw[m.role]=m.pw}break;
 case'setname':if(['A','B'].includes(m.side)&&String(m.name||'').trim()){S.names[m.side]=String(m.name).trim().slice(0,30);for(const ws of wss.clients)if(ws.role&&ws.war===S.id)sendInit(ws)}break;
 case'spawnrect':{const x0=clamp(m.x0|0,0,S.w-1),y0=clamp(m.y0|0,0,S.h-1),x1=clamp(m.x1|0,x0,S.w-1),y1=clamp(m.y1|0,y0,S.h-1),tw=x1-x0+1,th=y1-y0+1;
  let n=+m.n;if(!(n>0))n=tw*th;n=Math.min(500,n|0); // n=0 fills every tile
  for(let k=0;k<n;k++){const i=Math.floor(k*tw*th/n);sim.spawn(S,m.tpl,m.side,x0+i%tw,y0+(i/tw|0),String(m.legion||'').slice(0,40))}break}
 case'importlib':{const L=m.lib||{};for(const [n,d] of Object.entries(L.tpl||{}).slice(0,200))admin({...d,t:'tpl',name:n});for(const [n,d] of Object.entries(L.ft||{}).slice(0,200))admin({...d,t:'ftpl',name:n});break}
 case'tspd':{const t=m.terrain|0;if(!sim.T[t])break;const p=clamp(+m.pct||100,5,500);if(m.side==='A'||m.side==='B')S.sides[m.side].mod[sim.T[t].n]=100/p;else S.tspd[t]=p;break}
 case'savesnap':{const n=snapName(m.name);if(n){fs.writeFileSync(path.join(SAVES,n+'.json'),ser());sendSnaps()}break}
 case'loadsnap':{try{const keep={pw:S.pw,names:S.names,title:S.title},id=S.id;hydrate(JSON.parse(fs.readFileSync(path.join(SAVES,snapName(m.name)+'.json'))),id);Object.assign(S,keep);S.paused=true;for(const ws of wss.clients)if(ws.role&&ws.war===S.id)sendInit(ws)}catch{}break}
 case'fort':sim.spawnFort(S,m.tpl,m.side,m.x|0,m.y|0);break;
 case'ftpl':{const n=String(m.name||'').slice(0,24).trim();if(!n)break;S.ft[n]={hp:num(m.hp,500,1),def:num(m.def,.6,.05,2),cap:num(m.cap,5,0,1000),arm:num(m.arm,50,0,1000)};each('admin',ws=>ws.role==='admin'&&send(ws,{t:'ftpl',ft:S.ft}));break}
 case'cap':if(S.cap[m.terrain|0]!==undefined)S.cap[m.terrain|0]=num(m.v,10,0,10000);break;
 case'draw':case'undo':case'cleardraw':doDraw(m.side,m);break;
 case'sidemod':if(S.sides[m.side]&&sim.T.some(t=>t.n===m.terrain))S.sides[m.side].mod[m.terrain]=num(m.mult,1,.1,50);break;
 case'newmap':{const w=num(m.w,80,10,2000)|0,h=num(m.h,60,10,2000)|0;{const o=S;S=sim.newState(w,h);S.tpl=o.tpl;S.ft=o.ft;S.id=o.id;S.title=o.title;S.pw=o.pw;S.names=o.names;wars.set(S.id,S)}for(const ws of wss.clients)if(ws.role&&ws.war===S.id)sendInit(ws);break}}}
function doDraw(role,m){const D=S.draw[role];if(!D)return;
 if(m.t==='draw'){const d=m.d||{};if(!['line','arrow','text'].includes(d.k)||!Array.isArray(d.p)||d.p.length<1||d.p.length>2)return;
  D.push({k:d.k,p:d.p.map(p=>[+p[0]||0,+p[1]||0]),c:/^#[0-9a-f]{6}$/i.test(d.c)?d.c:'#ffffff',w:num(d.w,2.5,1,20),s:String(d.s||'').slice(0,80)});if(D.length>500)D.shift()}
 else if(m.t==='undo')D.pop();else if(m.t==='cleardraw')D.length=0;else return;
 each(role,w=>send(w,drawFor(w.role)))}
wss.on('connection',ws=>{
 ws.on('message',raw=>{let m;try{m=JSON.parse(raw)}catch{return}
  if(!ws.role){const W=wars.get(m.war)||wars.values().next().value;if(m.t==='login'&&typeof m.pw==='string'&&['admin','A','B'].includes(m.role)&&(m.role==='admin'?cfg.pw.admin:W.pw[m.role])===m.pw){ws.role=m.role;ws.war=W.id;S=W;sendInit(ws)}
   else setTimeout(()=>send(ws,{t:'err',msg:'Wrong password.'}),800);return}
  S=wars.get(ws.war);if(!S)return;if(ws.role==='admin'){if(['newwar','delwar','switchwar'].includes(m.t))warCmd(ws,m);else admin(m)}else doDraw(ws.role,m)})});
let last=Date.now(),n=0;
setInterval(()=>{const now=Date.now(),dt=(now-last)/1000;last=now;n++;
 for(const W of wars.values()){S=W;sim.tick(S,dt);S.V=sim.computeVis(S);sim.explore(S);
  for(const ws of wss.clients){if(!ws.role||ws.war!==W.id)continue;send(ws,sim.view(S,ws.role));if(ws.role!=='admin'&&S.fresh[ws.role].length)send(ws,{t:'tiles',list:S.fresh[ws.role]})}
  S.fresh.A=[];S.fresh.B=[]}
 if(n%20===0)save();if(n%600===0)for(const W of wars.values())fs.writeFileSync(path.join(SAVES,'auto-'+W.id+'-'+(n/600%6)+'.json'),ser(W))},500);
for(const sg of['SIGINT','SIGTERM'])process.on(sg,()=>{save();process.exit()});
server.listen(cfg.port,'0.0.0.0',()=>console.log('War room on http://localhost:'+cfg.port));
