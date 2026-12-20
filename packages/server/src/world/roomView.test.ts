import { describe, it, expect, expectTypeOf, vi } from 'vitest'
import type { ServerEvent } from 'shared'
import type { ResolveActorFlags } from './occupantVisibility.js'
import { XSECRT, XINVIS, XNOSEE, XLOCKD } from './door.js'
import { OHIDDN, OSCENE, OINVIS, MHIDDN, MINVIS, MPERMT } from './hexFlags.js'
import { createRoomViewProjector, projectRoomView, type RoomView } from './roomView.js'
import {
  HIDDEN_FLAGS,
  NO_FLAGS,
  exitFlags,
  flagsHex,
  makeExit,
  makeItem,
  makeCreature,
  makeRoom,
  makeRoomViewSources,
} from './roomFixtures.testutil.js'

/**
 * projectRoomView — 오라클 방 표시 규칙(room.c) 변환 단위 스펙.
 *
 * 두 flags 표현이 섞인다: 출구는 바이트당 한 원소인 number[](door.ts hasFlag), 아이템·몬스터는
 * 16자 hex string(hexFlags.ts F_ISSET). 픽스처는 손으로 비트를 계산하지 않고 setFlag·F_SET
 * 헬퍼로 만든다(roomFixtures.testutil.ts) — 바이트 오프셋 실수를 원천 차단한다.
 */

/** 이름 리졸버·flags 리졸버로 방 뷰 입력 묶음을 만든다(시야 입력은 기본값). */
const sourcesOf = (
  resolveCharacterName: (characterId: string) => string | undefined,
  resolveActorFlags: ResolveActorFlags,
) => makeRoomViewSources({ resolveCharacterName, resolveActorFlags })

/** 모든 characterId를 `이름:<id>`로 해석하는 기본 리졸버. */
const resolveAll = (characterId: string): string => `이름:${characterId}`

/** 기본 관찰자 — 숨은 점유자가 없는 기존 필터 케이스의 관찰자. */
const OBSERVER = 'observer'

/** 점유자 flags 없음. */
const NO_HIDDEN: ResolveActorFlags = () => ''

/** `hiddenIds`에 든 점유자를 숨은(PHIDDN) 것으로 보는 flags 리졸버. */
function hiddenFlags(...hiddenIds: string[]): ResolveActorFlags {
  const hidden = new Set(hiddenIds)
  return (id) => (hidden.has(id) ? HIDDEN_FLAGS : '')
}

describe('projectRoomView — 비필터 방 전량 변환', () => {
  it('필터 대상이 없으면 출구·점유자·아이템·몬스터를 전부 싣는다', () => {
    const room = makeRoom({
      roomId: 42,
      exits: [makeExit('동'), makeExit('북')],
      items: [makeItem('42:0', '동전'), makeItem('42:1', '단검')],
      occupants: new Set(['c1', 'c2']),
      creatures: [makeCreature('42:m0', '좀도둑'), makeCreature('42:m1', '들쥐')],
    })

    const view = projectRoomView(room, sourcesOf(resolveAll, NO_HIDDEN), OBSERVER)

    expect(view).toEqual({
      roomId: 42,
      name: '작은 방',
      longDesc: '먼지 쌓인 작은 방이다.',
      exits: ['동', '북'],
      occupants: [
        { characterId: 'c1', name: '이름:c1' },
        { characterId: 'c2', name: '이름:c2' },
      ],
      items: [
        { instanceId: '42:0', name: '동전' },
        { instanceId: '42:1', name: '단검' },
      ],
      creatures: [
        { instanceId: '42:m0', name: '좀도둑', level: 3 },
        { instanceId: '42:m1', name: '들쥐', level: 3 },
      ],
    })
  })

  it('shortDesc를 싣지 않는다(2341방 중 2327방이 빈 문자열 — 스펙 §3.1)', () => {
    const room = makeRoom({ shortDesc: '싣지 않을 값' })

    const view = projectRoomView(room, sourcesOf(resolveAll, NO_HIDDEN), OBSERVER)

    expect(view).not.toHaveProperty('shortDesc')
  })

  it('필터에 걸리지 않는 출구 플래그(XLOCKD)는 제외하지 않는다', () => {
    const room = makeRoom({ exits: [makeExit('문', exitFlags(XLOCKD))] })

    expect(projectRoomView(room, sourcesOf(resolveAll, NO_HIDDEN), OBSERVER).exits).toEqual(['문'])
  })

  it('필터에 걸리지 않는 몬스터 플래그(MPERMT)는 제외하지 않는다', () => {
    const room = makeRoom({
      creatures: [makeCreature('1:m0', '고정몹', { flags: flagsHex(MPERMT) })],
    })

    expect(projectRoomView(room, sourcesOf(resolveAll, NO_HIDDEN), OBSERVER).creatures).toEqual([
      { instanceId: '1:m0', name: '고정몹', level: 3 },
    ])
  })
})

