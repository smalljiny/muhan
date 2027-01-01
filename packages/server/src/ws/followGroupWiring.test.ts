import { describe, expect, it, vi } from 'vitest'
import type { Character, GroupNotice, ServerEvent } from 'shared'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { withFollowGroups } from './followGroupWiring.js'
import type { LiveWorldWiring } from './liveWorldWiring.js'
import type { SessionEndContext } from './sessionLifecyclePort.js'
import type { DisconnectReason } from './sessionRegistry.js'
import { departedNotice } from './worldNotice.js'
import { withWorldNotices } from './worldNoticeWiring.js'

/**
 * 추종 저장소 소유와 세션 종료 정리(스펙 §3.7, D2·D7) — 원본 `uninit_ply`(player.c:283-314)처럼 양방향을 끊고
 * 남은 사람에게 알린다. 퇴장 공지(player.c:326-327)보다 먼저다.
 */

const LEADER = 'leader'
const F1 = 'f1'
const F2 = 'f2'

interface SetupOptions {
  readonly leader?: Partial<Character>
  readonly follower?: Partial<Character>
  readonly endThrows?: boolean
  readonly throwsFor?: string
}

/** 대장 하나와 따르는 사람 둘(f1, 그다음 f2)이 등록된 묶음. `log`는 내부 종료와 송신을 시간순으로 남긴다. */
function setup(options: SetupOptions = {}) {
  const liveRegistry = createLiveCharacterRegistry()
  const register = (_id: string, over: Partial<Character> = {}) =>
    liveRegistry.register({
      character: makeCharacter({ _id, name: `이름${_id}`, ...over }),
      inventory: [],
    })
  register(LEADER, options.leader)
  register(F1, options.follower)
  register(F2)

  const log: (string | { readonly to: string; readonly event: ServerEvent })[] = []
  const logError = vi.fn()
  const sendToCharacter = vi.fn((to: string, event: ServerEvent) => {
    if (to === options.throwsFor) throw new Error('send boom')
    log.push({ to, event })
  })
  const innerEnd = vi.fn((ctx: SessionEndContext) => {
    log.push('inner')
    liveRegistry.remove(ctx.characterId)
    if (options.endThrows === true) throw new Error('end boom')
  })
  const wiring = {
    liveWorldBinding: { entry: { hydrate: vi.fn(), place: vi.fn(), release: vi.fn() } },
    lifecyclePort: { onSessionEnd: innerEnd },
    castDeps: { liveRegistry, sendToCharacter, logger: { error: logError } },
    resolveRoom: vi.fn(),
  } as unknown as LiveWorldWiring
  const wrapped = withFollowGroups(wiring)
  const { followRegistry } = wrapped
  followRegistry.follow(F1, LEADER)
  followRegistry.follow(F2, LEADER)
  return { wiring, wrapped, followRegistry, log, innerEnd, logError }
}

const end = (characterId: string, reason: DisconnectReason = 'quit'): SessionEndContext => ({
  accountId: `acct-${characterId}`,
  characterId,
  reason,
})
const notice = (to: string, body: GroupNotice) => ({
  to,
  event: { type: 'group:notice', notice: body },
})
const LEADER_LEFT = { kind: 'leaderLeft', name: '이름leader' } as const
const FOLLOWER_LEFT = { kind: 'followerLeft', name: '이름f1' } as const

describe('withFollowGroups — 묶음', () => {
  it('(a) 저장소 하나를 묶음 필드로 내보내고 바깥 래퍼도 같은 참조를 넘긴다', () => {
    const { wiring, wrapped, followRegistry } = setup()

    expect(withWorldNotices(wrapped).followRegistry).toBe(followRegistry)
    expect(wrapped.castDeps).toBe(wiring.castDeps)
    expect(wrapped.liveWorldBinding).toBe(wiring.liveWorldBinding)
    expect(wrapped.resolveRoom).toBe(wiring.resolveRoom)
    expect(wrapped.lifecyclePort).not.toBe(wiring.lifecyclePort)
  })

  it('감쌀 때마다 새 저장소다', () => {
    const { wiring, followRegistry } = setup()

    expect(withFollowGroups(wiring).followRegistry).not.toBe(followRegistry)
  })

  it('(h) onSessionEnd가 불리지 않으면(rebind) 관계가 남는다', () => {
    const { wrapped, followRegistry, log } = setup()
    wrapped.liveWorldBinding.entry.place({ character: makeCharacter({ _id: F1 }), inventory: [] })

    expect(followRegistry.leaderOf(F1)).toBe(LEADER)
    expect(followRegistry.followersOf(LEADER)).toEqual([F2, F1])
    expect(log).toEqual([])
  })
})

