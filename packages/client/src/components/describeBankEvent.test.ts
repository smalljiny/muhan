import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared'

import { describeBankEvent } from './describeBankEvent'
import { describeEvent } from './describeEvent'

// 은행 금화 결과(bank:result balance·deposit·withdraw)의 로그 문구(bank-command-wiring 스펙 §3.8 금화 부분).
// 원문은 legacy/muhan/src/bank.c(124·321-322·377-378)다. 입금·출금은 두 print 사이의 줄바꿈을 그대로 둔다.

describe('describeBankEvent 금화 결과(bank:result)', () => {
  it('bank.c:124 잔액은 "당신의 잔고는 N냥입니다."다', () => {
    const event: ServerEvent = { type: 'bank:result', action: 'balance', bankGold: 1234 }

    expect(describeBankEvent(event)).toBe('당신의 잔고는 1234냥입니다.')
  })

  it('bank.c:321-322 입금은 옮긴 금액과 잔고를 줄바꿈으로 잇는다', () => {
    const event: ServerEvent = {
      type: 'bank:result',
      action: 'deposit',
      amount: 100,
      bankGold: 300,
    }

    expect(describeBankEvent(event)).toBe(
      '당신은 100냥을 입금했습니다.\n은행의 잔고가 300냥이 되었습니다.',
    )
  })

  it('bank.c:377-378 출금은 옮긴 금액과 잔고를 줄바꿈으로 잇는다', () => {
    const event: ServerEvent = {
      type: 'bank:result',
      action: 'withdraw',
      amount: 50,
      bankGold: 0,
    }

    expect(describeBankEvent(event)).toBe(
      '당신은 50냥을 출금했습니다.\n은행의 잔고가 0냥이 되었습니다.',
    )
  })

  it('`모두`인데 옮길 돈이 없으면 0냥 성공 문구다(D14)', () => {
    const event: ServerEvent = { type: 'bank:result', action: 'deposit', amount: 0, bankGold: 7 }

    expect(describeBankEvent(event)).toBe(
      '당신은 0냥을 입금했습니다.\n은행의 잔고가 7냥이 되었습니다.',
    )
  })

  it('아직 그리지 않는 bank:result variant는 undefined로 폴백한다(S14 전 물품 variant)', () => {
    // 지금 스키마에는 없는 action이라 형 변환으로 만든다 — S10이 store·retrieve를 더한 뒤의 와이어를 흉내 낸다.
    const event = { type: 'bank:result', action: 'store', items: ['칼'] } as unknown as ServerEvent

    expect(describeBankEvent(event)).toBeUndefined()
  })

  it('은행 이벤트가 아니면 undefined를 돌려준다', () => {
    const event: ServerEvent = { type: 'character:optionCleared', option: 'wimpy' }

    expect(describeBankEvent(event)).toBeUndefined()
  })

  it('describeEvent는 은행 결과를 이 모듈에 위임한다', () => {
    const event: ServerEvent = { type: 'bank:result', action: 'balance', bankGold: 5 }

    expect(describeEvent(event)).toBe('당신의 잔고는 5냥입니다.')
  })
})