describe('projectRoomView — 출구 가시성 필터', () => {
  it.each([
    ['XSECRT', XSECRT],
    ['XINVIS', XINVIS],
    ['XNOSEE', XNOSEE],
  ])('%s 출구를 제외한다', (_label, bit) => {
    const room = makeRoom({
      exits: [makeExit('동'), makeExit('비밀문', exitFlags(bit))],
    })

    expect(projectRoomView(room, sourcesOf(resolveAll, NO_HIDDEN), OBSERVER).exits).toEqual(['동'])
  })

  it('여러 가시성 비트가 겹친 출구를 제외한다', () => {
    const room = makeRoom({
      exits: [makeExit('비밀문', exitFlags(XSECRT, XINVIS, XNOSEE)), makeExit('서')],
    })

    expect(projectRoomView(room, sourcesOf(resolveAll, NO_HIDDEN), OBSERVER).exits).toEqual(['서'])
  })
})

describe('projectRoomView — 아이템 가시성 필터', () => {
  it.each([
    ['OHIDDN', OHIDDN],
    ['OSCENE', OSCENE],
    ['OINVIS', OINVIS],
  ])('%s 아이템을 제외한다', (_label, bit) => {
    const room = makeRoom({
      items: [makeItem('1:0', '동전'), makeItem('1:1', '숨긴 열쇠', flagsHex(bit))],
    })

    expect(projectRoomView(room, sourcesOf(resolveAll, NO_HIDDEN), OBSERVER).items).toEqual([
      { instanceId: '1:0', name: '동전' },
    ])
  })

  it('컨테이너 중첩 아이템(contains)으로 재귀하지 않는다 — 바닥 아이템만 나열', () => {
    const room = makeRoom({
      items: [makeItem('1:0', '상자', NO_FLAGS, [makeItem('1:0.0', '보석')])],
    })

    expect(projectRoomView(room, sourcesOf(resolveAll, NO_HIDDEN), OBSERVER).items).toEqual([
      { instanceId: '1:0', name: '상자' },
    ])
  })
})

describe('projectRoomView — 몬스터 가시성·생존 필터', () => {
  it.each([
    ['MHIDDN', MHIDDN],
    ['MINVIS', MINVIS],
  ])('%s 몬스터를 제외한다', (_label, bit) => {
    const room = makeRoom({
      creatures: [
        makeCreature('1:m0', '들쥐'),
        makeCreature('1:m1', '숨은 자객', { flags: flagsHex(bit) }),
      ],
    })

    expect(projectRoomView(room, sourcesOf(resolveAll, NO_HIDDEN), OBSERVER).creatures).toEqual([
      { instanceId: '1:m0', name: '들쥐', level: 3 },
    ])
  })

  it.each([
    ['hpcur = 0', 0],
    ['hpcur < 0', -5],
  ])('%s 몬스터를 제외한다', (_label, hpcur) => {
    const room = makeRoom({
      creatures: [makeCreature('1:m0', '들쥐'), makeCreature('1:m1', '시체', { hpcur })],
    })

    expect(projectRoomView(room, sourcesOf(resolveAll, NO_HIDDEN), OBSERVER).creatures).toEqual([
      { instanceId: '1:m0', name: '들쥐', level: 3 },
    ])
  })

  it('hpcur = 1 몬스터는 그대로 싣는다(경계값)', () => {
    const room = makeRoom({ creatures: [makeCreature('1:m0', '빈사 들쥐', { hpcur: 1 })] })

    expect(projectRoomView(room, sourcesOf(resolveAll, NO_HIDDEN), OBSERVER).creatures).toEqual([
      { instanceId: '1:m0', name: '빈사 들쥐', level: 3 },
    ])
  })
})

