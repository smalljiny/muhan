import { describe, it, expect } from 'vitest'
import { clientCommandSchema } from './commands.js'
import { COMMAND_ORDINAL_MAX, COMMAND_TARGET_MAX } from './payloads.js'

/**
 * 이동 확장 명령(`world:recall`·`world:prepare`·`world:push`) 계약 테스트(movement-command-extensions 스펙
 * §3.3 D10, v45).
 *
 * - recall·prepare — 인자가 없다(strict). id는 상관 키(선택).
 * - push — `target`(1..COMMAND_TARGET_MAX) 선택, `ordinal`(1..99)은 `target`이 있을 때만. 생략은 원본 "인자 없음"이다.
 */
function accepts(command: Record<string, unknown>): boolean {
  return clientCommandSchema.safeParse(command).success
}

describe.each(['world:recall', 'world:prepare'] as const)('clientCommandSchema (%s)', (type) => {
  it('인자 없는 명령을 받는다(id 선택)', () => {
    expect(accepts({ type })).toBe(true)
    expect(accepts({ type, id: 'm1' })).toBe(true)
  })

  it.each([
    ['target', '단추'],
    ['ordinal', 1],
    ['extra', true],
  ] as const)('여분 키 %s가 있으면 거부한다(strict)', (field, value) => {
    expect(accepts({ type, [field]: value })).toBe(false)
  })
})

describe('clientCommandSchema (world:push)', () => {
  it('인자 없는 명령을 받는다(원본 "인자 없음")', () => {
    expect(accepts({ type: 'world:push' })).toBe(true)
    expect(accepts({ type: 'world:push', id: 'p1' })).toBe(true)
  })

  it('target만, target과 ordinal을 함께 받는다(경계 1·99)', () => {
    expect(accepts({ type: 'world:push', target: '단추' })).toBe(true)
    expect(accepts({ type: 'world:push', target: '단추', ordinal: 1 })).toBe(true)
    expect(accepts({ type: 'world:push', target: '단추', ordinal: COMMAND_ORDINAL_MAX })).toBe(true)
  })

  it('ordinal만 있고 target이 없으면 거부한다', () => {
    expect(accepts({ type: 'world:push', ordinal: 2 })).toBe(false)
  })

  it('target 길이 상한을 지킨다', () => {
    expect(accepts({ type: 'world:push', target: '가'.repeat(COMMAND_TARGET_MAX) })).toBe(true)
    expect(accepts({ type: 'world:push', target: '가'.repeat(COMMAND_TARGET_MAX + 1) })).toBe(false)
  })

  it('빈 target은 거부한다(생략으로 인자 없음을 나타낸다)', () => {
    expect(accepts({ type: 'world:push', target: '' })).toBe(false)
  })

  it.each([0, 100, 1.5])('ordinal %s는 거부한다', (ordinal) => {
    expect(accepts({ type: 'world:push', target: '단추', ordinal })).toBe(false)
  })

  it('여분 키는 거부한다(strict)', () => {
    expect(accepts({ type: 'world:push', target: '단추', all: true })).toBe(false)
  })
})
