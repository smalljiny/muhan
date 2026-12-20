import { describe, it, expect } from 'vitest'
import { clientCommandSchema } from './commands.js'
import { CHARACTER_NAME_MAX, COMMAND_ORDINAL_MAX, COMMAND_TARGET_MAX } from './payloads.js'

/**
 * 정보 명령(`info:query`) 계약 테스트(info-compare-status-time 스펙 §3.3).
 *
 * 비교(compare)·상태(status)·시간(time)을 action 판별 유니온 하나로 싣는다. compare·status의 target은
 * 필수지만 빈 문자열을 허용한다(인자 생략은 서버가 원문으로 거부한다, world:door의 exit 선례). time은
 * strict라 target·ordinal이 오면 스키마가 거부한다. 세 variant 모두 상관 키 id를 선택으로 싣는다(P7).
 */
function accepts(command: Record<string, unknown>): boolean {
  return clientCommandSchema.safeParse(command).success
}

describe('clientCommandSchema (info:query)', () => {
  it.each([
    { type: 'info:query', action: 'compare', target: '장검' },
    { type: 'info:query', action: 'compare', target: '' },
    { type: 'info:query', action: 'compare', target: '장검', ordinal: 2 },
    { type: 'info:query', action: 'status', target: '오크', id: 'q1' },
    { type: 'info:query', action: 'status', target: '' },
    { type: 'info:query', action: 'time' },
    { type: 'info:query', action: 'time', id: 'q2' },
  ])('유효한 명령을 받는다: %o', (command) => {
    expect(accepts(command)).toBe(true)
  })

  it.each([
    ['target', '장검'],
    ['ordinal', 1],
  ] as const)('time에 %s가 있으면 거부한다(strict)', (field, value) => {
    expect(accepts({ type: 'info:query', action: 'time', [field]: value })).toBe(false)
  })

  it.each(['compare', 'status'] as const)('%s에 target이 없으면 거부한다', (action) => {
    expect(accepts({ type: 'info:query', action })).toBe(false)
    expect(accepts({ type: 'info:query', action, ordinal: 1 })).toBe(false)
  })

  it.each(['compare', 'status'] as const)('%s의 ordinal은 1..99 정수만 받는다', (action) => {
    const base = { type: 'info:query', action, target: '장검' }
    expect(accepts({ ...base, ordinal: 1 })).toBe(true)
    expect(accepts({ ...base, ordinal: COMMAND_ORDINAL_MAX })).toBe(true)
    expect(accepts({ ...base, ordinal: 0 })).toBe(false)
    expect(accepts({ ...base, ordinal: 100 })).toBe(false)
    expect(accepts({ ...base, ordinal: 1.5 })).toBe(false)
  })

  it.each(['compare', 'status'] as const)('%s의 target 길이 상한을 지킨다', (action) => {
    const base = { type: 'info:query', action }
    expect(accepts({ ...base, target: 'a'.repeat(COMMAND_TARGET_MAX) })).toBe(true)
    expect(accepts({ ...base, target: 'a'.repeat(COMMAND_TARGET_MAX + 1) })).toBe(false)
  })

  it('target 33자를 거부한다', () => {
    expect(COMMAND_TARGET_MAX).toBe(32)
    expect(accepts({ type: 'info:query', action: 'status', target: '가'.repeat(33) })).toBe(false)
  })

  it('알 수 없는 action과 action 누락을 거부한다', () => {
    expect(accepts({ type: 'info:query', action: 'who' })).toBe(false)
    expect(accepts({ type: 'info:query', target: '오크' })).toBe(false)
  })

  // 봐(look, info-look-target 스펙 §3.3) — 빈 target은 인자 없는 봐(현재 방)다.
  it.each([
    { type: 'info:query', action: 'look', target: '오크' },
    { type: 'info:query', action: 'look', target: '' },
    { type: 'info:query', action: 'look', target: '오크', ordinal: 2 },
    { type: 'info:query', action: 'look', target: '북', ordinal: COMMAND_ORDINAL_MAX, id: 'q3' },
    { type: 'info:query', action: 'look', target: 'a'.repeat(COMMAND_TARGET_MAX) },
  ])('look 명령을 받는다: %o', (command) => {
    expect(accepts(command)).toBe(true)
  })

  it.each([
    ['target 누락', { type: 'info:query', action: 'look' }],
    [
      'target 33자',
      { type: 'info:query', action: 'look', target: 'a'.repeat(COMMAND_TARGET_MAX + 1) },
    ],
    ['ordinal 0', { type: 'info:query', action: 'look', target: '오크', ordinal: 0 }],
    ['ordinal 100', { type: 'info:query', action: 'look', target: '오크', ordinal: 100 }],
    ['알 수 없는 키', { type: 'info:query', action: 'look', target: '오크', extra: 1 }],
  ] as const)('look %s → 거부한다', (_label, command) => {
    expect(accepts(command)).toBe(false)
  })

  it('여분 필드를 거부한다', () => {
    expect(accepts({ type: 'info:query', action: 'compare', target: '장검', extra: 1 })).toBe(false)
  })

  it('파싱 결과는 입력 필드를 그대로 싣는다', () => {
    const command = { type: 'info:query', action: 'compare', target: '장검', ordinal: 2, id: 'q1' }
    expect(clientCommandSchema.parse(command)).toEqual(command)
  })
})

