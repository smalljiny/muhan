import { describe, it, expect, vi } from 'vitest'
import {
  resolveHpMax,
  resolveMpMax,
  type Character,
  type ClientCommand,
  type RoomNode,
} from 'shared'
import { assemblePlayerCombatState } from '../../combat/assemblePlayerCombatState.js'
import { createCombatRegistry } from '../../combat/combatRegistry.js'
import type { PlayerCombatState } from '../../combat/playerState.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { makeCharacter as makeCharacterFixture } from '../../world/characterFixtures.testutil.js'
import { F_ISSET, PUPDMG } from '../../world/hexFlags.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../../world/markCharacterDirty.js'
import { makeRoom } from '../../world/roomFixtures.testutil.js'
import type { SendToRoom } from '../roomBroadcast.js'
import type { UpDmgExpire, UpDmgExpiryOutcome } from '../upDmgExpiry.js'
import { upDmgWaitMessage } from '../../combat/upDmg.js'
import { createUpDmgHandler } from './upDmg.js'

/**
 * combat:upDmg 핸들러 — 오라클 up_dmg()(`command9.c:196-254`)의 검사 순서 만료 우선 → 클래스 → 사용 중 →
 * 대기 → 굴림과 성공 확정 순서(재조립 → register → 마킹 → 송신, D5)를 고정한다(#249 G1, D8, D12, D21).
 * 라이브·전투 레지스트리는 실물에 가깝게 Map·실 레지스트리로 두고 호출 순서를 기록한다. 만료 정리 루틴은
 * fake다 — 루틴 자체의 (a)–(f)는 `upDmgExpiry.test.ts`가 고정한다.
 */

const NOW = 5000
const ACTOR = 'char-up'
const OBSERVER = 'char-obs'
const INVINCIBLE = 9
const CARETAKER_BELOW = 8
const LEVEL = 5
/** dex 17 → bonus 2. L5 chance = min(85, trunc(8/4)*20 + 2) = 42. */
const DEX_B2 = 17
const CHANCE = 42

function makeCharacter(over: Partial<Character> = {}): Character {
  return makeCharacterFixture({
    _id: ACTOR,
    class: INVINCIBLE,
    level: LEVEL,
    stats: [10, DEX_B2, 10, 10, 10],
    currentRoom: 5,
    hpCurrent: 3,
    mpCurrent: 2,
    ...over,
  })
}

interface HarnessOptions {
  readonly character?: Character
  readonly registered?: boolean
  readonly combat?: boolean
  readonly room?: RoomNode | undefined
  readonly rolls?: readonly number[]
  /** fake 만료 루틴 — 기본은 대상 아님(`none`). */
  readonly expire?: (entries: Map<string, LiveCharacter>, now: number) => UpDmgExpiryOutcome
  readonly failCombatRegister?: boolean
  readonly sendToRoomThrows?: boolean
}

