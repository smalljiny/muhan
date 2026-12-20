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

  it('은행 이벤트가 아니면 undefined를 돌려준다', () => {
    const event: ServerEvent = { type: 'character:optionCleared', option: 'wimpy' }

    expect(describeBankEvent(event)).toBeUndefined()
  })

  it('describeEvent는 은행 결과를 이 모듈에 위임한다', () => {
    const event: ServerEvent = { type: 'bank:result', action: 'balance', bankGold: 5 }

    expect(describeEvent(event)).toBe('당신의 잔고는 5냥입니다.')
  })
})

// 은행 물품 목록·보관·받아·관찰(bank-command-wiring 스펙 §3.8 물품 부분, D15). 원문은 bank.c bank_inv(:79·88-92)·
// input_bank(:180-181)·drop_all_bank(:470-475)·output_bank(:251-252·261)·get_all_bank(:556·576-583)다.
// print 출력을 바이트 그대로 이어 붙이고 로그 한 행의 앞뒤 줄바꿈만 뺀다. `%1i%j`의 조사는 상점 표시처럼
// `을(를)`·`이(가)`로 병기하고, 관찰 받아의 고정 "이"는 원문 그대로 둔다(OQ10).

const actor = { characterId: 'c-1', name: '마리오' }

describe('describeBankEvent 보관함 목록(bank:list)', () => {
  it.each<[string, ServerEvent, string]>([
    [
      '계좌가 없으면(bank.c:79) 없음 문구 하나다',
      { type: 'bank:list', hasAccount: false, items: [] },
      '보관하고 있는 물건이 없습니다.',
    ],
    [
      '계좌가 있고 비었으면(bank.c:88·92) 머리 줄 뒤에 없음 문구다',
      { type: 'bank:list', hasAccount: true, items: [] },
      '당신의 이름이 새겨진 보관함입니다.\n보관하고 있는 물건이 없습니다.',
    ],
    [
      '물건이 있으면(bank.c:88·91) 머리 줄 뒤에 이름을 ", "로 잇고 마침표를 찍는다',
      { type: 'bank:list', hasAccount: true, items: ['칼', '방패'] },
      '당신의 이름이 새겨진 보관함입니다.\n보관품의 목록 : 칼, 방패.',
    ],
  ])('%s', (_label, event, expected) => {
    expect(describeBankEvent(event)).toBe(expected)
  })
})

describe('describeBankEvent 보관 결과(bank:result store)', () => {
  it.each<[string, ServerEvent, string]>([
    [
      '단일 보관(bank.c:180)',
      { type: 'bank:result', action: 'store', items: ['칼'] },
      '당신은 칼을(를) 보관시켰습니다.',
    ],
    [
      '모두 보관은 이름을 ", "로 잇는다(bank.c:474)',
      { type: 'bank:result', action: 'store', items: ['칼', '방패'] },
      '당신은 칼, 방패을(를) 보관시켰습니다.',
    ],
    [
      'failed면 안내가 줄바꿈 없이 앞에 붙는다(bank.c:470·474)',
      { type: 'bank:result', action: 'store', items: ['칼'], failed: true },
      '더이상 물건을 보관시킬 수 없습니다.당신은 칼을(를) 보관시켰습니다.',
    ],
    [
      'failed이고 옮긴 것이 없으면 안내만이다(bank.c:472)',
      { type: 'bank:result', action: 'store', items: [], failed: true },
      '더이상 물건을 보관시킬 수 없습니다.',
    ],
  ])('%s', (_label, event, expected) => {
    expect(describeBankEvent(event)).toBe(expected)
  })
})

describe('describeBankEvent 받아 결과(bank:result retrieve)', () => {
  it.each<[string, ServerEvent, string]>([
    [
      '단일 받아(bank.c:251)',
      { type: 'bank:result', action: 'retrieve', items: ['칼'] },
      '당신은 칼을(를) 받았습니다.',
    ],
    [
      '받은 직후 사라진 물건은 줄바꿈 뒤에 알린다(bank.c:261)',
      { type: 'bank:result', action: 'retrieve', items: ['편지'], vanished: ['편지'] },
      '당신은 편지을(를) 받았습니다.\n편지이(가) 사라졌습니다.',
    ],
    [
      '모두 받아는 이름을 ", "로 잇는다(bank.c:582)',
      { type: 'bank:result', action: 'retrieve', items: ['칼', '방패'] },
      '당신은 칼, 방패을(를) 받았습니다.',
    ],
    [
      'failed면 무거움 안내와 줄바꿈이 앞에 붙는다(bank.c:576·582)',
      { type: 'bank:result', action: 'retrieve', items: ['칼'], failed: true },
      '가지고 있는 물건이 너무 무거워 들 수가 없습니다.\n당신은 칼을(를) 받았습니다.',
    ],
    [
      'failed이고 받은 것이 없으면 안내만이다(bank.c:577)',
      { type: 'bank:result', action: 'retrieve', items: [], failed: true },
      '가지고 있는 물건이 너무 무거워 들 수가 없습니다.',
    ],
    [
      '금화만 받으면 소지금 줄만 그리고 받았습니다 줄은 없다(bank.c:556·580)',
      { type: 'bank:result', action: 'retrieve', items: [], goldNow: [100] },
      '당신은 이제 100냥을 가지고 있습니다.',
    ],
    [
      '소지금 줄은 금화마다 줄바꿈으로 앞에 오고 받았습니다 줄이 줄바꿈 없이 뒤따른다(bank.c:556·582)',
      { type: 'bank:result', action: 'retrieve', items: ['칼'], goldNow: [100, 250] },
      '당신은 이제 100냥을 가지고 있습니다.\n당신은 이제 250냥을 가지고 있습니다.당신은 칼을(를) 받았습니다.',
    ],
    [
      '소지금 줄은 무거움 안내보다 먼저다(bank.c:556·576)',
      { type: 'bank:result', action: 'retrieve', items: ['칼'], failed: true, goldNow: [100] },
      '당신은 이제 100냥을 가지고 있습니다.가지고 있는 물건이 너무 무거워 들 수가 없습니다.\n당신은 칼을(를) 받았습니다.',
    ],
  ])('%s', (_label, event, expected) => {
    expect(describeBankEvent(event)).toBe(expected)
  })
})

describe('describeBankEvent 같은 방 관찰(bank:observed)', () => {
  it('보관 관찰은 "%M%j %1i%j 보관시켰습니다."다(bank.c:181·475)', () => {
    const event: ServerEvent = {
      type: 'bank:observed',
      action: 'store',
      actor,
      items: ['칼', '방패'],
    }

    expect(describeBankEvent(event)).toBe('마리오이(가) 칼, 방패을(를) 보관시켰습니다.')
  })

  it('받아 관찰은 원문의 고정 "이"를 그대로 둔다(bank.c:252·583, D15·OQ10)', () => {
    const event: ServerEvent = { type: 'bank:observed', action: 'retrieve', actor, items: ['칼'] }

    expect(describeBankEvent(event)).toBe('마리오이 칼을(를) 받았습니다.')
  })

  it('describeEvent는 목록과 관찰도 이 모듈에 위임한다', () => {
    expect(describeEvent({ type: 'bank:list', hasAccount: false, items: [] })).toBe(
      '보관하고 있는 물건이 없습니다.',
    )
    expect(describeEvent({ type: 'bank:observed', action: 'retrieve', actor, items: ['칼'] })).toBe(
      '마리오이 칼을(를) 받았습니다.',
    )
  })
})
