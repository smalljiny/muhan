// 직업 대기 공유 기술 방혼술·흡성대법 결과·관찰 이벤트 문구(turn-cooldown-skills §1.1.3, D16).
// 기대 문자열은 원본 magic3.c turn(:231-266)·absorb(:352-391) 리터럴이다. 원문 오타(빙글비글·혼을소멸·
// 모든기)·줄 안 겹공백·마침표 없음은 보존하고, 원문 `\n`은 줄 끝 공백을 지운 뒤 공백 하나로 잇는다(빈 줄은
// 버린다). 관찰자 damage는 두 기술 문구에 그리지 않는다.
import type { ServerEvent } from 'shared'
import { describe, expect, it } from 'vitest'

import { describeSkillEvent } from './describeSkillEvent'
import { describeTurnCooldownSkillEvent } from './describeTurnCooldownSkillEvent'

type ResultEvent = Extract<ServerEvent, { type: 'skill:turnCooldownResult' }>
type ObservedEvent = Extract<ServerEvent, { type: 'skill:turnCooldownObserved' }>
type Skill = ResultEvent['skill']
type Outcome = ResultEvent['outcome']

const ACTOR = { characterId: 'char-1', name: '철수' }
const TARGET = { instanceId: 'mob-1', name: '해골' }

function result(skill: Skill, outcome: Outcome, damage = 0, died = false): ResultEvent {
  return { type: 'skill:turnCooldownResult', skill, target: TARGET, outcome, damage, died }
}

function observed(skill: Skill, outcome: Outcome, damage = 0, died = false): ObservedEvent {
  return {
    type: 'skill:turnCooldownObserved',
    skill,
    actor: ACTOR,
    target: TARGET,
    outcome,
    damage,
    died,
  }
}

interface Row<E> {
  readonly name: string
  readonly line: string
  readonly event: E
  readonly text: string
}

describe('describeTurnCooldownSkillEvent — 방혼술(turn)', () => {
  it.each<Row<ResultEvent | ObservedEvent>>([
    {
      name: '실패 본인 — 줄 끝 공백 + \\n은 공백 하나',
      // magic3.c:230-232
      line: 'magic3.c:231',
      event: result('turn', 'resisted'),
      text: '부적을 하늘로 날리며 혼을 소환하는 방혼술의 주문을 외쳤습니다.하지만 주문이 튕겨져 나오면서 해골이(가) 당신의 주술을 견뎌냈습니다.',
    },
    {
      name: '실패 관찰자',
      // magic3.c:233-235
      line: 'magic3.c:234',
      event: observed('turn', 'resisted'),
      text: '철수이(가) 부적을 하늘로 날리며 혼을 소환시키는 방혼술의 주문을 외칩니다. 하지만 주문이 튕겨져 나오면서 해골이(가) 그의 주술을 견뎌냈습니다.',
    },
    {
      name: '소멸 본인 — 빙글비글 오타 보존',
      // magic3.c:240-242
      line: 'magic3.c:241',
      event: result('turn', 'destroyed', 0, true),
      text: '부적을 하늘로 날리며 혼을 소환시키는 방혼술의 주문을 외칩니다. 부적이 빙글비글 돌면서 소용돌이를 일으키자 그 자리에서 저승사자가 올라와 해골의 혼을 소멸시켜 버렸습니다.',
    },
    {
      name: '소멸 관찰자 — 빙글빙글·혼을소멸 보존',
      // magic3.c:243-245
      line: 'magic3.c:244',
      event: observed('turn', 'destroyed', 0, true),
      text: '철수이(가) 부적을 하늘로 날리며 혼을 소환시키는 방혼술의 주문을 외칩니다. 부적이 빙글빙글 돌면서 소용돌이를 일으키자 그 자리에서 저승사자가 올라와 해골의 혼을소멸시켜 버렸습니다.',
    },
    {
      name: '피해 본인 — 마침표 없음 보존',
      // magic3.c:255-257
      line: 'magic3.c:256',
      event: result('turn', 'damaged', 25),
      text: '부적을 하늘로 날리며 혼을 소환시키는 방혼술의 주문을 외칩니다. 부적이 해골의 몸을 공격하며 25만큼의 타격을 입혔습니다',
    },
    {
      name: '피해 관찰자 — 수치 없음',
      // magic3.c:258-260
      line: 'magic3.c:259',
      event: observed('turn', 'damaged', 25),
      text: '철수이(가) 부적을 하늘로 날리며 혼을 소환시키는 방혼술의 주문을 외칩니다. 부적이 해골의 몸을 공격하며 타격을 입혔습니다',
    },
    {
      name: '처치 본인',
      // magic3.c:256·263
      line: 'magic3.c:263',
      event: result('turn', 'damaged', 1, true),
      text: '부적을 하늘로 날리며 혼을 소환시키는 방혼술의 주문을 외칩니다. 부적이 해골의 몸을 공격하며 1만큼의 타격을 입혔습니다 당신은 해골의 혼을 소멸시켰습니다. 해골의 몸에서 혼이 사라지자 녹아버립니다.',
    },
    {
      name: '처치 관찰자 — 겹공백 보존, 빈 줄 버림',
      // magic3.c:259·266
      line: 'magic3.c:266',
      event: observed('turn', 'damaged', 1, true),
      text: '철수이(가) 부적을 하늘로 날리며 혼을 소환시키는 방혼술의 주문을 외칩니다. 부적이 해골의 몸을 공격하며 타격을 입혔습니다 철수이(가) 해골의  혼을 소멸시켰습니다. 해골의 혼이 사라지자 몸이 녹아버립니다.',
    },
  ])('$name ($line)', ({ event, text }) => {
    expect(describeTurnCooldownSkillEvent(event)).toBe(text)
  })
})

