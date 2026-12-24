import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared'

import { describeEvent } from './describeEvent'
import { describeSearchTrackEvent } from './describeSearchTrackEvent'

// 검색·추적 이벤트의 로그 문구 표(search-track-skills 스펙 §3.8). 원본 command5.c search·command4.c track의
// 문구를 리터럴로 둔다. 관찰자 행위자는 원본 `%M`이라 `<이름>님`이고 조사는 `이`로 고정한다.

type Case = readonly [string, ServerEvent, string]

const ACTOR = { characterId: 'c-1', name: '철수' }

describe('describeSearchTrackEvent 본인 검색(world:searched)', () => {
  const cases: readonly Case[] = [
    [
      '빈 finds',
      { type: 'world:searched', finds: [] },
      // command5.c:639
      '당신은 아무것도 찾지 못했습니다.',
    ],
    [
      'exit',
      { type: 'world:searched', finds: [{ kind: 'exit', name: '비밀문' }] },
      // command5.c:597
      '출구를 찾았습니다: 비밀문.',
    ],
    [
      'item',
      { type: 'world:searched', finds: [{ kind: 'item', name: '사과' }] },
      // command5.c:607
      '당신은 사과를 찾았습니다.',
    ],
    [
      'player — 님 없음',
      { type: 'world:searched', finds: [{ kind: 'player', name: '영희' }] },
      // command5.c:618
      '당신은 숨어있는 영희를 찾아내었습니다.',
    ],
    [
      'creature',
      { type: 'world:searched', finds: [{ kind: 'creature', name: '고블린' }] },
      // command5.c:628
      '당신은 숨어있는 고블린을 찾아내었습니다.',
    ],
    [
      '네 종류가 섞인 finds는 순서대로 줄바꿈으로 잇는다',
      {
        type: 'world:searched',
        finds: [
          { kind: 'exit', name: '북' },
          { kind: 'item', name: '열쇠' },
          { kind: 'item', name: '단검' },
          { kind: 'player', name: '영희' },
          { kind: 'creature', name: '도적' },
        ],
      },
      // command5.c:597 · command5.c:607 · command5.c:618 · command5.c:628
      [
        '출구를 찾았습니다: 북.',
        '당신은 열쇠를 찾았습니다.',
        '당신은 단검을 찾았습니다.',
        '당신은 숨어있는 영희를 찾아내었습니다.',
        '당신은 숨어있는 도적을 찾아내었습니다.',
      ].join('\n'),
    ],
  ]
  it.each(cases)('%s', (_label, event, expected) => {
    expect(describeSearchTrackEvent(event)).toBe(expected)
    expect(describeEvent(event)).toBe(expected)
  })
})

describe('describeSearchTrackEvent 검색 관찰자(world:searchObserved)', () => {
  const cases: readonly Case[] = [
    [
      '찾지 못함',
      { type: 'world:searchObserved', actor: ACTOR, found: false, actorMale: true },
      // command5.c:633
      '철수님이 주변을 샅샅이 뒤져봅니다.',
    ],
    [
      '찾음 — 남성',
      { type: 'world:searchObserved', actor: ACTOR, found: true, actorMale: true },
      // command5.c:633 · command5.c:636
      '철수님이 주변을 샅샅이 뒤져봅니다.\n그가 뭘 발견한것 같군요!',
    ],
    [
      '찾음 — 여성',
      { type: 'world:searchObserved', actor: ACTOR, found: true, actorMale: false },
      // command5.c:633 · command5.c:636
      '철수님이 주변을 샅샅이 뒤져봅니다.\n그녀가 뭘 발견한것 같군요!',
    ],
    [
      '찾지 못함 — 여성도 성별 문구 없음',
      { type: 'world:searchObserved', actor: ACTOR, found: false, actorMale: false },
      // command5.c:633
      '철수님이 주변을 샅샅이 뒤져봅니다.',
    ],
  ]
  it.each(cases)('%s', (_label, event, expected) => {
    expect(describeSearchTrackEvent(event)).toBe(expected)
    expect(describeEvent(event)).toBe(expected)
  })
})

describe('describeSearchTrackEvent 추적(world:tracked·world:trackObserved)', () => {
  const cases: readonly Case[] = [
    [
      'failed',
      { type: 'world:tracked', outcome: 'failed', direction: null },
      // command4.c:915
      '추적 실패!',
    ],
    [
      'none',
      { type: 'world:tracked', outcome: 'none', direction: null },
      // command4.c:920
      '아무런 흔적이 남아있지 않습니다.',
    ],
    [
      'found',
      { type: 'world:tracked', outcome: 'found', direction: '서' },
      // command4.c:924
      '서쪽으로 흔적이 나 있습니다.',
    ],
    [
      '관찰자',
      { type: 'world:trackObserved', actor: ACTOR },
      // command4.c:926
      '철수님이 적이 지나간 흔적을 찾았습니다.',
    ],
  ]
  it.each(cases)('%s', (_label, event, expected) => {
    expect(describeSearchTrackEvent(event)).toBe(expected)
    expect(describeEvent(event)).toBe(expected)
  })
})

describe('describeSearchTrackEvent 물건 숨기기(world:itemHid·world:itemHideObserved)', () => {
  const hideObserved = (name: string, itemName: string, succeeded: boolean): ServerEvent => ({
    type: 'world:itemHideObserved',
    actor: { characterId: 'c-1', name },
    itemName,
    succeeded,
  })
  const cases: readonly Case[] = [
    [
      '본인 실패',
      { type: 'world:itemHid', succeeded: false },
      // command5.c:821
      '당신은 그것을 숨겨보려고 합니다.',
    ],
    [
      '본인 성공',
      { type: 'world:itemHid', succeeded: true },
      // command5.c:821 · command5.c:827
      '당신은 그것을 숨겨보려고 합니다. 당신은 성공적으로 숨겼습니다.',
    ],
    [
      '관찰자 실패 — 둘 다 받침 없음',
      hideObserved('철수', '사과', false),
      // command5.c:822
      '철수가 사과를 숨겨보려고 합니다.',
    ],
    [
      '관찰자 실패 — 둘 다 받침 있음',
      hideObserved('가람', '단검', false),
      '가람이 단검을 숨겨보려고 합니다.',
    ],
    [
      '관찰자 성공 — 이름만 받침 있음',
      hideObserved('가람', '사과', true),
      // command5.c:822 · command5.c:828
      '가람이 사과를 숨겨보려고 합니다. 가람이 사과를 어딘가 숨깁니다.',
    ],
    [
      '관찰자 성공 — 물건만 받침 있음',
      hideObserved('철수', '단검', true),
      '철수가 단검을 숨겨보려고 합니다. 철수가 단검을 어딘가 숨깁니다.',
    ],
  ]
  it.each(cases)('%s', (_label, event, expected) => {
    expect(describeSearchTrackEvent(event)).toBe(expected)
    expect(describeEvent(event)).toBe(expected)
  })
})

describe('describeSearchTrackEvent 범위 밖', () => {
  it('검색·추적 이벤트가 아니면 undefined다', () => {
    expect(describeSearchTrackEvent({ type: 'world:hid', succeeded: true })).toBeUndefined()
  })
})
