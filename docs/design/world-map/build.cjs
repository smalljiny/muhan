/* global __dirname, console, process */
// 월드 지도 미리보기를 만든다. 게임 코드가 아니라 맵을 더하거나 설계할 때 보는 자료다. 사용법은 README.md.
// 실행: node docs/design/world-map/build.cjs [--rooms=<방 파일>] [--out=<만들 HTML>] [--template=<틀>] [--dry]
const fs=require('fs'),path=require('path');
const ROOT=path.resolve(__dirname,'../../..');
const arg=n=>process.argv.find(a=>a.startsWith(`--${n}=`))?.slice(n.length+3);
const roomsFile=path.resolve(arg('rooms')??path.join(ROOT,'data/world/rooms.json')),outFile=path.resolve(arg('out')??path.join(__dirname,'index.html'));
const raw=JSON.parse(fs.readFileSync(roomsFile,'utf8'));
if(!Array.isArray(raw)||!raw.length)throw new Error('방 배열이 아니거나 비어 있다: '+roomsFile);
const M=new Map(raw.map(r=>[r.id,r]));
const {DIRECTIONS:D,isHiddenExit:hidden,partitionWorld}=require('../../../packages/port/worldRegions.js');
const START=M.has(1)?1:raw[0].id,FIRST=M.has(1001)?1001:START,MAXS=4;
const key=(x,y)=>x+','+y;
// 양방향 이웃. 들어오는 출구도 써야 일방통행 뒤의 방을 놓을 수 있다.
const flat=new Map(),link=new Map();for(const id of M.keys()){flat.set(id,[]);link.set(id,[])}
const recip=(a,b,v)=>M.get(b).exits.some(e=>e.room===a&&D[e.name]&&D[e.name][0]===-v[0]&&D[e.name][1]===-v[1]);
for(const [id,r] of M)for(const e of r.exits){if(!M.has(e.room)||e.room===id)continue;const v=D[e.name];
  if(v){const w=recip(id,e.room,v)?0:1;flat.get(id).push([e.room,v,w]);flat.get(e.room).push([id,[-v[0],-v[1]],w])}
  link.get(id).push(e.room);link.get(e.room).push(id)}
for(const l of flat.values())l.sort((a,b)=>a[2]-b[2]);
// 1) 방위 출구로 이어진 방을 조각으로 놓는다. 칸이 차 있으면 최대 4칸까지 늘리고, 안 되면 다른 조각으로 뗀다.
const pieceOf=new Map(),pieces=[];
function build(seed){const pos=new Map([[seed,[0,0]]]),cell=new Set(['0,0']),q=[seed];pieceOf.set(seed,pieces.length);
  for(let i=0;i<q.length;i++){const [x,y]=pos.get(q[i]);
    for(const [to,v] of flat.get(q[i])){if(pieceOf.has(to))continue;
      for(let s=1;s<=MAXS;s++){const p=[x+v[0]*s,y+v[1]*s];if(cell.has(key(...p)))continue;
        pos.set(to,p);cell.add(key(...p));pieceOf.set(to,pieces.length);q.push(to);break}}}
  pieces.push({seed,pos,cell})}
const order=[],seen=new Set();
for(const s of [START,...M.keys()]){if(seen.has(s))continue;seen.add(s);const q=[s];for(let i=0;i<q.length;i++){order.push(q[i]);for(const n of link.get(q[i]))if(!seen.has(n)){seen.add(n);q.push(n)}}}
for(const id of order)if(!pieceOf.has(id))build(id);
// 2) 조각을 이어진 방 가까운 빈자리에 놓는다. 조각끼리는 한 칸 띄운다.
const occ=new Set(),at=new Map(),placed=new Set();
const spiral=[];for(let x=-150;x<=150;x++)for(let y=-150;y<=150;y++)spiral.push([x,y,Math.hypot(x,y)]);spiral.sort((a,b)=>a[2]-b[2]);
function put(i,ax,ay,door){const p=pieces[i],[dx,dy]=p.pos.get(door),cells=[...p.pos.values()];
  for(const [ox,oy] of spiral){const bx=ax+ox-dx,by=ay+oy-dy;
    if(cells.every(([x,y])=>!occ.has(key(bx+x,by+y)))){
      const m=p.pos.size>1?1:0;
      for(const [id,[x,y]] of p.pos)at.set(id,[bx+x,by+y]);
      for(const [x,y] of cells)for(let a=-m;a<=m;a++)for(let b=-m;b<=m;b++)occ.add(key(bx+x+a,by+y+b));
      placed.add(i);return}}
  throw new Error('자리를 찾지 못한 조각 '+i)}
