// move 핸들러 테스트 공용 픽스처 — move.test.ts·move.trapPrepare.test.ts가 함께 쓴다(world/roomFixtures.testutil.ts
// 공유 헬퍼 재사용).
import { vi } from 'vitest'
import type { Character, RoomNode } from 'shared'
import { noopApplyFall, noopReleaseStealth, type TryMoveDeps } from '../../world/tryMove.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { makeRoomViewSources } from '../../world/roomFixtures.testutil.js'
import type { ActorContext } from '../actorContext.js'
import { createMoveHandler, type MoveFallDeps, type MoveHandlerDeps } from './move.js'

// 방(8바이트=64비트 flags). roomId·exits·점유자를 지정하고, 나머지는 overrides로 덮어쓴다.
export function makeRoom(
  roomId: number,
  exits: RoomNode['exits'],
  occupantIds: string[] = [],
  overrides: Partial<RoomNode> = {},
): RoomNode {
  return {
    roomId,
    name: `방${roomId}`,
    shortDesc: '',
    longDesc: '',
    exits,
    items: [],
    flags: [0, 0, 0, 0, 0, 0, 0, 0],
    occupants: new Set(occupantIds),
    creatures: [],
    permMon: [],
    random: [],
    traffic: 0,
    ...overrides,
  }
}

// 라이브 캐릭터 — 핸들러는 character.currentRoom만 읽고 in-place 갱신하지만, markCharacterDirty가
// 전체 Character 문서를 스냅샷하므로 픽스처도 전체 문서로 채운다(부분 cast는 스냅샷 경로에서 깨진다).
export function makeCharacter(currentRoom: number): Character {
  return {
    _id: 'me',
    name: '무한전사',
    class: 4,
    race: 1,
    stats: [16, 18, 12, 10, 14],
    gold: 100,
    currentRoom,
    hpCurrent: 42,
    mpCurrent: 15,
    level: 7,
    experience: 0,
    spells: new Array<number>(16).fill(0),
    realm: [0, 0, 0, 0],
    schemaVersion: 5,
    accountId: 'acc-1',
    status: 'active',
    alignment: 1,
    dailyUses: { fullHeal: { cur: 10, lastReset: 0 } },
  }
}

export function makeLive(currentRoom: number): LiveCharacter {
  return { character: makeCharacter(currentRoom), inventory: [] }
}

// tryMoveDeps 조립기 — 방 Map + vi.fn seam. resolveRoom을 spy로 둬 "tryMove 미호출"을 간접 검증한다
// (real tryMove의 첫 동작이 resolveRoom(currentRoomId)이므로 resolveRoom 미호출 = tryMove 미실행).
export function makeTryMoveDeps(rooms: RoomNode[]) {
  const graph = new Map<number, RoomNode>()
  for (const room of rooms) graph.set(room.roomId, room)
  const deps: TryMoveDeps = {
    resolveRoom: vi.fn((roomId: number) => graph.get(roomId)),
    currentHour: () => 12,
    broadcastLeave: vi.fn(),
    broadcastJoin: vi.fn(),
    onRoomEntered: vi.fn(),
    onRoomLeft: vi.fn(),
    stealthRng: vi.fn(() => 1),
    releaseStealth: noopReleaseStealth,
    climbRng: () => 100,
    applyFall: noopApplyFall,
  }
  return { deps, graph }
}

// 낙상 의존 — 이 파일의 케이스는 등반 출구를 쓰지 않아 어떤 seam도 불리지 않는다.
export function makeFallDeps(): MoveFallDeps {
  return {
    liveRegistry: { get: vi.fn(), register: vi.fn() },
    combatRegistry: { get: vi.fn() },
    firePlayerDeath: vi.fn(),
    resolveRoomById: vi.fn(),
    sendToCharacter: vi.fn(),
    sendToRoom: vi.fn(),
    revival: {
      ...makeRoomViewSources(),
      resolveCharacterName: noNames,
      resolveActorFlags: () => '',
      presence: { broadcastLeave: vi.fn(), broadcastJoin: vi.fn() },
    },
    logger: { error: vi.fn() },
  }
}

// 이름을 해석하지 못하는 기본 리졸버 — 점유자를 다루지 않는 케이스의 잡음을 없앤다.
export const noNames = (): undefined => undefined

// 방 200 도착 시 world:room 완성 기대값 — 출발 100→도착 200(출구 '서'), 점유자·아이템·몬스터 없음.
export const ROOM_200_ARRIVAL_EVENT = {
  type: 'world:room',
  roomId: 200,
  name: '방200',
  longDesc: '',
  exits: ['서'],
  exitPlaces: [null],
  occupants: [],
  items: [],
  creatures: [],
  trainingClass: null,
  services: [],
} as const

// actor에는 방 필드가 없다(D2) — accountId/characterId만. 핸들러는 currentRoom을 오직 registry에서 읽는다.
export const actor: ActorContext = { accountId: 'acc-1', characterId: 'me' }

// handler 조립기 — 4필드 리터럴 반복을 없앤다. overrides가 준 부분만 기본 deps를 덮어쓴다.
export function makeHandler(rooms: RoomNode[], overrides: Partial<MoveHandlerDeps> = {}) {
  const { deps } = makeTryMoveDeps(rooms)
  const handler = createMoveHandler({
    liveRegistry: { get: vi.fn(() => makeLive(100)), register: vi.fn() },
    tryMoveDeps: deps,
    markCharacterDirty: vi.fn(),
    ...makeRoomViewSources(),
    resolveCharacterName: noNames,
    resolveActorFlags: () => '',
    now: () => 0,
    fall: makeFallDeps(),
    ...overrides,
  })
  return { handler, deps }
}
