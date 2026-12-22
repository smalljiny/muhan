'use strict';
/*
 * convertTalk 테스트 (node:test).
 * 임시 디렉터리 픽스처로 원본 적재 루프(files3.c:255-374)의 유령 항목·빈 키·키 분해·
 * 행동 매핑·가드를, 실제 legacy/muhan/objmon/talk 변환으로 집계·결정성·커밋본 일치를 본다.
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { convertTalk, loadTalk } = require('./convertTalk.js');
const { buildRows } = require('./ksx1001Table.js');

const TALK_DIR = path.join(__dirname, '../../legacy/muhan/objmon/talk');
const COMMITTED = path.join(__dirname, '../../data/talk/talk.json');
const BAD_BYTE_FILE = '아파트_수위_아저씨-127';

// --- 픽스처 도우미 ---

/** 글자 → EUC-KR 2바이트 표. */
const EUC_KR = new Map();
buildRows().forEach((row, r) => {
  [...row].forEach((ch, c) => {
    if (ch !== '\u0000') EUC_KR.set(ch, [0xa1 + r, 0xa1 + c]);
  });
});

/** ASCII와 KS X 1001 글자로 된 문자열을 EUC-KR 바이트로 바꾼다. */
function euc(text) {
  const bytes = [];
  for (const ch of text) {
    if (ch.charCodeAt(0) < 0x80) bytes.push(ch.charCodeAt(0));
    else {
      assert.ok(EUC_KR.has(ch), `EUC-KR에 없는 글자: ${ch}`);
      bytes.push(...EUC_KR.get(ch));
    }
  }
  return Buffer.from(bytes);
}

const fixtureDirs = [];
after(() => {
  for (const dir of fixtureDirs) fs.rmSync(dir, { recursive: true, force: true });
});

/** { 파일 이름: 문자열 | Buffer }로 임시 대화 디렉터리를 만든다. */
function makeDir(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muhan-talk-'));
  fixtureDirs.push(dir);
  for (const [name, body] of Object.entries(files)) {
    fs.writeFileSync(path.join(dir, name), typeof body === 'string' ? euc(body) : body);
  }
  return dir;
}

/** 파일 하나를 적재해 항목과 집계를 돌려준다. */
function loadOne(body) {
  const { files, stats } = loadTalk(makeDir({ '포졸-1': body }));
  return { entries: files['포졸-1'], stats };
}

/** 키 줄 하나를 적재한 첫 항목을 돌려준다. 빈 키라 버려지면 undefined. */
function entryOf(keyLine) {
  return loadOne(`${keyLine}\n응답\n`).entries[0];
}

// --- 적재 루프 ---

test('항목을 파일 순서로 싣고 응답 내용은 그대로 둔다', () => {
  const { entries } = loadOne('나 \n둘째  응답 \n가\n[첫째]\t응답.\n');
  assert.deepEqual(entries, [
    { key: '나', response: '둘째  응답 ', action: null },
    { key: '가', response: '[첫째]\t응답.', action: null },
  ]);
});

test('마지막 응답 뒤에 생기는 유령 항목은 세기만 하고 버린다', () => {
  const { entries, stats } = loadOne('안녕\n반갑네\n');
  assert.deepEqual(entries, [{ key: '안녕', response: '반갑네', action: null }]);
  assert.deepEqual(stats, { phantom: 1, emptyKey: 0, droppedBytes: [] });
});

test('마지막 응답이 빈 줄이면 원본처럼 유령 항목이 생기지 않는다', () => {
  const { entries, stats } = loadOne('안녕\n\n');
  assert.deepEqual(entries, [{ key: '안녕', response: '', action: null }]);
  assert.equal(stats.phantom, 0);
});

test('파일 끝 빈 줄은 빈 키 항목이 되어 버려진다', () => {
  const { entries, stats } = loadOne('안녕\n반갑네\n\n');
  assert.equal(entries.length, 1);
  assert.deepEqual(stats, { phantom: 0, emptyKey: 1, droppedBytes: [] });
});

test('빈 키 항목(`[아니]`·공백 줄)은 버리고 나머지는 남긴다', () => {
  const { entries, stats } = loadOne('[아니]\n하나\n  \n둘\n예\n셋\n');
  assert.deepEqual(
    entries.map((e) => e.key),
    ['예'],
  );
  assert.equal(stats.emptyKey, 2);
});

