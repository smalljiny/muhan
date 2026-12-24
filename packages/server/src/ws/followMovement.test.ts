import { describe, expect, it, vi } from 'vitest'
import type { ClientCommand, ServerEvent } from 'shared'
import { withFollowers } from './followMovement.js'
import {
  arrivedEvent,
  AWAY,
  connectionOf,
  HERE,
  setupFollow,
  type FollowSetupOptions,
} from './handlers/follow.testutil.js'
import type { CommandHandler } from './commandHandler.js'
import { makeErrorEvent } from './serverEvent.js'

/**
 * 따르는 사람 이동 래퍼 — 원본 `move`(command2.c:573-584)·`go`(command6.c:308-319)의 추종 재귀. 안쪽 핸들러는
 * 가짜다: 캐릭터마다 정한 결과대로 라이브 `currentRoom`을 바꾸고 이벤트를 낸다. 대장은 늘 a다.
 */

/** 안쪽 핸들러 한 번의 결과. 정하지 않은 캐릭터는 `pass`다. */
type Outcome = 'pass' | 'pass-hurt' | 'reject' | 'hurt' | 'died' | 'throw'

const FELL: ServerEvent = { type: 'world:fell', outcome: { kind: 'hurt', damage: 3 } }
const roomEvent = (id: string) => arrivedEvent(`${id}의 새 방`)
const MOVE: ClientCommand = { type: 'world:move', direction: '북', id: 'm1' }
const REJECTED = '그쪽으로는 갈 수 없습니다'

interface Options extends Pick<FollowSetupOptions, 'follows' | 'throwsFor'> {
  readonly outcomes?: Readonly<Record<string, Outcome>>
  /** 출발 방이 아닌 곳에 있는 사람. */
  readonly away?: readonly string[]
  /** 라이브 연결이 없는(link-dead) 사람. */
  readonly offline?: readonly string[]
  /** 안쪽 핸들러가 그 사람을 처리한 직후 부른다. */
  readonly afterInner?: (id: string, moveTo: (id: string, roomId: number) => void) => void
}

function setup(options: Options = {}) {
  const { outcomes = {}, away = [], offline = [], ...rest } = options
  const harness = setupFollow({
    ...rest,
    self: null,
    others: ['a', 'b', 'c', 'd'].map((id) => ({
      _id: id,
      name: id,
      currentRoom: away.includes(id) ? AWAY : HERE,
    })),
    overrides: { resolveConnection: (id) => (offline.includes(id) ? undefined : connectionOf(id)) },
  })
  const { liveRegistry } = harness.deps
  const moveTo = (id: string, roomId: number) => {
    const live = liveRegistry.get(id)
    if (live !== undefined) live.character.currentRoom = roomId
  }
  const respond = (who: string, command: ClientCommand): ReturnType<CommandHandler> => {
    const outcome = outcomes[who] ?? 'pass'
    if (outcome === 'throw') throw new Error('inner boom')
    if (outcome === 'reject') {
      const id = 'id' in command ? command.id : undefined
      return makeErrorEvent('rule_rejected', REJECTED, id)
    }
    if (outcome === 'hurt') return [FELL]
    moveTo(who, AWAY)
    if (outcome === 'died') return undefined
    return outcome === 'pass-hurt' ? [FELL, roomEvent(who)] : roomEvent(who)
  }
  const inner = vi.fn<CommandHandler>((command, { characterId }) => {
    const result = respond(characterId, command)
    options.afterInner?.(characterId, moveTo)
    return result
  })
  const handler = withFollowers(inner, harness.deps)
  return {
    ...harness,
    inner,
    moveTo,
    /** 안쪽 핸들러가 대장(늘 첫 호출)에게 돌려준 값. */
    leaderResult: (): unknown => inner.mock.results[0]?.value,
    /** 대장 a가 명령을 친다. */
    lead: (command: ClientCommand = MOVE) =>
      handler(command, { accountId: 'acct-a', characterId: 'a' }),
    /** 안쪽 핸들러가 불린 캐릭터, 순서대로. */
    called: () => inner.mock.calls.map(([, actor]) => actor.characterId),
    roomOf: (id: string) => liveRegistry.get(id)?.character.currentRoom,
  }
}