describe('projectRoomView — 점유자 이름 해석', () => {
  it('이름 해석에 실패한(undefined) 점유자를 제외한다', () => {
    const room = makeRoom({ occupants: new Set(['c1', 'ghost', 'c2']) })
    const resolve = (id: string): string | undefined => (id === 'ghost' ? undefined : `이름:${id}`)

    expect(projectRoomView(room, sourcesOf(resolve, NO_HIDDEN), OBSERVER).occupants).toEqual([
      { characterId: 'c1', name: '이름:c1' },
      { characterId: 'c2', name: '이름:c2' },
    ])
  })

  it('빈 문자열로 해석된 점유자를 제외한다(와이어 계약 name.min(1))', () => {
    const room = makeRoom({ occupants: new Set(['c1', 'nameless']) })
    const resolve = (id: string): string | undefined => (id === 'nameless' ? '' : `이름:${id}`)

    expect(projectRoomView(room, sourcesOf(resolve, NO_HIDDEN), OBSERVER).occupants).toEqual([
      { characterId: 'c1', name: '이름:c1' },
    ])
  })

  it('본인 characterId도 제외하지 않는다 — 제외는 클라이언트 책임(스펙 §4)', () => {
    const room = makeRoom({ occupants: new Set(['self', 'other']) })

    expect(projectRoomView(room, sourcesOf(resolveAll, NO_HIDDEN), OBSERVER).occupants).toEqual([
      { characterId: 'other', name: '이름:other' },
      { characterId: 'self', name: '이름:self' },
    ])
  })

  it('점유자를 도착 순서와 무관하게 이름(EUC-KR 바이트) 순서로 싣는다 — 관찰자 본인 포함', () => {
    const names: Record<string, string> = { late: '테스토스', early: '테이', self: '타이' }
    const room = makeRoom({ occupants: new Set(['early', 'self', 'late']) })

    expect(
      projectRoomView(
        room,
        sourcesOf((id) => names[id], NO_HIDDEN),
        'self',
      ).occupants,
    ).toEqual([
      { characterId: 'self', name: '타이' },
      { characterId: 'late', name: '테스토스' },
      { characterId: 'early', name: '테이' },
    ])
  })

  it('점유자가 없으면 빈 배열을 싣는다', () => {
    expect(
      projectRoomView(makeRoom(), sourcesOf(resolveAll, NO_HIDDEN), OBSERVER).occupants,
    ).toEqual([])
  })
})

