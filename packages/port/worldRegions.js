'use strict';
/*
 * 월드를 지역으로 나누고 지역마다 방과 출구 표의 자리를 정한다.
 *
 * 배치 파일을 만드는 buildWorldMap.js와 설계 도구(docs/design/world-map)가 함께 쓴다.
 * 나누는 규칙은 docs/design/world-map/README.md의 "지역을 나누는 규칙"에 있다.
 * 결과는 방의 순서, 출구의 순서, 정렬의 동점 처리에 기대므로 순회 순서를 바꾸면 배치가 달라진다.
 * 자리는 [x, y]이고 x는 동쪽, y는 남쪽으로 커진다.
 */

// 출구 이름으로 찾으므로 Object.prototype의 이름이 걸리지 않게 프로토타입을 두지 않는다
const DIRECTIONS = {
  __proto__: null,
  동: [1, 0],
  서: [-1, 0],
  남: [0, 1],
  북: [0, -1],
  북동: [1, -1],
  북서: [-1, -1],
  남동: [1, 1],
  남서: [-1, 1],
};
// 위와 밑은 다른 지역으로 가는 출구라 방위로 묶지 않고, 표를 놓을 때만 방향으로 쓴다
const VERTICAL_DIRECTIONS = { __proto__: null, 위: [0, -1], 밑: [0, 1] };

const ROOMS_PER_BLOCK = 100;
const MAX_FRAGMENT_SIZE = 3;
const MAX_ROOM_STRETCH = 3;
const MAX_MARKER_STRETCH = 2;
const MIN_SHARED_NAME_COUNT = 3;
const MIN_SHARED_NAME_RATIO = 0.15;
const NEARBY_RADIUS = 40;
const UNNAMED_REGION = '이름 없는 지역';

// 출구 플래그 비트(legacy/muhan/src/mtype.h): XSECRT 0, XINVIS 1, XNOSEE 19
const hasExitFlag = (exit, bit) => (exit.flags[bit >> 3] & (1 << (bit & 7))) !== 0;

/** 찾기 전에는 알 수 없는 출구(XSECRT)이거나 볼 수 없는 출구(XNOSEE)인가. */
const isSecretExit = (exit) => hasExitFlag(exit, 0) || hasExitFlag(exit, 19);

/** 비밀 출구이거나 투명 출구(XINVIS)인가. */
const isHiddenExit = (exit) => isSecretExit(exit) || hasExitFlag(exit, 1);

const blockOf = (roomId) => Math.floor(roomId / ROOMS_PER_BLOCK);
const cellKey = (x, y) => `${x},${y}`;

/**
 * 출구를 양방향 이웃으로 바꾼다. 방위 출구(compass), 이름 있는 문(door), 위아래로 이어진 방(vertical)을 가른다.
 */
function collectLinks(rooms) {
  const compass = new Map();
  const door = new Map();
  const vertical = new Set();
  for (const id of rooms.keys()) {
    compass.set(id, new Set());
    door.set(id, new Set());
  }
  for (const room of rooms.values()) {
    for (const exit of room.exits) {
      if (!rooms.has(exit.room) || exit.room === room.id) continue;
      if (VERTICAL_DIRECTIONS[exit.name]) {
        vertical.add(room.id);
        vertical.add(exit.room);
        continue;
      }
      const links = DIRECTIONS[exit.name] ? compass : door;
      links.get(room.id).add(exit.room);
      links.get(exit.room).add(room.id);
    }
  }
  return { compass, door, vertical };
}

/**
 * 방위로 이어지고 번호의 100개 단위가 같은 방을 묶는다. 묶음은 방 번호의 배열이다.
 * groupOf는 방이 속한 묶음, groups는 남아 있는 묶음 전부다.
 */
function groupByCompass(rooms, compass) {
  const groupOf = new Map();
  const groups = new Set();
  for (const start of rooms.keys()) {
    if (groupOf.has(start)) continue;
    const group = [start];
    groupOf.set(start, group);
    // 돌면서 늘어나는 배열이다
    for (const id of group) {
      for (const neighbor of compass.get(id)) {
        if (groupOf.has(neighbor) || blockOf(neighbor) !== blockOf(start)) continue;
        groupOf.set(neighbor, group);
        group.push(neighbor);
      }
    }
    groups.add(group);
  }
  return { groupOf, groups };
}

function joinGroup(groupOf, roomId, group) {
  groupOf.set(roomId, group);
  group.push(roomId);
}

/** 끊고 남은 작은 조각은 방위로 이어진 이웃 가운데 가장 큰 묶음에 돌려준다. */
function mergeFragments({ groupOf, groups }, compass) {
  const smallestFirst = [...groups].sort((a, b) => a.length - b.length);
  for (const group of smallestFirst) {
    // 앞에서 다른 조각을 받아 커졌을 수 있으므로 지금 크기를 본다
    if (group.length > MAX_FRAGMENT_SIZE) continue;
    const linked = group.flatMap((id) => [...compass.get(id)].map((to) => groupOf.get(to)));
    const neighbors = [...new Set(linked)].filter((other) => other !== group);
    if (!neighbors.length) continue;
    neighbors.sort((a, b) => b.length - a.length);
    for (const id of group) joinGroup(groupOf, id, neighbors[0]);
    groups.delete(group);
  }
}

