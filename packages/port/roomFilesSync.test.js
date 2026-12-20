'use strict';
/*
 * 방별 방 파일(rooms/r#####.json)과 번들 rooms.json의 일치 가드 테스트 (node:test).
 *
 * 변환기 산출물의 일부만 커밋하면 방별 파일과 번들이 어긋난다(PR #287 → #289).
 * 픽스처는 임시 디렉터리에 rooms.json과 rooms/r#####.json을 직접 써서 만든다.
 * 마지막 테스트는 커밋된 data/world를 읽기만 하는 실데이터 가드다.
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { findRoomFileMismatches, formatRoomFileMismatches } = require('./roomFilesSync.js');

const REGEN_COMMAND = 'node packages/port/convertWorld.js legacy/muhan data/world';
const WORLD_DIR = path.join(__dirname, '../../data/world');

let base;

before(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'muhan-roomsync-'));
});

after(() => {
  if (base) fs.rmSync(base, { recursive: true, force: true });
});

// 방 하나: 몬스터 carry 포함
function room(id) {
  return {
    id,
    name: `방 ${id}`,
    exits: [{ dir: 'north', to: id + 1 }],
    monsters: [{ id: 100 + id, name: '도깨비', carry: [1, 2, 0, 0, 0, 0, 0, 0, 0, 0] }],
  };
}

function fileName(id) {
  return `r${String(id).padStart(5, '0')}.json`;
}

// 번들 방 목록과 방별 파일 목록(내용은 문자열 그대로 쓸 수 있게 받는다)으로 world 디렉터리를 만든다
function makeWorld(bundleRooms, files) {
  const dir = fs.mkdtempSync(path.join(base, 'w-'));
  fs.mkdirSync(path.join(dir, 'rooms'));
  fs.writeFileSync(path.join(dir, 'rooms.json'), JSON.stringify(bundleRooms));
  for (const [name, content] of Object.entries(files)) {
    const text = typeof content === 'string' ? content : JSON.stringify(content);
    fs.writeFileSync(path.join(dir, 'rooms', name), text);
  }
  return dir;
}

function filesFor(rooms) {
  return Object.fromEntries(rooms.map((r) => [fileName(r.id), r]));
}

// 기대 결과: 지정하지 않은 분류는 빈 배열
function expected(fields) {
  return {
    differing: [],
    onlyInFiles: [],
    onlyInBundle: [],
    nameMismatches: [],
    duplicateFileIds: [],
    duplicateBundleIds: [],
    ...fields,
  };
}

test('(a) 방별 파일과 번들이 같으면 어긋남이 없다', () => {
  const rooms = [room(0), room(1), room(2)];
  const result = findRoomFileMismatches(makeWorld(rooms, filesFor(rooms)));
  assert.deepEqual(result, expected({ fileCount: 3, bundleCount: 3 }));
});

test('(b) 키 순서만 다르면 어긋남이 없다 (파싱 뒤 깊은 비교)', () => {
  const rooms = [room(0), room(1)];
  const r1 = room(1);
  const reordered = {
    monsters: r1.monsters.map((m) => ({ carry: m.carry, name: m.name, id: m.id })),
    exits: r1.exits.map((e) => ({ to: e.to, dir: e.dir })),
    name: r1.name,
    id: r1.id,
  };
  const result = findRoomFileMismatches(
    makeWorld(rooms, { ...filesFor(rooms), [fileName(1)]: reordered }),
  );
  assert.deepEqual(result, expected({ fileCount: 2, bundleCount: 2 }));
});

test('(c) 방 몬스터 carry가 빠진 방별 파일은 differing에 그 id가 들어간다', () => {
  const rooms = [room(0), room(1), room(2)];
  const files = filesFor(rooms);
  const stale = room(2);
  delete stale.monsters[0].carry;
  files[fileName(2)] = stale;
  const result = findRoomFileMismatches(makeWorld(rooms, files));
  assert.deepEqual(result, expected({ differing: [2], fileCount: 3, bundleCount: 3 }));
});

test('(d) 방별 파일에만 있는 방은 onlyInFiles에 들어가고 개수가 어긋난다', () => {
  const rooms = [room(0), room(1)];
  const files = filesFor([...rooms, room(7)]);
  const result = findRoomFileMismatches(makeWorld(rooms, files));
  assert.deepEqual(result, expected({ onlyInFiles: [7], fileCount: 3, bundleCount: 2 }));
  // 한쪽에만 있는 방이 있으면 실패로 판정한다
  assert.notEqual(result.fileCount, result.bundleCount);
});

test('(e) 번들에만 있는 방은 onlyInBundle에 오름차순으로 들어가고 개수가 어긋난다', () => {
  const rooms = [room(0), room(5), room(1), room(3)];
  const files = filesFor([room(0), room(1)]);
  const result = findRoomFileMismatches(makeWorld(rooms, files));
  assert.deepEqual(result, expected({ onlyInBundle: [3, 5], fileCount: 2, bundleCount: 4 }));
  assert.notEqual(result.fileCount, result.bundleCount);
});

test('(f) r#####.json 패턴이 아닌 파일은 무시한다', () => {
  const rooms = [room(0), room(1)];
  const files = filesFor(rooms);
  files['README.md'] = '방별 파일 설명';
  files['r1.json'] = room(9);
  files['r000010.json'] = room(10);
  files['x00011.json'] = room(11);
  files['r00012.json.bak'] = '깨진 백업';
  const result = findRoomFileMismatches(makeWorld(rooms, files));
  assert.deepEqual(result, expected({ fileCount: 2, bundleCount: 2 }));
});

test('(g) 파일명과 안의 id가 다른 방별 파일은 nameMismatches에 파일명과 id가 들어간다', () => {
  const rooms = [room(6), room(7)];
  const result = findRoomFileMismatches(makeWorld(rooms, { [fileName(6)]: room(7) }));
  assert.deepEqual(
    result,
    expected({
      nameMismatches: [{ file: 'r00006.json', id: 7 }],
      onlyInBundle: [6],
      fileCount: 1,
      bundleCount: 2,
    }),
  );
});

test('(h) 둘 이상의 방별 파일에 나오는 id는 duplicateFileIds에 들어간다', () => {
  const rooms = [room(1), room(2)];
  const files = { [fileName(1)]: room(1), [fileName(2)]: room(1) };
  const result = findRoomFileMismatches(makeWorld(rooms, files));
  assert.deepEqual(
    result,
    expected({
      nameMismatches: [{ file: 'r00002.json', id: 1 }],
      duplicateFileIds: [1],
      onlyInBundle: [2],
      fileCount: 2,
      bundleCount: 2,
    }),
  );
});

test('(i) 번들 안에 둘 이상 나오는 id는 duplicateBundleIds에 들어가고 bundleCount는 합치기 전 길이다', () => {
  const rooms = [room(3), room(3)];
  const result = findRoomFileMismatches(makeWorld(rooms, filesFor([room(3)])));
  assert.deepEqual(result, expected({ duplicateBundleIds: [3], fileCount: 1, bundleCount: 2 }));
});

test('(j) 두 방별 파일의 내용이 맞바뀌면 다른 분류 없이 nameMismatches만 잡는다', () => {
  const rooms = [room(6), room(7)];
  const files = { [fileName(6)]: room(7), [fileName(7)]: room(6) };
  const result = findRoomFileMismatches(makeWorld(rooms, files));
  assert.deepEqual(
    result,
    expected({
      nameMismatches: [
        { file: 'r00006.json', id: 7 },
        { file: 'r00007.json', id: 6 },
      ],
      fileCount: 2,
      bundleCount: 2,
    }),
  );
});

test('(k) 같은 id 방별 파일 여럿이 번들에 없거나 번들과 다르면 그 id를 한 번만 싣는다', () => {
  const stale = room(1);
  stale.name = '낡은 방';
  const files = {
    [fileName(1)]: stale,
    [fileName(2)]: stale,
    [fileName(8)]: room(9),
    [fileName(9)]: room(9),
  };
  const result = findRoomFileMismatches(makeWorld([room(1)], files));
  assert.deepEqual(
    result,
    expected({
      differing: [1],
      onlyInFiles: [9],
      nameMismatches: [
        { file: 'r00002.json', id: 1 },
        { file: 'r00008.json', id: 9 },
      ],
      duplicateFileIds: [1, 9],
      fileCount: 4,
      bundleCount: 1,
    }),
  );
});

test('어긋남 메시지는 어긋난 방 id와 재생성 명령을 담는다', () => {
  const message = formatRoomFileMismatches(
    expected({
      differing: [12, 345],
      onlyInFiles: [678],
      onlyInBundle: [901],
      fileCount: 3,
      bundleCount: 3,
    }),
  );
  for (const id of ['12', '345', '678', '901']) {
    assert.ok(message.includes(id), `메시지에 방 id ${id}가 있어야 한다: ${message}`);
  }
  assert.ok(message.includes(REGEN_COMMAND), `메시지에 재생성 명령이 있어야 한다: ${message}`);
});

test('어긋남 메시지는 분류마다 앞 20개 id와 총 개수만 싣는다', () => {
  const many = Array.from({ length: 25 }, (_, i) => 1000 + i);
  const message = formatRoomFileMismatches(
    expected({ differing: many, fileCount: 25, bundleCount: 25 }),
  );
  assert.ok(message.includes('1019'), '20번째 id는 싣는다');
  assert.ok(!message.includes('1020'), '21번째 id부터는 싣지 않는다');
  assert.ok(message.includes('25'), '총 개수를 싣는다');
  assert.ok(message.includes(REGEN_COMMAND));
});

test('어긋남 메시지는 새 분류가 빠진 입력도 빈 분류로 다룬다', () => {
  const message = formatRoomFileMismatches({
    differing: [12],
    onlyInFiles: [],
    onlyInBundle: [],
    fileCount: 1,
    bundleCount: 1,
  });
  assert.equal(typeof message, 'string');
  assert.ok(message.includes('12'));
  assert.ok(message.includes(REGEN_COMMAND));
});

test('어긋남 메시지는 이름 불일치 파일명·id와 중복 id를 싣는다', () => {
  const message = formatRoomFileMismatches(
    expected({
      nameMismatches: [{ file: 'r00006.json', id: 7 }],
      duplicateFileIds: [11],
      duplicateBundleIds: [22],
      fileCount: 2,
      bundleCount: 2,
    }),
  );
  for (const part of ['r00006.json(id 7)', '11', '22', REGEN_COMMAND]) {
    assert.ok(message.includes(part), `메시지에 ${part}가 있어야 한다: ${message}`);
  }
});

test('실데이터: 커밋된 data/world의 방별 파일이 번들 rooms.json과 일치한다', () => {
  const result = findRoomFileMismatches(WORLD_DIR);
  const message = formatRoomFileMismatches(result);
  assert.deepEqual(result.differing, [], message);
  assert.deepEqual(result.onlyInFiles, [], message);
  assert.deepEqual(result.onlyInBundle, [], message);
  assert.deepEqual(result.nameMismatches, [], message);
  assert.deepEqual(result.duplicateFileIds, [], message);
  assert.deepEqual(result.duplicateBundleIds, [], message);
  assert.equal(result.fileCount, result.bundleCount, message);
});
