import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared'

import { describeEvent } from './describeEvent'

// world:unveiled cause 'turnCooldown'(직업 대기 공유 기술 — 혈도봉쇄·독살포·방혼술·흡성대법의 투명 해제,
// turn-cooldown-skills D11) 문구 테스트. 기존 describeEvent.unveiled*.test.ts를 손대지 않고 이 파일에 둔다.
// 네 함수의 해제 원문은 모두 같다 — 본인 "나타나기 시작합니다", 방 "보이기 시작합니다".

const SELF_ID = 'c1'

function unveiledByTurnCooldown(actor: { characterId: string; name: string }): ServerEvent {
  return { type: 'world:unveiled', actor, cause: 'turnCooldown' }
}

describe('describeEvent world:unveiled cause turnCooldown', () => {
  it.each([
    ['magic_stop', 'command7.c:1230-1236'],
    ['poison_mon', 'command7.c:1337-1343'],
    ['turn', 'magic3.c:195-201'],
    ['absorb', 'magic3.c:316-322'],
  ])('%s(%s) — actor가 자기면 본인 문구를 쓴다', () => {
    expect(
      describeEvent(unveiledByTurnCooldown({ characterId: SELF_ID, name: '가람' }), SELF_ID),
    ).toBe('당신의 모습이 나타나기 시작합니다.')
  })

  it.each([
    ['magic_stop', 'command7.c:1234-1236'],
    ['poison_mon', 'command7.c:1341-1343'],
    ['turn', 'magic3.c:199-201'],
    ['absorb', 'magic3.c:320-322'],
  ])('%s(%s) — actor가 타인이면 방 문구를 쓴다', () => {
    expect(
      describeEvent(unveiledByTurnCooldown({ characterId: 'c9', name: '무한도사' }), SELF_ID),
    ).toBe('무한도사의 모습이 보이기 시작합니다.')
  })
})
