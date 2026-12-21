import { describe, expect, it, vi } from 'vitest'
import { SPELL_NO, type Character, type RoomNode } from 'shared'
import { XINVIS, XNOSEE, XSECRT } from '../../world/door.js'
import { XCLIMB } from '../../world/moveGates.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { exitFlags, makeExitTo, makeRoomViewSources } from '../../world/roomFixtures.testutil.js'
import type { MoveHandlerDeps } from './move.js'
import {
  actor,
  makeCharacter,
  makeFallDeps,
  makeLive,
  makeRoom,
  makeTryMoveDeps,
  noNames,
} from './move.testutil.js'
import { createGoHandler } from './go.js'

/**
 * `world:go` 핸들러 — 출구 해석(`find_ext`, room.c:736-761)과 사전 단계 순서(command6.c:94-115).
 *
 * 출발 방은 100이고, 각 출구는 서로 다른 도착 방(201~)으로 가서 도착 방 번호로 어느 출구를 골랐는지 본다.
 * 기본 전투상태는 없다(`makeFallDeps`의 조회가 undefined) — 공격 대기는 0이라 통과하고, 등반 출구만 격리된다.
 */

type GoCommand = { type: 'world:go'; exit?: string; exitOrdinal?: number; id?: string }

/** 출발 방 100(출구 목록)과 각 출구의 도착 방을 만든다. 도착 방은 출구가 없는 빈 방이다. */
function rooms(exits: RoomNode['exits']): RoomNode[] {
  const source = makeRoom(100, exits, ['me'])
  const targets = exits.map((exit) => makeRoom(exit.targetRoomId, []))
  return [source, ...targets]
}