describe('withFollowers — 데려가지 않는 경우', () => {
  it('따르는 사람이 없으면 안쪽 결과를 같은 참조로 돌려주고 따로 보내지 않는다', () => {
    const h = setup({ outcomes: { a: 'pass-hurt' } })

    const result = h.lead()

    expect(result).toBeDefined()
    expect(result).toBe(h.leaderResult())
    expect(h.called()).toEqual(['a'])
    expect(h.sent).toEqual([])
  })

  it.each<[string, Outcome]>([
    ['거부되면', 'reject'],
    ['등반 부상으로 같은 방에 남으면', 'hurt'],
    ['낙상으로 죽어 부활 방으로 옮겨지면', 'died'],
  ])('대장이 %s 따르는 사람은 움직이지 않고 결과는 같은 참조다', (_name, outcome) => {
    const h = setup({ follows: [['b', 'a']], outcomes: { a: outcome } })

    const result = h.lead()

    expect(result).toBe(h.leaderResult())
    expect(h.called()).toEqual(['a'])
    expect(h.sent).toEqual([])
    expect(h.roomOf('b')).toBe(HERE)
  })

  it('방 화면을 받았어도 방이 그대로면 따르는 사람은 움직이지 않는다', () => {
    // 출구가 출발 방으로 되돌아오는 경우다.
    const h = setup({ follows: [['b', 'a']], afterInner: (id, moveTo) => moveTo(id, HERE) })

    expect(h.lead()).toBe(h.leaderResult())
    expect(h.called()).toEqual(['a'])
  })

  it.each<[string, Pick<Options, 'away' | 'offline'>]>([
    ['모두 다른 방에 있으면', { away: ['b', 'c'] }],
    ['모두 연결이 없으면', { offline: ['b', 'c'] }],
  ])('따르는 사람이 %s 결과를 같은 참조로 돌려주고 따로 보내지 않는다', (_name, absent) => {
    const h = setup({
      follows: [
        ['b', 'a'],
        ['c', 'a'],
      ],
      outcomes: { a: 'pass-hurt' },
      ...absent,
    })

    const result = h.lead()

    expect(result).toBeDefined()
    expect(result).toBe(h.leaderResult())
    expect(h.called()).toEqual(['a'])
    expect(h.sent).toEqual([])
  })

  it('다른 방에 있거나 라이브가 아니거나 연결이 없는 사람은 건너뛰고 관계는 남긴다', () => {
    const h = setup({
      follows: [
        ['b', 'a'],
        ['c', 'a'],
        ['ghost', 'a'],
        ['d', 'a'],
      ],
      away: ['b'],
      offline: ['c'],
    })

    h.lead()

    expect(h.called()).toEqual(['a', 'd'])
    expect(h.roomOf('c')).toBe(HERE)
    expect(h.followRegistry.followersOf('a')).toEqual(['d', 'ghost', 'c', 'b'])
    expect(h.logError).not.toHaveBeenCalled()
  })
})

describe('withFollowers — 따라가기', () => {
  it('대장 이벤트를 먼저 모두 보내고, 최근에 따른 사람부터 움직이며, 아무것도 돌려주지 않는다', () => {
    const h = setup({
      follows: [
        ['b', 'a'],
        ['c', 'a'],
      ],
      outcomes: { a: 'pass-hurt', c: 'pass-hurt' },
    })

    expect(h.lead()).toBeUndefined()

    expect(h.called()).toEqual(['a', 'c', 'b'])
    expect(h.sent).toEqual([
      { to: 'a', event: FELL },
      { to: 'a', event: roomEvent('a') },
      { to: 'c', event: FELL },
      { to: 'c', event: roomEvent('c') },
      { to: 'b', event: roomEvent('b') },
    ])
  })

  it.each<[ClientCommand, ClientCommand]>([
    [MOVE, { type: 'world:move', direction: '북' }],
    [
      { type: 'world:go', exit: '문', exitOrdinal: 2, id: 'g1' },
      { type: 'world:go', exit: '문', exitOrdinal: 2 },
    ],
  ])('대장이 친 $type에서 id만 빼고 그 사람의 행위로 실행한다', (command, followed) => {
    const h = setup({ follows: [['b', 'a']] })

    h.lead(command)

    expect(h.inner.mock.calls[0]?.[0]).toBe(command)
    expect(h.inner.mock.calls[1]).toStrictEqual([
      followed,
      { accountId: 'acct-b', characterId: 'b' },
    ])
  })

  it('따르는 사람이 거부되면 그 사람만 상관 id 없는 거부를 받고 관계는 남는다', () => {
    const h = setup({ follows: [['b', 'a']], outcomes: { b: 'reject' } })

    h.lead()

    expect(h.sent).toStrictEqual([
      { to: 'a', event: roomEvent('a') },
      { to: 'b', event: { type: 'error', code: 'rule_rejected', message: REJECTED } },
    ])
    expect(h.followRegistry.leaderOf('b')).toBe('a')
  })

  it('앞사람을 옮기는 사이 출발 방을 떠난 사람은 건너뛴다', () => {
    const h = setup({
      follows: [
        ['b', 'a'],
        ['c', 'a'],
      ],
      afterInner: (id, moveTo) => {
        if (id === 'c') moveTo('b', AWAY)
      },
    })

    expect(h.lead()).toBeUndefined()

    expect(h.called()).toEqual(['a', 'c'])
    expect(h.sent.map(({ to }) => to)).toEqual(['a', 'c'])
  })

  it('따르는 사람을 따르는 사람까지 이어지고 각자 결과를 한 번만 받는다', () => {
    const h = setup({
      follows: [
        ['b', 'a'],
        ['c', 'b'],
      ],
    })

    h.lead()

    expect(h.called()).toEqual(['a', 'b', 'c'])
    expect(h.sent.map(({ to }) => to)).toEqual(['a', 'b', 'c'])
    expect(h.roomOf('c')).toBe(AWAY)
  })

  it('따르는 사람이 거부되면 그 사람을 따르는 사람은 움직이지 않는다', () => {
    const h = setup({
      follows: [
        ['b', 'a'],
        ['c', 'b'],
      ],
      outcomes: { b: 'reject' },
    })

    h.lead()

    expect(h.called()).toEqual(['a', 'b'])
  })
})

