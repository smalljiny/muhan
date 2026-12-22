import { describe, expect, it } from 'vitest'
import { serverEventSchema, type ServerEvent } from 'shared/protocol'

import { describeSocialEvent } from './describeSocialEvent'

/** 결혼·이혼 전 서버 공지 문구(marriage-commands 스펙 §3.6, `command11.c:1214`·`:1335-1336`). */

describe('chat:notice married·divorced 문구', () => {
  it.each<{ event: ServerEvent; expected: string }>([
    {
      event: { type: 'chat:notice', notice: { kind: 'married', first: '가람', second: '나래' } },
      expected: '### 가람님과 나래님이 결혼을 하였습니다.',
    },
    {
      event: { type: 'chat:notice', notice: { kind: 'divorced', first: '가람', second: '나래' } },
      expected: '### 가람님과 나래님이 이혼을 하였습니다.',
    },
  ])('원문 그대로 그린다: $expected', ({ event, expected }) => {
    expect(serverEventSchema.safeParse(event).success).toBe(true)
    expect(describeSocialEvent(event)).toBe(expected)
  })
})
