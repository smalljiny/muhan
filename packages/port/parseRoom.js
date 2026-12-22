'use strict';
/*
 * parseRoom.js — 무한 MUD (Mordor 파생) 방 파일 파서 PoC
 *
 * 디스크 포맷 (files1.c write_rom, 32비트 ABI: long=4, ptr=4):
 *   [room 구조체 480B]
 *   [int 출구수] [exit_ 44B] × n
 *   [int 몬스터수] [creature ...] × n   (write_crt: 1184B + int invcnt + obj들)
 *   [int 아이템수] [object ...] × n      (write_obj: 352B + int cnt + 중첩 obj들)
 *   [int len] [short_desc]  [int len] [long_desc]  [int len] [obj_desc]
 *
 * 모든 정수 little-endian. 텍스트 EUC-KR.
 */

const { cleanLegacyText } = require('./legacyText.js');
const { readCreature, readCarry, readKeys, OBJ } = require('./templates.js');

function pick(src, keys) {
  return Object.fromEntries(keys.map((k) => [k, src[k]]));
}

const SZ = { room: 480, exit_: 44, object: 352, creature: 1184 };
const OFF = {
  room: { rom_num: 0, name: 2, lolevel: 96, hilevel: 97, special: 98,
          trap: 100, trapexit: 102, track: 104, flags: 184, random: 192,
          traffic: 212, perm_mon: 216 },
  exit_: { name: 0, room: 20, flags: 22, key: 40 },
  // object 오프셋은 리터럴을 복제하지 않고 templates.js OBJ(오프셋 기준)에서 고른다 — 두 테이블이
  // 따로 리터럴을 가지면 드리프트가 조용히 어긋난다. first_obj(포인터)는 방 아이템에 싣지 않는다.
  object: pick(OBJ, [
    'name', 'description', 'key', 'value', 'type', 'flags',
    'weight', 'adjustment', 'shotsmax', 'shotscur', 'ndice', 'sdice', 'pdice',
    'armor', 'wearflag', 'magicpower', 'magicrealm', 'special', 'questnum', 'use_output',
  ]),
  creature: { name: 0, level: -1 /* 아래서 직접 계산 안 함, 이름만 */, rom_num: 458 },
};

const dec = new TextDecoder('euc-kr');

function cstr(buf, start, max) {
  let end = start;
  const limit = start + max;
  while (end < limit && buf[end] !== 0) end++;
  return cleanLegacyText(dec.decode(buf.subarray(start, end)));
}

class Cursor {
  constructor(buf) { this.buf = buf; this.off = 0; }
  i32() { const v = this.buf.readInt32LE(this.off); this.off += 4; return v; }
  remaining() { return this.buf.length - this.off; }
}

// write_obj: object(352) + int cnt + 중첩 obj들
function parseObject(c) {
  const base = c.off;
  const b = c.buf;
  const obj = {
    name: cstr(b, base + OFF.object.name, 80),
    description: cstr(b, base + OFF.object.description, 80),
    // 별칭 키 `char key[3][20]`@160. 위생 규칙 중복 정의를 피해 templates.js readKeys를 재사용한다.
    keys: readKeys(b, base + OFF.object.key),
    value: b.readInt32LE(base + OFF.object.value),
    // #196: 원본 OBJ.type(int8@306). 금화 줍기 게이트가 MONEY(10)를 판정한다. C 구조체 순서상 value 뒤·flags 앞.
    type: b.readInt8(base + OFF.object.type),
    // D8: scavenge 제외 판정용 object flags(8B hex). OFF.object.flags는 OBJ.flags에서 파생된다.
    flags: b.subarray(base + OFF.object.flags, base + OFF.object.flags + 8).toString('hex'),
    // #222 G1: 오라클 struct object 속성 13개. 폭·부호는 templates.js readObject와 같다.
    // 기존 키 순서 뒤(flags 뒤·contains 앞)에 붙여 rooms/*.json diff를 필드 추가로 한정한다.
    weight: b.readInt16LE(base + OFF.object.weight),
    adjustment: b.readInt8(base + OFF.object.adjustment),
    shotsmax: b.readInt16LE(base + OFF.object.shotsmax),
    shotscur: b.readInt16LE(base + OFF.object.shotscur),
    ndice: b.readInt16LE(base + OFF.object.ndice),
    sdice: b.readInt16LE(base + OFF.object.sdice),
    pdice: b.readInt16LE(base + OFF.object.pdice),
    armor: b.readInt8(base + OFF.object.armor),
    wearflag: b.readInt8(base + OFF.object.wearflag),
    magicpower: b.readInt8(base + OFF.object.magicpower),
    magicrealm: b.readInt8(base + OFF.object.magicrealm),
    special: b.readInt16LE(base + OFF.object.special),
    questnum: b.readInt8(base + OFF.object.questnum),
    // 열쇠 해제 문구(char[80]@220). templates.js readObject와 같게 trim하지 않는다(공백 한 칸도 문구).
    // questnum 뒤·contains 앞에 둬 rooms/*.json diff를 필드 추가로 한정한다.
    use_output: cstr(b, base + OFF.object.use_output, 80),
  };
  c.off += SZ.object;
  const cnt = c.i32();
  obj.contains = [];
  for (let i = 0; i < cnt; i++) obj.contains.push(parseObject(c));
  return obj;
}

