import { describe, it, expect, vi } from 'vitest'
import type { ObjectInstance } from 'shared'
import { CARETAKER, DM, SUB_DM } from '../combat/constants.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { flagsHex } from '../world/roomFixtures.testutil.js'
import { ONEWEV, ONOBUN } from './flags.js'
import { makeObjectInstance } from './objectFixtures.testutil.js'
import {
  INCINERATE_TEXT,
  applyIncinerateReward,
  judgeIncinerate,
  rollJackpot,
} from './incinerate.js'

/**
 * 태워 순수 판정 표 테스트 — 오라클 `burn`(command2.c:1692-1754)의 문구·게이트 순서·문턱·행운 식·보상 가산을
 * 행마다 고정한다(스펙 §1.1.1·§3.8).
 */

const PLAYER = CARETAKER - 1
const MAX = Number.MAX_SAFE_INTEGER

/** 태울 물건 — 플래그 없음·임무 없음·충전 1. */
function apple(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({
    _id: 'obj-apple',
    name: '사과',
    keys: ['사과'],
    shotscur: 1,
    ...overrides,
  })
}

const questItem = (shotscur = 1): ObjectInstance => apple({ questnum: 3, shotscur })
const eventItem = (shotscur = 1): ObjectInstance => apple({ flags: flagsHex(ONEWEV), shotscur })

/** 고정 굴림 rng — 호출 인자를 기록한다. */
function fixedRng(roll: number) {
  return vi.fn((_lo: number, _hi: number) => roll)
}

describe('INCINERATE_TEXT — 원문 표(§1.1.1 1·4~7행)', () => {
  it('문구 다섯 개를 원문 그대로 가진다', () => {
    // command2.c:1704
    expect(INCINERATE_TEXT.noTarget).toBe('무엇을 태우시려구요?')
    // command2.c:1721
    expect(INCINERATE_TEXT.notCarried).toBe('당신은 그런것을 갖고 있지 않습니다.')
    // command2.c:1725
    expect(INCINERATE_TEXT.noBurn).toBe('소각할수 없는 아이템입니다.')
    // command2.c:1730
    expect(INCINERATE_TEXT.quest).toBe('임무 아이템은 태우지 못합니다.')
    // command2.c:1734
    expect(INCINERATE_TEXT.event).toBe('이벤트 아이템은 소각할수 없습니다.')
    expect(Object.keys(INCINERATE_TEXT).length).toBe(5)
  })
})

describe('ONOBUN 비트', () => {
  it('mtype.h:524 값 48이다', () => {
    expect(ONOBUN).toBe(48)
  })
})

describe('judgeIncinerate — 게이트 순서(command2.c:1724-1736)', () => {
  it('플래그 없는 물건은 통과한다', () => {
    expect(judgeIncinerate({ object: apple(), actorClass: PLAYER })).toEqual({ kind: 'incinerate' })
  })

  it('ONOBUN이면 거부한다', () => {
    // command2.c:1724
    const object = apple({ flags: flagsHex(ONOBUN) })
    expect(judgeIncinerate({ object, actorClass: PLAYER })).toEqual({ kind: 'no-burn' })
  })

  it('ONOBUN + 임무면 ONOBUN이 이긴다', () => {
    const object = apple({ flags: flagsHex(ONOBUN), questnum: 3 })
    expect(judgeIncinerate({ object, actorClass: PLAYER })).toEqual({ kind: 'no-burn' })
  })

  it('임무 물건은 거부한다', () => {
    // command2.c:1729
    expect(judgeIncinerate({ object: questItem(), actorClass: PLAYER })).toEqual({ kind: 'quest' })
  })

  it('임무 + 이벤트면 임무가 이긴다', () => {
    const object = apple({ flags: flagsHex(ONEWEV), questnum: 3 })
    expect(judgeIncinerate({ object, actorClass: PLAYER })).toEqual({ kind: 'quest' })
  })

  it('ONEWEV 이벤트 물건은 거부한다', () => {
    // command2.c:1733
    expect(judgeIncinerate({ object: eventItem(), actorClass: PLAYER })).toEqual({ kind: 'event' })
  })

  it('음수 questnum도 임무로 본다(C의 0 아님 판정)', () => {
    const object = apple({ questnum: -1 })
    expect(judgeIncinerate({ object, actorClass: PLAYER })).toEqual({ kind: 'quest' })
  })
})

describe('judgeIncinerate — class 문턱(SUB_DM)', () => {
  it('CARETAKER(10)는 임무·이벤트가 거부된다', () => {
    expect(judgeIncinerate({ object: questItem(), actorClass: CARETAKER })).toEqual({
      kind: 'quest',
    })
    expect(judgeIncinerate({ object: eventItem(), actorClass: CARETAKER })).toEqual({
      kind: 'event',
    })
  })

  it.each([SUB_DM, DM])('class %i는 임무·이벤트를 통과한다', (actorClass) => {
    expect(judgeIncinerate({ object: questItem(), actorClass })).toEqual({ kind: 'incinerate' })
    expect(judgeIncinerate({ object: eventItem(), actorClass })).toEqual({ kind: 'incinerate' })
  })

  it('ONOBUN은 DM(12)도 거부한다', () => {
    const object = apple({ flags: flagsHex(ONOBUN) })
    expect(judgeIncinerate({ object, actorClass: DM })).toEqual({ kind: 'no-burn' })
  })
})

