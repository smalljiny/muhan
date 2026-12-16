import { describe, it, expect, vi } from 'vitest'
import { serverEventSchema, type Character, type ExitEdge, type ServerEvent } from 'shared'
import { FIGHTER, INVINCIBLE, THIEF } from '../../combat/constants.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { hasFlag, XCLOSD, XCLOSS, XLOCKD, XLOCKS, XUNPCK } from '../../world/door.js'
import { F_SET, PDINVI, PINVIS } from '../../world/hexFlags.js'
import { exitFlags, makeExit } from '../../world/roomFixtures.testutil.js'
import { DOOR_MESSAGES } from '../doorGates.js'
import type { DoorHandlerDeps } from '../doorDeps.js'
import { createPickCooldowns, PICK_COOLDOWN_SECONDS, type PickCooldowns } from '../pickCooldowns.js'
import { NOW } from './attack.testutil.js'
import { actor, eventsOf, setupItemUse, type ItemUseHarness } from './itemUse.testutil.js'
import { createDoorHandler } from './doorCommand.js'

/**
 * world:door{action:'pick'} — 오라클 picklock(command6.c:641-713) 순서: 판정 표(클래스 → 인자 → 출구 → 실명 →
 * XLOCKD) → 은신 해제(:679) → 대기 확인·소비(:681-690, 10초) → 확률(:692-697) → 시도 방 통지(:699, 굴림 전) →
 * 굴림(:702) → 성공이면 XLOCKD 해제·성공 통지(:704-706). 판정 순서·문구 자체는 `doorGates.test.ts`가 고정한다.
 *
 * 하네스는 실 라이브 레지스트리·은신 해제 헬퍼·방 송신기·대기 저장소다. mock은 시계·굴림·마킹·전송 seam뿐이다.
 *
 * 기본 행위자는 도둑 레벨 7·민첩 18(bonus 2) — chance = 10 × trunc((7+3)/4) + 2 × 2 = 24.
 */

// 아이템 사용 하네스(attack.testutil)가 시드 조립 뒤 `composeCharacterFlags` 계수를 비우므로(mockClear) 부분 mock이
// 필요하다 — doorCommand.test.ts와 같은 이유다.
vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

const OBSERVER = 'char-2'
const SEER = 'char-3'
const ACTOR_NAME = '무한도사'
const EXIT_NAME = '문'
const OPENED_AT = 5
const HIDDEN_UNTIL = 10_000
const THIEF_CHANCE = 24

/** 닫히고 잠긴 출구 '문'(XCLOSS·XLOCKS·XCLOSD·XLOCKD), 마지막 전이 시각 5. */
function lockedDoor(...extra: number[]): ExitEdge {
  return {
    ...makeExit(EXIT_NAME, exitFlags(XCLOSS, XLOCKS, XCLOSD, XLOCKD, ...extra)),
    key: 7,
    ltime: OPENED_AT,
  }
}

interface PickSetupOptions {
  readonly exit?: ExitEdge
  readonly character?: Partial<Character>
  readonly hidden?: boolean
  /** 굴림 값 — `rng(1, 100)`이 돌려줄 값. */
  readonly roll?: number
  /** 캐릭터별 합성 flags(관찰자 통지의 투명 판정). 미지정이면 모두 빈 flags다. */
  readonly flags?: Readonly<Record<string, string>>
}

interface PickHarness extends ItemUseHarness {
  readonly exit: ExitEdge
  readonly pickCooldowns: PickCooldowns
  readonly run: (exit?: string) => ServerEvent[]
}

