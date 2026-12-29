'use strict';
/*
 * 커밋된 지역 배치 파일(data/world/map.json)의 검사 (node:test).
 *
 * rooms.json이나 map-overrides.json만 고치고 배치를 다시 만들지 않으면 둘이 어긋난다.
 * 임시 디렉터리에 쓰는 테스트 하나를 빼면 data/world를 읽기만 한다.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { findWorldMapMismatch, writeWorldMap } = require('./buildWorldMap.js');
const { isSecretExit, partitionWorld } = require('./worldRegions.js');

const REGEN_COMMAND = 'node packages/port/buildWorldMap.js';
const WORLD_DIR = path.join(__dirname, '../../data/world');
const XINVIS_BIT = 2;

const readWorldFile = (name) => JSON.parse(fs.readFileSync(path.join(WORLD_DIR, name), 'utf8'));
const rooms = readWorldFile('rooms.json');
const roomById = new Map(rooms.map((r) => [r.id, r]));
const { regions } = readWorldFile('map.json');
const regionOf = (id) => regions.find((r) => r.rooms.some((x) => x.id === id));
const exitOf = (marker) =>
  roomById.get(marker.room).exits.find((e) => e.name === marker.exit && e.room === marker.to);

test('커밋된 map.json이 다시 만든 결과와 같다', () => {
  const mismatch = findWorldMapMismatch(WORLD_DIR);
  assert.equal(mismatch, null, mismatch ?? '');
});

test('map.json이 없거나 다시 만든 결과와 다르면 다시 만드는 명령을 알린다', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muhan-worldmap-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const name of ['rooms.json', 'map-overrides.json']) {
    fs.copyFileSync(path.join(WORLD_DIR, name), path.join(dir, name));
  }
  assert.ok(findWorldMapMismatch(dir).includes(REGEN_COMMAND));

  writeWorldMap(dir);
  assert.equal(findWorldMapMismatch(dir), null);

  const mapFile = path.join(dir, 'map.json');
  fs.appendFileSync(mapFile, '남은 줄');
  assert.ok(findWorldMapMismatch(dir).includes('남은 줄'));
  writeWorldMap(dir);
  fs.writeFileSync(mapFile, fs.readFileSync(mapFile, 'utf8').replace('상가 1층', '광장'));
  const message = findWorldMapMismatch(dir);
  assert.ok(message.includes(REGEN_COMMAND), message);
  assert.ok(message.includes('광장') && message.includes('상가 1층'), message);
});

test('지역은 306개, 방 2개 이상인 지역은 160개, 가장 큰 지역은 106방이다', () => {
  const sizes = regions.map((r) => r.rooms.length);
  assert.equal(sizes.length, 306);
  assert.equal(sizes.filter((n) => n >= 2).length, 160);
  assert.equal(Math.max(...sizes), 106);
  assert.deepEqual(regions.map((r) => r.id), regions.map((_, i) => i));
});

test('모든 방이 지역 하나에만 놓인다', () => {
  const placed = regions.flatMap((r) => r.rooms.map((x) => x.id));
  assert.equal(placed.length, rooms.length);
  assert.deepEqual(
    placed.sort((a, b) => a - b),
    rooms.map((r) => r.id).sort((a, b) => a - b),
  );
});

test('한 지역 안에서 방과 출구 표의 자리가 겹치지 않는다', () => {
  for (const region of regions) {
    const cells = [...region.rooms, ...region.exitMarkers].map(({ x, y }) => `${x},${y}`);
    assert.equal(new Set(cells).size, cells.length, `지역 ${region.id} ${region.name}`);
  }
});

test('처음부터 보이는 지역은 6개이고 모두 121방이다', () => {
  const visible = regions.filter((r) => r.initiallyVisible);
  assert.equal(visible.length, 6);
  assert.equal(visible.reduce((sum, r) => sum + r.rooms.length, 0), 121);
  for (const id of [1001, 1014, 1033, 1052, 1070, 49]) {
    assert.equal(regionOf(id).initiallyVisible, true, `방 ${id}`);
  }
});

test('고친 이름은 3개이고 나머지 지역은 자동 이름을 쓴다', () => {
  assert.equal(regionOf(1001).name, '상가 1층');
  assert.equal(regionOf(49).name, '마을 거리');
  assert.equal(regionOf(1070).name, '본관 지하 1층');
  assert.equal(regionOf(1014).name, '본관 2층');
  assert.equal(regionOf(1033).name, '본관 3층');
  assert.equal(regionOf(1052).name, '본관 4층');

  const automatic = partitionWorld(roomById).regions.map((r) => r.name);
  const renamed = regions.filter((r) => r.name !== automatic[r.id]).map((r) => r.name);
  assert.deepEqual(renamed.sort(), ['마을 거리', '본관 지하 1층', '상가 1층']);
});

test('비밀 출구의 표는 없고, 다른 지역으로 가는 나머지 출구는 투명 출구까지 모두 있다', () => {
  const markers = regions.flatMap((r) => r.exitMarkers);
  assert.equal(markers.filter((m) => isSecretExit(exitOf(m))).length, 0);
  assert.equal(markers.filter((m) => exitOf(m).flags[0] & XINVIS_BIT).length, 1);

  const regionIdOf = new Map(regions.flatMap((r) => r.rooms.map((x) => [x.id, r.id])));
  const leaving = rooms.flatMap((r) =>
    r.exits.filter(
      (e) =>
        regionIdOf.has(e.room) &&
        regionIdOf.get(e.room) !== regionIdOf.get(r.id) &&
        !isSecretExit(e),
    ),
  );
  assert.equal(markers.length, leaving.length);
});
