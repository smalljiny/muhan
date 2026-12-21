import { describe, it, expect } from 'vitest'
import type { ServerEvent } from 'shared'
import { CARETAKER, DM, FIGHTER, INVINCIBLE } from '../../combat/constants.js'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { MHIDDN, MMALES, MPURIT, MTRADE, MUNSTL, OHIDDN } from '../../world/hexFlags.js'
import { PEEK_STEAL_TEXT } from '../../world/peekSteal.js'
import { flagsHex, makeItem } from '../../world/roomFixtures.testutil.js'
import { makeErrorEvent } from '../serverEvent.js'
import { createPeekHandler } from './peek.js'
import {
  ACTOR_CONTEXT,
  ACTOR_ID,
  ACTOR_REF,
  ACTOR_NAME,
  CORRELATION_ID,
  CREATURE_NAME,
  NOW,
  OBSERVER_ID,
  SEER_ID,
  VICTIM_ID,
  VICTIM_NAME,
  blind,
  breathesWater,
  detectsInvisible,
  hidden,
  invisible,
  makeDrunk,
  resistsCold,
  rejected,
  runHandler,
  setupPeekSteal,
  type PeekStealSetupOptions,
} from './peekSteal.testutil.js'

/**
 * world:peek — 원본 peek(command4.c:940-1028) 순서: 직업(:959-962) → 실명(:964-969) → 대상(:971-983) →
 * 대기(:985-991) → 대기 기록(:993-994) → 보호 비트(:996-999) → 성공 굴림(:1001-1007) → 들킴 굴림(:1009-1016) →
 * 목록(:1018-1024). 식 자체는 `world/peekSteal.test.ts`가 고정하고, 여기서는 단계 순서·부수효과·통지를 고정한다.
 *
 * 기본 행위자는 도둑 레벨 1 — 사람 대상(레벨 7) chance = 25 + 1×10 − 2×5 = 25, 몬스터(레벨 3) 30, 들킴 문턱 20.
 */

const NOTICED: ServerEvent = { type: 'world:peekNoticed', actor: ACTOR_REF }
const SUCCESS_QUIET = [1, 1]
const SUCCESS_NOTICED = [1, 21]

function setup(options: PeekStealSetupOptions = {}) {
  const h = setupPeekSteal(options)
  const handler = createPeekHandler(h.deps)
  const peek = (target: string) =>
    runHandler(handler, { type: 'world:peek', target, id: CORRELATION_ID })
  const remaining = () => h.deps.peekCooldowns.remaining(ACTOR_ID, NOW)
  return { ...h, handler, peek, remaining }
}

const seen = (targetMale: boolean, items: string[]): ServerEvent =>
  ({ type: 'world:peeked', outcome: 'seen', targetMale, items }) as const
const FAILED: ServerEvent = { type: 'world:peeked', outcome: 'failed', targetMale: null, items: [] }
const drunk = makeDrunk

describe('peek — 다른 명령', () => {
  it('world:peek이 아니면 undefined를 돌려준다', () => {
    const h = setup()

    expect(h.handler({ type: 'world:search', id: 's1' }, ACTOR_CONTEXT)).toBeUndefined()
    expect(h.rng).not.toHaveBeenCalled()
  })

  it('라이브 엔트리가 없으면 error{internal}이고 부수효과가 없다', () => {
    const h = setup()
    const handler = createPeekHandler({
      ...h.deps,
      liveRegistry: { ...h.deps.liveRegistry, get: () => undefined },
    })

    const events = runHandler(handler, { type: 'world:peek', target: VICTIM_NAME })

    expect(events).toEqual([makeErrorEvent('internal', '캐릭터 라이브 상태를 찾을 수 없습니다')])
    expect(h.rng).not.toHaveBeenCalled()
    expect(h.remaining()).toBe(0)
  })
})

describe('peek — 직업·실명(command4.c:959-969)', () => {
  it.each([
    ['FIGHTER', FIGHTER],
    ['포졸', 7],
  ])('%s는 실명이어도 P2 문구로 먼저 거부되고 대기·굴림이 없다', (_label, cls) => {
    const h = setup({ actor: { class: cls, ...blind } })

    expect(h.peek(VICTIM_NAME)).toEqual([rejected(PEEK_STEAL_TEXT.peekClass)]) // command4.c:959-962
    expect(h.remaining()).toBe(0)
    expect(h.rng).toHaveBeenCalledTimes(0)
  })

  it('실명이면 대상이 없어도 P3 문구다 — 대상 해석보다 먼저', () => {
    const h = setup({ actor: blind })

    expect(h.peek('없는이름')).toEqual([rejected(PEEK_STEAL_TEXT.peekBlind)]) // command4.c:964-969
    expect(h.deps.resolveRoomCreature).not.toHaveBeenCalled()
    expect(h.deps.resolveRoomPlayer).not.toHaveBeenCalled()
    expect(h.remaining()).toBe(0)
    expect(h.rng).toHaveBeenCalledTimes(0)
  })
})