function setupPick(options: PickSetupOptions = {}): PickHarness {
  const exit = options.exit ?? lockedDoor()
  const roll = options.roll ?? 1
  const h = setupItemUse({
    character: {
      class: THIEF,
      level: 7,
      ...(options.hidden === true ? { hidden: { until: HIDDEN_UNTIL } } : {}),
      ...options.character,
    },
    rng: () => roll,
    others: [
      makeCharacter({ _id: OBSERVER, name: '구경꾼' }),
      makeCharacter({ _id: SEER, name: '감지자' }),
    ],
  })
  h.room.exits.push(exit)
  const flags = options.flags ?? {}
  const pickCooldowns = createPickCooldowns()
  const deps: DoorHandlerDeps = {
    ...h.itemDeps,
    pickCooldowns,
    resolveActorFlags: (id) => flags[id] ?? '',
  }
  const handler = createDoorHandler(deps)
  return {
    ...h,
    exit,
    pickCooldowns,
    run: (exitName = EXIT_NAME) => {
      const result = handler(
        { type: 'world:door', action: 'pick', exit: exitName, id: 'c1' },
        actor,
      )
      if (result === undefined) throw new Error('world:door 핸들러가 undefined를 돌려줬다')
      const events = [...eventsOf(result)]
      for (const event of events) expect(serverEventSchema.safeParse(event).success).toBe(true)
      return events
    },
  }
}

function liveCharacter(h: ItemUseHarness) {
  const live = h.liveRegistry.get(actor.characterId)
  if (live === undefined) throw new Error('라이브 엔트리 없음')
  return live.character
}

/** 한 수신자가 받은 world:doorObserved. */
function doorObservedBy(h: ItemUseHarness, characterId: string): ServerEvent[] {
  return h.sendToCharacter.mock.calls
    .filter(([id, event]) => id === characterId && event.type === 'world:doorObserved')
    .map(([, event]) => event)
}

function observed(phase: 'attempt' | 'success'): ServerEvent {
  return {
    type: 'world:doorObserved',
    action: 'pick',
    actor: { characterId: actor.characterId, name: ACTOR_NAME },
    exit: EXIT_NAME,
    phase,
  }
}

const rejected = (message: string): ServerEvent => ({
  type: 'error',
  code: 'rule_rejected',
  message,
  correlationId: 'c1',
})

const pickResult = (succeeded: boolean): ServerEvent => ({
  type: 'world:doorResult',
  action: 'pick',
  exit: EXIT_NAME,
  succeeded,
})

describe('doorPick — 클래스 게이트', () => {
  it('도둑이 아니고 INVINCIBLE 미만이면 출구를 보기 전에 거부한다', () => {
    const h = setupPick({ character: { class: FIGHTER }, hidden: true })

    // 없는 출구 '창'이어도 클래스 문구가 먼저다.
    const events = h.run('창')

    expect(events).toEqual([rejected(DOOR_MESSAGES.pickNotThief)])
    expect(h.releaseStealth).not.toHaveBeenCalled()
    expect(h.pickCooldowns.remaining(actor.characterId, NOW)).toBe(0)
    expect(h.rngSpy).not.toHaveBeenCalled()
  })

  it('INVINCIBLE 이상은 도둑이 아니어도 시도한다', () => {
    // 비도둑 chance = 5 × trunc((7+3)/4) + 2 × 2 = 14 — 굴림 14는 성공이다.
    const h = setupPick({ character: { class: INVINCIBLE }, roll: 14 })

    const events = h.run()

    expect(events).toEqual([pickResult(true)])
    expect(hasFlag(h.exit.flags, XLOCKD)).toBe(false)
  })

  it('INVINCIBLE 이상 비도둑은 확률이 도둑의 절반 단위다(굴림 15는 실패)', () => {
    const h = setupPick({ character: { class: INVINCIBLE }, roll: 15 })

    expect(h.run()).toEqual([pickResult(false)])
  })
})

