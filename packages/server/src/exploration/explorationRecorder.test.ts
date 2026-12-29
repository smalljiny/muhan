import { describe, expect, it, vi } from 'vitest'
import { ROOM_ID_MAX, type Character } from 'shared'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { F_SET, PBLIND } from '../world/hexFlags.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../world/markCharacterDirty.js'
import {
  makeRoom,
  makeRoomViewSources,
  NO_FLAGS,
  roomFlags,
} from '../world/roomFixtures.testutil.js'
import { RDARKR } from '../world/roomFlags.js'
import type { RoomSightSources } from '../world/roomSightJudge.js'
import { loadWorldMap } from '../world/worldMap.js'
import { createExplorationRecorder } from './explorationRecorder.js'
import { addExploredRoom, hasExploredRoom } from './exploredRooms.js'

const ID = 'char-1'
/** 문서의 방. 들어가는 중에는 아직 옛 방이다. */
const OLD_ROOM = 201
const ROOM = makeRoom({ roomId: 200 })
const DARK_ROOM = makeRoom({ roomId: 200, flags: roomFlags(RDARKR) })
/** 실제 배치에서 처음부터 보이는 방(광장). */
const VISIBLE_ROOM = makeRoom({ roomId: 1001 })

function setup(character: Partial<Character> = {}, sources: Partial<RoomSightSources> = {}) {
  const liveRegistry = createLiveCharacterRegistry()
  const document = makeCharacter({ _id: ID, currentRoom: OLD_ROOM, ...character })
  liveRegistry.register({ character: document, inventory: [] })
  /** 저장 표시마다 그때의 기록을 남긴다. */
  const marked: Array<string | undefined> = []
  const markCharacterDirty = vi.fn<MarkCharacterDirty>((_id, { exploredRooms }) => {
    marked.push(exploredRooms)
  })
  const logger = { error: vi.fn() }
  const record = createExplorationRecorder({
    worldMap: loadWorldMap(),
    liveRegistry,
    sightSources: { ...makeRoomViewSources(), ...sources },
    markCharacterDirty,
    logger,
  })
  return { record, liveRegistry, document, marked, markCharacterDirty, logger }
}

describe('createExplorationRecorder', () => {
  it('넘겨받은 방을 등록된 문서에 제자리로 적은 뒤 저장 표시를 한 번 한다', () => {
    const { record, liveRegistry, document, marked, markCharacterDirty } = setup()

    record(ROOM, ID)

    expect(liveRegistry.get(ID)?.character).toBe(document)
    const { exploredRooms = '' } = document
    expect(hasExploredRoom(exploredRooms, ROOM.roomId)).toBe(true)
    expect(hasExploredRoom(exploredRooms, OLD_ROOM)).toBe(false)
    expect(markCharacterDirty).toHaveBeenCalledExactlyOnceWith(ID, document)
    expect(marked).toEqual([exploredRooms])
  })

  it('앞의 기록에 더하고, 같은 방을 다시 적을 때는 저장 표시하지 않는다', () => {
    const { record, document, markCharacterDirty } = setup({
      exploredRooms: addExploredRoom('', OLD_ROOM),
    })

    record(ROOM, ID)
    record(ROOM, ID)

    expect(hasExploredRoom(document.exploredRooms ?? '', OLD_ROOM)).toBe(true)
    expect(hasExploredRoom(document.exploredRooms ?? '', ROOM.roomId)).toBe(true)
    expect(markCharacterDirty).toHaveBeenCalledTimes(1)
  })

  it('이미 아는 방이면 시야를 판정하지 않고 저장 표시도 하지 않는다', () => {
    const resolveActorFlags = vi.fn(() => NO_FLAGS)
    const exploredRooms = addExploredRoom('', ROOM.roomId)
    const { record, document, markCharacterDirty } = setup({ exploredRooms }, { resolveActorFlags })

    record(ROOM, ID)
    record(VISIBLE_ROOM, ID)

    expect(document.exploredRooms).toBe(exploredRooms)
    expect(markCharacterDirty).not.toHaveBeenCalled()
    expect(resolveActorFlags).not.toHaveBeenCalled()
  })

  it.each([
    ['어두우면', DARK_ROOM, NO_FLAGS],
    ['눈이 멀었으면', ROOM, F_SET(NO_FLAGS, PBLIND)],
  ])('%s 적지 않는다', (_label, room, flags) => {
    const { record, document, markCharacterDirty } = setup({}, { resolveActorFlags: () => flags })

    record(room, ID)

    expect(document).not.toHaveProperty('exploredRooms')
    expect(markCharacterDirty).not.toHaveBeenCalled()
  })

  it('적을 수 없는 번호의 방이면 문서도 저장 표시도 그대로다', () => {
    const { record, document, markCharacterDirty } = setup()

    record(makeRoom({ roomId: ROOM_ID_MAX + 1 }), ID)

    expect(document).not.toHaveProperty('exploredRooms')
    expect(markCharacterDirty).not.toHaveBeenCalled()
  })

  it('라이브 문서가 없으면 아무것도 하지 않는다', () => {
    const { record, markCharacterDirty, logger } = setup()

    record(ROOM, 'char-없음')

    expect(markCharacterDirty).not.toHaveBeenCalled()
    expect(logger.error).not.toHaveBeenCalled()
  })

  it('저장 표시가 던지면 삼키고 로그를 남기며, 문서의 기록은 남는다', () => {
    const { record, document, markCharacterDirty, logger } = setup()
    const err = new Error('저장 표시 실패')
    markCharacterDirty.mockImplementation(() => {
      throw err
    })

    expect(() => record(ROOM, ID)).not.toThrow()

    expect(hasExploredRoom(document.exploredRooms ?? '', ROOM.roomId)).toBe(true)
    expect(logger.error).toHaveBeenCalledExactlyOnceWith(
      { err, characterId: ID, roomId: ROOM.roomId },
      expect.any(String),
    )
  })
})
