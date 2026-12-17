import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared'

import { describeDoorEvent } from './describeDoorEvent'
import { describeEvent } from './describeEvent'

// 문 명령 결과·관찰 이벤트의 로그 문구 표(#272 G6·T10.2). 원본 문구는 legacy/muhan/src/command6.c 줄 번호로
// 적는다. 방 문구 `%M이`의 조사는 받침 판정 유틸이 없어 `이(가)`로 병기한다(플랜 P5·R6).

const ACTOR = { characterId: 'c2', name: '무한도사' }

describe('describeDoorEvent 본인 결과(world:doorResult)', () => {
  const cases: readonly (readonly [string, ServerEvent, string])[] = [
    // :404
    [
      'open',
      { type: 'world:doorResult', action: 'open', exit: '북', succeeded: true },
      '당신은 북쪽 출구를 열었습니다.',
    ],
    // :457
    [
      'close',
      { type: 'world:doorResult', action: 'close', exit: '북', succeeded: true },
      '당신은 북쪽 출구를 닫습니다.',
    ],
    // :536-537 — 열쇠의 use_output이 있으면 그 문구
    [
      'unlock(useOutput 있음)',
      {
        type: 'world:doorResult',
        action: 'unlock',
        exit: '북',
        succeeded: true,
        useOutput: '열쇠가 철컥 돌아갑니다.',
      },
      '열쇠가 철컥 돌아갑니다.',
    ],
    // :536 — 공백 한 칸도 비어 있지 않은 문구(오라클 `use_output[0]`)라 그대로 보인다
    [
      'unlock(useOutput 공백 한 칸)',
      { type: 'world:doorResult', action: 'unlock', exit: '북', succeeded: true, useOutput: ' ' },
      ' ',
    ],
    // :539 — use_output이 비면 기본 문구
    [
      'unlock(useOutput 없음)',
      { type: 'world:doorResult', action: 'unlock', exit: '북', succeeded: true },
      '## 찰칵 ##',
    ],
    // :625
    [
      'lock',
      { type: 'world:doorResult', action: 'lock', exit: '북', succeeded: true },
      '## 찰칵 ##',
    ],
    // :703
    [
      'pick 성공',
      { type: 'world:doorResult', action: 'pick', exit: '북', succeeded: true },
      '당신은 문을 따는데 성공했습니다.',
    ],
    // :709
    [
      'pick 실패',
      { type: 'world:doorResult', action: 'pick', exit: '북', succeeded: false },
      '실패하였습니다!',
    ],
  ]

  it.each(cases)('%s', (_label, event, expected) => {
    expect(describeDoorEvent(event)).toBe(expected)
    expect(describeEvent(event)).toBe(expected)
  })
})

describe('describeDoorEvent 관찰(world:doorObserved)', () => {
  const cases: readonly (readonly [string, ServerEvent, string])[] = [
    // :405
    [
      'open',
      { type: 'world:doorObserved', action: 'open', actor: ACTOR, exit: '북' },
      '무한도사이(가) 북쪽 출구를 열었습니다.',
    ],
    // :458
    [
      'close',
      { type: 'world:doorObserved', action: 'close', actor: ACTOR, exit: '북' },
      '무한도사이(가) 북쪽 출구를 닫습니다.',
    ],
    // :540
    [
      'unlock',
      { type: 'world:doorObserved', action: 'unlock', actor: ACTOR, exit: '북' },
      '무한도사이(가) 북쪽 출구를 풀었습니다.',
    ],
    // :626
    [
      'lock',
      { type: 'world:doorObserved', action: 'lock', actor: ACTOR, exit: '북' },
      '무한도사이(가) 북쪽 출구를 잠궜습니다.',
    ],
    // :699 — 굴림 전 시도 통지
    [
      'pick attempt',
      { type: 'world:doorObserved', action: 'pick', actor: ACTOR, exit: '북', phase: 'attempt' },
      '무한도사이(가) 북쪽 출구를 따려고 합니다.',
    ],
    // :705 — 성공 통지는 출구 이름을 쓰지 않는다
    [
      'pick success',
      { type: 'world:doorObserved', action: 'pick', actor: ACTOR, exit: '북', phase: 'success' },
      '무한도사이(가) 문을 땄습니다.',
    ],
  ]

  it.each(cases)('%s', (_label, event, expected) => {
    expect(describeDoorEvent(event)).toBe(expected)
    expect(describeEvent(event)).toBe(expected)
  })
})

describe('describeDoorEvent 그 밖의 이벤트', () => {
  it('문 이벤트가 아니면 undefined를 돌려준다', () => {
    expect(describeDoorEvent({ type: 'world:stealthFailed' })).toBeUndefined()
  })
})