function makeHarness(opts: HarnessOptions = {}) {
  const calls: string[] = []
  const entries = new Map<string, LiveCharacter>()
  const character = opts.character ?? makeCharacter()
  const live: LiveCharacter = { character, inventory: [] }
  if (opts.registered !== false) entries.set(ACTOR, live)

  const realCombat = createCombatRegistry()
  if (opts.combat === true) {
    realCombat.register(
      assemblePlayerCombatState(live, composeCharacterFlags(character, NOW), {
        hpCurrent: character.hpCurrent,
        mpCurrent: character.mpCurrent,
        nextAttackAt: 0,
        nextCastAt: 0,
        charmList: [],
        charmedPlayers: [],
        charmedUntil: 0,
      }),
    )
  }
  const combatRegistry = {
    get: (id: string) => realCombat.get(id),
    register: vi.fn((state: PlayerCombatState) => {
      calls.push('combat.register')
      if (opts.failCombatRegister === true) throw new Error('재조립 실패 주입')
      realCombat.register(state)
    }),
  }

  const get = vi.fn((id: string) => entries.get(id))
  const register = vi.fn((l: LiveCharacter) => {
    calls.push('live.register')
    entries.set(l.character._id, l)
  })
  const markCharacterDirty = vi.fn<MarkCharacterDirty>(() => {
    calls.push('mark')
  })
  const sendToRoom = vi.fn<SendToRoom>(() => {
    calls.push('sendToRoom')
    if (opts.sendToRoomThrows === true) throw new Error('관찰자 송신 실패')
  })
  const room =
    'room' in opts ? opts.room : makeRoom({ roomId: 5, occupants: new Set([ACTOR, OBSERVER]) })
  const resolveRoom = vi.fn((_id: string): RoomNode | undefined => room)
  const rolls = [...(opts.rolls ?? [1])]
  const upDmgRng = vi.fn(() => {
    calls.push('roll')
    const n = rolls.shift()
    if (n === undefined) throw new Error('굴림 스크립트 소진')
    return n
  })
  const now = vi.fn(() => NOW)
  const expireImpl = opts.expire ?? (() => 'none' as const)
  const upDmgExpiry = vi.fn<UpDmgExpire>((_id, t) => {
    calls.push('expire')
    return expireImpl(entries, t)
  })
  const resolveCharacterName = vi.fn((_id: string): string | undefined => '가람')
  const error = vi.fn()
  const handler = createUpDmgHandler({
    liveRegistry: { get, register },
    combatRegistry,
    resolveRoom,
    now,
    markCharacterDirty,
    upDmgRng,
    upDmgExpiry,
    resolveCharacterName,
    // 빈 flags = 보임 — 기존 관찰자 케이스는 투명하지 않은 행위자다.
    resolveActorFlags: () => '',
    sendToRoom,
    logger: { error },
  })
  return {
    calls,
    entries,
    realCombat,
    combatRegistry,
    register,
    markCharacterDirty,
    sendToRoom,
    upDmgRng,
    upDmgExpiry,
    now,
    error,
    room,
    run: (command: ClientCommand = { type: 'combat:upDmg' }) =>
      handler(command, { accountId: 'a-1', characterId: ACTOR }),
  }
}

type Harness = ReturnType<typeof makeHarness>

/** 거부 공통 단언 — 문서·전투상태 불변, 굴림·확정·송신 0회. */
function expectNothingCommitted(h: Harness, before: Character): void {
  expect(h.entries.get(ACTOR)?.character).toBe(before)
  expect(h.upDmgRng).not.toHaveBeenCalled()
  expect(h.register).not.toHaveBeenCalled()
  expect(h.markCharacterDirty).not.toHaveBeenCalled()
  expect(h.sendToRoom).not.toHaveBeenCalled()
  expect(h.combatRegistry.register).not.toHaveBeenCalled()
}

