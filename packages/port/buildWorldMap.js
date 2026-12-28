'use strict';
/*
 * 지역 배치 파일(data/world/map.json)을 만든다.
 *
 * 입력: rooms.json(방과 출구), map-overrides.json(사람이 정한 지역 이름과 방의 자리)
 * 실행(저장소 루트): node packages/port/buildWorldMap.js
 *
 * 고칠 지역은 순번이 아니라 그 지역에 속한 방 번호로 가리킨다. 순번은 방을 더하면 바뀐다.
 * 비밀 출구(XSECRT, XNOSEE)의 표는 자리만 비워 두고 파일에 적지 않는다.
 * 투명 출구(XINVIS)는 적는다. 보는 사람에 따라 서버가 가른다.
 */
const fs = require('fs');
const path = require('path');
const { isSecretExit, partitionWorld } = require('./worldRegions.js');

const WORLD_DIR = path.join(__dirname, '../../data/world');
const MAP_FILE = 'map.json';
const REGEN_COMMAND = 'node packages/port/buildWorldMap.js';
// 이 방들이 속한 지역은 처음부터 보인다: 상가 1층, 본관 2층·3층·4층·지하 1층, 마을 거리
const INITIALLY_VISIBLE_ROOMS = [1001, 1014, 1033, 1052, 1070, 49];

// 고침 파일의 배열과 항목이 가질 수 있는 키
const OVERRIDE_KEYS = { names: ['room', 'name'], positions: ['room', 'x', 'y'] };

const byId = (a, b) => a.id - b.id;

function assertRoomExists(rooms, roomId, where) {
  if (!rooms.has(roomId)) throw new Error(`${where}이 없는 방을 가리킨다: ${roomId}`);
}

