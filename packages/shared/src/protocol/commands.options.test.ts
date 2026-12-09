import { describe, it, expect } from 'vitest'
import { clientCommandSchema, optionKeySchema } from './commands.js'

/**
 * 설정·해제 명령(`character:setOption`·`character:clearOption`) 계약 테스트.
 *
 * commands.test.ts가 이미 프로젝트 상한(800줄)을 넘겨 별도 파일로 둔다(events.combat.test.ts 선례).
 * 대상 스키마는 같은 `clientCommandSchema`다.
 */
const INT32_MIN = -2147483648
const INT32_MAX = 2147483647

describe('optionKeySchema', () => {
  it('wimpy를 통과시킨다', () => {
    expect(optionKeySchema.safeParse('wimpy').success).toBe(true)
  })

  it('이식하지 않은 키를 거부한다', () => {
    expect(optionKeySchema.safeParse('color').success).toBe(false)
  })
})

describe('clientCommandSchema (설정·해제 명령)', () => {
  describe('character:setOption', () => {
    it('value를 생략하면 통과한다 (원본 val[1] = 1 경로)', () => {
      const command = { type: 'character:setOption', option: 'wimpy' }
      expect(clientCommandSchema.parse(command)).toEqual(command)
    })

    it.each([30, INT32_MIN, INT32_MAX])('32비트 정수 value %d를 통과시킨다', (value) => {
      const command = { type: 'character:setOption', option: 'wimpy', value }
      expect(clientCommandSchema.parse(command)).toEqual(command)
    })

    it('id를 실으면 통과한다', () => {
      const command = { type: 'character:setOption', option: 'wimpy', value: 30, id: 'x' }
      expect(clientCommandSchema.parse(command)).toEqual(command)
    })

    it.each([INT32_MAX + 1, INT32_MIN - 1, 1.5, '30'])('value %s를 거부한다', (value) => {
      expect(
        clientCommandSchema.safeParse({ type: 'character:setOption', option: 'wimpy', value })
          .success,
      ).toBe(false)
    })

    it('이식하지 않은 option을 거부한다', () => {
      expect(
        clientCommandSchema.safeParse({ type: 'character:setOption', option: 'color' }).success,
      ).toBe(false)
    })

    it('option이 없으면 거부한다', () => {
      expect(clientCommandSchema.safeParse({ type: 'character:setOption' }).success).toBe(false)
    })

    it('알 수 없는 필드를 거부한다 (strict)', () => {
      expect(
        clientCommandSchema.safeParse({
          type: 'character:setOption',
          option: 'wimpy',
          extra: 1,
        }).success,
      ).toBe(false)
    })
  })

  describe('character:clearOption', () => {
    it('option만 있으면 통과한다', () => {
      const command = { type: 'character:clearOption', option: 'wimpy' }
      expect(clientCommandSchema.parse(command)).toEqual(command)
    })

    it('id를 실으면 통과한다', () => {
      const command = { type: 'character:clearOption', option: 'wimpy', id: 'x' }
      expect(clientCommandSchema.parse(command)).toEqual(command)
    })

    it('value를 실으면 거부한다 (해제는 인자를 받지 않는다)', () => {
      expect(
        clientCommandSchema.safeParse({ type: 'character:clearOption', option: 'wimpy', value: 3 })
          .success,
      ).toBe(false)
    })

    it('이식하지 않은 option을 거부한다', () => {
      expect(
        clientCommandSchema.safeParse({ type: 'character:clearOption', option: 'color' }).success,
      ).toBe(false)
    })

    it('option이 없으면 거부한다', () => {
      expect(clientCommandSchema.safeParse({ type: 'character:clearOption' }).success).toBe(false)
    })
  })
})
