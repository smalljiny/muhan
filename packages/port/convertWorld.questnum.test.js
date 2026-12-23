'use strict';
/*
 * 몬스터 임무 번호 questnum 변환 테스트 (node:test).
 *
 * 오라클 (legacy/muhan/src/mstruct.h): struct creature의 `char questnum`@436,
 * 바로 뒤 `short carry[10]`@438. 0(임무 없음)도 물건처럼 그대로 싣는다.
 * 합성 버퍼로 오프셋·부호·base 상대 읽기를, 실제 legacy/muhan 변환 산출물로 값을 고정한다.
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { convert } = require('./convertWorld.js');
const { readCreature, CRT, SZ } = require('./templates.js');

const ROOT = path.join(__dirname, '../../legacy/muhan');

// 임무 번호가 0이 아닌 템플릿 전부(monster-kill-quests 스펙 §1.1).
const QUEST_CREATURES = [
  { id: 97, name: '타타르의 몸', questnum: 9 },
  { id: 254, name: '지룡 라작', questnum: 13 },
  { id: 300, name: '계석치무', questnum: 1 },
  { id: 301, name: '마홍', questnum: 2 },
  { id: 326, name: '미친개귀신', questnum: 1 },
  { id: 350, name: '바보', questnum: 7 },
];

let dir;
let creatures;
let rooms;

before(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muhan-questnum-'));
  convert(ROOT, dir, false);
  creatures = JSON.parse(fs.readFileSync(path.join(dir, 'creatures.json')));
  rooms = JSON.parse(fs.readFileSync(path.join(dir, 'rooms.json')));
});

after(() => {
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
});

test('questnum 오프셋은 436이고 carry(438) 앞이다', () => {
  assert.equal(CRT.questnum, 436);
  assert.ok(CRT.questnum < CRT.carry);
});

test('readCreature는 questnum을 int8로 읽고 이웃 바이트를 흡수하지 않는다', () => {
  for (const value of [0, 1, 127, -128, -1]) {
    const b = Buffer.alloc(SZ.creature, 0x55);
    b.writeInt8(value, 436);
    assert.equal(readCreature(b).questnum, value);
  }
});

test('readCreature는 base 상대로 두 번째 구조체의 questnum을 읽는다', () => {
  const b = Buffer.alloc(SZ.creature * 2);
  b.writeInt8(3, 436);
  b.writeInt8(13, SZ.creature + 436);
  assert.equal(readCreature(b, SZ.creature).questnum, 13);
});

test('questnum은 readCreature의 마지막 키다(spells 뒤, carry 앞)', () => {
  assert.deepEqual(Object.keys(readCreature(Buffer.alloc(SZ.creature))).slice(-2), ['spells', 'questnum']);
});

test('모든 템플릿이 정수 questnum을 싣고, 0이 아닌 것은 여섯뿐이다', () => {
  assert.ok(creatures.every((c) => Number.isInteger(c.questnum)));
  const found = creatures
    .filter((c) => c.questnum !== 0)
    .map(({ id, name, questnum }) => ({ id, name, questnum }));
  assert.deepEqual(found, QUEST_CREATURES);
});

test('번들의 모든 방 몬스터가 정수 questnum을 싣는다', () => {
  const monsters = rooms.flatMap((r) => r.monsters);
  assert.ok(monsters.length > 0);
  assert.ok(monsters.every((m) => Number.isInteger(m.questnum)));
});

for (const id of [1001, 1901]) {
  test(`방 ${id}의 계석치무는 번들과 방 파일 모두에서 1번이다`, () => {
    const file = path.join(dir, 'rooms', `r${String(id).padStart(5, '0')}.json`);
    const sources = [rooms.find((r) => r.id === id), JSON.parse(fs.readFileSync(file))];
    for (const room of sources) {
      const found = room.monsters.filter((m) => m.name === '계석치무').map((m) => m.questnum);
      assert.deepEqual(found, [1]);
    }
  });
}
