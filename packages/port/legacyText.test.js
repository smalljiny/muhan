'use strict';
/*
 * 원본 글 정리(cleanLegacyText) 테스트 (node:test).
 * 앞쪽은 순수 함수의 규칙, 뒤쪽은 실제 legacy/muhan을 임시 디렉터리에 1회 변환한 산출물을 본다.
 * 입력은 모두 원본 데이터의 글이거나 규칙 하나만 드러내는 최소 글이다.
 */
const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { convert } = require('./convertWorld.js');
const { cleanLegacyText } = require('./legacyText.js');

const ROOT = path.join(__dirname, '../../legacy/muhan');
const ESC = '\u001B';

function assertCases(cases) {
  for (const [input, expected] of cases) {
    assert.equal(cleanLegacyText(input), expected, `입력 ${JSON.stringify(input)}`);
  }
}

describe('cleanLegacyText', () => {
  test('원본 이름의 백스페이스를 화면에 보이던 글자로 푼다', () => {
    assertCases([
      ['안개유련\b\b령', '안개유령'],
      ['말하 \b는 나무', '말하는 나무'],
      ['백금 용 \b의 반지', '백금 용의 반지'],
      ['KE\b.E.Y 게시판', 'K.E.Y 게시판'],
      ['r\b게시판', '게시판'],
      ['태양신이 \b\b\b의 창', '태양신의 창'],
      ['회\b\b용사의 회의실', '용사의 회의실'],
      ['혼동\b\b돈의 땅 광장', '혼돈의 땅 광장'],
    ]);
  });

  test('ANSI 제어열을 통째로 지우고 공백은 다듬지 않는다', () => {
    assertCases([
      [`${ESC}[s${ESC}[33m노랑 ${ESC}[32m사탕${ESC}[m${ESC}[u`, '노랑 사탕'],
      [`${ESC}[s${ESC}[31m빨강 ${ESC}[32m사탕${ESC}[m${ESC}[u`, '빨강 사탕'],
      [`${ESC}[s${ESC}[34m파랑 ${ESC}[32m사탕${ESC}[m${ESC}[u`, '파랑 사탕'],
      [`${ESC}[1;31m 여보 ${ESC}[m`, ' 여보 '],
    ]);
  });

  test('특이한 모양도 칸 단위로 푼다', () => {
    assertCases([
      ['프ㅏ\bㅌ\b\b\b타하', '프타하'],
      ['오지\b마\b\b\b지마라', '오지마라'],
      ['결\b\b\b\b\b야한용과', '야한용과'],
      ['입구\n\b청사화의', '입구\n청사화의'],
      ['공룔\\\b\b\b룡', '공룡\\'],
    ]);
  });

  test('끝에 남은 백스페이스는 앞 글자를 지우지 않는다', () => {
    assertCases([
      ['어떤 무기든 말만 하게..\b', '어떤 무기든 말만 하게..'],
      ['강철 \b', '강철 '],
    ]);
  });

  test('반쪽만 덮인 한글의 나머지 칸은 공백이 된다', () => {
    assertCases([
      ['가\b\ba', 'a '],
      ['가\ba', ' a'],
    ]);
  });

  test('결과가 비면 공백 한 칸을 돌려준다', () => {
    assertCases([
      ['\b', ' '],
      [`${ESC}[m`, ' '],
    ]);
  });

  test('줄바꿈을 남기고 백스페이스는 줄마다 첫 칸에서 멈춘다', () => {
    assertCases([['첫줄\n가\b\b\b\b\b나\n\n끝\b\b말', '첫줄\n나\n\n말']]);
  });

  test('줄바꿈 밖의 제어 문자를 지운다', () => {
    assertCases([
      ['있습니다\u001E\u0010.\n다음', '있습니다.\n다음'],
      ['첫줄\r\n둘째', '첫줄\n둘째'],
      ['가\u0010\b\b나', '나'],
    ]);
  });

  test('지울 제어 문자가 없는 글은 그대로 돌려준다', () => {
    for (const text of ['', ' ', '안개유령', '첫줄\n둘째\n', '[31m', '깨진\uFFFD글', '가\u200B나']) {
      assert.equal(cleanLegacyText(text), text);
    }
  });

  test('다른 글자를 정리할 때도 U+FFFD와 서식 문자를 남긴다', () => {
    assertCases([['\uFFFD\u200B가\b\b나', '\uFFFD\u200B나']]);
  });
});

describe('변환 산출물', () => {
  let dir;
  let creatures;
  let objects;
  let rooms;

  before(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muhan-text-'));
    convert(ROOT, dir, false);
    const read = (name) => JSON.parse(fs.readFileSync(path.join(dir, name)));
    creatures = read('creatures.json');
    objects = read('objects.json');
    rooms = read('rooms.json');
  });

  after(() => {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  const nameById = (list, id) => list.find((e) => e.id === id)?.name;
  const roomByNum = (num) => rooms.find((r) => r.rom_num === num);

  /** 줄바꿈 밖의 제어 문자가 든 문자열의 위치를 모은다. */
  function findControls(value, at) {
    if (typeof value === 'string') return /\p{Cc}/u.test(value.replaceAll('\n', '')) ? [at] : [];
    if (value === null || typeof value !== 'object') return [];
    return Object.entries(value).flatMap(([key, child]) => findControls(child, `${at}.${key}`));
  }

  test('모든 문자열에 줄바꿈 밖의 제어 문자가 없다', () => {
    assert.ok(creatures.length > 0 && objects.length > 0 && rooms.length > 0);
    assert.deepEqual(findControls(creatures, 'creatures'), []);
    assert.deepEqual(findControls(objects, 'objects'), []);
    assert.deepEqual(findControls(rooms, 'rooms'), []);
  });

  test('생물·물건·방 이름이 원본 화면과 같다', () => {
    assert.equal(nameById(creatures, 707), '안개유령');
    assert.equal(nameById(creatures, 746), '말하는 나무');
    assert.equal(nameById(objects, 520), '백금 용의 반지');
    assert.equal(nameById(objects, 562), 'K.E.Y 게시판');
    assert.equal(nameById(objects, 820), '게시판');
    assert.equal(roomByNum(3315).name, '용사의 회의실');
    assert.equal(roomByNum(3615).name, '혼돈의 땅 광장');
  });

  test('상자 속 물건 이름도 정리한다', () => {
    const boxed = (num) => roomByNum(num).items[0].contains.map((o) => o.name);
    assert.equal(boxed(3226)[0], '노랑 사탕');
    assert.deepEqual(boxed(3465).slice(0, 3), ['빨강 사탕', '노랑 사탕', '파랑 사탕']);
    assert.equal(boxed(3415)[0], ' ');
    assert.ok(boxed(3452).includes('태양신의 창'));
  });

  test('방 설명의 줄바꿈은 남는다', () => {
    assert.ok(roomByNum(6076).long_desc.includes('숲속입니다.\n북쪽으로는'));
  });
});