describe('withFollowGroups — 세션 종료 정리 순서', () => {
  it('(b) 관계는 내부 종료 전에 끊고 통지는 내부 종료 뒤에 보낸다', () => {
    const { wrapped, followRegistry, log, innerEnd } = setup()
    const followersAtInner: (readonly string[])[] = []
    const original = innerEnd.getMockImplementation()
    innerEnd.mockImplementation((ctx) => {
      followersAtInner.push(followRegistry.followersOf(LEADER))
      original?.(ctx)
    })

    wrapped.lifecyclePort.onSessionEnd(end(LEADER))

    expect(followersAtInner).toEqual([[]])
    expect(log).toEqual(['inner', notice(F2, LEADER_LEFT), notice(F1, LEADER_LEFT)])
  })

  it('(c) 추종 통지가 퇴장 공지보다 먼저 간다 // player.c:283-327', () => {
    const { wrapped, log } = setup()

    withWorldNotices(wrapped).lifecyclePort.onSessionEnd(end(LEADER))

    const departed = departedNotice('이름leader')
    expect(log).toEqual([
      'inner',
      notice(F2, LEADER_LEFT),
      notice(F1, LEADER_LEFT),
      { to: F1, event: departed },
      { to: F2, event: departed },
    ])
  })

  it('(d) 내부가 던져도 정리·통지하고 예외를 전파한다', () => {
    const { wrapped, followRegistry, log } = setup({ endThrows: true })

    expect(() => wrapped.lifecyclePort.onSessionEnd(end(LEADER))).toThrow('end boom')

    expect(log).toEqual(['inner', notice(F2, LEADER_LEFT), notice(F1, LEADER_LEFT)])
    expect(followRegistry.leaderOf(F1)).toBeUndefined()
  })
})

describe('withFollowGroups — 사유', () => {
  it('(e) shutdown은 관계를 정리하고 통지하지 않는다', () => {
    const { wrapped, followRegistry, log, innerEnd } = setup()
    const ctx = end(LEADER, 'shutdown')

    wrapped.lifecyclePort.onSessionEnd(ctx)

    expect(innerEnd.mock.calls).toEqual([[ctx]])
    expect(log).toEqual(['inner'])
    expect(followRegistry.followersOf(LEADER)).toEqual([])
    expect(followRegistry.leaderOf(F1)).toBeUndefined()
  })

  it.each<DisconnectReason>([
    'quit',
    'graceExpired',
    'idleTimeout',
    'evictedByNewLogin',
    'restricted',
  ])('(f) %s는 정리하고 통지한다', (reason) => {
    const { wrapped, followRegistry, log, innerEnd } = setup()
    const ctx = end(LEADER, reason)

    wrapped.lifecyclePort.onSessionEnd(ctx)

    expect(innerEnd.mock.calls).toEqual([[ctx]])
    expect(log).toEqual(['inner', notice(F2, LEADER_LEFT), notice(F1, LEADER_LEFT)])
    expect(followRegistry.leaderOf(F1)).toBeUndefined()
    expect(followRegistry.leaderOf(F2)).toBeUndefined()
  })
})

describe('withFollowGroups — 누가 떠나는가', () => {
  it('(g) 따르는 사람이 떠나면 대장에게만 알리고 다른 관계는 남는다 // player.c:293-313', () => {
    const { wrapped, followRegistry, log } = setup()

    wrapped.lifecyclePort.onSessionEnd(end(F1))

    expect(log).toEqual(['inner', notice(LEADER, FOLLOWER_LEFT)])
    expect(followRegistry.followersOf(LEADER)).toEqual([F2])
  })

  it('(g) PDMINV 따르는 사람이 떠나면 대장에게 알리지 않는다 // player.c:311', () => {
    const { wrapped, followRegistry, log } = setup({ follower: { dmInvisible: true } })

    wrapped.lifecyclePort.onSessionEnd(end(F1))

    expect(log).toEqual(['inner'])
    expect(followRegistry.followersOf(LEADER)).toEqual([F2])
  })

  it('(g) PDMINV 대장이 떠나도 따르는 사람에게는 알린다 // player.c:286', () => {
    const { wrapped, log } = setup({ leader: { dmInvisible: true } })

    wrapped.lifecyclePort.onSessionEnd(end(LEADER))

    expect(log).toEqual(['inner', notice(F2, LEADER_LEFT), notice(F1, LEADER_LEFT)])
  })

  it('(g) 사슬 가운데가 떠나면 따르는 사람 다음에 대장에게 알린다 // player.c:283-314', () => {
    const { wrapped, followRegistry, log } = setup()
    followRegistry.follow(F2, F1)

    wrapped.lifecyclePort.onSessionEnd(end(F1))

    expect(log).toEqual([
      'inner',
      notice(F2, { kind: 'leaderLeft', name: '이름f1' }),
      notice(LEADER, FOLLOWER_LEFT),
    ])
  })

  it('라이브 엔트리가 없는 종료도 관계는 끊고 통지하지 않는다', () => {
    const { wrapped, followRegistry, log } = setup()
    followRegistry.follow(F1, 'ghost')

    wrapped.lifecyclePort.onSessionEnd(end('ghost'))

    expect(log).toEqual(['inner'])
    expect(followRegistry.leaderOf(F1)).toBeUndefined()
  })
})

describe('withFollowGroups — 송신 격리', () => {
  it('(i) 송신 하나가 던져도 나머지 통지가 나가고 로그 1건을 남긴다', () => {
    const { wrapped, log, logError } = setup({ throwsFor: F2 })

    wrapped.lifecyclePort.onSessionEnd(end(LEADER))

    expect(log).toEqual(['inner', notice(F1, LEADER_LEFT)])
    expect(logError).toHaveBeenCalledTimes(1)
  })
})
