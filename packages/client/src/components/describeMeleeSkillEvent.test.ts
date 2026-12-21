// 직업 전투 기술 결과·피해자·관찰 이벤트 문구(melee-attack-skills §1.1.2, G2). 기대 문자열은 원본
// (command7.c backstab, command8.c circle·bash·kick) 리터럴이다. 원문 공백은 그대로 두고, `%M이`·`%M%j`는
// `이(가)`·`을(를)` 병기, 두 줄 원문은 공백 하나로 잇는다(describeSkillEvent 선례).
import type { ServerEvent } from 'shared'
import { describe, expect, it } from 'vitest'

import { describeEvent } from './describeEvent'
import { describeMeleeSkillEvent } from './describeMeleeSkillEvent'

type MeleeSkill = 'backstab' | 'circle' | 'bash' | 'kick'
type ResultEvent = Extract<ServerEvent, { type: 'skill:meleeResult' }>
type ReceivedEvent = Extract<ServerEvent, { type: 'skill:meleeReceived' }>
type ObservedEvent = Extract<ServerEvent, { type: 'skill:meleeObserved' }>

const ACTOR = { characterId: 'char-1', name: '철수' }
const CREATURE = { kind: 'creature', instanceId: 'mob-1', name: '고블린' } as const
const PLAYER = { kind: 'player', characterId: 'char-2', name: '영희' } as const

function result(
  skill: MeleeSkill,
  succeeded: boolean,
  extra: Partial<ResultEvent> = {},
): ResultEvent {
  return {
    type: 'skill:meleeResult',
    skill,
    target: CREATURE,
    succeeded,
    damage: succeeded && skill !== 'circle' ? 12 : 0,
    died: false,
    ...extra,
  }
}

function received(
  skill: MeleeSkill,
  succeeded: boolean,
  extra: Partial<ReceivedEvent> = {},
): ReceivedEvent {
  return {
    type: 'skill:meleeReceived',
    skill,
    attacker: ACTOR,
    attackerMale: true,
    succeeded,
    damage: succeeded && skill !== 'circle' ? 12 : 0,
    died: false,
    ...extra,
  }
}

function observed(
  skill: MeleeSkill,
  succeeded: boolean,
  extra: Partial<ObservedEvent> = {},
): ObservedEvent {
  return {
    type: 'skill:meleeObserved',
    skill,
    actor: ACTOR,
    actorMale: true,
    target: CREATURE,
    succeeded,
    died: false,
    ...extra,
  }
}

interface Row<E> {
  readonly line: string
  readonly event: E
  readonly text: string
}

