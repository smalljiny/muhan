// 자기 강화 기술 결과·관찰·만료 이벤트 문구(class-self-buff-skills §1.1.1 문구 표, G6).
// 원문 두 줄 성공 문구는 공백 하나로 잇고, 관찰의 `%M이`는 `<이름>이(가)`로 쓴다.
import type { ServerEvent } from 'shared'
import { describe, expect, it } from 'vitest'

import { describeEvent } from './describeEvent'
import { describeSkillEvent } from './describeSkillEvent'

type Skill = 'haste' | 'pray' | 'power' | 'accurate' | 'meditate'

const ACTOR = { characterId: 'char-1', name: '철수' }

describe('describeSkillEvent', () => {
  it.each<[Skill, string]>([
    ['haste', '당신의 동작이 좀더 민첩해진것 같습니다.'],
    ['pray', '당신은 매우 신앙심이 깊어지는 것을 느낄 수 있습니다.'],
    [
      'power',
      '당신은 가부좌를 틀고 기를 모으기 시작합니다. 온몸으로 기가 퍼져나가는것을 느낍니다.',
    ],
    ['accurate', '당신은 당신의 무기에 피를 먹입니다. 무기에 살기가 감도는 것을 느낍니다.'],
    ['meditate', '당신은 자리에 앉아 참선에 들어갑니다. 새롭게 사물을 바라보는 눈이 뜨였습니다.'],
  ])('결과 성공 %s', (skill, text) => {
    expect(describeSkillEvent({ type: 'skill:selfBuffResult', skill, succeeded: true })).toBe(text)
  })

  it.each<[Skill, string]>([
    ['haste', '활보법이 실패하였습니다.'],
    ['pray', '당신의 기원에 대한 신의 응답이 없습니다.'],
    ['power', '기공집결이 실패하였습니다.'],
    ['accurate', '살기충전이 실패하였습니다.'],
    ['meditate', '참선도중 주화입마에 빠졌습니다.'],
  ])('결과 실패 %s', (skill, text) => {
    expect(describeSkillEvent({ type: 'skill:selfBuffResult', skill, succeeded: false })).toBe(text)
  })

  it.each<[Skill, string]>([
    ['haste', '철수이(가) 활보법을 사용하였습니다.'],
    ['pray', '철수이(가) 신에게 기원합니다.'],
    ['power', '철수이(가) 가부좌를 틀고 앉아 기를 모읍니다.'],
    ['accurate', '철수이(가) 그의 무기에 피를 먹입니다.'],
    ['meditate', '철수이(가) 자리에 앉아 참선을 행합니다.'],
  ])('관찰 성공 %s', (skill, text) => {
    expect(
      describeSkillEvent({ type: 'skill:selfBuffObserved', skill, actor: ACTOR, succeeded: true }),
    ).toBe(text)
  })

  it.each<[Skill, string]>([
    ['haste', '철수이(가) 활보법을 써봅니다.'],
    // 신원법은 성공·실패 방송이 같다(command9.c:180·188).
    ['pray', '철수이(가) 신에게 기원합니다.'],
    ['power', '철수이(가) 기공집결을 시도합니다.'],
    ['accurate', '철수이(가) 그의 무기에 살기충전을 시도합니다.'],
    ['meditate', '철수이(가) 참선을 하다가 주화입마에 빠졌습니다.'],
  ])('관찰 실패 %s', (skill, text) => {
    expect(
      describeSkillEvent({ type: 'skill:selfBuffObserved', skill, actor: ACTOR, succeeded: false }),
    ).toBe(text)
  })

  it.each<[Skill, string]>([
    ['haste', '당신의 몸이 느려졌습니다.'],
    ['pray', '당신의 믿음이 약해졌습니다.'],
    ['power', '당신의 힘이 약해졌습니다.'],
    ['accurate', '당신의 무기가 살기를 잃었습니다.'],
    ['meditate', '참선의 영향력이 떨어졌습니다.'],
  ])('만료 %s', (skill, text) => {
    expect(describeSkillEvent({ type: 'skill:selfBuffExpired', skill })).toBe(text)
  })

  it('skill: 밖의 이벤트는 undefined', () => {
    const event: ServerEvent = { type: 'combat:upDmgExpired' }
    expect(describeSkillEvent(event)).toBeUndefined()
  })
})

describe('describeEvent (skill:)', () => {
  it('skill:selfBuffExpired{haste}를 만료 문구로 쓴다', () => {
    expect(describeEvent({ type: 'skill:selfBuffExpired', skill: 'haste' })).toBe(
      '당신의 몸이 느려졌습니다.',
    )
  })
})
