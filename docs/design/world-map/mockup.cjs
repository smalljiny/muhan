/* global __dirname, process */
// 게임 화면의 지도 시안(#551)을 만든다: 출구 칸의 인접 지도와 큰 지도. 실행: node docs/design/world-map/mockup.cjs
const fs=require('fs'),path=require('path'),{execFileSync}=require('child_process'),R=path.resolve(__dirname,'../../..');
const raw=JSON.parse(fs.readFileSync(R+'/data/world/rooms.json','utf8')),M=new Map(raw.map(r=>[r.id,r]));
const D={'동':[1,0],'서':[-1,0],'남':[0,1],'북':[0,-1],'북동':[1,-1],'북서':[-1,-1],'남동':[1,1],'남서':[-1,1]};
const hid=e=>(e.flags[0]&3)!==0||(e.flags[2]&8)!==0;
const G=require('./regions.cjs')(M,D,hid);
const zones=new Set([1001,1014,1033,1052,1070,49].map(i=>G.where.get(i)));
const known=raw.filter(r=>zones.has(G.where.get(r.id))).length;if(known!==121)throw new Error('초보존이 121개가 아니다: '+known);
const data=raw.map(r=>[r.id,r.name.trim(),zones.has(G.where.get(r.id))?1:0,r.exits.filter(e=>M.has(e.room)&&!hid(e)).map(e=>[e.name,e.room]),r.long_desc]);
fs.writeFileSync(__dirname+'/mockup-exits.html',fs.readFileSync(__dirname+'/mockup-exits.template.html','utf8').replace('/*DATA*/null',()=>JSON.stringify(data).replace(/</g,'\\u003c')));
execFileSync(process.execPath,[path.join(__dirname,'build.cjs'),'--template='+path.join(__dirname,'mockup-bigmap.template.html'),'--out='+path.join(__dirname,'mockup-bigmap.html')]);
