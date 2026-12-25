import { describe, it, expect, vi } from 'vitest'
import {
  SPELL_NO,
  type Character,
  type ClientCommand,
  type RoomNode,
  type ServerEvent,
} from 'shared'
import { makeCreature, makeRoom } from '../../world/roomFixtures.testutil.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../../world/markCharacterDirty.js'
import type { BroadcastVisibility } from '../presenceBroadcaster.js'
import type { SendToRoom } from '../roomBroadcast.js'
import { createHideCooldowns } from '../hideCooldowns.js'
import { pleaseWaitMessage } from '../castGates.js'
import { createHideHandler } from './hide.js'
import { F_SET, PDINVI } from '../../world/hexFlags.js'

/**
 * world:hide 핸들러 — 오라클 hide() 자기 은신(`command5.c:741-796`) 순서
 * 대기 → 대기 소모 → 굴림 → 상태 변화 → 본인·방 통지를 고정한다(#247 G1, D3~D6).
 */

const NOW = 1000
const ACTOR = 'char-1'
const OBSERVER = 'char-2'
const THIEF = 8
const FIGHTER = 4
const RANGER = 7

/** dex 17 → bonus 2. THIEF L5 B2 chance = min(90, 5 + 6*2 + 3*2) = 23. */
const DEX_B2 = 17
/** dex 44 → bonus 7. */
const DEX_B7 = 44

function makeCharacter(over: Partial<Character> = {}): Character {
  return {
    _id: ACTOR,
    name: '테스토스',
    class: THIEF,
    race: 1,
    stats: [10, DEX_B2, 10, 10, 10],
    gold: 0,
    currentRoom: 5,
    hpCurrent: 20,
    mpCurrent: 20,
    level: 5,
    experience: 0,
    spells: new Array<number>(16).fill(0),
    realm: [0, 0, 0, 0],
    schemaVersion: 2,
    accountId: 'a-1',
    status: 'active',
    alignment: 1,
    dailyUses: { fullHeal: { cur: 10, lastReset: 0 } },
    ...over,
  }
}

interface HarnessOptions {
  readonly character?: Character
  readonly registered?: boolean
  readonly room?: RoomNode | undefined
  readonly rolls?: readonly number[]
  readonly name?: string | undefined
  /** 관찰자 합성 flags(투명 감지 판정). 미지정이면 모두 빈 hex다. */
  readonly flags?: Readonly<Record<string, string>>
}

function makeHarness(opts: HarnessOptions = {}) {
  const entries = new Map<string, LiveCharacter>()
  const character = opts.character ?? makeCharacter()
  if (opts.registered !== false) entries.set(ACTOR, { character, inventory: [] })
  const get = vi.fn((id: string) => entries.get(id))
  const register = vi.fn((l: LiveCharacter) => {
    entries.set(l.character._id, l)
  })
  const markCharacterDirty = vi.fn<MarkCharacterDirty>()
  const broadcastVisibility = vi.fn<BroadcastVisibility>()
  const sendToRoom = vi.fn<SendToRoom>()
  const room =
    'room' in opts ? opts.room : makeRoom({ roomId: 5, occupants: new Set([ACTOR, OBSERVER]) })
  const resolveRoom = vi.fn((_id: string): RoomNode | undefined => room)
  const rolls = [...(opts.rolls ?? [1])]
  const stealthRng = vi.fn(() => {
    const n = rolls.shift()
    if (n === undefined) throw new Error('굴림 스크립트 소진')
    return n
  })
  let clock = NOW
  const now = vi.fn(() => clock)
  const cooldowns = createHideCooldowns()
  const name = 'name' in opts ? opts.name : '테스토스'
  const resolveCharacterName = vi.fn((_id: string): string | undefined => name)
  const error = vi.fn()
  const flags = opts.flags ?? {}
  const resolveActorFlags = vi.fn((id: string): string => flags[id] ?? '')
  const handler = createHideHandler({
    liveRegistry: { get, register },
    resolveRoom,
    now,
    markCharacterDirty,
    stealthRng,
    cooldowns,
    resolveCharacterName,
    sendToRoom,
    resolveActorFlags,
    presence: { broadcastVisibility },
    logger: { error },
  })
  return {
    handler,
    entries,
    get,
    register,
    markCharacterDirty,
    broadcastVisibility,
    sendToRoom,
    resolveRoom,
    stealthRng,
    cooldowns,
    error,
    room,
    setNow: (t: number) => {
      clock = t
    },
    run: (command: ClientCommand = { type: 'world:hide' }) =>
      handler(command, { accountId: 'a-1', characterId: ACTOR }),
  }
}