describe('withFollowers — 순환 추종', () => {
  const CYCLE = [
    ['b', 'a'],
    ['c', 'b'],
    ['a', 'c'],
  ] as const

  it('세 사람이 돌아가며 따라도 각자 한 번만 움직이고 끝난다', () => {
    const h = setup({ follows: CYCLE })

    expect(h.lead()).toBeUndefined()

    expect(h.called()).toEqual(['a', 'b', 'c'])
    expect(h.sent.map(({ to }) => to)).toEqual(['a', 'b', 'c'])
  })

  it('연쇄 도중 대장이 출발 방으로 되돌아와도 같은 명령에서 다시 처리하지 않는다', () => {
    const h = setup({
      follows: CYCLE,
      afterInner: (id, moveTo) => {
        if (id === 'c') moveTo('a', HERE)
      },
    })

    h.lead()

    expect(h.called()).toEqual(['a', 'b', 'c'])
  })

  it('따르는 사람이 이미 처리한 대장뿐이면 직접 보내지 않고 결과를 바깥에 돌려준다', () => {
    // 재귀 안쪽의 반환값은 볼 수 없다. c에게 보내기가 던질 때 누가 보냈는지를 로그로 가른다.
    // a를 출발 방에 되돌려 두어 처리 표시만이 a를 거르게 한다.
    const h = setup({
      follows: CYCLE,
      throwsFor: 'c',
      afterInner: (id, moveTo) => {
        if (id === 'c') moveTo('a', HERE)
      },
    })

    h.lead()

    expect(h.called()).toEqual(['a', 'b', 'c'])
    expect(h.logError).toHaveBeenCalledTimes(1)
    expect(h.logError).toHaveBeenCalledWith(
      expect.objectContaining({ leaderId: 'b', followerId: 'c' }),
      '따르는 사람 이동 실패',
    )
  })

  it('처리 표시는 명령마다 새로 시작한다', () => {
    const h = setup({ follows: [['b', 'a']] })
    h.lead()
    for (const id of ['a', 'b']) h.moveTo(id, HERE)

    h.lead()

    expect(h.called()).toEqual(['a', 'b', 'a', 'b'])
  })
})

describe('withFollowers — 예외 격리', () => {
  const TWO = [
    ['b', 'a'],
    ['c', 'a'],
  ] as const

  it('따르는 사람 처리가 던져도 다음 사람은 움직이고 로그를 한 건 남긴다', () => {
    const h = setup({ follows: TWO, outcomes: { c: 'throw' } })

    expect(h.lead()).toBeUndefined()

    expect(h.called()).toEqual(['a', 'c', 'b'])
    expect(h.roomOf('b')).toBe(AWAY)
    expect(h.logError).toHaveBeenCalledTimes(1)
    expect(h.logError.mock.calls[0]?.[0]).toMatchObject({ leaderId: 'a', followerId: 'c' })
  })

  it('따르는 사람에게 보내기가 던져도 다음 사람은 움직이고 로그를 한 건 남긴다', () => {
    const h = setup({ follows: TWO, outcomes: { c: 'pass-hurt' }, throwsFor: 'c' })

    h.lead()

    expect(h.sent.map(({ to }) => to)).toEqual(['a', 'b'])
    expect(h.logError).toHaveBeenCalledTimes(1)
  })

  it('대장에게 보내기가 던져도 남은 대장 이벤트를 시도하고 따르는 사람을 움직인다', () => {
    const h = setup({ follows: TWO, outcomes: { a: 'pass-hurt' }, throwsFor: 'a' })

    expect(h.lead()).toBeUndefined()

    expect(h.called()).toEqual(['a', 'c', 'b'])
    // 대장 이벤트 둘이 각각 격리된다.
    expect(h.logError).toHaveBeenCalledTimes(2)
  })

  it('대장 자신의 처리가 던지면 그대로 전파해 라우터가 internal로 답하게 한다', () => {
    const h = setup({ follows: TWO, outcomes: { a: 'throw' } })

    expect(() => h.lead()).toThrow('inner boom')
    expect(h.called()).toEqual(['a'])
  })
})