/**
 * 방위 출구가 없는 방(가게, 방 안)을 문으로 이어진 묶음에 붙인다. 위아래로만 갈리는 층은 따로 둔다.
 * @returns {Set<number>} 붙인 방
 */
function attachDoorRooms(rooms, { door, vertical }, { groupOf, groups }) {
  const attached = new Set();
  const sizeOf = (id) => groupOf.get(id).length;
  const loose = new Set([...rooms.keys()].filter((id) => sizeOf(id) === 1 && !vertical.has(id)));

  const spreadFrom = (starts) => {
    const queue = [...starts];
    for (const id of queue) {
      for (const neighbor of door.get(id)) {
        if (!loose.delete(neighbor)) continue;
        groups.delete(groupOf.get(neighbor));
        joinGroup(groupOf, neighbor, groupOf.get(id));
        attached.add(neighbor);
        queue.push(neighbor);
      }
    }
  };

  const settled = [...rooms.keys()].filter((id) => !loose.has(id));
  spreadFrom(settled.sort((a, b) => sizeOf(b) - sizeOf(a)));
  // 남은 방끼리는 문이 많은 방을 중심으로 묶는다
  for (const id of [...loose].sort((a, b) => door.get(b).size - door.get(a).size)) {
    if (loose.delete(id)) spreadFrom([id]);
  }
  return attached;
}

/** 같은 이름이 충분히 많으면 그 이름, 아니면 출구가 가장 많은 방의 이름을 고른다. */
function pickRegionName(rooms, roomIds) {
  const nameOf = (id) => rooms.get(id).name.trim();
  const exitCount = (id) => rooms.get(id).exits.length;
  const named = roomIds.filter(nameOf);
  if (!named.length) return UNNAMED_REGION;

  const counts = new Map();
  for (const id of named) counts.set(nameOf(id), (counts.get(nameOf(id)) ?? 0) + 1);
  const [name, count] = [...counts].sort((a, b) => b[1] - a[1])[0];
  if (count >= MIN_SHARED_NAME_COUNT && count / roomIds.length >= MIN_SHARED_NAME_RATIO) return name;

  const [hub] = [...named].sort((a, b) => exitCount(b) - exitCount(a) || a - b);
  // 0번 방의 이름은 쓰지 않는다. 바꾸면 '이름 없는 지역'에 붙는 번호가 모두 밀린다
  return hub === 0 ? UNNAMED_REGION : nameOf(hub);
}

/** 지역마다 이름을 고르고, 같은 이름이 또 나오면 번호를 붙인다. */
function nameRegions(rooms, groups) {
  const used = new Map();
  return groups.map((roomIds) => {
    const name = pickRegionName(rooms, roomIds);
    const count = (used.get(name) ?? 0) + 1;
    used.set(name, count);
    return count > 1 ? `${name} (${count})` : name;
  });
}

// 가까운 빈자리를 찾는 순서. 거리가 같으면 만든 순서를 따른다
function createNearbyOffsets() {
  const offsets = [];
  for (let x = -NEARBY_RADIUS; x <= NEARBY_RADIUS; x++) {
    for (let y = -NEARBY_RADIUS; y <= NEARBY_RADIUS; y++) {
      if (x || y) offsets.push([x, y]);
    }
  }
  return offsets.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
}
const NEARBY_OFFSETS = createNearbyOffsets();

/** 지역 하나의 칸. 방과 출구 표가 한 칸씩 차지한다. */
function createGrid() {
  const taken = new Set();
  const isFree = ([x, y]) => !taken.has(cellKey(x, y));
  return {
    take: ([x, y]) => taken.add(cellKey(x, y)),
    // 방향으로 한 칸씩 늘려 가며 처음 비는 자리. 없으면 undefined
    freeAlong([x, y], [dx, dy], maxStretch) {
      for (let step = 1; step <= maxStretch; step++) {
        const cell = [x + dx * step, y + dy * step];
        if (isFree(cell)) return cell;
      }
      return undefined;
    },
    freeNear([x, y]) {
      const [dx, dy] = NEARBY_OFFSETS.find(([ox, oy]) => isFree([x + ox, y + oy]));
      return [x + dx, y + dy];
    },
  };
}

/** 방위로 이어진 두 방의 방향. 가는 출구가 없으면 돌아오는 출구를 뒤집는다. */
function directionBetween(rooms, from, to) {
  const compassExit = (a, b) =>
    rooms.get(a).exits.find((exit) => exit.room === b && DIRECTIONS[exit.name]);
  const forward = compassExit(from, to);
  if (forward) return DIRECTIONS[forward.name];
  const [dx, dy] = DIRECTIONS[compassExit(to, from).name];
  return [-dx, -dy];
}

function placeRoom({ grid, positions }, id, cell) {
  positions.set(id, cell);
  grid.take(cell);
}