describe('describeMeleeSkillEvent — 본인(skill:meleeResult)', () => {
  it.each<Row<ResultEvent>>([
    {
      line: 'command7.c:441·502',
      event: result('backstab', true),
      text: '당신은 고블린의  뒤로 몰래  기어가 옆구리를  쿡~ 찌릅니다. 당신은 12 만큼의 피해를 주었습니다.',
    },
    {
      line: 'command7.c:441·516',
      event: result('backstab', false),
      text: '당신은 고블린의  뒤로 몰래  기어가 옆구리를  쿡~ 찌릅니다. 허공을 쳤습니다.',
    },
    {
      line: 'command7.c:458·502',
      event: result('backstab', true, { target: PLAYER }),
      text: '당신은 영희의 뒤로 몰래 기어가 옆구리를 쿡~ 찌릅니다. 당신은 12 만큼의 피해를 주었습니다.',
    },
    {
      line: 'command7.c:458·516',
      event: result('backstab', false, { target: PLAYER }),
      text: '당신은 영희의 뒤로 몰래 기어가 옆구리를 쿡~ 찌릅니다. 허공을 쳤습니다.',
    },
    {
      line: 'command7.c:441·502·505',
      event: result('backstab', true, { died: true }),
      text: '당신은 고블린의  뒤로 몰래  기어가 옆구리를  쿡~ 찌릅니다. 당신은 12 만큼의 피해를 주었습니다. 당신은 고블린을(를) 죽였습니다.',
    },
    {
      line: 'command8.c:457',
      event: result('circle', true),
      text: '당신은 이리저리 왔다갔다 하면서 고블린을(를) 교란시킵니다.',
    },
    {
      line: 'command8.c:466',
      event: result('circle', false),
      text: '당신은 적을 교란시키는데 실패하였습니다.',
    },
    {
      line: 'command8.c:665',
      event: result('bash', true),
      text: '당신은 12점의 맹공을 가했습니다.',
    },
    { line: 'command8.c:686', event: result('bash', false), text: '당신의 맹공이 실패했습니다.' },
    {
      line: 'command8.c:665·674',
      event: result('bash', true, { died: true }),
      text: '당신은 12점의 맹공을 가했습니다. 당신은 고블린을(를) 죽였습니다.',
    },
    {
      line: 'command8.c:1295',
      event: result('kick', true),
      text: '당신은 발차기로 12점의 공격을 가했습니다.',
    },
    {
      line: 'command8.c:1319',
      event: result('kick', false),
      text: '당신의 발차기가 실패했습니다.',
    },
    {
      line: 'command8.c:1295·1307',
      event: result('kick', true, { target: PLAYER, died: true }),
      text: '당신은 발차기로 12점의 공격을 가했습니다. 당신은 영희을(를) 죽였습니다.',
    },
  ])('$line', ({ event, text }) => {
    expect(describeMeleeSkillEvent(event)).toBe(text)
  })
})

describe('describeMeleeSkillEvent — 피해자(skill:meleeReceived)', () => {
  it.each<Row<ReceivedEvent>>([
    {
      line: 'command7.c:417·459·503',
      event: received('backstab', true),
      text: '철수이(가) 당신의 뒤로 몰래 기어가 옆구리를 쿡~ 찌릅니다. 철수이(가) 당신의 옆구리를 쿡~ 찌릅니다. 당신은  철수에게서  12   만큼의 피해를   입었습니다.',
    },
    {
      line: 'command7.c:417·459·517',
      event: received('backstab', false),
      text: '철수이(가) 당신의 뒤로 몰래 기어가 옆구리를 쿡~ 찌릅니다. 철수이(가) 당신의 옆구리를 쿡~ 찌릅니다. 그가 기습을 시도했지만 상대방이 피했습니다.',
    },
    {
      line: 'command7.c:417·459·517 (여성)',
      event: received('backstab', false, { attackerMale: false }),
      text: '철수이(가) 당신의 뒤로 몰래 기어가 옆구리를 쿡~ 찌릅니다. 철수이(가) 당신의 옆구리를 쿡~ 찌릅니다. 그녀가 기습을 시도했지만 상대방이 피했습니다.',
    },
    {
      line: 'command8.c:459',
      event: received('circle', true),
      text: '철수이(가) 당신주위를 어지럽게 돌아다닙니다.',
    },
    {
      line: 'command8.c:467',
      event: received('circle', false),
      text: '철수이(가) 당신을 교란시키려고 합니다.',
    },
    {
      line: 'command8.c:668',
      event: received('bash', true),
      text: '철수이(가) 12점의 맹공을 가했습니다.',
    },
    {
      line: 'command8.c:687',
      event: received('bash', false),
      text: '철수이(가) 당신에게 맹공을 가하려 합니다.',
    },
    {
      line: 'command8.c:1298',
      event: received('kick', true),
      text: '철수이(가) 발차기로 12점의 공격을 가했습니다.',
    },
    {
      line: 'command8.c:1320',
      event: received('kick', false),
      text: '철수이(가) 당신에게 발차기를 하려고 합니다.',
    },
  ])('$line', ({ event, text }) => {
    expect(describeMeleeSkillEvent(event)).toBe(text)
  })

  it('attacker가 null이면 combat:pvpReceived 선례대로 이름을 `누군가`로 쓴다', () => {
    expect(describeMeleeSkillEvent(received('bash', true, { attacker: null }))).toBe(
      '누군가가 12점의 맹공을 가했습니다.',
    )
    expect(describeMeleeSkillEvent(received('backstab', true, { attacker: null }))).toBe(
      '누군가가 당신의 뒤로 몰래 기어가 옆구리를 쿡~ 찌릅니다. 누군가가 당신의 옆구리를 쿡~ 찌릅니다. 당신은  누군가에게서  12   만큼의 피해를   입었습니다.',
    )
  })
})

