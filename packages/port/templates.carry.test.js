'use strict';
/*
 * templates.js readCarry 테스트 (node:test).
 *
 * 오라클 (legacy/muhan/src/mstruct.h): struct creature의 `short carry[10]`@438,
 * 바로 뒤 `short rom_num`@458 → carry는 20바이트(short 10개)다.
 * 합성 버퍼로 오프셋·부호(int16LE)·길이·rom_num 미흡수·base 상대 읽기를 고정한다.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readCarry, CRT, SZ } = require('./templates.js');

const SAMPLE = [500, 0, -1, 32767, -32768, 0, 0, 0, 0, 7];

// base부터 시작하는 creature 구조체의 carry 칸에 values를 int16LE로 쓴다.
function writeCarry(b, base, values) {
  values.forEach((v, i) => b.writeInt16LE(v, base + CRT.carry + i * 2));
}

test('carry 오프셋은 438이고 rom_num 바로 앞 20바이트다', () => {
  assert.equal(CRT.carry, 438);
  assert.equal(CRT.carry + 20, CRT.rom_num);
});

test('readCarry는 438부터 int16LE 10개를 부호 그대로 읽는다', () => {
  const b = Buffer.alloc(SZ.creature);
  writeCarry(b, 0, SAMPLE);
  assert.deepEqual(readCarry(b, 0), SAMPLE);
});

test('readCarry는 rom_num(458)을 흡수하지 않는다', () => {
  const b = Buffer.alloc(SZ.creature);
  writeCarry(b, 0, SAMPLE);
  b.writeInt16LE(0x1234, CRT.rom_num);
  const carry = readCarry(b, 0);
  assert.equal(carry.length, 10);
  assert.deepEqual(carry, SAMPLE);
});

test('readCarry는 base 상대로 두 번째 구조체를 읽는다', () => {
  const b = Buffer.alloc(SZ.creature * 2);
  const second = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  writeCarry(b, 0, SAMPLE);
  writeCarry(b, SZ.creature, second);
  assert.deepEqual(readCarry(b, SZ.creature), second);
});

test('readCarry는 base 기본값 0으로 첫 구조체를 읽는다', () => {
  const b = Buffer.alloc(SZ.creature);
  writeCarry(b, 0, SAMPLE);
  assert.deepEqual(readCarry(b), SAMPLE);
});

test('readCarry 결과는 매번 새 배열이고 원소가 모두 정수다', () => {
  const b = Buffer.alloc(SZ.creature);
  writeCarry(b, 0, SAMPLE);
  const first = readCarry(b, 0);
  const second = readCarry(b, 0);
  assert.notEqual(first, second);
  assert.ok(Array.isArray(first));
  assert.ok(first.every((v) => Number.isInteger(v)));
});