/** 관찰자 hideObserved 전송만 골라 낸다. */
function observedCalls(spy: ReturnType<typeof vi.fn<SendToRoom>>) {
  return spy.mock.calls.filter(
    ([, event]) => typeof event !== 'function' && event.type === 'world:hideObserved',
  )
}

describe('createHideHandler — 대기(LT_HIDES)', () => {
  it('대기 중이면 pleaseWaitMessage 거부를 correlationId와 함께 내고 굴림·상태·전송이 없다', () => {
    const h = makeHarness({ rolls: [1, 1] })
    h.run()
    h.register.mockClear()
    h.markCharacterDirty.mockClear()
    h.sendToRoom.mockClear()
    h.broadcastVisibility.mockClear()
    h.stealthRng.mockClear()
    h.setNow(NOW + 2)

    const result = h.run({ type: 'world:hide', id: 'req-1' })

    expect(result).toEqual({
      type: 'error',
      code: 'rule_rejected',
      message: pleaseWaitMessage(3),
      correlationId: 'req-1',
    })
    expect(h.stealthRng).not.toHaveBeenCalled()
    expect(h.register).not.toHaveBeenCalled()
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
    expect(h.sendToRoom).not.toHaveBeenCalled()
    expect(h.broadcastVisibility).not.toHaveBeenCalled()
  })

  it('1초 남으면 "1초만 기다리세요."다', () => {
    const h = makeHarness({ rolls: [1, 1] })
    h.run()
    h.setNow(NOW + 4)

    expect(h.run()).toMatchObject({ type: 'error', message: '1초만 기다리세요.' })
  })

  it('대기 소모는 굴림 전이다 — 실패한 시도 뒤에도 THIEF는 5초 대기한다', () => {
    const h = makeHarness({ rolls: [100] })
    h.run()

    expect(h.cooldowns.remaining(ACTOR, NOW)).toBe(5)
    h.setNow(NOW + 5)
    h.stealthRng.mockImplementationOnce(() => 100)
    expect(h.run()).toEqual([{ type: 'world:hid', succeeded: false }])
  })

  it('FIGHTER는 실패한 시도 뒤 15초 대기한다', () => {
    const h = makeHarness({ character: makeCharacter({ class: FIGHTER }), rolls: [100] })
    h.run()

    expect(h.cooldowns.remaining(ACTOR, NOW)).toBe(15)
    h.setNow(NOW + 14)
    expect(h.run()).toMatchObject({ type: 'error', message: '1초만 기다리세요.' })
  })

  it('굴림이 던져도 대기는 이미 소모돼 있다(소모가 굴림보다 먼저)', () => {
    const h = makeHarness({ rolls: [] })

    expect(() => h.run()).toThrow()
    expect(h.cooldowns.remaining(ACTOR, NOW)).toBe(5)
  })
})

describe('createHideHandler — 성공', () => {
  it('n ≤ chance면 world:hid 성공을 반환하고 until = now + 300을 등록·마킹한다', () => {
    const h = makeHarness({ rolls: [23] })

    const result = h.run({ type: 'world:hide', id: 'req-2' })

    expect(result).toEqual([{ type: 'world:hid', succeeded: true }])
    expect(h.entries.get(ACTOR)?.character.hidden).toEqual({ until: NOW + 300 })
    expect(h.register).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty).toHaveBeenCalledWith(ACTOR, h.entries.get(ACTOR)?.character)
  })

  it('입력 라이브 엔트리는 바꾸지 않는다(불변 갱신)', () => {
    const character = makeCharacter()
    const h = makeHarness({ character, rolls: [1] })

    h.run()

    expect(character.hidden).toBeUndefined()
    expect(h.entries.get(ACTOR)?.character).not.toBe(character)
  })

  it('성공해도 같은 방 관찰자에게 hideObserved{succeeded:true}를 본인 제외로 1회 보낸다(D3)', () => {
    const h = makeHarness({ rolls: [1] })

    h.run()

    const calls = observedCalls(h.sendToRoom)
    expect(calls).toHaveLength(1)
    const [room, event, exclude] = calls[0]!
    expect(room).toBe(h.room)
    expect(event).toEqual({
      type: 'world:hideObserved',
      actor: { characterId: ACTOR, name: '테스토스' },
      succeeded: true,
    })
    expect(exclude?.has(ACTOR)).toBe(true)
  })

  it('직전 비은신이면 concealed를 1회 방송하고, 방송은 등록 뒤다', () => {
    const h = makeHarness({ rolls: [1] })

    h.run()

    expect(h.broadcastVisibility).toHaveBeenCalledTimes(1)
    expect(h.broadcastVisibility).toHaveBeenCalledWith(h.room, { characterId: ACTOR }, 'concealed')
    expect(h.register.mock.invocationCallOrder[0]).toBeLessThan(
      h.broadcastVisibility.mock.invocationCallOrder[0]!,
    )
  })

  it('만료된 은신에서 성공하면 비은신에서 켠 것이라 concealed를 보낸다', () => {
    const h = makeHarness({
      character: makeCharacter({ hidden: { until: NOW - 1 } }),
      rolls: [1],
    })

    h.run()

    expect(h.broadcastVisibility).toHaveBeenCalledWith(h.room, { characterId: ACTOR }, 'concealed')
  })

  it('이미 숨은 상태에서 성공하면 until만 갱신하고 concealed는 보내지 않는다', () => {
    const h = makeHarness({
      character: makeCharacter({ hidden: { until: NOW + 10 } }),
      rolls: [1],
    })

    h.run()

    expect(h.entries.get(ACTOR)?.character.hidden).toEqual({ until: NOW + 300 })
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(h.broadcastVisibility).not.toHaveBeenCalled()
  })
})

