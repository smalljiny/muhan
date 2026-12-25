import { describe, it, expect } from 'vitest'
import { serverEventSchema } from './events.js'

/** 수신 거부 세 줄 — 모두 듣는 중(필드 꺼짐)인 기본값. */
const LISTENING = { tells: true, broadcast: true, cheer: true }

/**
 * 설정 목록·해제 결과 이벤트(`character:options`·`character:optionCleared`) 계약 테스트.
 *
 * events.test.ts가 이미 프로젝트 상한(800줄)을 넘겨 별도 파일로 둔다(events.combat.test.ts 선례).
 * 대상 스키마는 같은 `serverEventSchema`다.
 */
describe('serverEventSchema (설정 이벤트)', () => {
  describe('character:options', () => {
    it.each([30, 2, null])('wimpy %s를 싣고 통과한다', (wimpy) => {
      const event = { type: 'character:options', wimpy, familyRecall: false, ...LISTENING }
      expect(serverEventSchema.parse(event)).toEqual(event)
    })

    it.each([1, 1.5, '30'])('wimpy %s를 거부한다 (해석 결과는 2 이상 정수)', (wimpy) => {
      expect(
        serverEventSchema.safeParse({
          type: 'character:options',
          wimpy,
          familyRecall: false,
          ...LISTENING,
        }).success,
      ).toBe(false)
    })

    it('wimpy가 없으면 거부한다 (꺼짐은 null로 싣는다)', () => {
      expect(
        serverEventSchema.safeParse({ type: 'character:options', familyRecall: false, ...LISTENING })
          .success,
      ).toBe(false)
    })

    it('familyRecall true를 싣고 통과한다', () => {
      const event = { type: 'character:options', wimpy: null, familyRecall: true, ...LISTENING }
      expect(serverEventSchema.parse(event)).toEqual(event)
    })

    it.each([
      // 키 순서를 바꿔 둔다 — 낡은 fixture 검사 grep(`type: …, wimpy: … }`)이 이 거부 표본을 잡지 않게 한다.
      ['누락', { wimpy: 30, type: 'character:options', ...LISTENING }],
      ['문자열', { type: 'character:options', wimpy: 30, familyRecall: 'yes', ...LISTENING }],
    ])('familyRecall %s를 거부한다 (필수 boolean)', (_label, event) => {
      expect(serverEventSchema.safeParse(event).success).toBe(false)
    })

    it('correlationId를 거부한다 (상태 이벤트·strict)', () => {
      expect(
        serverEventSchema.safeParse({
          type: 'character:options',
          wimpy: 30,
          familyRecall: false,
          ...LISTENING,
          correlationId: 'c',
        }).success,
      ).toBe(false)
    })
  })

  describe('character:options 수신 거부 세 줄 (PIGNOR·PNOBRD·PNOBR2)', () => {
    it.each([true, false])('tells·broadcast·cheer %s를 싣고 통과한다', (on) => {
      const event = {
        wimpy: null,
        familyRecall: false,
        tells: on,
        broadcast: on,
        cheer: on,
        type: 'character:options',
      }
      expect(serverEventSchema.parse(event)).toEqual(event)
    })

    it.each(['tells', 'broadcast', 'cheer'])('%s 누락을 거부한다 (필수 boolean)', (key) => {
      const event: Record<string, unknown> = { wimpy: null, familyRecall: false, ...LISTENING }
      delete event[key]
      expect(serverEventSchema.safeParse({ ...event, type: 'character:options' }).success).toBe(
        false,
      )
    })

    it.each(['tells', 'broadcast', 'cheer'])('%s 문자열을 거부한다', (key) => {
      const event = { wimpy: null, familyRecall: false, ...LISTENING, [key]: 'yes' }
      expect(serverEventSchema.safeParse({ ...event, type: 'character:options' }).success).toBe(
        false,
      )
    })
  })

  describe('character:optionCleared', () => {
    it.each(['wimpy', 'familyRecall', 'manualAttack', 'tells', 'broadcast'])(
      'option %s를 싣고 통과한다',
      (option) => {
        const event = { type: 'character:optionCleared', option }
        expect(serverEventSchema.parse(event)).toEqual(event)
      },
    )

    it('option cheer를 거부한다 (환호 해제 키 없음, command5.c:1062)', () => {
      expect(
        serverEventSchema.safeParse({ type: 'character:optionCleared', option: 'cheer' }).success,
      ).toBe(false)
    })

    it('이식하지 않은 option을 거부한다', () => {
      expect(
        serverEventSchema.safeParse({ type: 'character:optionCleared', option: 'color' }).success,
      ).toBe(false)
    })

    it('option이 없으면 거부한다', () => {
      expect(serverEventSchema.safeParse({ type: 'character:optionCleared' }).success).toBe(false)
    })

    it('알 수 없는 필드(correlationId 포함)를 거부한다 (strict)', () => {
      expect(
        serverEventSchema.safeParse({
          type: 'character:optionCleared',
          option: 'wimpy',
          correlationId: 'c',
        }).success,
      ).toBe(false)
    })
  })

  describe('character:optionSet', () => {
    it.each(['familyRecall', 'manualAttack'])('option %s outcome set을 통과시킨다', (option) => {
      const event = { type: 'character:optionSet', option, outcome: 'set' }
      expect(serverEventSchema.parse(event)).toEqual(event)
    })

    // 수신 거부 키는 원문 줄 없이 목록만 낸다 — option을 두 키로 고정한다.
    it.each(['wimpy', 'tells', 'broadcast', 'cheer'])('option %s를 거부한다', (option) => {
      expect(
        serverEventSchema.safeParse({ type: 'character:optionSet', option, outcome: 'set' })
          .success,
      ).toBe(false)
    })
  })
})
