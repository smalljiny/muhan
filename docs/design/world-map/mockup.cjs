/* global __dirname, process */
// 게임 화면의 지도 시안(#551)을 만든다: 출구 칸의 인접 지도와 큰 지도. 실행: node docs/design/world-map/mockup.cjs
const fs=require('fs'),path=require('path'),{execFileSync}=require('child_process'),R=path.resolve(__dirname,'../../..');
const raw=JSON.parse(fs.readFileSync(R+'/data/world/rooms.json','utf8')),M=new Map(raw.map(r=>[r.id,r]));
const {isHiddenExit:hid,partitionWorld}=require('../../../packages/port/worldRegions.js');
const {INITIALLY_VISIBLE_ROOMS}=require('../../../packages/port/buildWorldMap.js');
const G=partitionWorld(M);
const zones=new Set(INITIALLY_VISIBLE_ROOMS.map(i=>G.regionOf.get(i)));
const known=raw.filter(r=>zones.has(G.regionOf.get(r.id))).length;if(known!==121)throw new Error('초보존이 121개가 아니다: '+known);
const data=raw.map(r=>[r.id,r.name.trim(),zones.has(G.regionOf.get(r.id))?1:0,r.exits.filter(e=>M.has(e.room)&&!hid(e)).map(e=>[e.name,e.room]),r.long_desc]);
fs.writeFileSync(__dirname+'/mockup-exits.html',fs.readFileSync(__dirname+'/mockup-exits.template.html','utf8').replace('/*DATA*/null',()=>JSON.stringify(data).replace(/</g,'\\u003c')));
execFileSync(process.execPath,[path.join(__dirname,'build.cjs'),'--template='+path.join(__dirname,'mockup-bigmap.template.html'),'--out='+path.join(__dirname,'mockup-bigmap.html')]);
