import { describe, it, expect } from 'vitest'
import { clientCommandSchema, serverEventSchema } from '../index.js'

/**
 * 검색·추적 명령·이벤트의 와이어 등록(search-track-skills Story 1). 개별 스키마 규칙은
 * searchTrackCommands.test.ts·searchTrackEvents.test.ts가 맡고, 여기서는 판별 유니온이 검색·추적 type을
 * 알아보고 대표 페이로드를 그대로 돌려주는지, 그 규칙을 그대로 적용하는지만 본다(boardWire.test.ts 선례).
 */

const ACTOR = { characterId: 'c2', name: '철수' }

describe('clientCommandSchema — 검색·추적 명령', () => {
  it.each([
    { type: 'world:search' },
    { type: 'world:search', id: 's1' },
    { type: 'world:track' },
    { type: 'world:track', id: 't1' },
  ])('$type 명령을 받아 입력과 같은 값으로 돌려준다', (command) => {
    const result = clientCommandSchema.safeParse(command)
    expect(result.success).toBe(true)
    expect(result.data).toEqual(command)
  })

  it('알 수 없는 키를 실은 world:search를 거부한다', () => {
    expect(clientCommandSchema.safeParse({ type: 'world:search', target: '문' }).success).toBe(
      false,
    )
  })
})

describe('serverEventSchema — 검색·추적 이벤트', () => {
  it.each([
    { type: 'world:searched', finds: [] },
    {
      type: 'world:searched',
      finds: [
        { kind: 'exit', name: '비밀문' },
        { kind: 'creature', name: '도깨비' },
      ],
    },
    { type: 'world:searchObserved', actor: ACTOR, found: true, actorMale: false },
    { type: 'world:tracked', outcome: 'found', direction: '서' },
    { type: 'world:tracked', outcome: 'none', direction: null },
    { type: 'world:trackObserved', actor: ACTOR },
  ])('$type 이벤트를 받아 입력과 같은 값으로 돌려준다', (event) => {
    const result = serverEventSchema.safeParse(event)
    expect(result.success).toBe(true)
    expect(result.data).toEqual(event)
  })

  it('world:tracked의 found⇔direction 규칙을 유니온에서도 적용한다', () => {
    expect(
      serverEventSchema.safeParse({ type: 'world:tracked', outcome: 'found', direction: null })
        .success,
    ).toBe(false)
    expect(
      serverEventSchema.safeParse({ type: 'world:tracked', outcome: 'failed', direction: '서' })
        .success,
    ).toBe(false)
  })
})