// 큰 조각을 먼저 놓아야 작은 조각이 가운데를 막지 않는다: 이어진 후보 가운데 가장 큰 것을 고른다.
function grow(first){put(first,0,0,pieces[first].seed)
  for(;;){let best=null;for(const [id] of at)for(const n of link.get(id)){const j=pieceOf.get(n);if(placed.has(j))continue;const z=pieces[j].pos.size;if(!best||z>best.z)best={j,z,id,n}}
    if(!best)break;const [x,y]=at.get(best.id);put(best.j,x,y,best.n)}}
grow(pieceOf.get(START));
const mainIds=new Set(at.keys());
// 3) 시작 방과 이어지지 않은 방은 아래에 따로 늘어놓는다.
let maxY=Math.max(...[...at.values()].map(p=>p[1]))+5,minX=Math.min(...[...at.values()].map(p=>p[0])),maxX=Math.max(...[...at.values()].map(p=>p[0]));
let cx=minX,cy=maxY,rowH=0;
for(let i=0;i<pieces.length;i++){if(placed.has(i))continue;const ps=[...pieces[i].pos.values()],x0=Math.min(...ps.map(p=>p[0])),y0=Math.min(...ps.map(p=>p[1])),w=Math.max(...ps.map(p=>p[0]))-x0+1,h=Math.max(...ps.map(p=>p[1]))-y0+1;
  if(cx+w>maxX&&cx>minX){cx=minX;cy+=rowH+1;rowH=0}
  for(const [id,[x,y]] of pieces[i].pos)at.set(id,[cx+x-x0,cy+y-y0]);cx+=w+1;rowH=Math.max(rowH,h)}
if(new Set([...at.values()].map(p=>key(...p))).size!==M.size)throw new Error('겹친 방이 있다');
const G=partitionWorld(M);
// 틀이 읽는 짧은 꼴: n 이름, c 방 수, p 다른 지역으로 가는 출구 표 [방, 도착 방, 출구 이름, x, y, 숨은 출구]
const regions=G.regions.map(r=>({n:r.name,c:r.roomIds.length,p:r.markers.map(m=>[m.roomId,m.exit.room,m.exit.name,m.x,m.y,hidden(m.exit)?1:0])}));
// 4) 출구마다 그림과 맞는지 적는다. 0 맞음, 1 늘어남, 2 방위와 다름, 3 방위 없는 이름, 4 위아래
const stat=[0,0,0,0,0];
const rooms=[...M.values()].map(r=>{const [x,y]=at.get(r.id);return{i:r.id,n:r.name,d:r.long_desc,x,y,m:mainIds.has(r.id)?1:0,z:G.regionOf.get(r.id),u:G.positionOf.get(r.id)[0],v:G.positionOf.get(r.id)[1],a:G.attached.has(r.id)?1:0,e:r.exits.map(e=>{
  if(!M.has(e.room))return[e.name,e.room,-1,hidden(e)?1:0];
  const v=D[e.name];let k;if(!v)k=e.name==='위'||e.name==='밑'?4:3;else{const [a,b]=at.get(e.room),dx=a-x,dy=b-y,l=Math.max(Math.abs(dx),Math.abs(dy));k=l&&dx===v[0]*l&&dy===v[1]*l?(l===1?0:1):2}
  stat[k]++;return[e.name,e.room,k,hidden(e)?1:0]})}});
console.log({rooms:rooms.length,reachableAnyDirection:mainIds.size,pieces:pieces.length,biggest:pieces.map(p=>p.pos.size).sort((a,b)=>b-a).slice(0,8),stat,width:maxX-minX+1,height:Math.max(...rooms.map(r=>r.y))-Math.min(...rooms.map(r=>r.y))+1});
{const b=[0,0,0,0,0,0];for(const r of regions)b[r.c===1?0:r.c<=5?1:r.c<=20?2:r.c<=60?3:r.c<=120?4:5]++;let ok=0,bad=0;for(const r of M.values())for(const e of r.exits){if(!M.has(e.room)||!D[e.name]||G.regionOf.get(e.room)!==G.regionOf.get(r.id))continue;const [x,y]=G.positionOf.get(r.id),[a,c]=G.positionOf.get(e.room),v=D[e.name],l=Math.max(Math.abs(a-x),Math.abs(c-y));(l&&a-x===v[0]*l&&c-y===v[1]*l)?ok++:bad++}
console.log('지역',regions.length,'크기 1/2-5/6-20/21-60/61-120/121+',b.join('/'),'지역 안 방위 맞음',ok,'다름',bad,'붙인 방',G.attached.size,'큰 순서',regions.slice(0,14).map(r=>r.n+' '+r.c).join(', '),'| 시작 방:',regions[G.regionOf.get(START)],'| 처음 보이는 지도:',regions[G.regionOf.get(FIRST)].n)}
if(!process.argv.includes('--dry')){const t=fs.readFileSync(path.resolve(arg('template')??path.join(__dirname,'template.html')),'utf8');
fs.writeFileSync(outFile,t.replace('/*DATA*/null',()=>JSON.stringify({rooms,regions,stat,start:FIRST}).replace(/</g,'\\u003c')));}