// write_crt: creature(1184) + int invcnt + obj들
// D6: embedded 몬스터는 완전한 1184B creature 구조체다(빌더 커스터마이즈로 템플릿과 상이).
// templates.js readCreature를 base-relative로 재사용해 전체 스탯을 emit한다(기준 오프셋 테이블).
// readCreature는 최대 오프셋 rom_num@458만 읽어 1184B 블록 내부라 over-read 없음.
// carry(short[10]@438)도 블록 내부다. 방에 박힌 몬스터의 판매 목록이라 inventory 앞에 싣는다
// (monster-shop-purchase P2).
function parseCreature(c) {
  const base = c.off;
  const b = c.buf;
  const crt = readCreature(b, base);
  crt.carry = readCarry(b, base);
  c.off += SZ.creature;
  const cnt = c.i32();
  crt.inventory = [];
  for (let i = 0; i < cnt; i++) crt.inventory.push(parseObject(c));
  return crt;
}

function parseExit(buf, base) {
  return {
    name: cstr(buf, base + OFF.exit_.name, 20),
    room: buf.readInt16LE(base + OFF.exit_.room),
    flags: Array.from(buf.subarray(base + OFF.exit_.flags, base + OFF.exit_.flags + 4)),
    key: buf.readInt8(base + OFF.exit_.key),
  };
}

function parseRoom(buf) {
  const c = new Cursor(buf);
  const b = buf;
  const room = {
    rom_num: b.readInt16LE(OFF.room.rom_num),
    name: cstr(b, OFF.room.name, 80),
    lolevel: b.readInt8(OFF.room.lolevel),
    hilevel: b.readInt8(OFF.room.hilevel),
    special: b.readInt16LE(OFF.room.special),
    trap: b.readInt8(OFF.room.trap),
    flags: Array.from(b.subarray(OFF.room.flags, OFF.room.flags + 8)),
    track: cstr(b, OFF.room.track, 80),
  };

  // 스폰 데이터 (room 구조체 480B 내부 고정 필드; 커서 미이동)
  // random: short[10] 랜덤 스폰 몬스터 번호. traffic: 스폰 확률(char).
  room.random = [];
  for (let i = 0; i < 10; i++) room.random.push(b.readInt16LE(OFF.room.random + i * 2));
  room.traffic = b.readInt8(OFF.room.traffic);
  // perm_mon: lasttime[10] (각 12B: interval long, ltime long, misc short) 고정 스폰 몬스터.
  room.perm_mon = [];
  for (let i = 0; i < 10; i++) {
    const o = OFF.room.perm_mon + i * 12;
    room.perm_mon.push({
      interval: b.readInt32LE(o),
      ltime: b.readInt32LE(o + 4),
      misc: b.readInt16LE(o + 8),
    });
  }

  c.off = SZ.room;

  // 출구
  const nExit = c.i32();
  room.exits = [];
  for (let i = 0; i < nExit; i++) {
    room.exits.push(parseExit(b, c.off));
    c.off += SZ.exit_;
  }

  // 몬스터
  const nMon = c.i32();
  room.monsters = [];
  for (let i = 0; i < nMon; i++) room.monsters.push(parseCreature(c));

  // 아이템
  const nItem = c.i32();
  room.items = [];
  for (let i = 0; i < nItem; i++) room.items.push(parseObject(c));

  // 설명 3종 (length-prefixed)
  const readDesc = () => {
    const len = c.i32();
    if (len <= 0) return '';
    const s = cleanLegacyText(dec.decode(b.subarray(c.off, c.off + len - 1))); // NUL 제외
    c.off += len;
    return s;
  };
  room.short_desc = readDesc();
  room.long_desc = readDesc();
  room.obj_desc = readDesc();

  room._leftover = c.remaining(); // 0이어야 완벽 파싱
  return room;
}

module.exports = { parseRoom, parseObject, parseCreature, SZ, OFF };

// CLI: node parseRoom.js <roomfile> [--json]
if (require.main === module) {
  const fs = require('fs');
  const files = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const asJson = process.argv.includes('--json');
  for (const f of files) {
    const buf = fs.readFileSync(f);
    const r = parseRoom(buf);
    if (asJson) { console.log(JSON.stringify(r, null, 2)); continue; }
    console.log(`\n=== ${f} (size ${buf.length}) ===`);
    console.log(`방번호: ${r.rom_num}  이름: ${r.name}`);
    console.log(`레벨: ${r.lolevel}-${r.hilevel}  leftover: ${r._leftover} ${r._leftover === 0 ? '✓완벽' : '✗불일치'}`);
    console.log(`출구(${r.exits.length}): ` + r.exits.map((e) => `${e.name}->${e.room}`).join(', '));
    if (r.monsters.length) console.log(`몬스터(${r.monsters.length}): ` + r.monsters.map((m) => m.name).join(', '));
    if (r.items.length) console.log(`아이템(${r.items.length}): ` + r.items.map((o) => o.name).join(', '));
    if (r.short_desc) console.log(`단설명: ${r.short_desc.replace(/\r?\n/g, ' ').slice(0, 80)}`);
    if (r.long_desc) console.log(`장설명: ${r.long_desc.replace(/\r?\n/g, ' ').slice(0, 120)}`);
  }
}
