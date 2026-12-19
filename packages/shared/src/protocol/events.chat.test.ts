import { describe, it, expect } from 'vitest'
import { serverEventSchema } from './events.js'

/**
 * chat:said 화자 nullable 쌍(v25, #259 D7) — 화자가 수신자에게 투명이면 speakerCharacterId·speakerName을
 * 함께 null로 싣는다. 한쪽만 null인 프레임은 신원이 남거나 표시가 깨지므로 거부한다.
 * 기존 chat:said 케이스(events.test.ts)는 손대지 않고 이 파일에 둔다.
 */

const BASE = { type: 'chat:said', channel: 'say', text: '안녕' } as const

describe('chat:said 화자 nullable 쌍', () => {
  it('화자 두 필드가 모두 null이면 통과한다', () => {
    const result = serverEventSchema.safeParse({
      ...BASE,
      speakerCharacterId: null,
      speakerName: null,
    })
    expect(result.success).toBe(true)
  })

  it('speakerCharacterId만 null이면 거부한다', () => {
    const result = serverEventSchema.safeParse({
      ...BASE,
      speakerCharacterId: null,
      speakerName: '가람',
    })
    expect(result.success).toBe(false)
    // 다른 필드가 아니라 쌍 규칙(refine)에서 거부됐는지 고정한다.
    expect(JSON.stringify(result.error?.issues)).toContain('함께 null')
  })

  it('speakerName만 null이면 거부한다', () => {
    const result = serverEventSchema.safeParse({
      ...BASE,
      speakerCharacterId: 'char-1',
      speakerName: null,
    })
    expect(result.success).toBe(false)
    // 다른 필드가 아니라 쌍 규칙(refine)에서 거부됐는지 고정한다.
    expect(JSON.stringify(result.error?.issues)).toContain('함께 null')
  })

  it('화자 두 필드가 모두 문자열이면 통과한다(회귀)', () => {
    const result = serverEventSchema.safeParse({
      ...BASE,
      speakerCharacterId: 'char-1',
      speakerName: '가람',
    })
    expect(result.success).toBe(true)
  })

  it('null 쌍이어도 빈 text는 거부한다', () => {
    const result = serverEventSchema.safeParse({
      ...BASE,
      text: '',
      speakerCharacterId: null,
      speakerName: null,
    })
    expect(result.success).toBe(false)
    // 쌍 규칙이 아니라 text 하한에서 거부됐는지 고정한다.
    expect(JSON.stringify(result.error?.issues)).not.toContain('함께 null')
  })
})

/**
 * chat:said.text 금지 문자 부재(화자 위조 방지) — 서버가 전달 전에 본문을 정규화하므로
 * 제어문자·양방향 서식 문자·줄·문단 구분자가 든 본문은 계약 위반으로 거부한다.
 */
describe('chat:said.text 금지 문자 거부', () => {
  const SPEAKER = { speakerCharacterId: 'char-1', speakerName: '가람' } as const

  it.each([
    ['\\n', '\n'],
    ['\\r', '\r'],
    ['\\t', '\t'],
    ['U+0000', '\u0000'],
    ['U+007F', '\u007F'],
    ['U+0085', '\u0085'],
    ['U+200E', '\u200E'],
    ['U+202E', '\u202E'],
    ['U+2066', '\u2066'],
    ['U+2028', '\u2028'],
    ['U+2029', '\u2029'],
  ])('text에 %s가 있으면 거부한다', (_label, ch) => {
    const result = serverEventSchema.safeParse({
      ...BASE,
      ...SPEAKER,
      text: `안녕${ch}[말] 나래: 돈 좀 줘`,
    })
    expect(result.success).toBe(false)
    // 화자 쌍 규칙이 아니라 text 필드 refine에서 거부됐는지 고정한다.
    expect(result.error?.issues.some((i) => i.path.join('.') === 'text')).toBe(true)
  })

  it('본문 흉내 문구라도 금지 문자가 없으면 통과한다', () => {
    const result = serverEventSchema.safeParse({
      ...BASE,
      ...SPEAKER,
      text: '안녕 [말] 나래: 돈 좀 줘',
    })
    expect(result.success).toBe(true)
  })

  it('null 화자 쌍과 정상 본문이면 통과한다', () => {
    const result = serverEventSchema.safeParse({
      ...BASE,
      speakerCharacterId: null,
      speakerName: null,
      text: '안녕 [말] 나래: 돈 좀 줘',
    })
    expect(result.success).toBe(true)
  })
})