describe('judgeIncinerate — shotscur > 0일 때만 막는다', () => {
  it.each([0, -1])('shotscur %i인 임무·이벤트 물건은 통과한다', (shotscur) => {
    expect(judgeIncinerate({ object: questItem(shotscur), actorClass: PLAYER })).toEqual({
      kind: 'incinerate',
    })
    expect(judgeIncinerate({ object: eventItem(shotscur), actorClass: PLAYER })).toEqual({
      kind: 'incinerate',
    })
  })

  it('shotscur 1인 임무·이벤트 물건은 거부한다', () => {
    expect(judgeIncinerate({ object: questItem(1), actorClass: PLAYER })).toEqual({ kind: 'quest' })
    expect(judgeIncinerate({ object: eventItem(1), actorClass: PLAYER })).toEqual({ kind: 'event' })
  })

  it('임무 물건이 든 컨테이너는 통과한다(내용물 검사 없음)', () => {
    const { _id, owner, slot, equipped, schemaVersion, objnum, ...props } = questItem()
    void [_id, owner, slot, equipped, schemaVersion, objnum]
    const bag = apple({ name: '보따리', contains: [{ ...props, contains: [] }] })
    expect(judgeIncinerate({ object: bag, actorClass: PLAYER })).toEqual({ kind: 'incinerate' })
  })
})

describe('rollJackpot — (t + mrand(1,100)) % 250 === 9', () => {
  it('t=159, roll=100이면 참이다', () => {
    // command2.c:1745
    expect(rollJackpot(159, fixedRng(100))).toBe(true)
  })

  it('t=158, roll=100이면 거짓이다', () => {
    expect(rollJackpot(158, fixedRng(100))).toBe(false)
  })

  it('t=8, roll=1이면 참이다', () => {
    expect(rollJackpot(8, fixedRng(1))).toBe(true)
  })

  it('t=9이면 roll 1..100 전부 거짓이다', () => {
    for (let roll = 1; roll <= 100; roll += 1) {
      expect(rollJackpot(9, fixedRng(roll))).toBe(false)
    }
  })

  it('rng를 (1, 100) 인자로 정확히 한 번 부른다', () => {
    // command2.c:1745
    const rng = fixedRng(50)
    rollJackpot(1_766_000_000, rng)
    expect(rng).toHaveBeenCalledTimes(1)
    expect(rng).toHaveBeenCalledWith(1, 100)
  })
})

describe('applyIncinerateReward — 금화·경험치 가산(D8 포화)', () => {
  it('행운이 없으면 금화 +4·경험치 +1이다', () => {
    // command2.c:1742
    const character = makeCharacter({ gold: 10, experience: 20 })
    const next = applyIncinerateReward(character, false)
    expect(next.gold).toBe(14)
    expect(next.experience).toBe(21)
  })

  it('행운이면 금화 +100004·경험치 +11이다', () => {
    // command2.c:1748
    const character = makeCharacter({ gold: 10, experience: 20 })
    const next = applyIncinerateReward(character, true)
    expect(next.gold).toBe(100014)
    expect(next.experience).toBe(31)
  })

  it('MAX_SAFE_INTEGER - 3에서 금화는 정확히 상한에 닿는다', () => {
    const character = makeCharacter({ gold: MAX - 3, experience: MAX - 1 })
    const next = applyIncinerateReward(character, false)
    expect(next.gold).toBe(MAX)
    expect(next.experience).toBe(MAX)
  })

  it('MAX_SAFE_INTEGER를 넘으면 포화한다', () => {
    const character = makeCharacter({ gold: MAX - 3, experience: MAX })
    const next = applyIncinerateReward(character, true)
    expect(next.gold).toBe(MAX)
    expect(next.experience).toBe(MAX)
    expect(applyIncinerateReward(makeCharacter({ gold: MAX - 4 }), false).gold).toBe(MAX)
    expect(applyIncinerateReward(makeCharacter({ gold: MAX - 2 }), false).gold).toBe(MAX)
  })

  it('입력 객체를 바꾸지 않고 나머지 필드는 그대로 둔다', () => {
    const character = makeCharacter({ gold: 10, experience: 20 })
    const before = structuredClone(character)
    const next = applyIncinerateReward(character, true)
    expect(character).toEqual(before)
    expect(next).not.toBe(character)
    expect({ ...next, gold: 10, experience: 20 }).toEqual(before)
  })
})
