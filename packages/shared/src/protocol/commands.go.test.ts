import { describe, it, expect } from 'vitest'
import { clientCommandSchema } from './commands.js'
import { goCommandSchema } from './movementCommands.js'

/**
 * 출구 접두·서수 이동 명령(`world:go`) 계약 테스트(exit-prefix-go-command 스펙 §3.2 D2·D3, v54).
 *
 * - `exit` — 출구 이름 접두(1..32자) 선택. 생략은 원본 "인자 없음"(command6.c:94-97)이고 서버가 거부한다.
 * - `exitOrdinal` — 서수(1..99) 선택, `exit`가 있을 때만 받는다(refine).
 * - id는 상관 키(선택). 알 수 없는 키는 거부한다(strict).
 */
const ACCEPTED: ReadonlyArray<readonly [string, Record<string, unknown>]> = [
  ['최소형(인자 없음)', { type: 'world:go' }],
  ['exit만', { type: 'world:go', exit: '문' }],
  ['exit·exitOrdinal·id', { type: 'world:go', exit: '문', exitOrdinal: 2, id: 'x' }],
  ['32자 exit', { type: 'world:go', exit: '가'.repeat(32) }],
  ['exitOrdinal 1', { type: 'world:go', exit: '문', exitOrdinal: 1 }],
  ['exitOrdinal 99', { type: 'world:go', exit: '문', exitOrdinal: 99 }],
]

const REJECTED: ReadonlyArray<readonly [string, Record<string, unknown>]> = [
  ['빈 exit', { type: 'world:go', exit: '' }],
  ['33자 exit', { type: 'world:go', exit: '가'.repeat(33) }],
  ['exitOrdinal 0', { type: 'world:go', exit: '문', exitOrdinal: 0 }],
  ['exitOrdinal 100', { type: 'world:go', exit: '문', exitOrdinal: 100 }],
  ['exitOrdinal 1.5', { type: 'world:go', exit: '문', exitOrdinal: 1.5 }],
  ['exit 없는 exitOrdinal', { type: 'world:go', exitOrdinal: 2 }],
  ['알 수 없는 키', { type: 'world:go', exit: '문', direction: '북' }],
]

describe('goCommandSchema', () => {
  it.each(ACCEPTED)('받는다: %s', (_label, command) => {
    expect(goCommandSchema.safeParse(command).success).toBe(true)
  })

  it.each(REJECTED)('거부한다: %s', (_label, command) => {
    expect(goCommandSchema.safeParse(command).success).toBe(false)
  })

  it('exit 없는 exitOrdinal 거부는 exitOrdinal 경로를 가리킨다', () => {
    const result = goCommandSchema.safeParse({ type: 'world:go', exitOrdinal: 2 })
    expect(result.success).toBe(false)
    expect(result.error?.issues.map((issue) => issue.path)).toEqual([['exitOrdinal']])
  })
})

describe('clientCommandSchema (world:go)', () => {
  it.each(ACCEPTED)('union이 받는다: %s', (_label, command) => {
    expect(clientCommandSchema.safeParse(command).success).toBe(true)
  })

  it.each(REJECTED)('union이 거부한다: %s', (_label, command) => {
    expect(clientCommandSchema.safeParse(command).success).toBe(false)
  })

  it('world:go가 아닌 모르는 type은 거부한다', () => {
    expect(clientCommandSchema.safeParse({ type: 'world:goto', exit: '문' }).success).toBe(false)
  })
})
