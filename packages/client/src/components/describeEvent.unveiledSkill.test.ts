import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared'

import { describeEvent } from './describeEvent'

// world:unveiled cause 'skill'(직업 전투 기술 — 기습·교란·맹공·차기의 투명 해제, melee-attack-skills D9) 문구 테스트.
// 기존 describeEvent.unveiled.test.ts를 손대지 않고 이 파일에 둔다. 기대 문자열은 네 기술의 투명 해제 원문
// (command7.c·command8.c)이며 근접 공격('attack')의 "드러났습니다"와 달리 "드러납니다" 시제다.

const SELF_ID = 'c1'

function unveiledBySkill(actor: { characterId: string; name: string }): ServerEvent {
  return { type: 'world:unveiled', actor, cause: 'skill' }
}

describe('describeEvent world:unveiled cause skill', () => {
  it('actor가 자기면 본인 문구를 쓴다', () => {
    expect(describeEvent(unveiledBySkill({ characterId: SELF_ID, name: '가람' }), SELF_ID)).toBe(
      '당신의 모습이 서서히 드러납니다.',
    )
  })

  it('actor가 타인이면 방 문구를 쓴다', () => {
    expect(describeEvent(unveiledBySkill({ characterId: 'c9', name: '무한도사' }), SELF_ID)).toBe(
      '무한도사의 모습이 서서히 드러납니다.',
    )
  })
})