/**
 * 누구(who)·사용자검색(whois) 명령 계약(info-who-list 스펙 §3.3). who는 long(인자가 정확히 `l` 하나인지)만,
 * whois는 target(빈 문자열 허용, 상한 CHARACTER_NAME_MAX)만 싣는다. 둘 다 strict이고 id는 선택이다.
 */
describe('clientCommandSchema (info:query who·whois)', () => {
  it.each([
    { type: 'info:query', action: 'who', long: false },
    { type: 'info:query', action: 'who', long: true, id: 'q1' },
    { type: 'info:query', action: 'whois', target: '' },
    { type: 'info:query', action: 'whois', target: 'Alice', id: 'q2' },
  ])('유효한 명령을 받는다: %o', (command) => {
    expect(accepts(command)).toBe(true)
  })

  it('who에 long이 없으면 거부한다', () => {
    expect(accepts({ type: 'info:query', action: 'who' })).toBe(false)
  })

  it.each([
    ['target', '오크'],
    ['ordinal', 1],
  ] as const)('who에 %s가 있으면 거부한다(strict)', (field, value) => {
    expect(accepts({ type: 'info:query', action: 'who', long: false, [field]: value })).toBe(false)
  })

  it('whois에 target이 없으면 거부한다', () => {
    expect(accepts({ type: 'info:query', action: 'whois' })).toBe(false)
  })

  it('whois의 target은 40자까지 받고 41자를 거부한다', () => {
    expect(CHARACTER_NAME_MAX).toBe(40)
    const base = { type: 'info:query', action: 'whois' }
    expect(accepts({ ...base, target: 'a'.repeat(40) })).toBe(true)
    expect(accepts({ ...base, target: 'a'.repeat(41) })).toBe(false)
  })

  it('whois에 ordinal이 있으면 거부한다(strict)', () => {
    expect(accepts({ type: 'info:query', action: 'whois', target: 'Alice', ordinal: 1 })).toBe(
      false,
    )
  })

  it('파싱 결과는 입력 필드를 그대로 싣는다', () => {
    const who = { type: 'info:query', action: 'who', long: true, id: 'q1' }
    const whois = { type: 'info:query', action: 'whois', target: 'Alice', id: 'q2' }
    expect(clientCommandSchema.parse(who)).toEqual(who)
    expect(clientCommandSchema.parse(whois)).toEqual(whois)
  })
})