describe('createUpDmgHandler — 거부 순서(클래스 → 사용 중 → 대기, D8)', () => {
  it('무적 미만(class 8)이면 클래스 거부를 correlationId와 함께 error 1개로 내고 아무것도 바꾸지 않는다', () => {
    // 사용 중·대기도 걸리는 문서여도 클래스가 먼저다.
    const character = makeCharacter({
      class: CARETAKER_BELOW,
      upDmg: { until: NOW + 10, readyAt: NOW + 100 },
    })
    const h = makeHarness({ character })

    const result = h.run({ type: 'combat:upDmg', id: 'req-1' })

    expect(result).toEqual({
      type: 'error',
      code: 'rule_rejected',
      message: '무적만 사용할 수 있는 기술입니다.',
      correlationId: 'req-1',
    })
    expectNothingCommitted(h, character)
  })

  it('활성 중이면 사용 중 거부를 낸다(대기보다 먼저)', () => {
    const character = makeCharacter({ upDmg: { until: NOW, readyAt: NOW + 100 } })
    const h = makeHarness({ character })

    const result = h.run({ type: 'combat:upDmg', id: 'req-2' })

    expect(result).toEqual({
      type: 'error',
      code: 'rule_rejected',
      message: '당신은 지금 잠력격발을 사용중입니다.',
      correlationId: 'req-2',
    })
    expectNothingCommitted(h, character)
  })

  it('대기 중이면 남은 초로 upDmgWaitMessage 거부를 내고 대기를 소모하지 않는다', () => {
    const character = makeCharacter({ upDmg: { until: null, readyAt: NOW + 125 } })
    const h = makeHarness({ character })

    const result = h.run({ type: 'combat:upDmg', id: 'req-3' })

    expect(result).toEqual({
      type: 'error',
      code: 'rule_rejected',
      message: upDmgWaitMessage(125),
      correlationId: 'req-3',
    })
    expect(upDmgWaitMessage(125)).toBe('2분 05초 기다리세요.')
    expectNothingCommitted(h, character)
  })

  it('id가 없으면 거부에 correlationId 키가 없다', () => {
    const h = makeHarness({ character: makeCharacter({ class: CARETAKER_BELOW }) })

    expect(h.run()).toEqual({
      type: 'error',
      code: 'rule_rejected',
      message: '무적만 사용할 수 있는 기술입니다.',
    })
  })

  it('readyAt === now 이면 대기가 끝나 굴림까지 간다', () => {
    const h = makeHarness({
      character: makeCharacter({ upDmg: { until: null, readyAt: NOW } }),
      rolls: [CHANCE + 1],
    })

    h.run()

    expect(h.upDmgRng).toHaveBeenCalledTimes(1)
  })

  it('마나·전투 여부를 보지 않는다 — mp 0으로도 굴림까지 간다', () => {
    const h = makeHarness({ character: makeCharacter({ mpCurrent: 0 }), combat: true })

    h.run()

    expect(h.upDmgRng).toHaveBeenCalledTimes(1)
  })
})

describe('createUpDmgHandler — 만료 우선(D21)', () => {
  it('판정 전에 같은 now로 만료 루틴을 1회 부르고, 이후 판정은 루틴이 등록한 문서 기준이다', () => {
    // 정리 전 만료값(until < now) — 루틴이 until=null로 정리하며 readyAt은 유지한다.
    const character = makeCharacter({ upDmg: { until: NOW - 1, readyAt: NOW + 60 } })
    const cleaned = { ...character, upDmg: { until: null, readyAt: NOW + 60 } }
    const h = makeHarness({
      character,
      expire: (entries) => {
        const live = entries.get(ACTOR)
        if (live !== undefined) entries.set(ACTOR, { ...live, character: cleaned })
        return 'expired'
      },
    })

    const result = h.run({ type: 'combat:upDmg', id: 'req-4' })

    expect(h.upDmgExpiry).toHaveBeenCalledTimes(1)
    expect(h.upDmgExpiry).toHaveBeenCalledWith(ACTOR, NOW)
    expect(h.calls[0]).toBe('expire')
    // 정리 뒤 문서로 판정 — 대기 거부, 정리 뒤 문서는 불변.
    expect(result).toEqual({
      type: 'error',
      code: 'rule_rejected',
      message: upDmgWaitMessage(60),
      correlationId: 'req-4',
    })
    expect(h.entries.get(ACTOR)?.character).toBe(cleaned)
    expect(h.upDmgRng).not.toHaveBeenCalled()
  })

  it("루틴이 'failed'면 판정하지 않고 error{internal}을 내며 굴림 0회·문서 불변이다", () => {
    const character = makeCharacter({ upDmg: { until: NOW - 1, readyAt: NOW - 1 } })
    const h = makeHarness({ character, expire: () => 'failed' })

    const result = h.run({ type: 'combat:upDmg', id: 'req-5' })

    expect(result).toEqual(
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'req-5' }),
    )
    expectNothingCommitted(h, character)
  })

  it('명령당 now는 1회만 읽는다', () => {
    const h = makeHarness({ rolls: [1] })

    h.run()

    expect(h.now).toHaveBeenCalledTimes(1)
  })
})

