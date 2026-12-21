// 직업 대기 공유 기술 혈도봉쇄·독살포 결과·관찰 이벤트 문구(turn-cooldown-skills §1.1.3, D16).
// 기대 문자열은 원본 command7.c magic_stop(:1259-1284)·poison_mon(:1365-1391) 리터럴이다. 원문 겹공백은
// 그대로 두고, `%M이`·`%M가`·`%M%j("1")`는 `이(가)`, `%M을`·`%m을`·`%M%j("3")`은 `을(를)` 병기, 원문
// `\n`은 줄 끝 공백을 지운 뒤 공백 하나로 잇는다(빈 줄은 버린다).
import type { ServerEvent } from 'shared'
import { describe, expect, it } from 'vitest'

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

describe('describeTurnCooldownSkillEvent — 혈도봉쇄(magic_stop)', () => {
  it.each<Row<ResultEvent | ObservedEvent>>([
    {
      name: '실패 본인',
      // command7.c:1259-1261
      line: 'command7.c:1260',
      event: result('magic_stop', 'resisted'),
      text: '당신은 적의 혈도를 재빨리 봉쇄했습니다. 그러나 적이 살짝 피해 빗나갔습니다.',
    },
    {
      name: '실패 관찰자',
      // command7.c:1262-1264
      line: 'command7.c:1263',
      event: observed('magic_stop', 'resisted'),
      text: '철수이(가) 적의 혈도를 재빨리 봉쇄했습니다. 그러나 해골이(가) 살짝 피했습니다.',
    },
    {
      name: '성공(급소 없음) 본인 — 원문 끝 "\\n " 빈 줄은 버린다',
      // command7.c:1267-1269
      line: 'command7.c:1268',
      event: result('magic_stop', 'applied'),
      text: '당신은 적의 혈도를 재빨리 봉쇄했습니다. 적의 혈도를 짚어 주문을 봉쇄했습니다.',
    },
    {
      name: '성공(급소 없음) 관찰자',
      // command7.c:1270-1272
      line: 'command7.c:1271',
      event: observed('magic_stop', 'applied'),
      text: '철수이(가) 적의 혈도를 재빨리 봉쇄했습니다. 해골의 혈도가 짚혀 주문이 봉쇄되었습니다.',
    },
    {
      name: '급소 본인 — hp 1이면 0의 피해',
      // command7.c:1268·1275
      line: 'command7.c:1275',
      event: result('magic_stop', 'damaged', 0),
      text: '당신은 적의 혈도를 재빨리 봉쇄했습니다. 적의 혈도를 짚어 주문을 봉쇄했습니다. 해골의 급소를 짚어서 0의 피해를 입혔습니다.',
    },
    {
      name: '급소 본인 — 수치',
      // command7.c:1268·1275
      line: 'command7.c:1275',
      event: result('magic_stop', 'damaged', 17),
      text: '당신은 적의 혈도를 재빨리 봉쇄했습니다. 적의 혈도를 짚어 주문을 봉쇄했습니다. 해골의 급소를 짚어서 17의 피해를 입혔습니다.',
    },
    {
      name: '급소 관찰자 — 수치 포함',
      // command7.c:1271·1277
      line: 'command7.c:1277',
      event: observed('magic_stop', 'damaged', 17),
      text: '철수이(가) 적의 혈도를 재빨리 봉쇄했습니다. 해골의 혈도가 짚혀 주문이 봉쇄되었습니다. 철수이(가) 해골의 급소를 짚어서 17의 피해를 입혔습니다.',
    },
    {
      name: '급소 처치 본인',
      // command7.c:1268·1275·1282
      line: 'command7.c:1282',
      event: result('magic_stop', 'damaged', 3, true),
      text: '당신은 적의 혈도를 재빨리 봉쇄했습니다. 적의 혈도를 짚어 주문을 봉쇄했습니다. 해골의 급소를 짚어서 3의 피해를 입혔습니다. 당신은 해골을(를) 죽였습니다.',
    },
    {
      name: '급소 처치 관찰자 — 공백 넷 보존',
      // command7.c:1271·1277·1284
      line: 'command7.c:1284',
      event: observed('magic_stop', 'damaged', 3, true),
      text: '철수이(가) 적의 혈도를 재빨리 봉쇄했습니다. 해골의 혈도가 짚혀 주문이 봉쇄되었습니다. 철수이(가) 해골의 급소를 짚어서 3의 피해를 입혔습니다. 철수이(가)    해골을(를)    죽였습니다.',
    },
  ])('$name ($line)', ({ event, text }) => {
    expect(describeTurnCooldownSkillEvent(event)).toBe(text)
  })
})