describe('describeMeleeSkillEvent — 관찰자(skill:meleeObserved)', () => {
  it.each<Row<ObservedEvent>>([
    {
      line: 'command7.c:443',
      event: observed('backstab', true),
      text: '철수이(가) 고블린의   옆구리를 쿡~  찌릅니다.',
    },
    {
      line: 'command7.c:443·517',
      event: observed('backstab', false),
      text: '철수이(가) 고블린의   옆구리를 쿡~  찌릅니다. 그가 기습을 시도했지만 상대방이 피했습니다.',
    },
    {
      line: 'command7.c:443·517 (여성)',
      event: observed('backstab', false, { actorMale: false }),
      text: '철수이(가) 고블린의   옆구리를 쿡~  찌릅니다. 그녀가 기습을 시도했지만 상대방이 피했습니다.',
    },
    {
      line: 'command7.c:461',
      event: observed('backstab', true, { target: PLAYER }),
      text: '철수이(가) 영희의 옆구리를 쿡~ 찌릅니다!',
    },
    {
      line: 'command7.c:461·517',
      event: observed('backstab', false, { target: PLAYER }),
      text: '철수이(가) 영희의 옆구리를 쿡~ 찌릅니다! 그가 기습을 시도했지만 상대방이 피했습니다.',
    },
    {
      line: 'command7.c:443·507',
      event: observed('backstab', true, { died: true }),
      text: '철수이(가) 고블린의   옆구리를 쿡~  찌릅니다. 철수이(가) 고블린을(를) 죽였습니다.',
    },
    {
      line: 'command8.c:461',
      event: observed('circle', true),
      text: '철수이(가) 고블린 주위를 뱅글뱅글 돕니다.',
    },
    {
      line: 'command8.c:469',
      event: observed('circle', false),
      text: '철수이(가) 고블린을(를) 교란시키려고 합니다.',
    },
    {
      line: 'command8.c:667',
      event: observed('bash', true),
      text: '철수이(가) 고블린에게 맹공을 가합니다.',
    },
    {
      line: 'command8.c:689',
      event: observed('bash', false),
      text: '철수이(가) 고블린에게 맹공을 가하려 합니다.',
    },
    {
      line: 'command8.c:667·677',
      event: observed('bash', true, { died: true }),
      text: '철수이(가) 고블린에게 맹공을 가합니다. 철수이(가) 고블린을(를) 죽였습니다.',
    },
    {
      line: 'command8.c:1297',
      event: observed('kick', true),
      text: '철수이(가) 고블린에게 발차기로 공격을 가합니다.',
    },
    {
      line: 'command8.c:1322',
      event: observed('kick', false),
      text: '철수이(가) 고블린에게 발차기를 하려고 합니다.',
    },
    {
      line: 'command8.c:1297·1310',
      event: observed('kick', true, { target: PLAYER, died: true }),
      text: '철수이(가) 영희에게 발차기로 공격을 가합니다. 철수이(가) 영희을(를) 죽였습니다.',
    },
  ])('$line', ({ event, text }) => {
    expect(describeMeleeSkillEvent(event)).toBe(text)
  })
})

describe('describeEvent (skill:melee*)', () => {
  it.each<ResultEvent | ReceivedEvent | ObservedEvent>([
    result('kick', true),
    received('kick', true),
    observed('kick', true),
  ])('$type에 문구를 돌려준다', (event) => {
    expect(describeEvent(event)).toBe(describeMeleeSkillEvent(event))
    expect(describeEvent(event)).not.toBeUndefined()
  })
})