function makeGoHandler(graph: RoomNode[], overrides: Partial<MoveHandlerDeps> = {}) {
  const { deps } = makeTryMoveDeps(graph)
  const handler = createGoHandler({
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

/** 문서를 덮어쓴 라이브 엔트리를 돌려주는 레지스트리. */
function liveWith(character: Partial<Character>): MoveHandlerDeps['liveRegistry'] {
  const live: LiveCharacter = { character: { ...makeCharacter(100), ...character }, inventory: [] }
  return { get: vi.fn(() => live), register: vi.fn() }
}

function go(graph: RoomNode[], command: Omit<GoCommand, 'type'>, overrides = {}) {
  const { handler, deps } = makeGoHandler(graph, overrides)
  return { result: handler({ type: 'world:go', ...command }, actor), deps }
}

const arrivedAt = (roomId: number): unknown =>
  expect.objectContaining({ type: 'world:room', roomId }) as unknown

const exitNotFound = (correlationId?: string) => ({
  type: 'error',
  code: 'rule_rejected',
  message: '그런 출구는 없습니다.',
  ...(correlationId === undefined ? {} : { correlationId }),
})

describe('createGoHandler — 인자 없음', () => {
  it('exit가 없으면 "어디로 가고 싶으세요?"로 거부하고 방을 조회하지 않는다', () => {
    const graph = rooms([makeExitTo('문', 201)])
    const { result, deps } = go(graph, { id: 'g1' })

    // command6.c:94-97
    expect(result).toEqual({
      type: 'error',
      code: 'rule_rejected',
      message: '어디로 가고 싶으세요?',
      correlationId: 'g1',
    })
    expect(deps.resolveRoom).not.toHaveBeenCalled()
    expect(deps.broadcastLeave).not.toHaveBeenCalled()
  })

  it('world:go가 아닌 명령은 undefined다(방어 narrow)', () => {
    const { handler } = makeGoHandler(rooms([]))
    expect(handler({ type: 'world:move', direction: '동' }, actor)).toBeUndefined()
  })
})

describe('createGoHandler — 출구 해석(find_ext)', () => {
  it('접두 일치 — "승"이 "승강기"를 고른다', () => {
    // room.c:749 — strncmp 접두는 음절(EUC-KR 2바이트) 단위라 "무"는 "문"의 접두가 아니다
    expect(go(rooms([makeExitTo('승강기', 201)]), { exit: '승' }).result).toEqual(arrivedAt(201))
    expect(go(rooms([makeExitTo('문', 201)]), { exit: '무' }).result).toEqual(exitNotFound())
  })

  it('앞선 긴 이름이 우선한다 — 방 782 모양(남서·북동·남)에서 "남"은 "남서"다', () => {
    const graph = rooms([makeExitTo('남서', 201), makeExitTo('북동', 202), makeExitTo('남', 203)])
    // room.c:749 — 출구 목록 순서대로 첫 접두 일치
    expect(go(graph, { exit: '남' }).result).toEqual(arrivedAt(201))
  })

  it('서수 2 — "문"·"문짝" 방에서 두 번째 접두 일치인 "문짝"을 고른다', () => {
    const graph = rooms([makeExitTo('문', 201), makeExitTo('문짝', 202)])
    // room.c:752-756
    expect(go(graph, { exit: '문', exitOrdinal: 2 }).result).toEqual(arrivedAt(202))
    expect(go(graph, { exit: '문', exitOrdinal: 1 }).result).toEqual(arrivedAt(201))
  })

  it('앞의 XINVIS·XNOSEE 출구는 서수를 밀지 않는다', () => {
    const graph = rooms([
      makeExitTo('문', 201, exitFlags(XINVIS)),
      makeExitTo('문', 202, exitFlags(XNOSEE)),
      makeExitTo('문', 203),
      makeExitTo('문짝', 204),
    ])
    // room.c:750-756 — 보이지 않는 출구는 세지 않는다
    expect(go(graph, { exit: '문' }).result).toEqual(arrivedAt(203))
    expect(go(graph, { exit: '문', exitOrdinal: 2 }).result).toEqual(arrivedAt(204))
  })

  it('XNOSEE 출구는 정확한 이름이어도 지목되지 않는다', () => {
    // room.c:750
    const graph = rooms([makeExitTo('비상구', 201, exitFlags(XNOSEE))])
    expect(go(graph, { exit: '비상구', id: 'g2' }).result).toEqual(exitNotFound('g2'))
  })

  it('XINVIS 출구는 합성 flags에 PDINVI가 있을 때만 지목된다(투명 감지 주문 효과 포함)', () => {
    const graph = rooms([makeExitTo('입구', 201, exitFlags(XINVIS))])
    const detecting = { buffs: { [String(SPELL_NO.SDINVI)]: { until: 100 } } }

    // room.c:751
    expect(go(graph, { exit: '입구' }).result).toEqual(exitNotFound())
    expect(go(graph, { exit: '입구' }, { liveRegistry: liveWith(detecting) }).result).toEqual(
      arrivedAt(201),
    )
    // 주문 효과가 만료된 시각이면 PDINVI가 합성되지 않는다.
    const expired = { liveRegistry: liveWith(detecting), now: () => 101 }
    expect(go(graph, { exit: '입구' }, expired).result).toEqual(exitNotFound())
  })

  it('XSECRT 출구는 이름 해석에서 거르지 않아 지목된다', () => {
    const graph = rooms([makeExitTo('비밀문', 201, exitFlags(XSECRT))])
    expect(go(graph, { exit: '비밀' }).result).toEqual(arrivedAt(201))
  })

  it('일치하는 출구가 없으면 "그런 출구는 없습니다."이고 이동 방송이 없다', () => {
    const { result, deps } = go(rooms([makeExitTo('문', 201)]), { exit: '창', id: 'g3' })

    // command6.c:99-105
    expect(result).toEqual(exitNotFound('g3'))
    expect(deps.broadcastLeave).not.toHaveBeenCalled()
  })

  it('출발 방이 그래프에 없으면 "그런 출구는 없습니다."다', () => {
    const graph = rooms([makeExitTo('문', 201)])
    const nowhere = { liveRegistry: { get: vi.fn(() => makeLive(999)), register: vi.fn() } }
    // command6.c:99-105
    expect(go(graph, { exit: '문' }, nowhere).result).toEqual(exitNotFound())
  })
})

describe('createGoHandler — 사전 단계 순서', () => {
  const silenced = { statusEffects: { silence: { until: 100 } } }

  it('출구 없음이 침묵보다 앞이다 — 침묵 이동자가 없는 출구를 지목하면 exitNotFound다', () => {
    const graph = rooms([makeExitTo('문', 201)])
    const overrides = { liveRegistry: liveWith(silenced) }

    // command6.c:99 → command6.c:107
    expect(go(graph, { exit: '창' }, overrides).result).toEqual(exitNotFound())
    // command6.c:107-110 — 출구가 있으면 침묵이 go 문구로 막는다
    expect(go(graph, { exit: '문' }, overrides).result).toEqual({
      type: 'error',
      code: 'rule_rejected',
      message: '당신은 움직일 수가 없습니다.',
    })
  })

  it('라이브 엔트리가 없으면 error{internal}이다', () => {
    const missing = { liveRegistry: { get: vi.fn(() => undefined), register: vi.fn() } }
    const { result, deps } = go(rooms([makeExitTo('문', 201)]), { exit: '문', id: 'g4' }, missing)

    expect(result).toMatchObject({ type: 'error', code: 'internal', correlationId: 'g4' })
    expect(deps.resolveRoom).not.toHaveBeenCalled()
  })

  it('전투상태가 없고 해석한 출구가 등반 판정 출구면 error{internal}로 격리하고 옮기지 않는다', () => {
    const graph = rooms([makeExitTo('문', 201, exitFlags(XCLIMB))])
    const fall = makeFallDeps()
    const { result, deps } = go(graph, { exit: '문', id: 'g5' }, { fall })

    // command6.c:174-202 — 등반 판정 hp가 없으면 진행하지 않는다
    expect(result).toMatchObject({ type: 'error', code: 'internal', correlationId: 'g5' })
    expect(deps.broadcastLeave).not.toHaveBeenCalled()
    expect(fall.logger.error).toHaveBeenCalledTimes(1)
    expect(graph[0]?.occupants.has('me')).toBe(true)
  })

  it('전투상태가 없어도 등반 판정이 걸리지 않는 출구는 진행한다', () => {
    const graph = rooms([makeExitTo('문', 201, exitFlags(XCLIMB)), makeExitTo('문짝', 202)])
    expect(go(graph, { exit: '문', exitOrdinal: 2 }).result).toEqual(arrivedAt(202))
  })

  it('전투상태가 없고 출구도 없으면 격리보다 exitNotFound가 앞이다', () => {
    const graph = rooms([makeExitTo('문', 201, exitFlags(XCLIMB))])
    expect(go(graph, { exit: '창' }).result).toEqual(exitNotFound())
  })
})
