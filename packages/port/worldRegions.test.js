'use strict';
/*
 * 지역을 나누는 규칙과 배치 파일 생성의 테스트 (node:test).
 *
 * 작은 합성 월드만 쓴다. 커밋된 data/world의 검사는 worldMapSync.test.js에 있다.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  DIRECTIONS,
  assertAllRoomsPlaced,
  isHiddenExit,
  isSecretExit,
  partitionWorld,
} = require('./worldRegions.js');
const { buildWorldMap, formatWorldMap } = require('./buildWorldMap.js');

const NO_FLAGS = [0, 0, 0, 0];
const XSECRT = [1, 0, 0, 0];
const XINVIS = [2, 0, 0, 0];
const XNOSEE = [0, 0, 8, 0];

const exit = (name, room, flags = NO_FLAGS) => ({ name, room, flags, key: 0 });
const room = (id, name, ...exits) => ({ id, name, exits });
const worldOf = (rooms) => new Map(rooms.map((r) => [r.id, r]));

// 처음 번호부터 동서로 이어진 방 한 줄. 이름은 `<이름> 1`, `<이름> 2`…
function corridor(firstId, length, name) {
  return Array.from({ length }, (_, i) => {
    const exits = [];
    if (i > 0) exits.push(exit('서', firstId + i - 1));
    if (i < length - 1) exits.push(exit('동', firstId + i + 1));
    return room(firstId + i, `${name} ${i + 1}`, ...exits);
  });
}

const regionOfRoom = (map, id) => map.regions.find((r) => r.rooms.some((x) => x.id === id));
const roomIn = (map, id) => regionOfRoom(map, id).rooms.find((x) => x.id === id);
const build = (rooms, overrides = {}) =>
  buildWorldMap(rooms, { names: [], positions: [], ...overrides }, []);

// --- 출구 판정과 방위 ---

test('방위 벡터는 여덟 방위이고 위와 밑은 없다', () => {
  assert.deepEqual(Object.keys(DIRECTIONS).sort(), [
    '남',
    '남동',
    '남서',
    '동',
    '북',
    '북동',
    '북서',
    '서',
  ]);
  assert.deepEqual(DIRECTIONS['북동'], [1, -1]);
});

test('비밀 출구는 XSECRT와 XNOSEE이고, 숨은 출구는 XINVIS까지다', () => {
  const verdicts = [NO_FLAGS, XSECRT, XINVIS, XNOSEE].map((flags) => {
    const e = exit('동', 1, flags);
    return [isSecretExit(e), isHiddenExit(e)];
  });
  assert.deepEqual(verdicts, [
    [false, false],
    [true, true],
    [false, true],
    [true, true],
  ]);
});

// --- 지역을 나누는 규칙 ---

test('방위 출구로 이어진 방은 한 지역이고 방위대로 놓인다', () => {
  const { regions, positionOf } = partitionWorld(worldOf(corridor(100, 4, '길')));
  assert.equal(regions.length, 1);
  const xs = regions[0].roomIds.map((id) => positionOf.get(id));
  // 이웃이 가장 많은 방 가운데 번호가 작은 101번이 가운데다
  assert.deepEqual(xs.sort((a, b) => a[0] - b[0]), [[-1, 0], [0, 0], [1, 0], [2, 0]]);
});

test('Object.prototype의 이름과 같은 출구와 방 이름도 보통 이름으로 다룬다', () => {
  const rooms = [100, 101, 102, 103].map((id) => room(id, 'constructor'));
  rooms[0].exits.push(exit('동', 101), exit('toString', 150));
  rooms[1].exits.push(exit('동', 102));
  rooms[2].exits.push(exit('동', 103));
  const { regions, regionOf } = partitionWorld(worldOf([...rooms, room(150, '가게')]));
  // toString은 위아래가 아니라 문이므로 가게가 문이 있는 지역에 붙는다
  assert.equal(regionOf.get(150), regionOf.get(100));
  assert.deepEqual(regions.map((r) => r.name), ['constructor']);
});

test('방 번호의 100개 단위가 바뀌면 끊고, 3칸 이하의 조각은 이웃 지역에 돌려준다', () => {
  const split = partitionWorld(worldOf(corridor(96, 8, '길')));
  assert.deepEqual(split.regions.map((r) => r.roomIds.length), [4, 4]);
  const merged = partitionWorld(worldOf(corridor(95, 8, '길')));
  assert.deepEqual(merged.regions.map((r) => r.roomIds.length), [8]);
});

test('위와 밑은 다른 지역으로 가르고, 문으로만 들어가는 방은 문이 있는 지역에 붙인다', () => {
  const rooms = corridor(100, 4, '길');
  rooms[1].exits.push(exit('위', 150), exit('가게', 151));
  rooms.push(room(150, '다락', exit('밑', 101)), room(151, '가게', exit('나가', 101)));
  const { regionOf, attached } = partitionWorld(worldOf(rooms));
  assert.notEqual(regionOf.get(150), regionOf.get(101));
  assert.equal(regionOf.get(151), regionOf.get(101));
  assert.deepEqual([...attached], [151]);
});

test('같은 이름이 충분히 많으면 그 이름, 아니면 출구가 가장 많은 방의 이름이고, 겹치면 번호를 붙인다', () => {
  const sameName = (firstId) => corridor(firstId, 4, '숲').map((r) => ({ ...r, name: '숲' }));
  const hub = corridor(300, 4, '길');
  hub[2].exits.push(exit('문', 303));
  const { regions } = partitionWorld(worldOf([...sameName(100), ...sameName(200), ...hub]));
  assert.deepEqual(regions.map((r) => r.name), ['숲', '숲 (2)', '길 3']);
});

test('이름 있는 방이 없는 지역은 이름 없는 지역이다', () => {
  const { regions } = partitionWorld(worldOf([room(1, ' ')]));
  assert.equal(regions[0].name, '이름 없는 지역');
});

test('0번 방의 이름은 지역 이름으로 쓰지 않는다', () => {
  const { regions } = partitionWorld(worldOf([room(0, '부'), room(1, ' ')]));
  assert.deepEqual(regions.map((r) => r.name), ['이름 없는 지역', '이름 없는 지역 (2)']);
});

test('자리가 부딪치는 방은 빈자리로 비켜 놓아 겹치지 않는다', () => {
  // 가운데 방에서 모두 동쪽으로 가는 방 여섯 개. 셋까지는 늘려 놓고 나머지는 빈자리에 놓는다
  const spokes = Array.from({ length: 6 }, (_, i) => room(101 + i, `방 ${i}`));
  const center = room(100, '가운데', ...spokes.map((r) => exit('동', r.id)));
  const { regions, positionOf } = partitionWorld(worldOf([center, ...spokes]));
  assert.equal(regions.length, 1);
  assert.deepEqual([101, 102, 103].map((id) => positionOf.get(id)), [[1, 0], [2, 0], [3, 0]]);
  assert.equal(new Set([...positionOf.values()].map(String)).size, 7);
});

test('같은 이름이 세 방이어도 지역의 15%가 안 되면 쓰지 않는다', () => {
  const nameOfRegion = (length) => {
    const rooms = corridor(100, length, '길');
    for (const r of rooms.slice(-3)) r.name = '숲';
    return partitionWorld(worldOf(rooms)).regions[0].name;
  };
  assert.equal(nameOfRegion(20), '숲');
  assert.equal(nameOfRegion(21), '길 2');
});

test('문으로 붙은 방은 번호가 작아도 지역의 가운데가 되지 않는다', () => {
  const rooms = [room(100, '가게', exit('나가', 150)), room(150, '마당', exit('위', 200))];
  rooms[1].exits.push(exit('가게', 100));
  rooms.push(room(200, '다락', exit('밑', 150)));
  const { positionOf, attached } = partitionWorld(worldOf(rooms));
  assert.deepEqual([...attached], [100]);
  assert.deepEqual(positionOf.get(150), [0, 0]);
});

test('지역에 놓이지 않은 방이 있으면 방 번호를 적고 실패한다', () => {
  const world = worldOf(corridor(100, 4, '길'));
  const partition = partitionWorld(world);
  partition.positionOf.delete(102);
  assert.throws(() => assertAllRoomsPlaced(world, partition), /지역에 놓이지 않은 방.*102/);
  const another = partitionWorld(world);
  another.regionOf.delete(103);
  assert.throws(() => assertAllRoomsPlaced(world, another), /지역에 놓이지 않은 방.*103/);
});

// --- 배치 파일의 내용 ---

test('배치는 지역마다 번호, 이름, 방의 자리를 방 번호 순서로 담는다', () => {
  const map = build(corridor(100, 4, '길'));
  assert.deepEqual(map, {
    regions: [
      {
        id: 0,
        name: '길 2',
        initiallyVisible: false,
        rooms: [
          { id: 100, x: -1, y: 0 },
          { id: 101, x: 0, y: 0 },
          { id: 102, x: 1, y: 0 },
          { id: 103, x: 2, y: 0 },
        ],
        exitMarkers: [],
      },
    ],
  });
});

test('다른 지역으로 가는 출구의 표를 담고, 비밀 출구는 빼고 투명 출구는 남긴다', () => {
  const rooms = corridor(100, 4, '길');
  rooms[0].exits.push(exit('위', 200));
  rooms[1].exits.push(exit('위', 201, XSECRT), exit('밑', 202, XNOSEE));
  rooms[3].exits.push(exit('위', 203, XINVIS), exit('밑', 999));
  rooms.push(...[200, 201, 202, 203].map((id) => room(id, `층 ${id}`)));
  const map = build(rooms);
  assert.deepEqual(regionOfRoom(map, 100).exitMarkers, [
    { room: 100, exit: '위', to: 200, x: -1, y: -1 },
    { room: 103, exit: '위', to: 203, x: 2, y: -1 },
  ]);
});

test('비밀 출구의 표도 자리는 차지한다', () => {
  const rooms = corridor(100, 4, '길');
  rooms[0].exits.push(exit('위', 200, XSECRT), exit('북', 201));
  rooms.push(...corridor(200, 4, '층'));
  const { exitMarkers } = regionOfRoom(build(rooms), 100);
  assert.deepEqual(exitMarkers, [{ room: 100, exit: '북', to: 201, x: 0, y: -2 }]);
});

test('가리킨 방이 속한 지역만 처음부터 보인다', () => {
  const rooms = [...corridor(100, 4, '길'), ...corridor(200, 5, '숲')];
  const map = buildWorldMap(rooms, { names: [], positions: [] }, [102]);
  assert.deepEqual(map.regions.map((r) => r.initiallyVisible), [false, true]);
  assert.throws(
    () => buildWorldMap(rooms, { names: [], positions: [] }, [777]),
    /처음부터 보이는 지역.*777/,
  );
});

test('글로 쓴 배치는 방과 표마다 한 줄이고 다시 읽으면 같다', () => {
  const rooms = corridor(100, 4, '길');
  rooms[0].exits.push(exit('위', 200));
  rooms.push(room(200, '다락'));
  const map = build(rooms);
  const text = formatWorldMap(map);
  assert.deepEqual(JSON.parse(text), map);
  assert.ok(text.endsWith('}\n'));
  const lines = text.split('\n').map((l) => l.trim());
  assert.ok(lines.includes('{"id":100,"x":-1,"y":0},'), text);
  assert.ok(lines.includes('{"room":100,"exit":"위","to":200,"x":-1,"y":-1}'), text);
});

// --- 고침 파일 ---

test('고침 파일의 이름과 자리를 쓴다', () => {
  const map = build(corridor(100, 4, '길'), {
    names: [{ room: 103, name: '큰길' }],
    positions: [{ room: 103, x: 2, y: 1 }],
  });
  assert.equal(map.regions[0].name, '큰길');
  assert.deepEqual(roomIn(map, 103), { id: 103, x: 2, y: 1 });
});

test('두 방의 자리를 서로 바꿀 수 있다', () => {
  const map = build(corridor(100, 4, '길'), {
    positions: [
      { room: 102, x: 2, y: 0 },
      { room: 103, x: 1, y: 0 },
    ],
  });
  assert.equal(roomIn(map, 102).x, 2);
  assert.equal(roomIn(map, 103).x, 1);
});

test('방을 더해 지역 번호가 바뀌어도 고친 이름은 같은 지역에 붙는다', () => {
  const before = [...corridor(100, 5, '길'), ...corridor(200, 4, '숲')];
  const after = [...before, ...corridor(300, 9, '굴')];
  const names = [{ room: 202, name: '깊은 숲' }];
  const maps = [before, after].map((rooms) => build(rooms, { names }));
  assert.deepEqual(maps.map((m) => regionOfRoom(m, 202).id), [1, 2]);
  for (const map of maps) {
    assert.equal(regionOfRoom(map, 202).name, '깊은 숲');
    assert.equal(map.regions.filter((r) => r.name === '깊은 숲').length, 1);
  }
});

test('고침 파일이 없는 방을 가리키면 방 번호를 적고 실패한다', () => {
  const rooms = corridor(100, 4, '길');
  assert.throws(() => build(rooms, { names: [{ room: 777, name: '없음' }] }), /없는 방.*777/);
  assert.throws(() => build(rooms, { positions: [{ room: 778, x: 9, y: 9 }] }), /없는 방.*778/);
});

test('한 지역의 이름이나 한 방의 자리를 두 번 고치면 실패한다', () => {
  const rooms = corridor(100, 4, '길');
  const names = [
    { room: 100, name: '큰길' },
    { room: 103, name: '작은길' },
  ];
  assert.throws(() => build(rooms, { names }), /한 지역.*100.*103/);
  const positions = [
    { room: 100, x: 5, y: 5 },
    { room: 100, x: 6, y: 6 },
  ];
  assert.throws(() => build(rooms, { positions }), /두 번.*100/);
});

test('옮긴 자리가 다른 방이나 출구 표와 겹치면 실패한다', () => {
  const rooms = corridor(100, 4, '길');
  rooms[0].exits.push(exit('위', 200));
  rooms.push(room(200, '다락'));
  assert.throws(() => build(rooms, { positions: [{ room: 103, x: 0, y: 0 }] }), /103.*방 101.*겹친다/);
  assert.throws(
    () => build(rooms, { positions: [{ room: 103, x: -1, y: -1 }] }),
    /103.*방 100의 출구 '위' 표.*겹친다/,
  );
});

test('고침 파일의 형식이 틀리면 실패한다', () => {
  const rooms = corridor(100, 4, '길');
  assert.throws(() => buildWorldMap(rooms, { names: [] }, []), /positions/);
  assert.throws(() => buildWorldMap(rooms, null, []), /고침 파일/);
  assert.throws(() => build(rooms, { names: [{ room: 100, name: ' ' }] }), /이름.*100/);
  assert.throws(() => build(rooms, { positions: [{ room: 100, x: 1.5, y: 0 }] }), /정수.*100/);
  assert.throws(() => build(rooms, { position: [] }), /모르는 키.*position/);
  assert.throws(() => build(rooms, { names: [{ room: 100, title: '큰길' }] }), /names.*title/);
  assert.throws(() => build(rooms, { positions: [null] }), /positions.*객체가 아니다/);
});

test('고친 이름은 앞뒤 공백을 다듬고, 다른 지역의 이름과 같으면 실패한다', () => {
  const rooms = [...corridor(100, 4, '길'), ...corridor(200, 5, '숲')];
  const named = build(rooms, { names: [{ room: 100, name: ' 큰길 ' }] });
  assert.equal(regionOfRoom(named, 100).name, '큰길');
  assert.throws(() => build(rooms, { names: [{ room: 100, name: '숲 2' }] }), /같은 지역.*숲 2/);
});
