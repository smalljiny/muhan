import { describe, expect, it, vi } from 'vitest'
import { chatNoticeEventSchema, type Character, type ServerEvent } from 'shared'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import {
  announcementNotice,
  arrivedNotice,
  broadcastWorldNotice,
  createWorldAnnouncer,
  departedNotice,
  diedNotice,
  levelUpNotice,
  prestigeNotice,
  type ChatNoticeEvent,
} from './worldNotice.js'

/**
 * 전 서버 공지 fan-out(스펙 §3.5, D11·D15) — 라이브 접속자 전원에게 수신자 단위로 격리해 보낸다. 잡담듣기 거부
 * (`noBroadcast`) 필터는 공지 종류별로 고른다 — 입장·퇴장은 거르고, 사망·레벨·초인은 거르지 않는다.
 */

function setup(characters: readonly Character[], failOn?: string) {
  const liveRegistry = createLiveCharacterRegistry()
  for (const character of characters) liveRegistry.register({ character, inventory: [] })
  const received: { id: string; event: ServerEvent }[] = []
  const sendToCharacter = vi.fn((characterId: string, event: ServerEvent) => {
    if (characterId === failOn) throw new Error('socket boom')
    received.push({ id: characterId, event })
  })
  const logError = vi.fn()
  return { deps: { liveRegistry, sendToCharacter, logError }, received, logError }
}

const ch = (id: string, over: Partial<Character> = {}) => makeCharacter({ _id: id, ...over })
const notice = prestigeNotice('타이')
const ids = (received: readonly { id: string }[]) => received.map((r) => r.id)

describe('broadcastWorldNotice', () => {
  it('필터 없음이면 noBroadcast 캐릭터를 포함해 라이브 접속자 전원에게 보낸다', () => {
    const { deps, received } = setup([ch('a'), ch('deaf', { noBroadcast: true }), ch('c')])
    broadcastWorldNotice(deps, () => notice, { refuseNoBroadcast: false })
    expect(ids(received)).toEqual(['a', 'deaf', 'c'])
    expect(received.every((r) => r.event === notice)).toBe(true)
  })

  it('refuseNoBroadcast면 noBroadcast === true 캐릭터를 뺀다', () => {
    const { deps, received } = setup([
      ch('a'),
      ch('deaf', { noBroadcast: true }),
      ch('nocheer', { noCheer: true }),
    ])
    broadcastWorldNotice(deps, () => notice, { refuseNoBroadcast: true })
    expect(ids(received)).toEqual(['a', 'nocheer'])
  })

  it('exclude id는 받지 않는다', () => {
    const { deps, received } = setup([ch('a'), ch('self'), ch('c')])
    broadcastWorldNotice(deps, () => notice, { refuseNoBroadcast: false, exclude: 'self' })
    expect(ids(received)).toEqual(['a', 'c'])
  })

  it('수신자 하나의 송신 예외는 logError 1건을 남기고 나머지에게 계속 보낸다', () => {
    const { deps, received, logError } = setup([ch('a'), ch('boom'), ch('c')], 'boom')
    expect(() =>
      broadcastWorldNotice(deps, () => notice, { refuseNoBroadcast: false }),
    ).not.toThrow()
    expect(ids(received)).toEqual(['a', 'c'])
    expect(logError).toHaveBeenCalledTimes(1)
    expect(logError.mock.calls[0]?.[0]).toMatchObject({ characterId: 'boom' })
  })

  it('build는 수신자 id를 받아 수신자별 이벤트를 만든다', () => {
    const { deps, received } = setup([ch('a'), ch('b')])
    const build = vi.fn((recipientId: string) =>
      diedNotice('타이', { kind: 'player', name: recipientId === 'a' ? '철수' : null }),
    )
    broadcastWorldNotice(deps, build, { refuseNoBroadcast: false })
    expect(build.mock.calls.map((c) => c[0])).toEqual(['a', 'b'])
    expect(received.map((r) => (r.event as ChatNoticeEvent).notice)).toEqual([
      { kind: 'died', name: '타이', killer: { kind: 'player', name: '철수' } },
      { kind: 'died', name: '타이', killer: { kind: 'player', name: null } },
    ])
  })

  it('수신자 하나의 build 예외도 격리한다', () => {
    const { deps, received, logError } = setup([ch('a'), ch('b')])
    const build = (id: string) => {
      if (id === 'a') throw new Error('build boom')
      return notice
    }
    broadcastWorldNotice(deps, build, { refuseNoBroadcast: false })
    expect(ids(received)).toEqual(['b'])
    expect(logError).toHaveBeenCalledTimes(1)
  })
})

