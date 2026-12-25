'use strict';
/*
 * convertHelp 테스트 (node:test).
 * 실제 legacy/muhan/help 변환 결과의 문서 수·줄 수·CR·탭·결정성·커밋본 일치와
 * 임시 디렉터리 픽스처로 CR·마지막 빈 조각 처리, 잘못된 EUC-KR 바이트 거부를 본다.
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { convertHelp } = require('./convertHelp.js');

const HELP_DIR = path.join(__dirname, '../../legacy/muhan/help');
const COMMITTED = path.join(__dirname, '../../data/help/help.json');

// shared protocol/helpDocs.ts의 HELP_LINES_MAX·HELP_LINE_LENGTH_MAX와 같은 값
// (CommonJS 패키지라 TS를 import하지 않는다).
const HELP_LINES_MAX = 200;
const HELP_LINE_LENGTH_MAX = 200;

let text;
let help;

before(() => {
  text = convertHelp(HELP_DIR);
  help = JSON.parse(text);
});

function allDocs(h) {
  return [
    h.welcome,
    h.index,
    h.spells,
    h.policy,
    ...Object.values(h.commands),
    ...Object.values(h.spellDocs),
  ];
}

test('최상위 키 집합과 순서가 스펙 §3.2와 같다', () => {
  assert.deepEqual(Object.keys(help), [
    'generatedFrom',
    'encoding',
    'welcome',
    'index',
    'spells',
    'policy',
    'commands',
    'spellDocs',
  ]);
  assert.equal(help.generatedFrom, 'legacy/muhan/help');
  assert.equal(help.encoding, 'EUC-KR→UTF-8');
});

test('문서 수: commands 145, spellDocs 53, 단일 문서 4', () => {
  assert.equal(Object.keys(help.commands).length, 145);
  assert.equal(Object.keys(help.spellDocs).length, 53);
  for (const k of ['welcome', 'index', 'spells', 'policy']) {
    assert.ok(Array.isArray(help[k]), `${k}는 줄 배열이어야 한다`);
    assert.ok(help[k].length > 0, `${k}는 비어 있지 않아야 한다`);
  }
});

test('줄 수: welcome 121, commands["120"] 147', () => {
  assert.equal(help.welcome.length, 121);
  assert.equal(help.commands['120'].length, 147);
});

test('commands·spellDocs 키는 숫자 오름차순이다', () => {
  for (const group of [help.commands, help.spellDocs]) {
    const keys = Object.keys(group);
    const sorted = [...keys].sort((a, b) => Number(a) - Number(b));
    assert.deepEqual(keys, sorted);
    for (const k of keys) assert.match(k, /^(0|[1-9][0-9]*)$/);
  }
});

test('help.137·138·139·143에서 온 줄에 CR이 없다', () => {
  for (const k of ['137', '138', '139', '143']) {
    assert.ok(help.commands[k], `commands[${k}]가 있어야 한다`);
    for (const line of help.commands[k]) assert.ok(!line.includes('\r'));
  }
});

test('어떤 줄에도 CR·U+FFFD가 없다', () => {
  for (const doc of allDocs(help)) {
    for (const line of doc) {
      assert.ok(!line.includes('\r'));
      assert.ok(!line.includes('\uFFFD'));
    }
  }
});

test('탭이 보존된다 (최소 한 문서에 탭이 있다)', () => {
  assert.ok(allDocs(help).some((doc) => doc.some((line) => line.includes('\t'))));
});

test('모든 문서 ≤ HELP_LINES_MAX줄, 모든 줄 ≤ HELP_LINE_LENGTH_MAX자', () => {
  for (const doc of allDocs(help)) {
    assert.ok(doc.length <= HELP_LINES_MAX);
    for (const line of doc) assert.ok(line.length <= HELP_LINE_LENGTH_MAX);
  }
});

test('범위 밖 파일(dmhelp·welcome.sav·help109.bak 등) 내용이 들어가지 않는다', () => {
  const names = fs.readdirSync(HELP_DIR);
  const helpNos = names.filter((n) => /^help\.[0-9]+$/.test(n)).map((n) => n.slice(5));
  const spellNos = names.filter((n) => /^spell\.[0-9]+$/.test(n)).map((n) => n.slice(6));
  assert.deepEqual(
    Object.keys(help.commands),
    helpNos.map(Number).sort((a, b) => a - b).map(String),
  );
  assert.deepEqual(
    Object.keys(help.spellDocs),
    spellNos.map(Number).sort((a, b) => a - b).map(String),
  );
});

test('출력은 JSON.stringify(value, null, 2) + 줄바꿈이다', () => {
  assert.equal(text, JSON.stringify(help, null, 2) + '\n');
});

test('결정성: 두 번 변환한 문자열이 같다', () => {
  assert.equal(convertHelp(HELP_DIR), text);
});

test('커밋본 data/help/help.json과 같다', () => {
  assert.equal(fs.readFileSync(COMMITTED, 'utf8'), text);
});

// --- 임시 디렉터리 픽스처 ---

const EUC_KR_HAN = Buffer.from([0xc7, 0xd1]); // '한'

const fixtureDirs = [];
after(() => {
  for (const dir of fixtureDirs) fs.rmSync(dir, { recursive: true, force: true });
});

function makeFixture(extra) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muhan-help-'));
  fixtureDirs.push(dir);
  const files = {
    welcome: Buffer.concat([EUC_KR_HAN, Buffer.from('\r\n\r\n\tb  \r\n')]),
    helpfile: Buffer.from('idx\n'),
    spellfile: Buffer.from('sp\n\n'),
    policy: Buffer.from('po'),
    'help.10': Buffer.from('ten\n'),
    'help.2': Buffer.from('two\r\n'),
    'spell.0': Buffer.from('zero\n'),
    dmhelp: Buffer.from('dm\n'),
    'welcome.sav': Buffer.from('sav\n'),
    'help109.bak': Buffer.from('bak\n'),
    'help.3.bak': Buffer.from('bak\n'),
    ...extra,
  };
  for (const [name, buf] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), buf);
  return dir;
}

test('픽스처: CR 제거·마지막 빈 조각 하나만 버림·탭·줄 끝 공백·빈 줄 보존', () => {
  const h = JSON.parse(convertHelp(makeFixture()));
  assert.deepEqual(h.welcome, ['한', '', '\tb  ']);
  assert.deepEqual(h.index, ['idx']);
  assert.deepEqual(h.spells, ['sp', '']);
  assert.deepEqual(h.policy, ['po']);
});

test('픽스처: 대상 파일만 읽고 키는 숫자 오름차순이다', () => {
  const h = JSON.parse(convertHelp(makeFixture()));
  assert.deepEqual(Object.keys(h.commands), ['2', '10']);
  assert.deepEqual(h.commands['2'], ['two']);
  assert.deepEqual(Object.keys(h.spellDocs), ['0']);
  const json = JSON.stringify(h);
  for (const word of ['dm', 'sav', 'bak']) assert.ok(!json.includes(word));
});

test('픽스처: 잘못된 EUC-KR 바이트면 변환이 throw한다', () => {
  const dir = makeFixture({ 'help.5': Buffer.from([0x41, 0xff, 0xff, 0x0a]) });
  assert.throws(() => convertHelp(dir));
});

test('픽스처: 같은 번호의 문서가 둘이면 변환이 throw한다', () => {
  const dir = makeFixture({ 'help.02': Buffer.from('dup\n') });
  assert.throws(() => convertHelp(dir), /duplicate help number 2/);
});