// --- 키 분해 ---

const KEY_TABLE = [
  ['안녕', '안녕', null],
  ['누가?', '누가', null],
  ['예 attack', '예', null],
  ['덤벼 ATTACK', '덤벼', { kind: 'attack' }],
  ['덤벼\tATTACK', '덤벼', { kind: 'attack' }],
  ['덤벼? ATTACK', '덤벼', null],
  ['사랑 ACTION 뽀뽀 PLAYER ', '사랑', { kind: 'social', verb: '뽀뽀', targetPlayer: true }],
  ['사랑 ACTION 뽀뽀 player', '사랑', { kind: 'social', verb: '뽀뽀', targetPlayer: false }],
  ['안녕 ACTION 울어 ', '안녕', { kind: 'social', verb: '울어', targetPlayer: false }],
  ['안녕 ACTION', '안녕', null],
  ['치료 CAST 회복', '치료', { kind: 'cast', spell: '회복' }],
  ['치료 CAST', '치료', null],
  ['열쇠 GIVE', '열쇠', null],
  ['열쇠 GIVE 0', '열쇠', null],
  ['열쇠 GIVE -5', '열쇠', null],
  ['열쇠 GIVE abc', '열쇠', null],
  ['열쇠 GIVE 867', '열쇠', { kind: 'give', objectId: 867 }],
  ['a-1 ATTACK', 'a-1', { kind: 'attack' }],
  // 다섯째 단어부터는 읽지 않는다
  ['가 ACTION 미소 PLAYER 나 다', '가', { kind: 'social', verb: '미소', targetPlayer: true }],
  ['가 나 ACTION 미소 PLAYER', '가', null],
];

for (const [line, key, action] of KEY_TABLE) {
  test(`키 분해: "${line}"`, () => {
    assert.deepEqual(entryOf(line), { key, response: '응답', action });
  });
}

for (const line of ['[아니]', '  ', ' 안녕 ATTACK', '']) {
  test(`키 분해: "${line}"는 빈 키라 버려진다`, () => {
    assert.equal(entryOf(line), undefined);
  });
}

// --- 대상 선택·정렬 ---

test('한글 음절이 없는 파일은 뺀다', () => {
  const { files } = loadTalk(makeDir({ 'Bob-1': 'hi\nhello\n', empty: '', 1: '안녕\nhi\n' }));
  assert.deepEqual(Object.keys(files), ['1']);
});

test('파일 키는 NFC이고 코드 포인트 오름차순이다', () => {
  const body = '안녕\n응답\n';
  const dir = makeDir({ '하-1': body, ['나-1'.normalize('NFD')]: body, '가-2': body, 'z-1': body });
  assert.deepEqual(Object.keys(loadTalk(dir).files), ['z-1', '가-2', '나-1', '하-1']);
});

test('`__proto__`라는 파일 이름도 프로토타입을 바꾸지 않고 자기 키로 싣는다', () => {
  const { files } = loadTalk(makeDir({ ['__proto__']: '안녕\n반갑네\n' }));
  assert.deepEqual(Object.keys(files), ['__proto__']);
  assert.equal(Object.getPrototypeOf(files), Object.prototype);
});

// --- 가드 ---

test('키 줄은 78바이트까지 받고 79바이트 이상이면 throw한다', () => {
  assert.equal(entryOf('a'.repeat(78)).key.length, 78);
  assert.throws(() => entryOf('a'.repeat(79)), /포졸-1:1/);
});

test('응답 줄은 1022바이트까지 받고 1023바이트 이상이면 throw한다', () => {
  assert.equal(loadOne(`가\n${'a'.repeat(1022)}\n`).entries[0].response.length, 1022);
  assert.throws(() => loadOne(`가\n${'a'.repeat(1023)}\n`), /포졸-1:2/);
});

test('LF로 끝나지 않는 파일이면 throw한다', () => {
  assert.throws(() => loadOne('안녕\n응답'), /LF/);
});

test('CR이 있으면 throw한다', () => {
  assert.throws(() => loadOne('안녕\r\n응답\r\n'), /CR/);
});

