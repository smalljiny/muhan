// 월드를 지역 지도로 나눈다. 방위 출구로 이어진 방을 묶되 방 번호 100개 단위가 바뀌면 끊는다.
module.exports=function(M,D,hidden){
const flat=new Map(),named=new Map(),vert=new Set();for(const i of M.keys()){flat.set(i,new Set());named.set(i,new Set())}
for(const r of M.values())for(const e of r.exits){if(!M.has(e.room)||e.room===r.id)continue;const v=e.name==='위'||e.name==='밑';
  if(v){vert.add(r.id);vert.add(e.room)}else{const m=D[e.name]?flat:named;m.get(r.id).add(e.room);m.get(e.room).add(r.id)}}
const reg=new Map(),sets=new Map();let next=0;const join=(i,n)=>{reg.set(i,n);sets.get(n).push(i)};
const block=i=>Math.floor(i/100);
for(const s of M.keys()){if(reg.has(s))continue;const n=next++;sets.set(n,[]);join(s,n);const q=[s];for(let i=0;i<q.length;i++)for(const t of flat.get(q[i]))if(!reg.has(t)&&block(t)===block(s)){join(t,n);q.push(t)}}
// 끊고 남은 3칸 이하의 조각은 방위로 이어진 이웃 가운데 가장 큰 지도에 돌려준다.
for(const [n,s] of [...sets].sort((a,b)=>a[1].length-b[1].length)){if(s.length>3)continue;const c=[...new Set(s.flatMap(i=>[...flat.get(i)].map(t=>reg.get(t))))].filter(x=>x!==n);if(!c.length)continue;
  c.sort((a,b)=>sets.get(b).length-sets.get(a).length);for(const i of s)join(i,c[0]);sets.delete(n)}
// 방위 출구가 없는 방(가게, 방 안)은 문으로 이어진 지도에 붙인다. 위아래로만 갈리는 층은 따로 둔다.
const attached=new Set();const lone=i=>sets.get(reg.get(i)).length===1;
const single=new Set([...M.keys()].filter(lone)),free=new Set([...single].filter(i=>!vert.has(i)));
const move=(i,n)=>{sets.delete(reg.get(i));join(i,n);attached.add(i)};
const spread=q=>{for(let k=0;k<q.length;k++)for(const t of named.get(q[k]))if(free.has(t)){free.delete(t);move(t,reg.get(q[k]));q.push(t)}};
spread([...M.keys()].filter(i=>!free.has(i)).sort((a,b)=>sets.get(reg.get(b)).length-sets.get(reg.get(a)).length));
for(const i of [...free].sort((a,b)=>named.get(b).size-named.get(a).size))if(free.has(i)){free.delete(i);spread([i])}
// 이름: 같은 이름이 충분히 많으면 그 이름, 아니면 출구가 가장 많은 방의 이름.
const ring=[];for(let x=-40;x<=40;x++)for(let y=-40;y<=40;y++)if(x||y)ring.push([x,y]);ring.sort((a,b)=>Math.hypot(...a)-Math.hypot(...b));
const list=[...sets.values()].sort((a,b)=>b.length-a.length),used={},where=new Map(),pos=new Map();
const regions=list.map((s,ix)=>{const cnt={};for(const i of s){where.set(i,ix);const n=M.get(i).name.trim();if(n)cnt[n]=(cnt[n]||0)+1}
  const top=Object.entries(cnt).sort((a,b)=>b[1]-a[1])[0];const hub=[...s].filter(i=>M.get(i).name.trim()).sort((a,b)=>M.get(b).exits.length-M.get(a).exits.length||a-b)[0];
  let n=top&&top[1]>=3&&top[1]/s.length>=.15?top[0]:hub?M.get(hub).name.trim():'이름 없는 지역';used[n]=(used[n]||0)+1;return{n:used[n]>1?`${n} (${used[n]})`:n,c:s.length,p:[]}});
list.forEach((s,ix)=>{const cell=new Set(),inS=i=>where.get(i)===ix;const put=(i,x,y)=>{pos.set(i,[x,y]);cell.add(x+','+y)},has=(x,y)=>cell.has(x+','+y);
  const near=(x,y)=>{const f=ring.find(([a,b])=>!has(x+a,y+b));return[x+f[0],y+f[1]]};
  const main=s.filter(i=>!attached.has(i));const seed=main.sort((a,b)=>flat.get(b).size-flat.get(a).size||a-b)[0];put(seed,0,0);
  const q=[seed],late=[];const walk=()=>{for(let k=0;k<q.length;k++){const [x,y]=pos.get(q[k]);for(const t of flat.get(q[k])){if(pos.has(t)||!inS(t))continue;
     let v=M.get(q[k]).exits.find(e=>e.room===t&&D[e.name]);v=v?D[v.name]:null;if(!v){const b=M.get(t).exits.find(e=>e.room===q[k]&&D[e.name]);v=[-D[b.name][0],-D[b.name][1]]}
     let ok=false;for(let l=1;l<=3&&!ok;l++)if(!has(x+v[0]*l,y+v[1]*l)){put(t,x+v[0]*l,y+v[1]*l);ok=true}if(ok)q.push(t);else late.push([t,x,y])}}q.length=0};
  walk();while(late.length){const [t,x,y]=late.shift();if(pos.has(t))continue;put(t,...near(x,y));q.push(t);walk()}
  const rest=s.filter(i=>!pos.has(i));while(rest.length){let k=rest.findIndex(i=>[...named.get(i)].some(t=>pos.has(t)&&inS(t)));if(k<0)k=0;const [i]=rest.splice(k,1);const h=[...named.get(i)].find(t=>pos.has(t)&&inS(t))??seed;put(i,...near(...pos.get(h)))}
  // 다른 지도로 가는 출구도 한 칸을 차지하는 표로 놓는다.
  for(const i of s)for(const e of M.get(i).exits){if(!M.has(e.room)||inS(e.room))continue;const [x,y]=pos.get(i),v=D[e.name]??(e.name==='위'?[0,-1]:e.name==='밑'?[0,1]:null);
    let p=null;if(v)for(let l=1;l<=2&&!p;l++)if(!has(x+v[0]*l,y+v[1]*l))p=[x+v[0]*l,y+v[1]*l];p??=near(x,y);cell.add(p.join());regions[ix].p.push([i,e.room,e.name,p[0],p[1],hidden(e)?1:0])}});
if(pos.size!==M.size)throw new Error('지역에 놓지 못한 방이 있다');
return{regions,where,pos,attached}};