describe('peek — 대상 해석(command4.c:971-983)', () => {
  it('대상이 없으면 P4 문구이고 대기를 기록하지 않는다 — 뒤이은 정상 엿봐가 통과한다', () => {
    const h = setup({ rolls: SUCCESS_QUIET })

    expect(h.peek('없는이름')).toEqual([rejected(PEEK_STEAL_TEXT.peekNotFound)]) // command4.c:979-981
    expect(h.remaining()).toBe(0)
    expect(h.rng).toHaveBeenCalledTimes(0)
    expect(h.peek(VICTIM_NAME)).toEqual([seen(false, [])])
  })

  it('리졸버가 낸 사람의 라이브 엔트리가 없으면 error{internal}이고 대기 미기록', () => {
    const h = setup({ resolveRoomPlayer: () => 'ghost' })

    expect(h.peek('유령')).toEqual([
      makeErrorEvent('internal', '대상 라이브 상태를 찾을 수 없습니다', CORRELATION_ID),
    ])
    expect(h.remaining()).toBe(0)
    expect(h.rng).toHaveBeenCalledTimes(0)
  })

  it('몬스터를 사람보다 먼저 찾는다', () => {
    const h = setup({ creatures: [drunk({ name: '철수아비' })], rolls: SUCCESS_QUIET })

    expect(h.peek('철수')).toEqual([seen(true, ['소주'])]) // command4.c:971-972
    expect(h.deps.resolveRoomPlayer).not.toHaveBeenCalled()
  })

  it('숨은 몬스터(MHIDDN)도 지목된다', () => {
    const h = setup({
      creatures: [drunk({ flags: flagsHex(MMALES, MHIDDN) })],
      rolls: SUCCESS_QUIET,
    })

    expect(h.peek(CREATURE_NAME)).toEqual([seen(true, ['소주'])]) // command4.c:971
  })

  it('숨은 사람(PHIDDN)도 지목된다', () => {
    const h = setup({ victim: hidden, rolls: SUCCESS_QUIET })

    expect(h.peek(VICTIM_NAME)).toEqual([seen(false, [])]) // command4.c:976
  })

  it('본인도 지목된다', () => {
    const h = setup({
      actorInventory: [makeObjectInstance({ name: '단검' })],
      rolls: SUCCESS_QUIET,
    })

    expect(h.peek(ACTOR_NAME)).toEqual([seen(false, ['단검'])]) // command4.c:976
  })
})

describe('peek — 대기(command4.c:985-994)', () => {
  it('대기가 남았으면 pleaseWait 문구이고 굴림이 없다', () => {
    const h = setup()
    h.deps.peekCooldowns.consume(ACTOR_ID, NOW - 2, 5)

    expect(h.peek(VICTIM_NAME)).toEqual([rejected('3초동안 기다리세요.')]) // command4.c:988-990
    expect(h.rng).toHaveBeenCalledTimes(0)
    expect(h.remaining()).toBe(3)
  })

  it('대상을 찾으면 굴림 전에 5초 대기를 기록한다', () => {
    const h = setup({ rolls: [100] })

    h.peek(VICTIM_NAME)

    expect(h.remaining()).toBe(5) // command4.c:993-994
    expect(h.now).toHaveBeenCalledTimes(1)
  })

  it('보호 거부도 대기를 남긴다 — 다음 시도가 대기 거부다', () => {
    const h = setup({ creatures: [drunk({ flags: flagsHex(MUNSTL) })] })

    expect(h.peek(CREATURE_NAME)).toEqual([rejected(PEEK_STEAL_TEXT.peekProtected)]) // command4.c:996-999
    expect(h.remaining()).toBe(5)
    expect(h.peek(CREATURE_NAME)).toEqual([rejected('5초동안 기다리세요.')]) // command4.c:988-990
    expect(h.rng).toHaveBeenCalledTimes(0)
  })
})

