import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { CLASS_CHANGE_TEXT, serverEventSchema, type ClientCommand } from 'shared'
import { trainingRoomClass } from '../../progression/classChange.js'
import { RTRAIN } from '../../progression/train.js'
import { hasFlag } from '../../world/door.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import {
  BLIND,
  CONFIRM,
  NO_SIDE_EFFECTS,
  NOW,
  OPEN,
  ROOM_PLAZA,
  TRAINING_ROOMS,
  makeActor,
  setup,
  sideEffectCounts,
} from './classChange.testutil.js'

/**
 * 직업전환 핸들러 property — 임의 상태(직업 1~12, 레벨, 경험치, 실명 여부, 광장·수련장 8방, 두 명령 타입)에서
 * 부수효과와 응답 형태를 고정한다.
 *
 * - 거부·열기: register·마킹·전투상태 등록 0회.
 * - 확정 성공: register 1회·`markCharacterDirty` 1회.
 * - 응답 이벤트는 모두 `serverEventSchema`를 통과하고, 거부는 `rule_rejected`(원문 표의 값)만 나온다.
 */

const REJECT_TEXTS: readonly string[] = [
  CLASS_CHANGE_TEXT.blind,
  CLASS_CHANGE_TEXT.notTrainingRoom,
  CLASS_CHANGE_TEXT.classLocked,
  CLASS_CHANGE_TEXT.sameClass,
  CLASS_CHANGE_TEXT.insufficientExp,
]

const stateArb = fc.record({
  cls: fc.integer({ min: 1, max: 12 }),
  level: fc.integer({ min: 1, max: 127 }),
  experience: fc.oneof(
    fc.integer({ min: 0, max: 10_000_000 }),
    fc.constantFrom(99999, 100000, 100001),
  ),
  blind: fc.boolean(),
  room: fc.constantFrom(ROOM_PLAZA, ...TRAINING_ROOMS),
  command: fc.constantFrom<ClientCommand>(OPEN, CONFIRM),
  combat: fc.option(
    fc.record({
      hpCurrent: fc.integer({ min: 0, max: 500 }),
      mpCurrent: fc.integer({ min: 0, max: 500 }),
    }),
    { nil: undefined },
  ),
})

describe('직업전환 핸들러 property', () => {
  it('실데이터 수련장 8방이 있다(공허한 property 방지)', () => {
    expect(TRAINING_ROOMS).toHaveLength(8)
  })

  it('거부·열기는 상태를 바꾸지 않고, 확정 성공만 register·마킹 1회다', () => {
    fc.assert(
      fc.property(stateArb, ({ cls, level, experience, blind, room, command, combat }) => {
        const character = makeActor({
          class: cls,
          level,
          experience,
          ...(blind ? { statusEffects: BLIND } : {}),
        })
        const h = setup({ character, room, ...(combat === undefined ? {} : { combat }) })

        const events = h.run(command)

        expect(events.length).toBeGreaterThan(0)
        for (const event of events) {
          expect(serverEventSchema.safeParse(event).success).toBe(true)
        }
        const passes =
          !blind &&
          hasFlag(room.flags, RTRAIN) &&
          cls <= 8 &&
          trainingRoomClass(room) !== cls &&
          experience >= 100000
        const first = events[0]
        if (!passes) {
          expect(events).toHaveLength(1)
          expect(first?.type).toBe('error')
          if (first?.type === 'error') {
            expect(first.code).toBe('rule_rejected')
            expect(REJECT_TEXTS).toContain(first.message)
          }
          expect(sideEffectCounts(h)).toEqual(NO_SIDE_EFFECTS)
          expect(h.current()).toBe(character)
          return
        }
        if (command.type === 'progress:classChangeOpen') {
          expect(events).toEqual([{ type: 'progress:classChangeComposing' }])
          expect(sideEffectCounts(h)).toEqual(NO_SIDE_EFFECTS)
          expect(h.current()).toBe(character)
          return
        }
        expect(events.map((event) => event.type)).toEqual([
          'progress:classChanged',
          'character:stats',
        ])
        expect(sideEffectCounts(h)).toEqual({
          register: 1,
          mark: 1,
          combatRegister: combat === undefined ? 0 : 1,
        })
        expect(h.current()?.class).toBe(trainingRoomClass(room))
        expect(h.current()?.experience).toBe(experience - 100000)
        const marked = h.markCharacterDirty.mock.calls[0]?.[1]
        if (marked === undefined) throw new Error('마킹된 문서가 없다')
        expect(marked).toBe(h.current())
        expect(events[1]).toEqual(characterStatsEvent(marked, NOW))
      }),
      { numRuns: 300 },
    )
  })
})