describe('projectRoomView — 점유자 은신 필터(PHIDDN, D8)', () => {
  it('숨은 점유자를 다른 관찰자의 뷰에서 뺀다', () => {
    const room = makeRoom({ occupants: new Set(['a', 'b']) })

    expect(projectRoomView(room, sourcesOf(resolveAll, hiddenFlags('a')), 'b').occupants).toEqual([
      { characterId: 'b', name: '이름:b' },
    ])
  })

  it('관찰자 본인이 숨어 있으면 본인 뷰에는 본인을 남긴다', () => {
    const room = makeRoom({ occupants: new Set(['a', 'b']) })

    expect(projectRoomView(room, sourcesOf(resolveAll, hiddenFlags('a')), 'a').occupants).toEqual([
      { characterId: 'a', name: '이름:a' },
      { characterId: 'b', name: '이름:b' },
    ])
  })

  it('숨지 않은 점유자는 순서 그대로 싣는다', () => {
    const room = makeRoom({ occupants: new Set(['a', 'h', 'b', 'c']) })

    expect(projectRoomView(room, sourcesOf(resolveAll, hiddenFlags('h')), 'c').occupants).toEqual([
      { characterId: 'a', name: '이름:a' },
      { characterId: 'b', name: '이름:b' },
      { characterId: 'c', name: '이름:c' },
    ])
  })

  it('관찰자가 방에 없어도(점유자 아님) 숨은 점유자를 뺀다', () => {
    const room = makeRoom({ occupants: new Set(['a', 'b']) })

    expect(
      projectRoomView(room, sourcesOf(resolveAll, hiddenFlags('a', 'b')), 'outsider').occupants,
    ).toEqual([])
  })

  it('은신 필터는 출구·아이템·몬스터 필터에 영향을 주지 않는다', () => {
    const room = makeRoom({
      exits: [makeExit('동'), makeExit('비밀문', exitFlags(XSECRT))],
      items: [makeItem('1:0', '동전'), makeItem('1:1', '소품', flagsHex(OSCENE))],
      occupants: new Set(['a', 'b']),
      creatures: [makeCreature('1:m0', '들쥐'), makeCreature('1:m1', '시체', { hpcur: 0 })],
    })

    const hiddenView = projectRoomView(room, sourcesOf(resolveAll, hiddenFlags('a')), 'b')
    const plainView = projectRoomView(room, sourcesOf(resolveAll, NO_HIDDEN), OBSERVER)

    expect({ ...hiddenView, occupants: [] }).toEqual({ ...plainView, occupants: [] })
  })

  it('숨은 점유자의 이름을 해석하지 않는다(필터가 이름 해석보다 먼저)', () => {
    const room = makeRoom({ occupants: new Set(['a', 'b']) })
    const resolved: string[] = []

    projectRoomView(
      room,
      sourcesOf((id) => {
        resolved.push(id)
        return `이름:${id}`
      }, hiddenFlags('a')),
      'b',
    )

    expect(resolved).toEqual(['b'])
  })
})

/**
 * 전송 1회 투영기 — 방 단위 수신자별 전송이 관찰자마다 같은 판정을 반복하지 않게(O(N²) 방지) 관찰자 무관
 * 결과(출구·아이템·몬스터, 점유자별 은신 판정·이름)를 캐시한다. 결과는 관찰자마다 `projectRoomView`와 같다.
 */
