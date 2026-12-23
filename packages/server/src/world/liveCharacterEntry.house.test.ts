import { describe, expect, it, vi } from 'vitest'
import type { Character, RoomNode } from 'shared'
import { makeBundle } from '../ws/combatWiring.testutil.js'
import { createLiveWorldWiring } from '../ws/liveWorldWiring.js'
import { makeCharacter } from './characterFixtures.testutil.js'
import {
  createLiveCharacterEntry,
  DEFAULT_START_ROOM,
  type LiveCharacterEntryDeps,
} from './liveCharacterEntry.js'
import { createLiveCharacterRegistry } from './liveCharacterRegistry.js'
import { MOVE_GATE_CLASS } from './moveGates.js'
import { RONMAR } from './roomFlags.js'
import { makeRoom, roomFlags } from './roomFixtures.testutil.js'

/**
 * 번호가 다른 사유지에서 접속하면 시작 방에서 시작한다(private-house-invite 스펙 §3.5, player.c:115-117).
 */

const HALL = 100
const HOUSE = 200
const ZERO_HOUSE = 201
const BARE_HOUSE = 202
const NUMBERED_HALL = 203
const MISSING = 9999
const HOUSE_ID = 5
const OWNER = 'owner'
const GUEST = 'guest'

function makeRooms(): Map<number, RoomNode> {
  const privateRoom = roomFlags(RONMAR)
  return new Map(
    [
      makeRoom({ roomId: DEFAULT_START_ROOM }),
      makeRoom({ roomId: HALL }),
      makeRoom({ roomId: HOUSE, flags: privateRoom, special: HOUSE_ID }),
      makeRoom({ roomId: ZERO_HOUSE, flags: privateRoom, special: 0 }),
      makeRoom({ roomId: BARE_HOUSE, flags: privateRoom }),
      makeRoom({ roomId: NUMBERED_HALL, special: HOUSE_ID }),
    ].map((room) => [room.roomId, room]),
  )
}

const houseIdOf = (characterId: string): number => (characterId === OWNER ? HOUSE_ID : 0)

function setup(
  stored: Character,
  { pending, ...overrides }: Partial<LiveCharacterEntryDeps> & { readonly pending?: unknown } = {},
) {
  const rooms = makeRooms()
  const liveRegistry = createLiveCharacterRegistry()
  const logger = { warn: vi.fn(), error: vi.fn() }
  const entry = createLiveCharacterEntry({
    characterRepo: {
      findById: () => Promise.resolve(stored),
      hydrateInventory: () => Promise.resolve([]),
    },
    liveRegistry,
    resolveRoom: (roomId) => rooms.get(roomId),
    onRoomEntered: vi.fn(),
    onRoomLeft: vi.fn(),
    broadcastJoin: vi.fn(),
    broadcastLeave: vi.fn(),
    peekPendingCharacter: () => pending,
    peekPendingObjects: () => [],
    whenUnfenced: () => Promise.resolve(),
    now: () => 0,
    shiftTimers: (character) => character,
    houseIdOf,
    logger,
    ...overrides,
  })
  return { entry, liveRegistry, logger, rooms }
}

/** 저장된 방과 신원으로 접속해 선 방과 남은 경고를 돌려준다. */
async function enter(
  stored: Partial<Character>,
  overrides?: Parameters<typeof setup>[1],
): Promise<{ readonly roomId: number; readonly warnings: unknown[][] }> {
  const character = makeCharacter({ _id: GUEST, ...stored })
  const { entry, logger } = setup(character, overrides)
  const live = await entry.hydrate(character._id)
  return { roomId: live.character.currentRoom, warnings: logger.warn.mock.calls }
}

describe('hydrate — 사유지에서 접속', () => {
  it.each<[string, Partial<Character>, number]>([
    ['손님은 시작 방으로 옮긴다', { currentRoom: HOUSE }, DEFAULT_START_ROOM],
    [
      'DM도 시작 방으로 옮긴다',
      { currentRoom: HOUSE, class: MOVE_GATE_CLASS.DM },
      DEFAULT_START_ROOM,
    ],
    ['집주인은 그대로 둔다', { _id: OWNER, currentRoom: HOUSE }, HOUSE],
    ['번호 없는 사람은 special 0인 사유지에 그대로 둔다', { currentRoom: ZERO_HOUSE }, ZERO_HOUSE],
    ['번호 없는 사람은 special 없는 사유지에 그대로 둔다', { currentRoom: BARE_HOUSE }, BARE_HOUSE],
    [
      '번호 있는 사람은 special 0인 사유지에서 옮긴다',
      { _id: OWNER, currentRoom: ZERO_HOUSE },
      DEFAULT_START_ROOM,
    ],
    [
      '번호 있는 사람은 special 없는 사유지에서 옮긴다',
      { _id: OWNER, currentRoom: BARE_HOUSE },
      DEFAULT_START_ROOM,
    ],
    [
      '사유지가 아닌 방은 special이 달라도 그대로 둔다',
      { currentRoom: NUMBERED_HALL },
      NUMBERED_HALL,
    ],
  ])('%s', async (_name, stored, expected) => {
    expect((await enter(stored)).roomId).toBe(expected)
  })

  it('번호 조회가 없으면 번호 0으로 본다', async () => {
    const withoutLookup = { houseIdOf: undefined }

    expect((await enter({ _id: OWNER, currentRoom: HOUSE }, withoutLookup)).roomId).toBe(
      DEFAULT_START_ROOM,
    )
    expect((await enter({ _id: OWNER, currentRoom: ZERO_HOUSE }, withoutLookup)).roomId).toBe(
      ZERO_HOUSE,
    )
  })

  it('저장 전에 남은 변경의 방이 밖이면, 저장된 방이 남의 집이어도 그 방에 선다', async () => {
    const result = await enter({ currentRoom: HOUSE }, { pending: { currentRoom: HALL } })

    expect(result).toEqual({ roomId: HALL, warnings: [] })
  })

  it('저장 전에 남은 변경의 방이 남의 집이면, 저장된 방이 밖이어도 시작 방으로 옮긴다', async () => {
    const result = await enter({ currentRoom: HALL }, { pending: { currentRoom: HOUSE } })

    expect(result.roomId).toBe(DEFAULT_START_ROOM)
  })

  it('방만 바꾼 새 캐릭터를 돌려주고 읽은 문서는 그대로 둔다', async () => {
    const stored = makeCharacter({ _id: GUEST, currentRoom: HOUSE, gold: 77 })
    const { entry } = setup(stored)

    const { character } = await entry.hydrate(GUEST)

    expect(character).toEqual({ ...stored, currentRoom: DEFAULT_START_ROOM, lastSeenTick: 0 })
    expect(stored.currentRoom).toBe(HOUSE)
  })

  it('옮긴 접속은 시작 방에 배치된다', async () => {
    const { entry, rooms } = setup(makeCharacter({ _id: GUEST, currentRoom: HOUSE }))

    entry.place(await entry.hydrate(GUEST))

    expect(rooms.get(DEFAULT_START_ROOM)?.occupants.has(GUEST)).toBe(true)
    expect(rooms.get(HOUSE)?.occupants.has(GUEST)).toBe(false)
  })
})

