import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared'

import { describeEvent } from './describeEvent'
import { describeRenameRememberEvent } from './describeRenameRememberEvent'

// 명명·기억 이벤트의 로그 문구 표(item-rename-stone-memory 스펙 §3.7·D12). 앞뒤 줄바꿈을 버리고 한 이벤트의
// 두 줄은 공백 하나로 잇는다. 기억 관찰 둘째 줄의 이름은 원문대로 조사 없이 붙는다.

type Case = readonly [string, ServerEvent, string]

const ACTOR = { characterId: 'c-1', name: '철수' }

const cases: readonly Case[] = [
  [
    'item:renamed',
    { type: 'item:renamed' },
    // command8.c:1096-1098
    '이름 명명 되었습니다.',
  ],
  [
    'item:renameObserved',
    { type: 'item:renameObserved', actor: ACTOR },
    // command8.c:1100
    '철수님이 자신의 물건에 이름을 명명합니다.',
  ],
  [
    'item:remembered',
    { type: 'item:remembered' },
    // command8.c:1139-1140
    '당신은 초인의 돌에 이곳의 장소를 기억시킵니다. 초인의 돌이 갑자기 밝은 빛을 내다 다시 투명해 집니다.',
  ],
  [
    'item:rememberObserved',
    { type: 'item:rememberObserved', actor: ACTOR },
    // command8.c:1137-1138
    '철수님이 초인의 돌에 이곳의 장소를 기억시킵니다. 철수님초인의 돌이 갑자기 밝은 빛을 내다 다시 투명해 집니다.',
  ],
]

describe('describeRenameRememberEvent 원문 문구', () => {
  it.each(cases)('%s', (_label, event, expected) => {
    expect(describeRenameRememberEvent(event)).toBe(expected)
  })

  it('명명·기억 이벤트가 아니면 undefined다', () => {
    expect(describeRenameRememberEvent({ type: 'forge:made' })).toBeUndefined()
  })
})

describe('describeEvent 위임', () => {
  it.each(cases)('%s — describeEvent 결과가 같다', (_label, event, expected) => {
    expect(describeEvent(event)).toBe(expected)
  })
})