describe('createRoomViewProjector — 전송 1회 캐시', () => {
  const ids = ['a', 'h1', 'b', 'h2', 'c']

  it('관찰자마다 projectRoomView와 같은 뷰를 돌려준다(숨은 관찰자 본인은 자기 자리에 남는다)', () => {
    const room = makeRoom({
      exits: [makeExit('동'), makeExit('비밀문', exitFlags(XSECRT))],
      items: [makeItem('1:0', '동전')],
      occupants: new Set(ids),
      creatures: [makeCreature('1:m0', '들쥐')],
    })
    const hidden = new Set(['h1', 'h2'])
    const project = createRoomViewProjector(
      room,
      sourcesOf(resolveAll, (id) => (hidden.has(id) ? HIDDEN_FLAGS : '')),
    )

    for (const observerId of [...ids, 'outsider']) {
      expect(project(observerId)).toEqual(
        projectRoomView(room, sourcesOf(resolveAll, hiddenFlags('h1', 'h2')), observerId),
      )
    }
  })

  it('점유자 은신 판정은 관찰자 수와 무관하게 점유자당 1회다', () => {
    const room = makeRoom({ occupants: new Set(ids) })
    const resolveActorFlags = vi.fn((id: string) => (id.startsWith('h') ? HIDDEN_FLAGS : ''))
    const project = createRoomViewProjector(room, sourcesOf(resolveAll, resolveActorFlags))

    for (const observerId of ids) project(observerId)

    expect(resolveActorFlags).toHaveBeenCalledTimes(ids.length)
  })

  it('점유자 이름은 1회씩, 숨은 점유자 이름은 본인 뷰를 만들 때만 해석한다', () => {
    const room = makeRoom({ occupants: new Set(ids) })
    const resolve = vi.fn((id: string) => `이름:${id}`)
    const project = createRoomViewProjector(
      room,
      sourcesOf(resolve, (id) => (id.startsWith('h') ? HIDDEN_FLAGS : '')),
    )

    for (const observerId of ['a', 'b', 'c']) project(observerId)
    expect(resolve.mock.calls.map(([id]) => id)).toEqual(['a', 'b', 'c'])

    project('h1')
    project('h1')
    expect(resolve.mock.calls.map(([id]) => id)).toEqual(['a', 'b', 'c', 'h1'])
  })

  it('생성 시점에는 아무것도 계산하지 않는다(첫 관찰자 빌드에서 계산)', () => {
    const room = makeRoom({ occupants: new Set(ids) })
    const resolveActorFlags = vi.fn(() => '')
    const resolve = vi.fn(resolveAll)

    createRoomViewProjector(room, sourcesOf(resolve, resolveActorFlags))

    expect(resolveActorFlags).not.toHaveBeenCalled()
    expect(resolve).not.toHaveBeenCalled()
  })

  it('판정이 던지면 그 관찰자 호출만 던지고 기억하지 않아 다음 관찰자에서 다시 판정한다', () => {
    const room = makeRoom({ occupants: new Set(['a']) })
    let fail = true
    const resolveActorFlags = vi.fn(() => {
      if (fail) throw new Error('boom')
      return ''
    })
    const project = createRoomViewProjector(room, sourcesOf(resolveAll, resolveActorFlags))

    expect(() => project('x')).toThrow('boom')
    fail = false
    expect(project('y').occupants).toEqual([{ characterId: 'a', name: '이름:a' }])
    expect(resolveActorFlags).toHaveBeenCalledTimes(2)
  })

  it('관찰자 본인의 은신 판정은 건너뛴다(본인 판정 실패가 본인 뷰를 막지 않는다)', () => {
    const room = makeRoom({ occupants: new Set(['a']) })
    const project = createRoomViewProjector(
      room,
      sourcesOf(resolveAll, () => {
        throw new Error('boom')
      }),
    )

    expect(project('a').occupants).toEqual([{ characterId: 'a', name: '이름:a' }])
  })
})

describe('projectRoomView — 원본 값 보존', () => {
  it('빈 name·빈 longDesc를 그대로 통과시킨다(표시 fallback은 클라 책임)', () => {
    const room = makeRoom({ name: '', longDesc: '' })

    const view = projectRoomView(room, sourcesOf(resolveAll, NO_HIDDEN), OBSERVER)

    expect(view.name).toBe('')
    expect(view.longDesc).toBe('')
  })

  it('입력 room과 그 하위 배열·객체를 변형하지 않는다', () => {
    const room = makeRoom({
      exits: [makeExit('동'), makeExit('비밀문', exitFlags(XSECRT))],
      items: [makeItem('1:0', '동전'), makeItem('1:1', '소품', flagsHex(OSCENE))],
      occupants: new Set(['c1', 'ghost']),
      creatures: [makeCreature('1:m0', '들쥐'), makeCreature('1:m1', '시체', { hpcur: 0 })],
    })
    const before = structuredClone(room)

    projectRoomView(
      room,
      sourcesOf((id) => (id === 'ghost' ? undefined : `이름:${id}`), NO_HIDDEN),
      OBSERVER,
    )

    expect(room).toEqual(before)
  })

  it('산출 배열이 입력 배열과 동일 참조가 아니다', () => {
    const room = makeRoom({ exits: [makeExit('동')] })

    const view = projectRoomView(room, sourcesOf(resolveAll, NO_HIDDEN), OBSERVER)

    expect(view.exits).not.toBe(room.exits)
    expect(view.items).not.toBe(room.items)
    expect(view.creatures).not.toBe(room.creatures)
  })
})

describe('RoomView 타입', () => {
  it('world:room 페이로드에서 type·refresh를 뺀 기존 표현과 같다', () => {
    expectTypeOf<RoomView>().toEqualTypeOf<
      Omit<Extract<ServerEvent, { type: 'world:room' }>, 'type' | 'refresh'>
    >()
  })
})