describe('createHideHandler — 실패', () => {
  it('n > chance면 world:hid 실패를 반환하고 관찰자에게 succeeded:false를 보낸다', () => {
    const h = makeHarness({ rolls: [24] })

    const result = h.run()

    expect(result).toEqual([{ type: 'world:hid', succeeded: false }])
    const calls = observedCalls(h.sendToRoom)
    expect(calls).toHaveLength(1)
    expect(calls[0]![1]).toEqual({
      type: 'world:hideObserved',
      actor: { characterId: ACTOR, name: '테스토스' },
      succeeded: false,
    })
  })

  it('직전 활성 은신이면 hidden을 null로 등록·마킹하고 revealed를 1회 보낸다', () => {
    const h = makeHarness({
      character: makeCharacter({ hidden: { until: NOW } }),
      rolls: [100],
    })

    h.run()

    expect(h.entries.get(ACTOR)?.character.hidden).toBeNull()
    expect(h.register).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(h.broadcastVisibility).toHaveBeenCalledTimes(1)
    expect(h.broadcastVisibility).toHaveBeenCalledWith(h.room, { characterId: ACTOR }, 'revealed')
  })

  it('직전 비은신(null)이면 쓰기·전이 방송이 없다', () => {
    const h = makeHarness({ character: makeCharacter({ hidden: null }), rolls: [100] })

    h.run()

    expect(h.register).not.toHaveBeenCalled()
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
    expect(h.broadcastVisibility).not.toHaveBeenCalled()
  })

  it('직전 은신이 만료됐으면 쓰기·전이 방송이 없다', () => {
    const h = makeHarness({
      character: makeCharacter({ hidden: { until: NOW - 1 } }),
      rolls: [100],
    })

    h.run()

    expect(h.register).not.toHaveBeenCalled()
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
    expect(h.broadcastVisibility).not.toHaveBeenCalled()
  })
})

describe('createHideHandler — 성공률 입력', () => {
  it('클래스 제한·전투 검사가 없다 — 전투 중(enemies에 본인)에도 굴린다', () => {
    const room = makeRoom({
      roomId: 5,
      occupants: new Set([ACTOR, OBSERVER]),
      creatures: [makeCreature('m-1', '오크', { enemies: [ACTOR] })],
    })
    const h = makeHarness({ character: makeCharacter({ class: FIGHTER }), room, rolls: [1] })

    expect(h.run()).toEqual([{ type: 'world:hid', succeeded: true }])
    expect(h.stealthRng).toHaveBeenCalledTimes(1)
  })

  it('dex는 stats[dexterity]의 bonus다 — THIEF L5 B2는 23 성공·24 실패', () => {
    expect(makeHarness({ rolls: [23] }).run()).toEqual([{ type: 'world:hid', succeeded: true }])
    expect(makeHarness({ rolls: [24] }).run()).toEqual([{ type: 'world:hid', succeeded: false }])
  })

  it('RANGER 고레벨은 100도 성공한다(상한 없음)', () => {
    const character = makeCharacter({ class: RANGER, level: 100, stats: [10, DEX_B7, 10, 10, 10] })

    expect(makeHarness({ character, rolls: [100] }).run()).toEqual([
      { type: 'world:hid', succeeded: true },
    ])
  })

  it('실명(statusEffects.blind 활성)이면 RANGER 고레벨도 chance 20이다', () => {
    const character = makeCharacter({
      class: RANGER,
      level: 100,
      stats: [10, DEX_B7, 10, 10, 10],
      statusEffects: { blind: { until: NOW + 60 } },
    })

    expect(makeHarness({ character, rolls: [20] }).run()).toEqual([
      { type: 'world:hid', succeeded: true },
    ])
    expect(makeHarness({ character, rolls: [21] }).run()).toEqual([
      { type: 'world:hid', succeeded: false },
    ])
  })
})

