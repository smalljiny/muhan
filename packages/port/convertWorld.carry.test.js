'use strict';
/*
 * convertWorld 산출물의 몬스터 소지 슬롯 carry 테스트 (node:test).
 * 실제 legacy/muhan → 임시 디렉터리 1회 변환.
 *
 * carry는 creatures.json 템플릿 엔트리와 방 파일 몬스터(rooms.json·rooms/*.json) 모두에 싣는다.
 * 방에 박힌 몬스터의 carry는 몬스터 상점 판매 목록이다(monster-shop-purchase P2).
 * 실데이터 집계: 템플릿 674종 모두 길이 10, 빈칸(0) 아닌 원소가 있는 템플릿 389종, 그 원소 총 2623개.
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { convert } = require('./convertWorld.js');

const ROOT = path.join(__dirname, '../../legacy/muhan');

let dir;
let creatures;

before(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muhan-carry-'));
  convert(ROOT, dir, false);
  creatures = JSON.parse(fs.readFileSync(path.join(dir, 'creatures.json')));
});

after(() => {
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
});

test('creatures.json 674종 모두 길이 10의 정수 배열 carry를 싣는다', () => {
  assert.equal(creatures.length, 674);
  for (const c of creatures) {
    assert.ok(Array.isArray(c.carry), `템플릿 ${c.id}에 carry 배열이 있어야 한다`);
    assert.equal(c.carry.length, 10);
    assert.ok(c.carry.every((v) => Number.isInteger(v)), `템플릿 ${c.id}의 carry 원소는 정수다`);
  }
});

test('빈칸 아닌 carry를 가진 템플릿은 389종, 빈칸 아닌 슬롯은 총 2623개다', () => {
  const nonEmpty = creatures.filter((c) => c.carry.some((v) => v !== 0));
  const slots = creatures.reduce((sum, c) => sum + c.carry.filter((v) => v !== 0).length, 0);
  assert.equal(nonEmpty.length, 389);
  assert.equal(slots, 2623);
});

test('각 템플릿 엔트리의 마지막 키는 carry다(다른 필드 순서 보존)', () => {
  for (const c of creatures) {
    const keys = Object.keys(c);
    assert.equal(keys[keys.length - 1], 'carry');
    assert.equal(keys[0], 'id');
  }
});

function assertCarry(m, where) {
  assert.ok(Array.isArray(m.carry), `${where}의 몬스터 ${m.name}에 carry 배열이 있어야 한다`);
  assert.equal(m.carry.length, 10);
  assert.ok(m.carry.every((v) => Number.isInteger(v)), `${where}의 몬스터 ${m.name} carry 원소는 정수다`);
}

test('rooms.json 번들의 모든 방 몬스터가 길이 10의 정수 배열 carry를 싣는다', () => {
  const bundle = JSON.parse(fs.readFileSync(path.join(dir, 'rooms.json')));
  const monsters = bundle.flatMap((r) => r.monsters);
  assert.ok(monsters.length > 0, '번들에 방 몬스터가 있어야 한다');
  for (const m of monsters) assertCarry(m, 'rooms.json');
});

test('rooms/*.json 방 파일의 모든 몬스터가 길이 10의 정수 배열 carry를 싣는다', () => {
  const roomsDir = path.join(dir, 'rooms');
  let count = 0;
  for (const f of fs.readdirSync(roomsDir)) {
    if (!/^r\d+\.json$/.test(f)) continue;
    const room = JSON.parse(fs.readFileSync(path.join(roomsDir, f)));
    for (const m of room.monsters) {
      assertCarry(m, f);
      count++;
    }
  }
  assert.ok(count > 0, '방 파일에 몬스터가 있어야 한다');
});
