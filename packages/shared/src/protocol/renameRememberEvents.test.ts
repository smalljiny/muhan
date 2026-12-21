import { describe, it, expect } from 'vitest'
import {
  itemRenamedEventSchema,
  itemRenameObservedEventSchema,
  itemRememberedEventSchema,
  itemRememberObservedEventSchema,
} from './renameRememberEvents.js'
import { serverEventSchema } from './events.js'

/**
 * 명명·기억 이벤트(item-rename-stone-memory 스펙 §3.2). 본인 결과 두 개는 빈 상태 이벤트, 관찰 두 개는
 * 행위자 occupantRef 하나만 싣는다. 상태 이벤트라 correlationId 등 여분 필드는 거부한다.
 */

const ACTOR = { characterId: 'c2', name: '개발전사' }

const SAMPLES = [
  { type: 'item:renamed' },
  { type: 'item:renameObserved', actor: ACTOR },
  { type: 'item:remembered' },
  { type: 'item:rememberObserved', actor: ACTOR },
] as const

describe.each([
  ['item:renamed', itemRenamedEventSchema],
  ['item:remembered', itemRememberedEventSchema],
] as const)('%s — 본인 결과', (type, schema) => {
  it('빈 상태 이벤트를 받는다', () => {
    expect(schema.safeParse({ type }).success).toBe(true)
  })

  it('추가 키와 correlationId를 거부한다', () => {
    expect(schema.safeParse({ type, actor: ACTOR }).success).toBe(false)
    expect(schema.safeParse({ type, correlationId: 'r1' }).success).toBe(false)
  })
})

describe.each([
  ['item:renameObserved', itemRenameObservedEventSchema],
  ['item:rememberObserved', itemRememberObservedEventSchema],
] as const)('%s — 같은 방 관찰자', (type, schema) => {
  it('행위자 occupantRef를 받는다', () => {
    expect(schema.safeParse({ type, actor: ACTOR }).success).toBe(true)
  })

  it('행위자 누락·빈 이름·빈 id·여분 필드를 거부한다', () => {
    expect(schema.safeParse({ type }).success).toBe(false)
    expect(schema.safeParse({ type, actor: { ...ACTOR, name: '' } }).success).toBe(false)
    expect(schema.safeParse({ type, actor: { ...ACTOR, characterId: '' } }).success).toBe(false)
    expect(schema.safeParse({ type, actor: { ...ACTOR, extra: 1 } }).success).toBe(false)
    expect(schema.safeParse({ type, actor: ACTOR, correlationId: 'r1' }).success).toBe(false)
  })
})

describe('serverEventSchema 등록', () => {
  it.each(SAMPLES)('$type 견본을 받는다', (sample) => {
    expect(serverEventSchema.safeParse(sample).success).toBe(true)
  })
})