describe('describeTurnCooldownSkillEvent — 독살포(poison_mon)', () => {
  it.each<Row<ResultEvent | ObservedEvent>>([
    {
      name: '실패 본인',
      // command7.c:1365-1367
      line: 'command7.c:1366',
      event: result('poison_mon', 'resisted'),
      text: '당신은 적에게 독을 뿌렸습니다. 그러나 적이 살짝 피해 실패했습니다.',
    },
    {
      name: '실패 관찰자 — 겹공백 보존',
      // command7.c:1368-1370
      line: 'command7.c:1369',
      event: observed('poison_mon', 'resisted'),
      text: '철수이(가) 적에게 독을 뿌렸습니다. 그러나  해골이(가) 살짝 피했습니다.',
    },
    {
      name: '성공(중독만) 본인 — 원문 끝 "\\n " 빈 줄은 버린다',
      // command7.c:1373-1375
      line: 'command7.c:1374',
      event: result('poison_mon', 'applied'),
      text: '당신은 적에게 독을 뿌렸습니다. 해골의 몸이 중독되었습니다.',
    },
    {
      name: '성공(중독만) 관찰자',
      // command7.c:1376-1378
      line: 'command7.c:1377',
      event: observed('poison_mon', 'applied'),
      text: '철수이(가) 적에게 독을 뿌렸습니다. 해골의 몸이 중독되었습니다.',
    },
    {
      name: '피해 본인 — 겹공백 두 곳',
      // command7.c:1374·1382
      line: 'command7.c:1382',
      event: result('poison_mon', 'damaged', 33),
      text: '당신은 적에게 독을 뿌렸습니다. 해골의 몸이 중독되었습니다. 해골을(를) 중독을  시켜서 33의  피해를 입혔습니다.',
    },
    {
      name: '피해 본인 — hpmax 2면 0의 피해',
      // command7.c:1374·1382
      line: 'command7.c:1382',
      event: result('poison_mon', 'damaged', 0),
      text: '당신은 적에게 독을 뿌렸습니다. 해골의 몸이 중독되었습니다. 해골을(를) 중독을  시켜서 0의  피해를 입혔습니다.',
    },
    {
      name: '피해 관찰자 — 수치 포함',
      // command7.c:1377·1384
      line: 'command7.c:1384',
      event: observed('poison_mon', 'damaged', 33),
      text: '철수이(가) 적에게 독을 뿌렸습니다. 해골의 몸이 중독되었습니다. 철수이(가) 해골을(를) 중독을  시켜서 33의  피해를 입혔습니다.',
    },
    {
      name: '처치 본인',
      // command7.c:1374·1382·1389
      line: 'command7.c:1389',
      event: result('poison_mon', 'damaged', 40, true),
      text: '당신은 적에게 독을 뿌렸습니다. 해골의 몸이 중독되었습니다. 해골을(를) 중독을  시켜서 40의  피해를 입혔습니다. 당신은 해골을(를) 죽였습니다.',
    },
    {
      name: '처치 관찰자 — %M%j("1")·%M%j("3") 공백 넷 보존',
      // command7.c:1377·1384·1391
      line: 'command7.c:1391',
      event: observed('poison_mon', 'damaged', 40, true),
      text: '철수이(가) 적에게 독을 뿌렸습니다. 해골의 몸이 중독되었습니다. 철수이(가) 해골을(를) 중독을  시켜서 40의  피해를 입혔습니다. 철수이(가)    해골을(를)    죽였습니다.',
    },
  ])('$name ($line)', ({ event, text }) => {
    expect(describeTurnCooldownSkillEvent(event)).toBe(text)
  })
})

describe('describeTurnCooldownSkillEvent — 한 이벤트는 한 행', () => {
  it.each<ResultEvent | ObservedEvent>([
    result('magic_stop', 'damaged', 3, true),
    observed('poison_mon', 'damaged', 40, true),
  ])('줄바꿈 없이 이어진다 %#', (event) => {
    expect(describeTurnCooldownSkillEvent(event)).not.toMatch(/\n/)
  })
})