describe('describeTurnCooldownSkillEvent — 흡성대법(absorb)', () => {
  it.each<Row<ResultEvent | ObservedEvent>>([
    {
      name: '실패 본인 — 줄 끝 공백 + \\n은 공백 하나',
      // magic3.c:351-353
      line: 'magic3.c:352',
      event: result('absorb', 'resisted'),
      text: '손을 적에게 뻗으며 기를 흡수하는 흡성대법의 주문을 외쳤습니다.하지만 주문이 튕겨져 나오면서 해골이(가) 당신의 주술을 견뎌냈습니다.',
    },
    {
      name: '실패 관찰자',
      // magic3.c:354-356
      line: 'magic3.c:355',
      event: observed('absorb', 'resisted'),
      text: '철수이(가) 손을 적에게 뻗으며 기를 흡수하는 흡성대법의 주문을 외칩니다. 하지만 주문이 튕겨져 나오면서 해골이(가) 그의 주술을 견뎌냈습니다.',
    },
    {
      name: '흡수(생존) 본인 — 성공 줄만',
      // magic3.c:360-362
      line: 'magic3.c:361',
      event: result('absorb', 'damaged', 180),
      text: '손을 적에게 뻗으며 기를 흡수하는 흡성대법의 주문을 외칩니다. 적의 몸에서 기가 흘러나와 손으로 빨려 들어갑니다.',
    },
    {
      name: '흡수(생존) 관찰자 — 성공 줄만',
      // magic3.c:363-365
      line: 'magic3.c:364',
      event: observed('absorb', 'damaged', 180),
      text: '철수이(가) 손을 적에게 뻗으며 기를 흡수하는 흡성대법의 주문을 외칩니다. 해골의 몸에서 기가 흘러나와 손으로 빨려듭니다.',
    },
    {
      name: '반동 본인 — 성공 줄 + 윽',
      // magic3.c:361·369
      line: 'magic3.c:369',
      event: result('absorb', 'backlash'),
      text: '손을 적에게 뻗으며 기를 흡수하는 흡성대법의 주문을 외칩니다. 적의 몸에서 기가 흘러나와 손으로 빨려 들어갑니다. 윽! 악령의 사악한 기운이 당신에게 흘러듭니다.',
    },
    {
      name: '반동 관찰자 — 성공 줄만',
      // magic3.c:364 (반동 :368-369는 본인 print뿐)
      line: 'magic3.c:364',
      event: observed('absorb', 'backlash'),
      text: '철수이(가) 손을 적에게 뻗으며 기를 흡수하는 흡성대법의 주문을 외칩니다. 해골의 몸에서 기가 흘러나와 손으로 빨려듭니다.',
    },
    {
      name: '처치 본인 — 모든기 보존',
      // magic3.c:361·388
      line: 'magic3.c:388',
      event: result('absorb', 'damaged', 180, true),
      text: '손을 적에게 뻗으며 기를 흡수하는 흡성대법의 주문을 외칩니다. 적의 몸에서 기가 흘러나와 손으로 빨려 들어갑니다. 당신은 해골의 모든기를 흡수했습니다. 해골의 몸에서 기가 빠지자 쓰러져 버립니다.',
    },
    {
      name: '처치 관찰자 — 모든기·" <대상>" 앞 공백·"<나> 의" 보존',
      // magic3.c:364·391
      line: 'magic3.c:391',
      event: observed('absorb', 'damaged', 180, true),
      text: '철수이(가) 손을 적에게 뻗으며 기를 흡수하는 흡성대법의 주문을 외칩니다. 해골의 몸에서 기가 흘러나와 손으로 빨려듭니다. 철수이(가) 해골의  모든기를 흡수했습니다.  해골의 기운이 철수 의 몸 주위로 둘러싸이면서 하얀 기운을 내뿜습니다. 해골의 몸에서 기가 빠지자 쓰러져 버립니다.',
    },
  ])('$name ($line)', ({ event, text }) => {
    expect(describeTurnCooldownSkillEvent(event)).toBe(text)
  })
})

describe('describeTurnCooldownSkillEvent — 관찰자 damage는 방혼술·흡성대법 문구에 그리지 않는다', () => {
  it.each<ObservedEvent>([
    // magic3.c:259
    observed('turn', 'damaged', 999),
    // magic3.c:259·266
    observed('turn', 'damaged', 999, true),
    // magic3.c:364
    observed('absorb', 'damaged', 999),
    // magic3.c:364·391
    observed('absorb', 'damaged', 999, true),
  ])('$skill died=$died', (event) => {
    expect(describeTurnCooldownSkillEvent(event)).not.toContain('999')
  })
})

describe('describeSkillEvent — 대기 공유 기술 위임', () => {
  it('skill:turnCooldownResult를 위임한다 (magic3.c:369)', () => {
    const event = result('absorb', 'backlash')
    expect(describeSkillEvent(event)).toBe(describeTurnCooldownSkillEvent(event))
    expect(describeSkillEvent(event)).toContain('윽! 악령의 사악한 기운이 당신에게 흘러듭니다.')
  })

  it('skill:turnCooldownObserved를 위임한다 (command7.c:1369)', () => {
    const event = observed('poison_mon', 'resisted')
    expect(describeSkillEvent(event)).toBe(
      '철수이(가) 적에게 독을 뿌렸습니다. 그러나  해골이(가) 살짝 피했습니다.',
    )
  })
})
