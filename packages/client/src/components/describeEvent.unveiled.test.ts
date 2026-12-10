import { describe, expect, it } from 'vitest'
import type { ServerEvent, UnveilCause } from 'shared'

import { describeEvent } from './describeEvent'

// world:unveiled(투명 해제, #229) 문구 테스트. describeEvent.test.ts(771줄)를 손대지 않고 이 파일에 둔다(PD16).
// 기대 문자열은 오라클 해제 지점(스펙 §3.1.4)의 본인 print·방 broadcast_rom 원문이다. `%M`은 이름, 이름 바로 뒤
// 조사 `이`는 `이(가)`로 병기하고, 오타("모습니"·"나타나개")와 마침표 유무는 원문 그대로다. 본인 여부는
// actor.characterId === selfCharacterId로 가른다.

const SELF_ID = 'c1'
const ACTOR = { characterId: 'c9', name: '무한도사' }

function unveiled(cause: UnveilCause, actor = ACTOR): ServerEvent {
  return { type: 'world:unveiled', actor, cause }
}

describe('describeEvent world:unveiled — 본인 문구', () => {
  it.each<[UnveilCause, string, string]>([
    ['offensive', 'magic1.c:849', '당신의 모습이 원래대로 돌아왔습니다.'],
    ['befuddle', 'magic3.c:695', '당신의 모습이 보이기 시작합니다.'],
    ['blind', 'magic8.c:211', '당신의 모습이 드러납니다.'],
    ['fear', 'magic8.c:323', '당신의 모습이 드러납니다.'],
    ['silence', 'magic8.c:461', '당신의 모습이 드러납니다.'],
    ['attack', 'command5.c:133', '당신의 모습이 서서히 드러났습니다.'],
  ])('%s (%s) — actor가 자기면 본인 문구를 쓴다', (cause, _site, expected) => {
    const self = { characterId: SELF_ID, name: '가람' }
    expect(describeEvent(unveiled(cause, self), SELF_ID)).toBe(expected)
  })
})

describe('describeEvent world:unveiled — 방 문구', () => {
  it.each<[UnveilCause, string, string]>([
    ['offensive', 'magic1.c:850', '무한도사이(가) 모습이 나타납니다.'],
    ['befuddle', 'magic3.c:697', '무한도사이(가) 보이기 시작합니다.'],
    ['blind', 'magic8.c:212', '무한도사의 모습니 나타나기 시작합니다.'],
    ['fear', 'magic8.c:324', '무한도사의 모습이 나타나기 시작합니다.'],
    ['silence', 'magic8.c:462', '무한도사의 모습이 나타나개 시작합니다.'],
    ['attack', 'command5.c:134', '무한도사의 모습이 서서히 드러났습니다.'],
  ])('%s (%s) — actor가 타인이면 방 문구를 쓴다', (cause, _site, expected) => {
    expect(describeEvent(unveiled(cause), SELF_ID)).toBe(expected)
  })

  it('selfCharacterId가 null이면 방 문구를 쓴다', () => {
    expect(describeEvent(unveiled('attack'))).toBe('무한도사의 모습이 서서히 드러났습니다.')
  })

  it('오타 원문 "모습니"(실명)·"나타나개"(봉합구)를 보존한다', () => {
    expect(describeEvent(unveiled('blind'), SELF_ID)).toContain('모습니')
    expect(describeEvent(unveiled('silence'), SELF_ID)).toContain('나타나개')
  })
})