describe('peek — 보호 비트(command4.c:996-999)', () => {
  it.each([
    ['MUNSTL', MUNSTL],
    ['MTRADE', MTRADE],
    ['MPURIT', MPURIT],
  ])('몬스터 %s면 P7 문구', (_label, bit) => {
    const h = setup({ creatures: [drunk({ flags: flagsHex(bit) })] })

    expect(h.peek(CREATURE_NAME)).toEqual([rejected(PEEK_STEAL_TEXT.peekProtected)]) // command4.c:996
    expect(h.rng).toHaveBeenCalledTimes(0)
  })

  it.each([
    ['냉기 저항(PRCOLD)', resistsCold],
    ['수생(PBRWAT)', breathesWater],
  ])('사람 대상에 %s가 켜져 있으면 P7 문구(PS6)', (_label, state) => {
    const h = setup({ victim: state })

    expect(h.peek(VICTIM_NAME)).toEqual([rejected(PEEK_STEAL_TEXT.peekProtected)]) // command4.c:996
  })

  it('행위자가 DM이면 보호 비트를 통과한다', () => {
    const h = setup({ actor: { class: DM }, victim: resistsCold, rolls: SUCCESS_QUIET })

    expect(h.peek(VICTIM_NAME)).toEqual([seen(false, [])]) // command4.c:996
  })
})

describe('peek — 성공 굴림(command4.c:1001-1007)', () => {
  it('첫 굴림이 chance를 넘으면 failed이고 rng 1회', () => {
    const h = setup({ rolls: [26] })

    expect(h.peek(VICTIM_NAME)).toEqual([FAILED]) // command4.c:1004-1006
    expect(h.rng).toHaveBeenCalledTimes(1)
    expect(h.rng).toHaveBeenCalledWith(1, 100)
    expect(h.sendToCharacter).not.toHaveBeenCalled()
  })

  it('굴림이 chance와 같으면 성공이다', () => {
    const h = setup({ rolls: [25, 1] })

    expect(h.peek(VICTIM_NAME)).toEqual([seen(false, [])]) // command4.c:1004
  })
})

describe('peek — 들킴 굴림(command4.c:1009-1016)', () => {
  it('들키지 않아도 들킴 굴림을 소비한다 — rng 2회, 통지 없음', () => {
    const h = setup({ rolls: SUCCESS_QUIET })

    h.peek(VICTIM_NAME)

    expect(h.rng).toHaveBeenCalledTimes(2) // command4.c:1011
    expect(h.sendToCharacter).not.toHaveBeenCalled()
  })

  it('CARETAKER 행위자도 들킴 굴림을 소비한다 — rng 2회, 통지 없음', () => {
    const h = setup({ actor: { class: CARETAKER }, rolls: [100, 100] })

    expect(h.peek(VICTIM_NAME)).toEqual([seen(false, [])]) // command4.c:1011
    expect(h.rng).toHaveBeenCalledTimes(2)
    expect(h.sendToCharacter).not.toHaveBeenCalled()
  })

  it('들키면 사람 대상에게 peekNoticed, 행위자·대상을 뺀 관찰자에게 peekObserved', () => {
    const h = setup({ rolls: SUCCESS_NOTICED })

    expect(h.peek(VICTIM_NAME)).toEqual([seen(false, [])])
    expect(h.receivedBy(VICTIM_ID)).toEqual([NOTICED]) // command4.c:1012
    const observed: ServerEvent = {
      type: 'world:peekObserved',
      actor: ACTOR_REF,
      targetName: VICTIM_NAME,
      targetKind: 'player',
    }
    expect(h.receivedBy(OBSERVER_ID)).toEqual([observed]) // command4.c:1013-1015
    expect(h.receivedBy(SEER_ID)).toEqual([observed])
    expect(h.receivedBy(ACTOR_ID)).toEqual([])
  })

  it('INVINCIBLE도 문턱을 넘으면 들키고, 문턱과 같으면 들키지 않는다', () => {
    const noticed = setup({ actor: { class: INVINCIBLE }, rolls: SUCCESS_NOTICED })
    const quiet = setup({ rolls: [1, 20] })

    noticed.peek(VICTIM_NAME)
    quiet.peek(VICTIM_NAME)

    expect(noticed.receivedBy(VICTIM_ID)).toEqual([NOTICED]) // command4.c:1011
    expect(quiet.sendToCharacter).not.toHaveBeenCalled() // command4.c:1011
  })

  it('투명 행위자도 대상에게 이름을 싣고, PDINVI 없는 관찰자는 생략한다(PS9)', () => {
    const h = setup({ actor: invisible, rolls: SUCCESS_NOTICED })

    h.peek(VICTIM_NAME)

    expect(h.receivedBy(VICTIM_ID)).toEqual([NOTICED]) // command4.c:1012
    expect(h.receivedBy(OBSERVER_ID)).toEqual([])
    expect(h.receivedBy(SEER_ID)).toHaveLength(1)
  })

  it('투명한 사람 대상이면 PDINVI 없는 관찰자는 생략한다(subjectIds)', () => {
    const h = setup({ actor: detectsInvisible, victim: invisible, rolls: SUCCESS_NOTICED })

    expect(h.peek(VICTIM_NAME)).toEqual([seen(false, [])])
    expect(h.receivedBy(VICTIM_ID)).toEqual([NOTICED]) // command4.c:1012
    expect(h.receivedBy(OBSERVER_ID)).toEqual([])
    expect(h.receivedBy(SEER_ID)).toHaveLength(1)
  })

  it('몬스터 대상은 대상 통지가 없고 관찰자에게 creature 종류로 알린다', () => {
    const h = setup({ creatures: [drunk()], rolls: SUCCESS_NOTICED })

    expect(h.peek(CREATURE_NAME)).toEqual([seen(true, ['소주'])])
    const observed: ServerEvent = {
      type: 'world:peekObserved',
      actor: ACTOR_REF,
      targetName: CREATURE_NAME,
      targetKind: 'creature',
    }
    expect(h.receivedBy(VICTIM_ID)).toEqual([observed]) // command4.c:1013-1015
    expect(h.receivedBy(OBSERVER_ID)).toEqual([observed])
    expect(h.receivedBy(ACTOR_ID)).toEqual([])
  })

  it('본인 엿보기에서 들키면 peekNoticed가 본인 응답에 실린다', () => {
    const h = setup({ rolls: SUCCESS_NOTICED })

    expect(h.peek(ACTOR_NAME)).toEqual([NOTICED, seen(false, [])]) // command4.c:1012
    expect(h.receivedBy(ACTOR_ID)).toEqual([])
    expect(h.receivedBy(OBSERVER_ID)).toHaveLength(1)
  })

  it('대상 송신 예외가 응답·관찰자 통지를 막지 않는다', () => {
    const h = setup({
      rolls: SUCCESS_NOTICED,
      sendToCharacterImpl: (id) => {
        if (id === VICTIM_ID) throw new Error('boom')
      },
    })

    expect(h.peek(VICTIM_NAME)).toEqual([seen(false, [])])
    expect(h.receivedBy(OBSERVER_ID)).toHaveLength(1)
    expect(h.logger.error).toHaveBeenCalled()
  })
})