// 오타 난 키를 조용히 넘기면 고친 값이 왜 안 쓰였는지 알 수 없다
function assertKnownKeys(value, allowed, where) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${where}이 객체가 아니다: ${JSON.stringify(value)}`);
  }
  const unknown = Object.keys(value).filter((key) => !allowed.includes(key));
  if (unknown.length) throw new Error(`${where}에 모르는 키가 있다: ${unknown.join(', ')}`);
}

function assertOverridesShape(overrides) {
  assertKnownKeys(overrides, Object.keys(OVERRIDE_KEYS), '고침 파일의 내용');
  for (const [key, itemKeys] of Object.entries(OVERRIDE_KEYS)) {
    if (!Array.isArray(overrides[key])) {
      throw new Error(`고침 파일에 ${key} 배열이 있어야 한다`);
    }
    for (const item of overrides[key]) assertKnownKeys(item, itemKeys, `고침 파일의 ${key} 항목`);
  }
}

/** 고침 파일의 names 항목을 지역 번호로 찾을 수 있게 바꾼다. */
function resolveNames(rooms, regionOf, names) {
  const byRegion = new Map();
  for (const { room, name } of names) {
    assertRoomExists(rooms, room, '고침 파일의 names');
    if (typeof name !== 'string' || !name.trim()) {
      throw new Error(`고침 파일의 이름이 비어 있다: 방 ${room}`);
    }
    const region = regionOf.get(room);
    const earlier = byRegion.get(region);
    if (earlier) {
      throw new Error(
        `고침 파일이 한 지역의 이름을 두 번 고친다: 방 ${earlier.room} '${earlier.name}', 방 ${room} '${name}'`,
      );
    }
    byRegion.set(region, { room, name: name.trim() });
  }
  return byRegion;
}

/** 이름이 같은 지역이 있으면 지역 목록에서 가릴 수 없으므로 실패한다. */
function assertUniqueNames(regions) {
  const seen = new Set();
  for (const { name } of regions) {
    if (seen.has(name)) throw new Error(`이름이 같은 지역이 있다: '${name}'`);
    seen.add(name);
  }
}

/** 고침 파일의 자리를 방 번호로 찾을 수 있게 바꾼다. */
function resolvePositions(rooms, positions) {
  const byRoom = new Map();
  for (const { room, x, y } of positions) {
    assertRoomExists(rooms, room, '고침 파일의 positions');
    if (!Number.isInteger(x) || !Number.isInteger(y)) {
      throw new Error(`고침 파일의 자리는 정수여야 한다: 방 ${room}`);
    }
    if (byRoom.has(room)) throw new Error(`고침 파일이 방의 자리를 두 번 고친다: 방 ${room}`);
    byRoom.set(room, [x, y]);
  }
  return byRoom;
}

/** 옮긴 방이 같은 지역의 다른 방이나 출구 표와 같은 칸에 있으면 실패한다. */
function assertMovedRoomsFit({ rooms, exitMarkers }, moved) {
  const others = [
    ...rooms.map((r) => ({ ...r, label: `방 ${r.id}` })),
    ...exitMarkers.map((m) => ({ x: m.x, y: m.y, label: `방 ${m.room}의 출구 '${m.exit}' 표` })),
  ];
  for (const { id, x, y } of rooms) {
    if (!moved.has(id)) continue;
    const other = others.find((o) => o.id !== id && o.x === x && o.y === y);
    if (other) {
      throw new Error(`고침 파일이 옮긴 방 ${id}의 자리 (${x}, ${y})가 ${other.label}와(과) 겹친다`);
    }
  }
}

/**
 * 방 목록과 고침 파일로 배치를 만든다. 파일은 읽거나 쓰지 않는다.
 * @param {object[]} roomList rooms.json의 배열
 * @param {{names: {room: number, name: string}[], positions: {room: number, x: number, y: number}[]}} overrides
 * @param {number[]} [initiallyVisibleRooms] 처음부터 보이는 지역을 가리키는 방 번호
 * @returns {{regions: {id: number, name: string, initiallyVisible: boolean,
 *   rooms: {id: number, x: number, y: number}[],
 *   exitMarkers: {room: number, exit: string, to: number, x: number, y: number}[]}[]}}
 */
function buildWorldMap(roomList, overrides, initiallyVisibleRooms = INITIALLY_VISIBLE_ROOMS) {
  assertOverridesShape(overrides);
  const rooms = new Map(roomList.map((r) => [r.id, r]));
  const { regions, regionOf, positionOf } = partitionWorld(rooms);
  const names = resolveNames(rooms, regionOf, overrides.names);
  const moved = resolvePositions(rooms, overrides.positions);
  for (const id of initiallyVisibleRooms) {
    assertRoomExists(rooms, id, '처음부터 보이는 지역의 목록');
  }
  const visible = new Set(initiallyVisibleRooms.map((id) => regionOf.get(id)));

  const built = regions.map(({ name, roomIds, markers }, id) => ({
    id,
    name: names.get(id)?.name ?? name,
    initiallyVisible: visible.has(id),
    rooms: roomIds
      .map((roomId) => {
        const [x, y] = moved.get(roomId) ?? positionOf.get(roomId);
        return { id: roomId, x, y };
      })
      .sort(byId),
    exitMarkers: markers
      .filter(({ exit }) => !isSecretExit(exit))
      .map(({ roomId, exit, x, y }) => ({ room: roomId, exit: exit.name, to: exit.room, x, y }))
      .sort((a, b) => a.room - b.room),
  }));
  for (const region of built) assertMovedRoomsFit(region, moved);
  assertUniqueNames(built);
  return { regions: built };
}

// 항목마다 한 줄인 배열. 방 하나가 바뀌면 git diff에 한 줄만 나온다
function formatRows(rows, indent) {
  if (!rows.length) return '[]';
  const lines = rows.map((row) => `${indent}  ${JSON.stringify(row)}`);
  return `[\n${lines.join(',\n')}\n${indent}]`;
}

function formatRegion({ id, name, initiallyVisible, rooms, exitMarkers }) {
  return [
    '    {',
    `      "id": ${id},`,
    `      "name": ${JSON.stringify(name)},`,
    `      "initiallyVisible": ${initiallyVisible},`,
    `      "rooms": ${formatRows(rooms, '      ')},`,
    `      "exitMarkers": ${formatRows(exitMarkers, '      ')}`,
    '    }',
  ].join('\n');
}

/** 배치를 파일에 쓸 글로 바꾼다. */
function formatWorldMap({ regions }) {
  return `{\n  "regions": [\n${regions.map(formatRegion).join(',\n')}\n  ]\n}\n`;
}

function renderWorldMap(worldDir) {
  const readJson = (name) => JSON.parse(fs.readFileSync(path.join(worldDir, name), 'utf8'));
  return formatWorldMap(buildWorldMap(readJson('rooms.json'), readJson('map-overrides.json')));
}

/** worldDir의 rooms.json과 map-overrides.json으로 map.json을 쓴다. */
function writeWorldMap(worldDir) {
  fs.writeFileSync(path.join(worldDir, MAP_FILE), renderWorldMap(worldDir));
}

/**
 * worldDir의 map.json이 다시 만든 결과와 같은지 본다.
 * @returns {string | null} 같으면 null, 다르면 처음 다른 줄과 다시 만드는 명령을 담은 문구
 */
function findWorldMapMismatch(worldDir) {
  const mapFile = path.join(worldDir, MAP_FILE);
  const guide = `저장소 루트에서 다시 만들기: ${REGEN_COMMAND}`;
  const expected = renderWorldMap(worldDir);
  if (!fs.existsSync(mapFile)) return `${MAP_FILE}이 없다.\n${guide}`;
  const actual = fs.readFileSync(mapFile, 'utf8');
  if (actual === expected) return null;

  const actualLines = actual.split('\n');
  const expectedLines = expected.split('\n');
  const line = expectedLines.findIndex((text, i) => text !== actualLines[i]);
  // 앞부분이 모두 같으면 커밋된 파일 뒤에 줄이 더 있는 것이다
  const at = line < 0 ? expectedLines.length : line;
  return [
    `${MAP_FILE}이 다시 만든 결과와 다르다. 처음 다른 줄: ${at + 1}`,
    `- 커밋된 파일: ${actualLines[at] ?? '(줄 없음)'}`,
    `- 다시 만든 결과: ${expectedLines[at] ?? '(줄 없음)'}`,
    guide,
  ].join('\n');
}

if (require.main === module) writeWorldMap(WORLD_DIR);

module.exports = {
  INITIALLY_VISIBLE_ROOMS,
  buildWorldMap,
  findWorldMapMismatch,
  formatWorldMap,
  writeWorldMap,
};
