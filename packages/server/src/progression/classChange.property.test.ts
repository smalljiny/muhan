import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import {
  characterSchema,
  expToLevel,
  resolveEffectiveHpMax,
  resolveEffectiveMpMax,
  type Character,
} from 'shared'
import { level_cycle } from 'shared/progression/tables'
import { hasFlag } from '../world/door.js'
import { RTRAIN, train } from './train.js'
import { NO_FLAGS } from './train.testutil.js'
import { CLASS_CHANGE_EXP_COST, applyClassChange, trainingRoomClass } from './classChange.js'

/**
 * 직업전환 property (스펙 §3.10).
 *
 * 1. `trainingRoomClass`는 연마(`train`)의 방 해석과 같은 사상이다 — 임의 방 비트·직업 1~8에서 "RTRAIN이
 *    있고 새 직업 = 직업"이면 연마가 장소로 거부하지 않고, 아니면 장소(수련장 아님·직업 불일치)로 거부한다.
 * 2. `applyClassChange`의 경험치·레벨·능력치·체력 관계와 나머지 필드 보존.
 */

const NOW = 100000

/** 결과에서 바뀔 수 있는 필드 — 그 밖의 필드는 참조까지 같아야 한다. */
const CHANGED_KEYS = new Set<string>([
  'stats',
  'hpCurrent',
  'mpCurrent',
  'upDmg',
  'level',
  'class',
  'experience',
])

/** 직업 1~8의 유효 Character 픽스처. */
function baseChar(overrides: Partial<Character>): Character {
  return {
    _id: 'char-1',
    name: '타이',
    class: 1,
    race: 2,
    stats: [10, 10, 10, 10, 10],
    gold: 0,
    currentRoom: 1015,
    level: 1,
    hpCurrent: 10,
    mpCurrent: 10,
    experience: 0,
    spells: new Array<number>(16).fill(0),
    realm: [0, 0, 0, 0],
    schemaVersion: 8,
    accountId: 'acc-1',
    status: 'active',
    alignment: 0,
    dailyUses: { fullHeal: { cur: 10, lastReset: 0 } },
    ...overrides,
  }
}

const classArb = fc.integer({ min: 1, max: 8 })
const roomArb = fc
  .array(fc.integer({ min: 0, max: 255 }), { minLength: 1, maxLength: 3 })
  .map((flags) => ({ flags }))

describe('trainingRoomClass — 연마 방 해석과 같은 사상', () => {
  it('RTRAIN이 있고 새 직업이 같을 때만 연마가 장소로 거부하지 않는다', () => {
    fc.assert(
      fc.property(roomArb, classArb, (room, cls) => {
        const char = baseChar({ class: cls })
        const result = train(char, room, NO_FLAGS, NOW)
        const matches = hasFlag(room.flags, RTRAIN) && trainingRoomClass(room) === cls
        const locationReject =
          !result.ok &&
          (result.reason === 'not-training-room' || result.reason === 'class-mismatch')
        expect(locationReject).toBe(!matches)
      }),
      { numRuns: 500 },
    )
  })
})

const upDmgArb = fc.oneof(
  fc.constant(null),
  fc.record({
    until: fc.option(fc.integer({ min: NOW - 5, max: NOW + 5 }), { nil: null }),
    readyAt: fc.integer({ min: 0, max: NOW * 2 }),
  }),
)

const charArb = fc
  .record({
    class: classArb,
    level: fc.integer({ min: 1, max: 100 }),
    experience: fc.integer({ min: CLASS_CHANGE_EXP_COST, max: 20000000 }),
    stats: fc.tuple(
      fc.integer({ min: 0, max: 40 }),
      fc.integer({ min: 0, max: 40 }),
      fc.integer({ min: 0, max: 40 }),
      fc.integer({ min: 0, max: 40 }),
      fc.integer({ min: 0, max: 40 }),
    ),
    hpCurrent: fc.integer({ min: 0, max: 800 }),
    mpCurrent: fc.integer({ min: 0, max: 800 }),
    upDmg: upDmgArb,
  })
  .map((overrides) => baseChar(overrides))

/** 강등 전 레벨 L(old.level ≥ L > 새 레벨) 중 4의 배수이고 새 직업 슬롯이 0이 아닌 수. */
function expectedStatLoss(oldLevel: number, newLevel: number, newClass: number): number {
  let loss = 0
  for (let L = oldLevel; L > newLevel; L--) {
    if (L % 4 === 0 && (level_cycle[newClass]?.[(L - 2) % 10] ?? 0) !== 0) loss++
  }
  return loss
}

const sum = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0)

describe('applyClassChange — 경험치·레벨·능력치·체력 관계', () => {
  it('임의 캐릭터·새 직업에서 원본 식과 불변식을 지킨다', () => {
    fc.assert(
      fc.property(charArb, classArb, (old, newClass) => {
        const result = applyClassChange(old, newClass, NOW)
        expect(result.class).toBe(newClass)
        expect(result.experience).toBe(old.experience - CLASS_CHANGE_EXP_COST)
        expect(result.level).toBe(Math.min(old.level, expToLevel(result.experience)))
        expect(sum(old.stats) - sum(result.stats)).toBe(
          expectedStatLoss(old.level, result.level, newClass),
        )
        expect(result.hpCurrent).toBeLessThanOrEqual(resolveEffectiveHpMax(result, NOW))
        expect(result.mpCurrent).toBeLessThanOrEqual(resolveEffectiveMpMax(result, NOW))
        expect(result.hpCurrent).toBeLessThanOrEqual(old.hpCurrent)
        expect(result.mpCurrent).toBeLessThanOrEqual(old.mpCurrent)
        expect(Object.keys(result).sort()).toEqual(Object.keys(old).sort())
        for (const key of Object.keys(old) as (keyof Character)[]) {
          if (!CHANGED_KEYS.has(key)) expect(result[key]).toBe(old[key])
        }
        expect(characterSchema.safeParse(result).success).toBe(true)
      }),
      { numRuns: 300 },
    )
  })
})
