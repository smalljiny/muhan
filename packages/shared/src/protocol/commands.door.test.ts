import { describe, it, expect } from 'vitest'
import { clientCommandSchema } from './commands.js'
import { COMMAND_ORDINAL_MAX, COMMAND_TARGET_MAX } from './payloads.js'

/**
 * 문 명령(`world:door`) 계약 테스트(#272 스펙 §3.4 D4, v31).
 *
 * 다섯 명령(열어·닫아·풀어·잠궈·따)이 출구 지목 형태를 공유하므로 variant 하나에 action으로 가른다.
 * 인자 없음은 오라클처럼 서버가 "무엇을 …" 문구로 거부하므로 exit·key는 빈 문자열을 받는다.
 */
function accepts(command: Record<string, unknown>): boolean {
  return clientCommandSchema.safeParse(command).success
}

const ACTIONS = ['open', 'close', 'lock', 'unlock', 'pick'] as const
const KEYED_ACTIONS = ['lock', 'unlock'] as const
const KEYLESS_ACTIONS = ['open', 'close', 'pick'] as const

describe('clientCommandSchema (world:door)', () => {
  it.each(ACTIONS)('action %s를 받는다', (action) => {
    expect(accepts({ type: 'world:door', action, exit: '북' })).toBe(true)
    expect(accepts({ type: 'world:door', action, exit: '북', exitOrdinal: 2, id: 'c1' })).toBe(true)
  })

  it('미지 action을 거부한다', () => {
    expect(accepts({ type: 'world:door', action: 'kick', exit: '북' })).toBe(false)
  })

  it('exit 필드는 필수다', () => {
    expect(accepts({ type: 'world:door', action: 'open' })).toBe(false)
  })

  it.each(ACTIONS)('%s는 빈 exit를 받는다(서버가 인자 없음 문구로 거부)', (action) => {
    expect(accepts({ type: 'world:door', action, exit: '' })).toBe(true)
  })

  it('exit 상한(32자)을 넘으면 거부한다', () => {
    expect(
      accepts({ type: 'world:door', action: 'open', exit: 'a'.repeat(COMMAND_TARGET_MAX) }),
    ).toBe(true)
    expect(
      accepts({ type: 'world:door', action: 'open', exit: 'a'.repeat(COMMAND_TARGET_MAX + 1) }),
    ).toBe(false)
  })

  it('exitOrdinal은 1..99만 받는다', () => {
    expect(accepts({ type: 'world:door', action: 'open', exit: '북', exitOrdinal: 0 })).toBe(false)
    expect(
      accepts({
        type: 'world:door',
        action: 'open',
        exit: '북',
        exitOrdinal: COMMAND_ORDINAL_MAX + 1,
      }),
    ).toBe(false)
    expect(
      accepts({ type: 'world:door', action: 'open', exit: '북', exitOrdinal: COMMAND_ORDINAL_MAX }),
    ).toBe(true)
  })

  it.each(KEYED_ACTIONS)('%s는 key와 keyOrdinal을 받는다', (action) => {
    expect(accepts({ type: 'world:door', action, exit: '문', key: '열쇠' })).toBe(true)
    expect(accepts({ type: 'world:door', action, exit: '문', key: '열쇠', keyOrdinal: 2 })).toBe(
      true,
    )
  })

  it.each(KEYED_ACTIONS)('%s는 빈 key를 받는다(서버가 열쇠 인자 없음 문구로 거부)', (action) => {
    expect(accepts({ type: 'world:door', action, exit: '문', key: '' })).toBe(true)
  })

  it.each(KEYED_ACTIONS)('%s는 key 상한과 keyOrdinal 범위를 지킨다', (action) => {
    expect(
      accepts({ type: 'world:door', action, exit: '문', key: 'a'.repeat(COMMAND_TARGET_MAX + 1) }),
    ).toBe(false)
    expect(accepts({ type: 'world:door', action, exit: '문', key: '열쇠', keyOrdinal: 0 })).toBe(
      false,
    )
    expect(accepts({ type: 'world:door', action, exit: '문', key: '열쇠', keyOrdinal: 100 })).toBe(
      false,
    )
  })

  it.each(KEYED_ACTIONS)('%s는 key 없는 keyOrdinal을 거부한다', (action) => {
    expect(accepts({ type: 'world:door', action, exit: '문', keyOrdinal: 2 })).toBe(false)
  })

  it.each(KEYLESS_ACTIONS)('%s는 key를 거부한다', (action) => {
    expect(accepts({ type: 'world:door', action, exit: '문', key: '열쇠' })).toBe(false)
    expect(accepts({ type: 'world:door', action, exit: '문', key: '' })).toBe(false)
  })

  it.each(KEYLESS_ACTIONS)('%s는 keyOrdinal을 거부한다', (action) => {
    expect(accepts({ type: 'world:door', action, exit: '문', keyOrdinal: 1 })).toBe(false)
  })

  it('미지 필드를 strict로 거부한다', () => {
    expect(accepts({ type: 'world:door', action: 'open', exit: '북', extra: 1 })).toBe(false)
  })

  it('파싱 결과 타입에 action·exit가 실린다', () => {
    const parsed = clientCommandSchema.parse({
      type: 'world:door',
      action: 'unlock',
      exit: '문',
      key: '열쇠',
    })
    expect(parsed).toEqual({ type: 'world:door', action: 'unlock', exit: '문', key: '열쇠' })
  })
})
