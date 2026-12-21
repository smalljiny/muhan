import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared'

import { describeEvent } from './describeEvent'
import { describePeekStealEvent } from './describePeekStealEvent'

// 엿봐·훔쳐 이벤트의 로그 문구 표(peek-steal-skills 스펙 §3.6). 원본 command4.c peek·command6.c steal의
// 문구를 리터럴로 둔다. 행위자는 원본 `%M`이라 `<이름>님`에 조사 `이`를 고정하고, 사람 대상은 `<이름>님`,
// 몬스터 대상은 이름 그대로다. 원본 broadcast 앞의 `\n`은 로그 한 행이라 옮기지 않는다.

type Case = readonly [string, ServerEvent, string]

const ACTOR = { characterId: 'c-1', name: '철수' }

const CASES: readonly Case[] = [
  [
    'world:peeked failed',
    { type: 'world:peeked', outcome: 'failed', targetMale: null, items: [] },
    // command4.c:1005
    '실패하였습니다!',
  ],
  [
    'world:peeked seen 남',
    { type: 'world:peeked', outcome: 'seen', targetMale: true, items: ['소주', '단검'] },
    // command4.c:1018-1021
    '그의 소지품: 소주, 단검',
  ],
  [
    'world:peeked seen 여',
    { type: 'world:peeked', outcome: 'seen', targetMale: false, items: ['소주'] },
    // command4.c:1018-1021
    '그녀의 소지품: 소주',
  ],
  [
    'world:peeked seen 남 빈 목록',
    { type: 'world:peeked', outcome: 'seen', targetMale: true, items: [] },
    // command4.c:1023-1024
    '그는 아무것도 들고 있지 않습니다.',
  ],
  [
    'world:peeked seen 여 빈 목록',
    { type: 'world:peeked', outcome: 'seen', targetMale: false, items: [] },
    // command4.c:1023-1024
    '그녀는 아무것도 들고 있지 않습니다.',
  ],
  [
    'world:peekNoticed',
    { type: 'world:peekNoticed', actor: ACTOR },
    // command4.c:1012
    '철수님이 당신의 소지품을 슬쩍 엿봅니다.',
  ],
  [
    'world:peekObserved 사람 대상',
    { type: 'world:peekObserved', actor: ACTOR, targetName: '영희', targetKind: 'player' },
    // command4.c:1013-1015
    '철수님이 영희님의 소지품을 슬쩍 엿봅니다.',
  ],
  [
    'world:peekObserved 몬스터 대상',
    { type: 'world:peekObserved', actor: ACTOR, targetName: '주정뱅이', targetKind: 'creature' },
    // command4.c:1013-1015
    '철수님이 주정뱅이의 소지품을 슬쩍 엿봅니다.',
  ],
  [
    'world:stole stolen',
    { type: 'world:stole', outcome: 'stolen', victimKind: 'creature', itemName: '소주' },
    // command6.c:855
    '훔쳤습니다.',
  ],
  [
    'world:stole failed 사람',
    { type: 'world:stole', outcome: 'failed', victimKind: 'player', itemName: '소주' },
    // command6.c:869-870
    '실패하였습니다.',
  ],
  [
    'world:stole failed 몬스터',
    { type: 'world:stole', outcome: 'failed', victimKind: 'creature', itemName: '소주' },
    // command6.c:869-870 — 그가는 성별과 무관하다
    '실패하였습니다.\n그가 당신을 공격합니다.',
  ],
  [
    'world:stealNoticed',
    { type: 'world:stealNoticed', actor: ACTOR, itemName: '소주' },
    // command6.c:876-877
    '철수님이 당신에게서 소주을(를) 훔치려고 합니다.',
  ],
  [
    'world:stealObserved 사람 대상',
    { type: 'world:stealObserved', actor: ACTOR, victimName: '영희', victimKind: 'player' },
    // command6.c:871-873
    '철수님이 영희님에게서 물건을 훔치려고 합니다.',
  ],
  [
    'world:stealObserved 몬스터 대상',
    {
      type: 'world:stealObserved',
      actor: ACTOR,
      victimName: '주정뱅이',
      victimKind: 'creature',
    },
    // command6.c:871-873
    '철수님이 주정뱅이에게서 물건을 훔치려고 합니다.',
  ],
]

describe('describePeekStealEvent', () => {
  it.each(CASES)('%s', (_label, event, expected) => {
    expect(describePeekStealEvent(event)).toBe(expected)
  })

  it.each(CASES)('describeEvent가 %s를 위임한다', (_label, event, expected) => {
    expect(describeEvent(event)).toBe(expected)
  })

  it('엿봐·훔쳐 이벤트가 아니면 undefined다', () => {
    expect(describePeekStealEvent({ type: 'world:trackObserved', actor: ACTOR })).toBeUndefined()
    expect(describePeekStealEvent({ type: 'world:searched', finds: [] })).toBeUndefined()
  })
})
