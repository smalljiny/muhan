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