describe('doorPick — 판정 거부는 은신·대기를 건드리지 않는다', () => {
  it('실명이면 거부하고 은신·대기를 건드리지 않는다', () => {
    const h = setupPick({
      character: { statusEffects: { blind: { until: HIDDEN_UNTIL } } },
      hidden: true,
    })

    const events = h.run()

    expect(events).toEqual([rejected(DOOR_MESSAGES.pickBlind)])
    expect(h.releaseStealth).not.toHaveBeenCalled()
    expect(liveCharacter(h).hidden).toEqual({ until: HIDDEN_UNTIL })
    expect(h.pickCooldowns.remaining(actor.characterId, NOW)).toBe(0)
    expect(h.rngSpy).not.toHaveBeenCalled()
    expect(h.sendToCharacter).not.toHaveBeenCalled()
  })

  it('잠기지 않은 출구는 거부하고 은신·대기를 건드리지 않는다', () => {
    const exit = { ...makeExit(EXIT_NAME, exitFlags(XCLOSS, XLOCKS, XCLOSD)), ltime: OPENED_AT }
    const h = setupPick({ exit, hidden: true })

    const events = h.run()

    expect(events).toEqual([rejected(DOOR_MESSAGES.pickNotLocked)])
    expect(h.releaseStealth).not.toHaveBeenCalled()
    expect(liveCharacter(h).hidden).toEqual({ until: HIDDEN_UNTIL })
    expect(h.pickCooldowns.remaining(actor.characterId, NOW)).toBe(0)
    expect(h.rngSpy).not.toHaveBeenCalled()
    expect(h.sendToCharacter).not.toHaveBeenCalled()
  })

  it('라이브 미등록이면 internal 오류이고 부수효과가 없다', () => {
    const h = setupPick()
    h.liveRegistry.remove(actor.characterId)

    const events = h.run()

    expect(events).toMatchObject([{ type: 'error', code: 'internal', correlationId: 'c1' }])
    expect(hasFlag(h.exit.flags, XLOCKD)).toBe(true)
    expect(h.rngSpy).not.toHaveBeenCalled()
  })
})

describe('doorPick — 대기', () => {
  it('대기 중이면 은신은 풀리고 남은 초 문구로 거부한다', () => {
    const h = setupPick({ hidden: true })
    h.pickCooldowns.consume(actor.characterId, NOW - 3, PICK_COOLDOWN_SECONDS)

    const events = h.run()

    expect(events).toEqual([rejected('7초동안 기다리세요.')])
    expect(h.releaseStealth).toHaveBeenCalledTimes(1)
    expect(liveCharacter(h).hidden).toBeNull()
    // 대기 거부는 대기를 다시 쓰지 않고 굴리지도 알리지도 않는다.
    expect(h.pickCooldowns.remaining(actor.characterId, NOW)).toBe(7)
    expect(h.rngSpy).not.toHaveBeenCalled()
    expect(doorObservedBy(h, OBSERVER)).toEqual([])
    expect(hasFlag(h.exit.flags, XLOCKD)).toBe(true)
  })

  it('남은 대기가 1초면 "1초만" 문구다', () => {
    const h = setupPick()
    h.pickCooldowns.consume(actor.characterId, NOW - 9, PICK_COOLDOWN_SECONDS)

    expect(h.run()).toEqual([rejected('1초만 기다리세요.')])
  })

  it('대기가 끝난 바로 그 초(now === nextAt)에는 시도한다', () => {
    const h = setupPick()
    h.pickCooldowns.consume(actor.characterId, NOW - PICK_COOLDOWN_SECONDS, PICK_COOLDOWN_SECONDS)

    expect(h.run()).toEqual([pickResult(true)])
  })

  it('굴림 전에 대기를 10초 소비해 실패한 시도도 대기를 쓴다', () => {
    const h = setupPick({ roll: 100 })
    const remainingAtRoll: number[] = []
    h.rngSpy.mockImplementation(() => {
      remainingAtRoll.push(h.pickCooldowns.remaining(actor.characterId, NOW))
      return 100
    })

    const events = h.run()

    expect(events).toEqual([pickResult(false)])
    expect(remainingAtRoll).toEqual([PICK_COOLDOWN_SECONDS])
    expect(h.pickCooldowns.remaining(actor.characterId, NOW)).toBe(PICK_COOLDOWN_SECONDS)
  })
})

