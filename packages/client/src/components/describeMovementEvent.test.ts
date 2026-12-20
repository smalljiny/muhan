import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared'

import { describeEvent } from './describeEvent'
import { describeMovementEvent } from './describeMovementEvent'

// 귀환·경계 본인·관찰자 이벤트의 로그 문구 표(movement-command-extensions 스펙 §3.7, OQ2). 문구는 원문과
// 따옴표·느낌표·마침표까지 정확히 비교한다. world:recalled는 박탈 문구와 귀환 문구를 공백 하나로 이은 로그 한 행이다.

const ACTOR = { characterId: 'c2', name: '무한도사' }

const CASES: readonly (readonly [string, ServerEvent, string])[] = [
  [
    'recalled(mpDrained 거짓)',
    { type: 'world:recalled', mpDrained: false },
    '당신이 "귀환!"이라고 외치자 이상한 힘에 의해 어딘가로 빨려들어갑니다.',
  ],
  [
    'recalled(mpDrained 참)',
    { type: 'world:recalled', mpDrained: true },
    '당신이 귀환하려하자 흑암의 세력이 당신의 도력을 뺏습니다. 당신이 "귀환!"이라고 외치자 이상한 힘에 의해 어딘가로 빨려들어갑니다.',
  ],
  [
    'recallObserved(vanished)',
    { type: 'world:recallObserved', actor: ACTOR, phase: 'vanished' },
    '무한도사님이 갑자기 사라집니다!',
  ],
  [
    'recallObserved(appeared)',
    { type: 'world:recallObserved', actor: ACTOR, phase: 'appeared' },
    '무한도사님이 갑자기 자욱한 연기와 함께 나타났습니다!',
  ],
  ['prepared', { type: 'world:prepared' }, '당신은 이제부터 함정이 있나 살펴보며 갑니다.'],
  [
    'prepareObserved',
    { type: 'world:prepareObserved', actor: ACTOR },
    '무한도사님이 함정을 조심하며 갑니다.',
  ],
]

describe('describeMovementEvent', () => {
  it.each(CASES)('%s 문구를 원문대로 그린다', (_label, event, expected) => {
    expect(describeMovementEvent(event)).toBe(expected)
  })

  it('이동 확장 이벤트가 아니면 undefined를 돌려준다', () => {
    expect(describeMovementEvent({ type: 'world:hid', succeeded: true })).toBeUndefined()
  })
})

describe('describeEvent 위임', () => {
  it.each(CASES)('%s를 describeMovementEvent에 위임한다', (_label, event, expected) => {
    expect(describeEvent(event, 'c1')).toBe(expected)
  })
})