describe('공지 빌더', () => {
  it('여섯 빌더가 chatNoticeEventSchema를 통과하고 기대 형태다', () => {
    const cases: [ChatNoticeEvent, ChatNoticeEvent['notice']][] = [
      [
        arrivedNotice(makeCharacter({ name: '타이', class: 3 })),
        { kind: 'arrived', name: '타이', characterClass: 3 },
      ],
      [departedNotice('타이'), { kind: 'departed', name: '타이' }],
      [diedNotice('타이', null), { kind: 'died', name: '타이', killer: null }],
      [
        diedNotice('타이', { kind: 'creature', name: '고블린' }),
        { kind: 'died', name: '타이', killer: { kind: 'creature', name: '고블린' } },
      ],
      [levelUpNotice('타이', 5, 2), { kind: 'levelUp', name: '타이', level: 5, levelsGained: 2 }],
      [prestigeNotice('타이'), { kind: 'prestige', name: '타이' }],
      [announcementNotice('점검합니다'), { kind: 'announcement', text: '점검합니다' }],
    ]
    for (const [event, expected] of cases) {
      expect(chatNoticeEventSchema.parse(event)).toEqual(event)
      expect(event).toEqual({ type: 'chat:notice', notice: expected })
    }
  })
})

describe('createWorldAnnouncer', () => {
  it('조립 시점에 liveRegistry·sendToCharacter를 읽지 않고 호출 때 읽는다', () => {
    const source = {} as Record<string, unknown>
    const read: string[] = []
    for (const key of ['liveRegistry', 'sendToCharacter', 'logger']) {
      let value: unknown
      Object.defineProperty(source, key, {
        get: () => {
          read.push(key)
          return value
        },
        set: (v) => {
          value = v
        },
      })
    }
    const announce = createWorldAnnouncer(source as never)
    expect(read).toEqual([])

    const { deps, received } = setup([ch('a'), ch('deaf', { noBroadcast: true }), ch('self')])
    source.liveRegistry = deps.liveRegistry
    source.sendToCharacter = deps.sendToCharacter
    source.logger = { error: vi.fn() }
    announce(notice, 'self')
    expect(read).toEqual(expect.arrayContaining(['liveRegistry', 'sendToCharacter']))
    // 필터 없음 — noBroadcast도 받고, 제외 id만 빠진다.
    expect(ids(received)).toEqual(['a', 'deaf'])
  })

  it('송신 예외를 source.logger.error로 남기고 던지지 않는다', () => {
    const { deps } = setup([ch('boom'), ch('b')], 'boom')
    const logger = { error: vi.fn() }
    const announce = createWorldAnnouncer({
      liveRegistry: deps.liveRegistry,
      sendToCharacter: deps.sendToCharacter,
      logger,
    })
    expect(() => announce(notice, 'x')).not.toThrow()
    expect(logger.error).toHaveBeenCalledTimes(1)
  })

  it('레지스트리 순회 자체가 던져도 logger.error 1건만 남기고 던지지 않는다', () => {
    const logger = { error: vi.fn() }
    const announce = createWorldAnnouncer({
      liveRegistry: {
        list: () => {
          throw new Error('list 실패')
        },
      },
      sendToCharacter: vi.fn(),
      logger,
    } as never)
    expect(() => announce(notice, 'x')).not.toThrow()
    expect(logger.error).toHaveBeenCalledTimes(1)
  })
})