describe('doorPick — 굴림', () => {
  it('굴림 값이 chance와 같으면 성공하고 chance+1이면 실패한다', () => {
    const atChance = setupPick({ roll: THIEF_CHANCE })
    const overChance = setupPick({ roll: THIEF_CHANCE + 1 })

    expect(atChance.run()).toEqual([pickResult(true)])
    expect(overChance.run()).toEqual([pickResult(false)])
    expect(atChance.rngSpy).toHaveBeenCalledWith(1, 100)
    expect(atChance.rngSpy).toHaveBeenCalledTimes(1)
    expect(hasFlag(overChance.exit.flags, XLOCKD)).toBe(true)
  })

  it('XUNPCK 출구는 굴림 1이어도 실패한다', () => {
    const h = setupPick({ exit: lockedDoor(XUNPCK), roll: 1 })

    expect(h.run()).toEqual([pickResult(false)])
    expect(hasFlag(h.exit.flags, XLOCKD)).toBe(true)
    // 그래도 시도는 대기를 쓰고 방에 알린다.
    expect(h.pickCooldowns.remaining(actor.characterId, NOW)).toBe(PICK_COOLDOWN_SECONDS)
    expect(doorObservedBy(h, OBSERVER)).toEqual([observed('attempt')])
  })

  it('성공하면 XLOCKD만 풀고 ltime을 바꾸지 않으며 성공 통지를 보낸다', () => {
    const h = setupPick({ roll: 1 })

    const events = h.run()

    expect(events).toEqual([pickResult(true)])
    expect(h.exit.flags).toEqual(exitFlags(XCLOSS, XLOCKS, XCLOSD))
    expect(h.exit.ltime).toBe(OPENED_AT)
    expect(doorObservedBy(h, OBSERVER)).toEqual([observed('attempt'), observed('success')])
    expect(doorObservedBy(h, actor.characterId)).toEqual([])
  })

  it('실패하면 출구가 그대로이고 관찰자는 시도 통지만 받는다', () => {
    const h = setupPick({ roll: 100 })
    const before = [...h.exit.flags]

    expect(h.run()).toEqual([pickResult(false)])
    expect(h.exit.flags).toEqual(before)
    expect(h.exit.ltime).toBe(OPENED_AT)
    expect(doorObservedBy(h, OBSERVER)).toEqual([observed('attempt')])
  })

  it('따기는 열쇠·소지품·마킹을 건드리지 않는다', () => {
    const h = setupPick({ roll: 1 })

    h.run()

    expect(h.markObjectDirty).not.toHaveBeenCalled()
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
  })
})

describe('doorPick — 은신 해제와 관찰자 통지', () => {
  it('은신은 판정 뒤·시도 통지 전에 풀린다', () => {
    const h = setupPick({ hidden: true })

    h.run()

    expect(h.releaseStealth).toHaveBeenCalledTimes(1)
    expect(h.releaseStealth).toHaveBeenCalledWith(actor.characterId)
    expect(liveCharacter(h).hidden).toBeNull()
    const released = h.releaseStealth.mock.invocationCallOrder[0]
    const attemptIndex = h.sendToCharacter.mock.calls.findIndex(
      ([, event]) => event.type === 'world:doorObserved',
    )
    const attempt = h.sendToCharacter.mock.invocationCallOrder[attemptIndex]
    expect(released).toBeDefined()
    expect(attempt).toBeDefined()
    expect(released! < attempt!).toBe(true)
  })

  it.each([
    ['성공', 1],
    ['실패', 100],
  ])('시도 통지는 굴림 결과와 무관하게 굴림 전에 나간다 — %s', (_label, roll) => {
    const h = setupPick({ roll })

    h.run()

    expect(doorObservedBy(h, OBSERVER)[0]).toEqual(observed('attempt'))
    const attemptIndex = h.sendToCharacter.mock.calls.findIndex(
      ([id, event]) => id === OBSERVER && event.type === 'world:doorObserved',
    )
    const attempt = h.sendToCharacter.mock.invocationCallOrder[attemptIndex]
    const rolled = h.rngSpy.mock.invocationCallOrder[0]
    expect(attempt).toBeDefined()
    expect(rolled).toBeDefined()
    expect(attempt! < rolled!).toBe(true)
  })

  it('투명 행위자의 시도·성공 통지는 PDINVI 없는 관찰자에게 가지 않는다', () => {
    const h = setupPick({
      roll: 1,
      flags: { [actor.characterId]: F_SET('', PINVIS), [SEER]: F_SET('', PDINVI) },
    })

    h.run()

    expect(doorObservedBy(h, OBSERVER)).toEqual([])
    expect(doorObservedBy(h, SEER)).toEqual([observed('attempt'), observed('success')])
  })
})