test('빈 키가 아닌 키 줄에 응답 줄이 없으면 throw한다', () => {
  assert.throws(() => loadOne('안녕\n응답\n잘가\n'), /포졸-1:3/);
  assert.throws(() => loadOne('안녕\n'), /포졸-1:1/);
});

test('예외 목록 밖의 잘못된 EUC-KR 바이트면 throw한다', () => {
  const bad = Buffer.concat([euc('안녕\n응답'), Buffer.from([0xba, 0x20, 0x0a])]);
  assert.throws(() => loadOne(bad), /포졸-1:2/);
  // 예외 파일이라도 6행이 아니면 거부한다
  assert.throws(() => loadTalk(makeDir({ [BAD_BYTE_FILE]: bad })), /-127:2/);
  // 디코더가 C1 제어 문자로 받아들이는 단독 바이트도 거부한다
  const c1 = Buffer.concat([euc('안녕\n응답'), Buffer.from([0x81, 0x0a])]);
  assert.throws(() => loadOne(c1), /포졸-1:2/);
});

test('예외 목록의 줄에서는 잘못된 바이트만 지운다', () => {
  const body = Buffer.concat([
    euc('가\n하나\n나\n둘\n다\n값은'),
    Buffer.from([0xba]),
    euc(' 셋\n'),
  ]);
  const { files, stats } = loadTalk(makeDir({ [BAD_BYTE_FILE]: body }));
  assert.equal(files[BAD_BYTE_FILE][2].response, '값은 셋');
  // 같은 6행이라도 다른 파일이면 거부한다
  assert.throws(() => loadOne(body), /포졸-1:6/);
  assert.deepEqual(stats.droppedBytes, [{ file: BAD_BYTE_FILE, line: 6, count: 1 }]);
});

// --- 실데이터 ---

let text;
let talk;
let entries;

before(() => {
  text = convertTalk(TALK_DIR);
  talk = JSON.parse(text);
  entries = Object.values(talk.files).flat();
});

test('실데이터: 최상위 키 순서와 출력 형식', () => {
  assert.deepEqual(Object.keys(talk), ['generatedFrom', 'encoding', 'files']);
  assert.equal(talk.generatedFrom, 'legacy/muhan/objmon/talk');
  assert.equal(talk.encoding, 'EUC-KR→UTF-8');
  assert.equal(text, JSON.stringify(talk, null, 2) + '\n');
});

test('실데이터: 파일 61개, 항목 393개, 종류별 294·8·23·54·14', () => {
  assert.equal(Object.keys(talk.files).length, 61);
  assert.equal(entries.length, 393);
  const count = (kind) => entries.filter((e) => (e.action?.kind ?? null) === kind).length;
  assert.deepEqual([null, 'attack', 'social', 'cast', 'give'].map(count), [294, 8, 23, 54, 14]);
});

test('실데이터: 유령 49·빈 키 22를 버리고 예외 줄에서만 1바이트를 지운다', () => {
  assert.deepEqual(loadTalk(TALK_DIR).stats, {
    phantom: 49,
    emptyKey: 22,
    droppedBytes: [{ file: BAD_BYTE_FILE, line: 6, count: 1 }],
  });
});

test('실데이터: 빈 키·U+FFFD가 없고 파일 키가 정렬돼 있다', () => {
  for (const e of entries) {
    assert.notEqual(e.key, '');
    assert.ok(!(e.key + e.response).includes('\uFFFD'));
  }
  const keys = Object.keys(talk.files);
  assert.deepEqual(keys, [...keys].sort());
});

test('실데이터: 두 번 변환한 문자열이 같고 커밋본과 같다', () => {
  assert.equal(convertTalk(TALK_DIR), text);
  assert.equal(fs.readFileSync(COMMITTED, 'utf8'), text);
});

test('CLI: 인자로 받은 경로에 변환 결과를 쓴다', () => {
  const dir = makeDir({ '포졸-1': '안녕\n응답\n' });
  const outFile = path.join(makeDir({}), 'nested/talk.json');
  execFileSync(process.execPath, [path.join(__dirname, 'convertTalk.js'), dir, outFile]);
  assert.equal(fs.readFileSync(outFile, 'utf8'), convertTalk(dir));
});