describe('peek — 목록(command4.c:1018-1024)', () => {
  it('사람 대상은 미착용 소지품만 소지 순서대로', () => {
    const victimInventory = [
      makeObjectInstance({ _id: 'o1', name: '단검' }),
      makeObjectInstance({ _id: 'o2', name: '갑옷', equipped: true }),
      makeObjectInstance({ _id: 'o3', name: '사과' }),
    ]
    const h = setup({ victim: { gender: 1 }, victimInventory, rolls: SUCCESS_QUIET })

    expect(h.peek(VICTIM_NAME)).toEqual([seen(true, ['단검', '사과'])]) // command4.c:1018-1021
  })

  it('몬스터 대상은 creature.inventory를 보이는 것만 소지 순서대로', () => {
    const inventory = [
      makeItem('it-1', '소주'),
      makeItem('it-2', '쪽지', flagsHex(OHIDDN)),
      makeItem('it-3', '안주'),
    ]
    const h = setup({ creatures: [drunk({ inventory, flags: flagsHex() })], rolls: SUCCESS_QUIET })

    expect(h.peek(CREATURE_NAME)).toEqual([seen(false, ['소주', '안주'])]) // command4.c:1020
  })

  it('빈 소지품이면 items가 빈 배열이다', () => {
    const h = setup({ creatures: [drunk({ inventory: [] })], rolls: SUCCESS_QUIET })

    expect(h.peek(CREATURE_NAME)).toEqual([seen(true, [])]) // command4.c:1022-1024
  })
})

describe('peek — 상태 불변', () => {
  it('은신·투명을 풀지 않고 엔트리·마킹을 바꾸지 않는다', () => {
    const h = setup({ actor: { ...hidden, ...invisible }, rolls: SUCCESS_NOTICED })
    const before = h.liveOf(ACTOR_ID)
    const victimBefore = h.liveOf(VICTIM_ID)

    h.peek(VICTIM_NAME)

    expect(h.releaseStealth).not.toHaveBeenCalled()
    expect(h.releaseInvisibility).not.toHaveBeenCalled()
    expect(h.liveOf(ACTOR_ID)).toBe(before)
    expect(h.liveOf(VICTIM_ID)).toBe(victimBefore)
    expect(h.register).not.toHaveBeenCalled()
    expect(h.markObjectDirty).not.toHaveBeenCalled()
  })
})