describe('createHideHandler — 격리·방어', () => {
  it('라이브 미등록이면 error{internal}이고 대기를 소모하지 않는다', () => {
    const h = makeHarness({ registered: false })

    const result = h.run({ type: 'world:hide', id: 'req-3' })

    expect(result).toMatchObject({ type: 'error', code: 'internal', correlationId: 'req-3' })
    expect(h.stealthRng).not.toHaveBeenCalled()
    expect(h.cooldowns.remaining(ACTOR, NOW)).toBe(0)
  })

  it('방이 해석되지 않으면 error{internal}이고 굴림이 없다', () => {
    const h = makeHarness({ room: undefined })

    expect(h.run()).toMatchObject({ type: 'error', code: 'internal' })
    expect(h.stealthRng).not.toHaveBeenCalled()
  })

  it('이름이 해석되지 않으면 관찰자 통지만 생략한다', () => {
    const h = makeHarness({ name: undefined, rolls: [1] })

    expect(h.run()).toEqual([{ type: 'world:hid', succeeded: true }])
    expect(observedCalls(h.sendToRoom)).toHaveLength(0)
    expect(h.broadcastVisibility).toHaveBeenCalledTimes(1)
  })

  it('관찰자 전송이 던져도 로그만 남기고 전이 방송·반환을 이어 간다', () => {
    const h = makeHarness({ rolls: [1] })
    h.sendToRoom.mockImplementation(() => {
      throw new Error('boom')
    })

    expect(h.run()).toEqual([{ type: 'world:hid', succeeded: true }])
    expect(h.error).toHaveBeenCalledTimes(1)
    expect(h.broadcastVisibility).toHaveBeenCalledTimes(1)
  })

  it('world:hide가 아닌 명령은 undefined다(방어 갈래)', () => {
    const h = makeHarness()

    const result: ServerEvent | readonly ServerEvent[] | undefined = h.run({
      type: 'debug:echo',
      text: 'x',
    })

    expect(result).toBeUndefined()
  })
})

/**
 * 투명(PINVIS) 행위자의 숨어 관찰자 통지(Story 6 리뷰 MEDIUM-1) — `world:hideObserved`는 이름을 싣으므로, 행위자를
 * 감지하지 못하는(PDINVI 없는) 관찰자에게는 보내지 않는다(스펙 §3.9 `isInvisibleTo`, D13). 투명하지 않으면 D3대로
 * 모두에게 보낸다.
 */
describe('createHideHandler — 투명 행위자의 관찰자 통지', () => {
  const SEER = 'char-3'
  const invisibleActor = (): Character =>
    makeCharacter({ buffs: { [String(SPELL_NO.SINVIS)]: { until: NOW + 100 } } })
  const threeRoom = (): RoomNode =>
    makeRoom({ roomId: 5, occupants: new Set([ACTOR, OBSERVER, SEER]) })

  /** hideObserved 송신(이벤트 또는 수신자별 빌더)을 관찰자마다 풀어 실제로 받는 관찰자를 돌려준다. */
  function hideObservedRecipients(spy: ReturnType<typeof vi.fn<SendToRoom>>): string[] {
    return spy.mock.calls.flatMap(([, event, exclude]) =>
      [OBSERVER, SEER].filter((id) => {
        if (exclude?.has(id) === true) return false
        const built = typeof event === 'function' ? event(id) : event
        return built?.type === 'world:hideObserved'
      }),
    )
  }

  it.each([
    ['성공', 1, true],
    ['실패', 100, false],
  ] as const)(
    '%s 통지는 PDINVI 없는 관찰자에게 보내지 않고 PDINVI 관찰자에게 1건 보낸다',
    (_label, roll, succeeded) => {
      const h = makeHarness({
        character: invisibleActor(),
        room: threeRoom(),
        rolls: [roll],
        flags: { [SEER]: F_SET('', PDINVI) },
      })

      expect(h.run()).toEqual([{ type: 'world:hid', succeeded }])

      expect(hideObservedRecipients(h.sendToRoom)).toEqual([SEER])
      const [, event] = h.sendToRoom.mock.calls[0]!
      const built = typeof event === 'function' ? event(SEER) : event
      expect(built).toEqual({
        type: 'world:hideObserved',
        actor: { characterId: ACTOR, name: '테스토스' },
        succeeded,
      })
    },
  )

  it('투명하지 않은 행위자의 통지는 PDINVI와 무관하게 모두 받는다(D3)', () => {
    const h = makeHarness({ room: threeRoom(), rolls: [1], flags: { [SEER]: F_SET('', PDINVI) } })

    h.run()

    expect(hideObservedRecipients(h.sendToRoom)).toEqual([OBSERVER, SEER])
  })
})
