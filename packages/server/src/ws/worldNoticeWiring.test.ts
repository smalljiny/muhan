import { describe, expect, it, vi } from 'vitest'
import type { Character, ServerEvent } from 'shared'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import type { LiveCharacter } from '../world/liveCharacterRegistry.js'
import type { DisconnectReason } from './sessionRegistry.js'
import type { LiveWorldWiring } from './liveWorldWiring.js'
import { arrivedNotice, departedNotice } from './worldNotice.js'
import { withWorldNotices } from './worldNoticeWiring.js'

/**
 * 입장·퇴장 공지 감싸기(스펙 §3.5, D11·D12·D13) — 라이브 배치(새 배치만)와 세션 종결(`shutdown` 제외)을 감싸
 * 잡담듣기 거부자를 뺀 라이브 접속자에게 공지한다. 입장자 본인은 받지 않는다(계획 "스펙과 다르게 정한 점" 2).
 */

const ch = (id: string, over: Partial<Character> = {}) =>
  makeCharacter({ _id: id, name: `이름${id}`, ...over })
const live = (character: Character): LiveCharacter => ({ character, inventory: [] })

/** 진짜 레지스트리 위의 가짜 라이브 월드 묶음 — 내부 `place`는 등록, 내부 종결은 해제한다. */
function setup(present: readonly Character[] = [], opts: { endThrows?: boolean } = {}) {
  const liveRegistry = createLiveCharacterRegistry()
  for (const c of present) liveRegistry.register(live(c))
  const received: { id: string; event: ServerEvent }[] = []
  const sendToCharacter = vi.fn((id: string, event: ServerEvent) => {
    received.push({ id, event })
  })
  const logger = { error: vi.fn(), warn: vi.fn() }
  const innerPlace = vi.fn((l: LiveCharacter) => {
    const existing = liveRegistry.get(l.character._id)
    if (existing !== undefined) return existing
    liveRegistry.register(l)
    return l
  })
  const hydrate = vi.fn()
  const release = vi.fn((id: string) => liveRegistry.remove(id))
  const innerEnd = vi.fn((ctx: { characterId: string }) => {
    liveRegistry.remove(ctx.characterId)
    if (opts.endThrows === true) throw new Error('end boom')
  })
  const castDeps = { liveRegistry, sendToCharacter, logger }
  const binding = {
    entry: { hydrate, place: innerPlace, release },
    resolveRoom: vi.fn(),
    now: vi.fn(),
  }
  const wiring = {
    liveWorldBinding: binding,
    lifecyclePort: { onSessionEnd: innerEnd },
    castDeps,
    resolveRoom: vi.fn(),
    getDeps: { resolveActorFlags: vi.fn() },
  } as unknown as LiveWorldWiring
  return { wiring, wrapped: withWorldNotices(wiring), received, innerPlace, innerEnd, binding }
}

const notices = (received: readonly { id: string; event: ServerEvent }[]) =>
  received.filter((r) => r.event.type === 'chat:notice')
const end = (characterId: string, reason: DisconnectReason) => ({
  accountId: `acct-${characterId}`,
  characterId,
  reason,
})

describe('withWorldNotices — 입장(새 배치)', () => {
  it('레지스트리에 없던 캐릭터의 place는 입장자 본인을 뺀 접속자에게 입장 공지 1건을 보낸다', () => {
    const { wrapped, received, innerPlace } = setup([ch('a'), ch('b')])
    const newcomer = live(ch('n', { class: 3 }))

    const placed = wrapped.liveWorldBinding.entry.place(newcomer)

    expect(placed).toBe(newcomer)
    expect(innerPlace).toHaveBeenCalledWith(newcomer)
    expect(notices(received)).toEqual([
      { id: 'a', event: arrivedNotice(newcomer.character) },
      { id: 'b', event: arrivedNotice(newcomer.character) },
    ])
  })

  it('이미 등록된 캐릭터의 place(rebind)는 공지하지 않고 내부 반환값을 그대로 돌려준다', () => {
    const existing = ch('n')
    const { wrapped, received } = setup([ch('a'), existing])

    const placed = wrapped.liveWorldBinding.entry.place(live(ch('n')))

    expect(placed.character).toBe(existing)
    expect(received).toEqual([])
  })

  it('DM(class 12)·dmInvisible 캐릭터는 공지하지 않는다', () => {
    const { wrapped, received } = setup([ch('a')])
    wrapped.liveWorldBinding.entry.place(live(ch('dm', { class: 12 })))
    wrapped.liveWorldBinding.entry.place(live(ch('inv', { class: 11, dmInvisible: true })))
    expect(received).toEqual([])
  })

  it('CARETAKER(10)·SUB_DM(11)은 공지한다', () => {
    const { wrapped, received } = setup([ch('a')])
    const caretaker = ch('ct', { class: 10 })
    const subDm = ch('sd', { class: 11 })
    wrapped.liveWorldBinding.entry.place(live(caretaker))
    wrapped.liveWorldBinding.entry.place(live(subDm))
    expect(notices(received)).toEqual([
      { id: 'a', event: arrivedNotice(caretaker) },
      { id: 'a', event: arrivedNotice(subDm) },
      { id: 'ct', event: arrivedNotice(subDm) },
    ])
  })

  it('noBroadcast(잡담듣기 거부) 수신자는 받지 않는다', () => {
    const { wrapped, received } = setup([ch('a'), ch('deaf', { noBroadcast: true })])
    wrapped.liveWorldBinding.entry.place(live(ch('n')))
    expect(notices(received).map((r) => r.id)).toEqual(['a'])
  })
})

