import { describe, expect, it, vi } from 'vitest'
import type { ExitEdge } from 'shared'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { XINVIS, XLOCKD, XNOSEE, XSECRT } from '../world/door.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { exitFlags, makeExitTo, makeRoom } from '../world/roomFixtures.testutil.js'
import { loadWorldGraph } from '../world/worldGraph.js'
import { loadWorldMap } from '../world/worldMap.js'
import { addExploredRoom } from './exploredRooms.js'
import { createKnownRoomResolver } from './knownPlaces.js'
import { revealExit, type ExitViewer } from './revealExit.js'

/** 가림 규칙(region-map-exploration 스펙 §3.3)의 출구에 관한 줄. */

const TARGET = 200
const known = { roomId: TARGET, name: '수련장' }

const viewer = (overrides: Partial<ExitViewer> = {}): ExitViewer => ({
  seesInvisible: false,
  knownRoom: (roomId) => (roomId === TARGET ? known : undefined),
  ...overrides,
})

const exitTo = (roomId: number, ...bits: number[]): ExitEdge =>
  makeExitTo('동', roomId, exitFlags(...bits))

describe('revealExit', () => {
  it('아는 방으로 가면 그 방을 알린다', () => {
    expect(revealExit(exitTo(TARGET), viewer())).toEqual({ kind: 'known', room: known })
  })

  it('안 가 본 방으로 가면 모름이고 방 번호를 싣지 않는다', () => {
    expect(revealExit(exitTo(201), viewer())).toEqual({ kind: 'unknown' })
  })

  it('잠긴 문은 가리지 않는다', () => {
    expect(revealExit(exitTo(TARGET, XLOCKD), viewer()).kind).toBe('known')
  })

  it.each([
    ['XSECRT', XSECRT],
    ['XNOSEE', XNOSEE],
  ])('%s 출구는 아는 방으로 가고 투명한 것을 봐도 감추고, 도착 방을 묻지 않는다', (_name, bit) => {
    const knownRoom = vi.fn(() => known)

    const reveal = revealExit(exitTo(TARGET, bit), viewer({ seesInvisible: true, knownRoom }))

    expect(reveal).toEqual({ kind: 'hidden' })
    expect(knownRoom).not.toHaveBeenCalled()
  })

  it('XINVIS 출구는 투명한 것을 볼 때만 보인다', () => {
    const exit = exitTo(TARGET, XINVIS)

    expect(revealExit(exit, viewer())).toEqual({ kind: 'hidden' })
    expect(revealExit(exit, viewer({ seesInvisible: true }))).toEqual({
      kind: 'known',
      room: known,
    })
  })

  it('투명한 것을 봐도 XINVIS 출구 너머의 안 가 본 방은 모름이다', () => {
    const reveal = revealExit(exitTo(201, XINVIS), viewer({ seesInvisible: true }))
    expect(reveal).toEqual({ kind: 'unknown' })
  })
})

describe('createKnownRoomResolver', () => {
  const ID = 'char-1'
  const HIDDEN_ROOM = 200
  const VISIBLE_ROOM = 86
  const graph = loadWorldGraph()

  function setup(
    exploredRooms?: string,
    overrides: Partial<Parameters<typeof createKnownRoomResolver>[0]> = {},
  ) {
    const liveRegistry = createLiveCharacterRegistry()
    liveRegistry.register({ character: makeCharacter({ _id: ID, exploredRooms }), inventory: [] })
    return createKnownRoomResolver({
      worldMap: loadWorldMap(),
      liveRegistry,
      resolveRoom: (roomId) => graph.get(roomId),
      ...overrides,
    })
  }

  /** 86번 방(수련장 입구)의 출구 `수련장`을 본다. */
  function revealTrainingExit(resolve: ReturnType<typeof setup>) {
    const exit = graph.get(VISIBLE_ROOM)?.exits.find(({ name }) => name === '수련장')
    if (exit === undefined) throw new Error('86번 방에 수련장 출구가 없다')
    return revealExit(exit, { seesInvisible: false, knownRoom: (id) => resolve(ID, id) })
  }

  it('86번 방의 출구 수련장은 기록이 없으면 모름이다', () => {
    expect(revealTrainingExit(setup())).toEqual({ kind: 'unknown' })
  })

  it('안에 가 봤으면 86번 방의 출구 수련장이 밝혀진다', () => {
    const name = graph.get(HIDDEN_ROOM)?.name
    // 방 노드를 통째로 넘기면 점유자까지 와이어로 나갈 수 있다. 번호와 이름만 있어야 한다.
    expect(revealTrainingExit(setup(addExploredRoom('', HIDDEN_ROOM)))).toEqual({
      kind: 'known',
      room: { roomId: HIDDEN_ROOM, name },
    })
  })

  it('처음부터 보이는 방은 기록이 없어도 안다', () => {
    expect(setup()(ID, VISIBLE_ROOM)?.name).toBe(graph.get(VISIBLE_ROOM)?.name)
  })

  it('기록이 있어도 이어진 방이 없으면 모른다', () => {
    const resolve = setup(addExploredRoom('', HIDDEN_ROOM), { resolveRoom: () => undefined })
    expect(resolve(ID, HIDDEN_ROOM)).toBeUndefined()
    expect(revealTrainingExit(resolve)).toEqual({ kind: 'unknown' })
  })

  it('배치가 없으면 가 본 방도 처음부터 보이는 방도 모른다', () => {
    const resolve = setup(addExploredRoom('', HIDDEN_ROOM), { worldMap: undefined })
    expect(resolve(ID, HIDDEN_ROOM)).toBeUndefined()
    expect(resolve(ID, VISIBLE_ROOM)).toBeUndefined()
  })

  it('등록되지 않은 캐릭터는 아무 방도 모른다', () => {
    expect(setup()('ghost', VISIBLE_ROOM)).toBeUndefined()
  })

  it('부를 때마다 지금의 기록을 읽는다', () => {
    const liveRegistry = createLiveCharacterRegistry()
    const character = makeCharacter({ _id: ID })
    liveRegistry.register({ character, inventory: [] })
    const resolve = createKnownRoomResolver({
      worldMap: loadWorldMap(),
      liveRegistry,
      resolveRoom: (roomId) => makeRoom({ roomId }),
    })
    expect(resolve(ID, HIDDEN_ROOM)).toBeUndefined()

    character.exploredRooms = addExploredRoom('', HIDDEN_ROOM)

    expect(resolve(ID, HIDDEN_ROOM)?.roomId).toBe(HIDDEN_ROOM)
  })
})
