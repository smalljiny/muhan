import { describe, it, expect } from 'vitest'
import { serverEventSchema } from './events.js'

/**
 * 설정 목록·해제 결과 이벤트(`character:options`·`character:optionCleared`) 계약 테스트.
 *
 * events.test.ts가 이미 프로젝트 상한(800줄)을 넘겨 별도 파일로 둔다(events.combat.test.ts 선례).
 * 대상 스키마는 같은 `serverEventSchema`다.
 */
describe('serverEventSchema (설정 이벤트)', () => {
  describe('character:options', () => {
    it.each([30, 2, null])('wimpy %s를 싣고 통과한다', (wimpy) => {
      const event = { type: 'character:options', wimpy, familyRecall: false }
      expect(serverEventSchema.parse(event)).toEqual(event)
    })

    it.each([1, 1.5, '30'])('wimpy %s를 거부한다 (해석 결과는 2 이상 정수)', (wimpy) => {
      expect(
        serverEventSchema.safeParse({ type: 'character:options', wimpy, familyRecall: false })
          .success,
      ).toBe(false)
    })

    it('wimpy가 없으면 거부한다 (꺼짐은 null로 싣는다)', () => {
      expect(
        serverEventSchema.safeParse({ type: 'character:options', familyRecall: false }).success,
      ).toBe(false)
    })

    it('familyRecall true를 싣고 통과한다', () => {
      const event = { type: 'character:options', wimpy: null, familyRecall: true }
      expect(serverEventSchema.parse(event)).toEqual(event)
    })

    it.each([
      // 키 순서를 바꿔 둔다 — 낡은 fixture 검사 grep(`type: …, wimpy: … }`)이 이 거부 표본을 잡지 않게 한다.
      ['누락', { wimpy: 30, type: 'character:options' }],
      ['문자열', { type: 'character:options', wimpy: 30, familyRecall: 'yes' }],
    ])('familyRecall %s를 거부한다 (필수 boolean)', (_label, event) => {
      expect(serverEventSchema.safeParse(event).success).toBe(false)
    })

    it('correlationId를 거부한다 (상태 이벤트·strict)', () => {
      expect(
        serverEventSchema.safeParse({
          type: 'character:options',
          wimpy: 30,
          familyRecall: false,
          correlationId: 'c',
        }).success,
      ).toBe(false)
    })
  })

  describe('character:optionCleared', () => {
    it.each(['wimpy', 'familyRecall', 'manualAttack'])('option %s를 싣고 통과한다', (option) => {
      const event = { type: 'character:optionCleared', option }
      expect(serverEventSchema.parse(event)).toEqual(event)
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
})