/** 이웃이 가장 많은 방에서 시작해 방위로 이어진 방을 놓는다. 시작한 방을 돌려준다. */
function placeCompassRooms(rooms, compass, region, attached) {
  const { roomIds, members, grid, positions } = region;
  const [seed] = roomIds
    .filter((id) => !attached.has(id))
    .sort((a, b) => compass.get(b).size - compass.get(a).size || a - b);
  const blocked = [];

  const walkFrom = (start) => {
    const queue = [start];
    for (const id of queue) {
      const from = positions.get(id);
      for (const to of compass.get(id)) {
        if (positions.has(to) || !members.has(to)) continue;
        const cell = grid.freeAlong(from, directionBetween(rooms, id, to), MAX_ROOM_STRETCH);
        if (cell) {
          placeRoom(region, to, cell);
          queue.push(to);
        } else {
          blocked.push([to, from]);
        }
      }
    }
  };

  placeRoom(region, seed, [0, 0]);
  walkFrom(seed);
  // 방향대로 놓을 자리가 없던 방은 이웃 가까운 빈자리에 놓고 거기서 다시 잇는다
  while (blocked.length) {
    const [id, from] = blocked.shift();
    if (positions.has(id)) continue;
    placeRoom(region, id, grid.freeNear(from));
    walkFrom(id);
  }
  return seed;
}

/** 문으로 이어진 방을 그 문이 있는 방 가까운 빈자리에 놓는다. */
function placeDoorRooms(door, region, seed) {
  const { roomIds, grid, positions } = region;
  const placedNeighbor = (id) => [...door.get(id)].find((to) => positions.has(to));
  const waiting = roomIds.filter((id) => !positions.has(id));
  while (waiting.length) {
    const next = waiting.findIndex((id) => placedNeighbor(id) !== undefined);
    const [id] = waiting.splice(Math.max(next, 0), 1);
    placeRoom(region, id, grid.freeNear(positions.get(placedNeighbor(id) ?? seed)));
  }
}

/** 다른 지역으로 가는 출구도 한 칸을 차지하는 표로 놓는다. */
function placeExitMarkers(rooms, { roomIds, members, grid, positions }) {
  const markers = [];
  for (const roomId of roomIds) {
    for (const exit of rooms.get(roomId).exits) {
      if (!rooms.has(exit.room) || members.has(exit.room)) continue;
      const from = positions.get(roomId);
      const direction = DIRECTIONS[exit.name] ?? VERTICAL_DIRECTIONS[exit.name];
      const along = direction && grid.freeAlong(from, direction, MAX_MARKER_STRETCH);
      const [x, y] = along ?? grid.freeNear(from);
      grid.take([x, y]);
      markers.push({ roomId, exit, x, y });
    }
  }
  return markers;
}

function layoutRegion(rooms, links, roomIds, attached) {
  const region = {
    roomIds,
    members: new Set(roomIds),
    grid: createGrid(),
    positions: new Map(),
  };
  const seed = placeCompassRooms(rooms, links.compass, region, attached);
  placeDoorRooms(links.door, region, seed);
  return { positions: region.positions, markers: placeExitMarkers(rooms, region) };
}

/** 지역이나 자리가 없는 방이 있으면 실패한다. */
function assertAllRoomsPlaced(rooms, { regionOf, positionOf }) {
  const missing = [...rooms.keys()].filter((id) => !regionOf.has(id) || !positionOf.has(id));
  if (missing.length) throw new Error(`지역에 놓이지 않은 방이 있다: ${missing.join(', ')}`);
}

/**
 * 월드를 지역으로 나눈다. 지역은 방이 많은 순서이고, 배열의 순번이 지역 번호다.
 * @param {Map<number, {id: number, name: string, exits: {name: string, room: number, flags: number[]}[]}>} rooms
 * @returns {{
 *   regions: {name: string, roomIds: number[], markers: {roomId: number, exit: object, x: number, y: number}[]}[],
 *   regionOf: Map<number, number>, positionOf: Map<number, [number, number]>, attached: Set<number>}}
 *   markers는 비밀 출구까지 담는다. attached는 문으로만 이어져 지역에 붙인 방이다
 */
function partitionWorld(rooms) {
  const links = collectLinks(rooms);
  const grouping = groupByCompass(rooms, links.compass);
  mergeFragments(grouping, links.compass);
  const attached = attachDoorRooms(rooms, links, grouping);

  const groups = [...grouping.groups].sort((a, b) => b.length - a.length);
  const names = nameRegions(rooms, groups);
  const regionOf = new Map(groups.flatMap((roomIds, index) => roomIds.map((id) => [id, index])));
  const positionOf = new Map();
  const regions = groups.map((roomIds, index) => {
    const { positions, markers } = layoutRegion(rooms, links, roomIds, attached);
    for (const [id, cell] of positions) positionOf.set(id, cell);
    return { name: names[index], roomIds, markers };
  });

  const partition = { regions, regionOf, positionOf, attached };
  assertAllRoomsPlaced(rooms, partition);
  return partition;
}

module.exports = { DIRECTIONS, assertAllRoomsPlaced, isHiddenExit, isSecretExit, partitionWorld };