describe('createUpDmgHandler — 성공(n <= chance, D5)', () => {
  it('문서를 {until: now+120, readyAt: now+1200}로 쓰고 hp·mp를 유효 최대치로 채운다', () => {
    const h = makeHarness({ rolls: [CHANCE] })

    const result = h.run()

    const doc = h.entries.get(ACTOR)?.character
    expect(doc?.upDmg).toEqual({ until: NOW + 120, readyAt: NOW + 1200 })
    const base = makeCharacter()
    expect(doc?.hpCurrent).toBe(resolveHpMax(base) + 100)
    expect(doc?.mpCurrent).toBe(resolveMpMax(base) + 100)
    expect(h.register).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty).toHaveBeenCalledWith(ACTOR, doc)
    expect(result).toEqual([
      { type: 'combat:upDmgResult', succeeded: true },
      expect.objectContaining({
        type: 'character:stats',
        hpCurrent: resolveHpMax(base) + 100,
        hpMax: resolveHpMax(base) + 100,
        mpCurrent: resolveMpMax(base) + 100,
        mpMax: resolveMpMax(base) + 100,
      }),
    ])
  })

  it('전투상태가 등록돼 있으면 재조립이 register·마킹보다 먼저이고 새 전투상태가 hp·mp·PUPDMG를 싣는다', () => {
    const h = makeHarness({ rolls: [1], combat: true })
    const before = h.realCombat.get(ACTOR)

    h.run()

    expect(h.calls).toEqual([
      'expire',
      'roll',
      'combat.register',
      'live.register',
      'mark',
      'sendToRoom',
    ])
    const state = h.realCombat.get(ACTOR)
    expect(state).not.toBe(before)
    const doc = h.entries.get(ACTOR)?.character
    expect(state?.hpCurrent).toBe(doc?.hpCurrent)
    expect(state?.mpCurrent).toBe(doc?.mpCurrent)
    expect(F_ISSET(state?.flags ?? '', PUPDMG)).toBe(true)
    // 재조립 전의 기존 등록 상태는 변이하지 않는다.
    expect(before?.hpCurrent).toBe(3)
    expect(F_ISSET(before?.flags ?? '', PUPDMG)).toBe(false)
  })

  it('전투상태가 없으면 재조립 없이 register → 마킹 → 송신 순서다', () => {
    const h = makeHarness({ rolls: [1] })

    h.run()

    expect(h.calls).toEqual(['expire', 'roll', 'live.register', 'mark', 'sendToRoom'])
  })

  it('관찰자에게 본인을 뺀 combat:upDmgObserved{succeeded:true}를 1회 보낸다', () => {
    const h = makeHarness({ rolls: [1] })

    h.run()

    expect(h.sendToRoom).toHaveBeenCalledTimes(1)
    expect(h.sendToRoom).toHaveBeenCalledWith(
      h.room,
      {
        type: 'combat:upDmgObserved',
        actor: { characterId: ACTOR, name: '가람' },
        succeeded: true,
      },
      new Set([ACTOR]),
    )
  })

  it('재조립이 던지면 throw를 전파하고 register·마킹·송신 0회, 라이브 문서·등록 전투상태 불변이다', () => {
    const character = makeCharacter()
    const h = makeHarness({ character, rolls: [1], combat: true, failCombatRegister: true })
    const before = h.realCombat.get(ACTOR)

    expect(() => h.run()).toThrow('재조립 실패 주입')

    expect(h.entries.get(ACTOR)?.character).toBe(character)
    expect(h.realCombat.get(ACTOR)).toBe(before)
    expect(before?.hpCurrent).toBe(3)
    expect(h.register).not.toHaveBeenCalled()
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
    expect(h.sendToRoom).not.toHaveBeenCalled()
  })
})