describe('withWorldNotices — 퇴장(세션 종결)', () => {
  it('사유 shutdown은 공지하지 않고 내부 종결은 부른다', () => {
    const { wrapped, received, innerEnd } = setup([ch('a'), ch('x')])
    const ctx = end('x', 'shutdown')
    wrapped.lifecyclePort.onSessionEnd(ctx)
    expect(innerEnd).toHaveBeenCalledWith(ctx)
    expect(received).toEqual([])
  })

  it.each<DisconnectReason>([
    'quit',
    'graceExpired',
    'idleTimeout',
    'evictedByNewLogin',
    'restricted',
  ])('사유 %s는 퇴장 공지 1건을 남은 접속자에게 보낸다', (reason) => {
    const { wrapped, received, innerEnd } = setup([
      ch('a'),
      ch('deaf', { noBroadcast: true }),
      ch('x'),
    ])
    const ctx = end('x', reason)
    wrapped.lifecyclePort.onSessionEnd(ctx)
    expect(innerEnd).toHaveBeenCalledWith(ctx)
    expect(notices(received)).toEqual([{ id: 'a', event: departedNotice('이름x') }])
  })

  it('SUB_DM은 공지하고 DM·dmInvisible은 공지하지 않는다', () => {
    const { wrapped, received } = setup([
      ch('a'),
      ch('sd', { class: 11 }),
      ch('dm', { class: 12 }),
      ch('inv', { class: 3, dmInvisible: true }),
    ])
    wrapped.lifecyclePort.onSessionEnd(end('sd', 'quit'))
    wrapped.lifecyclePort.onSessionEnd(end('dm', 'quit'))
    wrapped.lifecyclePort.onSessionEnd(end('inv', 'quit'))
    expect(notices(received)).toEqual([
      { id: 'a', event: departedNotice('이름sd') },
      { id: 'dm', event: departedNotice('이름sd') },
      { id: 'inv', event: departedNotice('이름sd') },
    ])
  })

  it('라이브 엔트리가 없는 종결은 공지하지 않는다', () => {
    const { wrapped, received, innerEnd } = setup([ch('a')])
    wrapped.lifecyclePort.onSessionEnd(end('ghost', 'quit'))
    expect(innerEnd).toHaveBeenCalledTimes(1)
    expect(received).toEqual([])
  })

  it('내부 onSessionEnd가 던져도 퇴장 공지는 나가고 예외는 전파된다', () => {
    const { wrapped, received } = setup([ch('a'), ch('x')], { endThrows: true })
    expect(() => wrapped.lifecyclePort.onSessionEnd(end('x', 'quit'))).toThrow('end boom')
    expect(notices(received)).toEqual([{ id: 'a', event: departedNotice('이름x') }])
  })
})

describe('withWorldNotices — 묶음 불변식', () => {
  it('감싼 묶음의 다른 필드와 바인딩의 entry 외 필드, hydrate·release는 같은 참조다', () => {
    const { wiring, wrapped, binding } = setup()
    expect(wrapped.castDeps).toBe(wiring.castDeps)
    expect(wrapped.resolveRoom).toBe(wiring.resolveRoom)
    expect(wrapped.getDeps).toBe(wiring.getDeps)
    expect(wrapped.liveWorldBinding.resolveRoom).toBe(binding.resolveRoom)
    expect(wrapped.liveWorldBinding.now).toBe(binding.now)
    expect(wrapped.liveWorldBinding.entry.hydrate).toBe(binding.entry.hydrate)
    expect(wrapped.liveWorldBinding.entry.release).toBe(binding.entry.release)
    expect(wrapped.liveWorldBinding).not.toBe(binding)
    expect(wrapped.lifecyclePort).not.toBe(wiring.lifecyclePort)
  })
})