describe('hydrate — 이미 등록된 캐릭터의 재접속', () => {
  const guestInHouse = () => ({
    character: makeCharacter({ _id: GUEST, currentRoom: HOUSE }),
    inventory: [],
  })

  it('남의 집에 있던 손님을 옮기지 않는다', async () => {
    const { entry, liveRegistry, logger } = setup(makeCharacter({ _id: GUEST, currentRoom: HOUSE }))
    const live = guestInHouse()
    liveRegistry.register(live)

    const resumed = entry.place(await entry.hydrate(GUEST))

    expect(resumed).toBe(live)
    expect(resumed.character.currentRoom).toBe(HOUSE)
    expect(logger.warn).not.toHaveBeenCalled()
  })

  it('저장을 기다리는 사이 등록된 손님도 옮기지 않는다', async () => {
    const live = guestInHouse()
    const { entry, liveRegistry, logger } = setup(
      makeCharacter({ _id: GUEST, currentRoom: HOUSE }),
      {
        whenUnfenced: () => {
          liveRegistry.register(live)
          return Promise.resolve()
        },
      },
    )

    const resumed = await entry.hydrate(GUEST)

    expect(resumed).toBe(live)
    expect(resumed.character.currentRoom).toBe(HOUSE)
    expect(logger.warn).not.toHaveBeenCalled()
  })
})

describe('hydrate — 옮긴 기록', () => {
  it('옮기면 로그 한 건을 남긴다', async () => {
    const { warnings } = await enter({ currentRoom: HOUSE })

    expect(warnings).toEqual([
      [
        { characterId: GUEST, houseRoom: HOUSE, fallback: DEFAULT_START_ROOM },
        expect.stringContaining('사유지'),
      ],
    ])
  })

  it.each<[string, Partial<Character>]>([
    ['집주인', { _id: OWNER, currentRoom: HOUSE }],
    ['special 0인 사유지의 번호 없는 사람', { currentRoom: ZERO_HOUSE }],
    ['사유지가 아닌 방', { currentRoom: HALL }],
  ])('옮기지 않으면 남기지 않는다 — %s', async (_name, stored) => {
    expect((await enter(stored)).warnings).toEqual([])
  })

  it('없는 방의 교정은 원래 로그 한 건만 남긴다', async () => {
    const { roomId, warnings } = await enter({ currentRoom: MISSING })

    expect(roomId).toBe(DEFAULT_START_ROOM)
    expect(warnings).toEqual([
      [
        { characterId: GUEST, orphanRoom: MISSING, fallback: DEFAULT_START_ROOM },
        'hydrate: currentRoom orphan — DEFAULT_START_ROOM으로 폴백',
      ],
    ])
  })
})

describe('라이브 조립 — 묶음의 집 번호 표', () => {
  const enterLive = async (houseId?: number): Promise<number> => {
    const { bundle } = makeBundle(
      makeRooms(),
      makeCharacter({ _id: OWNER, currentRoom: HOUSE }),
      houseId === undefined
        ? {}
        : {
            houseDirectory: {
              houseIdOf: () => houseId,
              isInvited: () => true,
              invitesOf: () => [],
              replaceInvites: () => {},
            },
          },
    )
    const { entry } = createLiveWorldWiring(bundle).liveWorldBinding
    return entry.place(await entry.hydrate(OWNER)).character.currentRoom
  }

  it('표의 번호가 같으면 그대로 두고, 다르면 초대받았어도 옮긴다', async () => {
    expect(await enterLive(HOUSE_ID)).toBe(HOUSE)
    expect(await enterLive(HOUSE_ID + 1)).toBe(DEFAULT_START_ROOM)
  })

  it('표가 없는 조립은 번호 0으로 본다', async () => {
    expect(await enterLive()).toBe(DEFAULT_START_ROOM)
  })
})