describe('createUpDmgHandler — 실패(n > chance)', () => {
  it('문서를 {until: null, readyAt: now+240}로 쓰고 결과만 반환한다(stats 없음)', () => {
    const character = makeCharacter()
    const h = makeHarness({ character, rolls: [CHANCE + 1], combat: true })
    const before = h.realCombat.get(ACTOR)

    const result = h.run()

    const doc = h.entries.get(ACTOR)?.character
    expect(doc?.upDmg).toEqual({ until: null, readyAt: NOW + 240 })
    expect(doc?.hpCurrent).toBe(character.hpCurrent)
    expect(doc?.mpCurrent).toBe(character.mpCurrent)
    expect(h.register).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty).toHaveBeenCalledWith(ACTOR, doc)
    expect(h.combatRegistry.register).not.toHaveBeenCalled()
    expect(h.realCombat.get(ACTOR)).toBe(before)
    expect(result).toEqual([{ type: 'combat:upDmgResult', succeeded: false }])
    expect(h.sendToRoom).toHaveBeenCalledWith(
      h.room,
      {
        type: 'combat:upDmgObserved',
        actor: { characterId: ACTOR, name: '가람' },
        succeeded: false,
      },
      new Set([ACTOR]),
    )
  })
})

describe('createUpDmgHandler — 격리·은신·내부 오류', () => {
  it('관찰자 송신이 던져도 본인 응답은 정상이고 로그를 남긴다', () => {
    const h = makeHarness({ rolls: [1], sendToRoomThrows: true })

    const result = h.run()

    expect(result).toEqual([
      { type: 'combat:upDmgResult', succeeded: true },
      expect.objectContaining({ type: 'character:stats' }),
    ])
    expect(h.error).toHaveBeenCalledTimes(1)
  })

  it('이름이 해석되지 않으면 관찰자 송신을 생략한다', () => {
    const h = makeHarness({ rolls: [1] })
    // 이름 리졸버를 빈 값으로 바꾼 별도 핸들러.
    const handler = createUpDmgHandler({
      liveRegistry: { get: (id) => h.entries.get(id), register: h.register },
      combatRegistry: h.combatRegistry,
      resolveRoom: () => h.room,
      now: () => NOW,
      markCharacterDirty: h.markCharacterDirty,
      upDmgRng: h.upDmgRng,
      upDmgExpiry: h.upDmgExpiry,
      resolveCharacterName: () => undefined,
      resolveActorFlags: () => '',
      sendToRoom: h.sendToRoom,
      logger: { error: h.error },
    })

    handler({ type: 'combat:upDmg' }, { accountId: 'a-1', characterId: ACTOR })

    expect(h.sendToRoom).not.toHaveBeenCalled()
  })

  it.each([
    ['성공', 1],
    ['실패', CHANCE + 1],
  ])('은신 중 사용(%s)해도 hidden을 풀지 않는다(D12)', (_label, roll) => {
    const hidden = { until: NOW + 300 }
    const h = makeHarness({ character: makeCharacter({ hidden }), rolls: [roll] })

    h.run()

    expect(h.entries.get(ACTOR)?.character.hidden).toEqual(hidden)
  })

  it('라이브 미등록이면 error{internal}이고 만료 루틴·굴림을 부르지 않는다', () => {
    const h = makeHarness({ registered: false })

    const result = h.run({ type: 'combat:upDmg', id: 'req-6' })

    expect(result).toEqual(
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'req-6' }),
    )
    expect(h.upDmgExpiry).not.toHaveBeenCalled()
    expect(h.upDmgRng).not.toHaveBeenCalled()
  })

  it('방 미해석이면 error{internal}이고 아무것도 바꾸지 않는다', () => {
    const character = makeCharacter()
    const h = makeHarness({ character, room: undefined })

    const result = h.run()

    expect(result).toEqual(expect.objectContaining({ type: 'error', code: 'internal' }))
    expect(h.upDmgExpiry).not.toHaveBeenCalled()
    expectNothingCommitted(h, character)
  })

  it('다른 명령 type이면 undefined다(방어적 narrow)', () => {
    const h = makeHarness()

    expect(h.run({ type: 'world:hide' })).toBeUndefined()
  })
})
