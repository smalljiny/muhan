import { describe, it, expect } from 'vitest'
import { clientCommandSchema, serverEventSchema, TRADE_TEXT } from '../index.js'

/** 교환 와이어(item-trade-command Story 1, 스펙 §3.3) — 판별 유니온 등록과 원문 문구 표 대조. */

describe('판별 유니온 등록', () => {
  it.each([
    { type: 'item:trade', target: '산삼', trader: '허준' },
    { type: 'item:trade', target: '산삼', ordinal: 2, trader: '허준', traderOrdinal: 3, id: 't1' },
  ])('clientCommandSchema가 $type 명령을 받아 같은 값으로 돌려준다', (command) => {
    expect(clientCommandSchema.parse(command)).toEqual(command)
  })

  it('clientCommandSchema가 trader 없는 item:trade를 거부한다', () => {
    expect(clientCommandSchema.safeParse({ type: 'item:trade', target: '산삼' }).success).toBe(
      false,
    )
  })

  it.each([
    { type: 'item:traded', traderName: '허준', itemName: '산삼', rewardName: '영약' },
    { type: 'item:traded', traderName: '허준', itemName: '산삼', rewardName: null },
    {
      type: 'item:tradeObserved',
      actor: { characterId: 'c1', name: '철수' },
      traderName: '허준',
      itemName: '산삼',
    },
  ])('serverEventSchema가 $type 이벤트를 받아 같은 값으로 돌려준다', (event) => {
    expect(serverEventSchema.parse(event)).toEqual(event)
  })

  it('serverEventSchema가 rewardName 없는 item:traded를 거부한다', () => {
    const event = { type: 'item:traded', traderName: '허준', itemName: '산삼' }
    expect(serverEventSchema.safeParse(event).success).toBe(false)
  })
})

describe('TRADE_TEXT — command10.c:664-790 원문', () => {
  it('인자 없는 문구가 원문과 같다', () => {
    expect(TRADE_TEXT.noArgs).toBe('누구와 교환하시려구요?')
    expect(TRADE_TEXT.usage).toBe('사용법: <물건> <괴물이름> 교환')
    expect(TRADE_TEXT.notHere).toBe('그것은 여기 없습니다.')
    expect(TRADE_TEXT.notCarried).toBe('당신은 그런 물건을 갖고 있지 않습니다.')
    expect(TRADE_TEXT.named).toBe('교역할 수 있는 물건이 아닙니다.')
    expect(TRADE_TEXT.questReward).toBe('당신은 이미 임무를 완수했습니다.')
    expect(TRADE_TEXT.nothingToGive).toBe('그런데 당신에게 줄게 없는데.."라고 말합니다.')
  })

  it('거부 문구의 조사는 몬스터 이름의 받침에 맞는다', () => {
    expect(TRADE_TEXT.notTrader('허준')).toBe('당신은 허준과 교역할 수 없습니다.')
    expect(TRADE_TEXT.noStock('허준')).toBe('허준은 교역할 물건을 갖고있지 않습니다.')
    expect(TRADE_TEXT.notWanted('허준')).toBe('허준이 "난 그런거 필요없어요!"라고 말합니다.')
    expect(TRADE_TEXT.notTrader('문주')).toBe('당신은 문주와 교역할 수 없습니다.')
    expect(TRADE_TEXT.noStock('문주')).toBe('문주는 교역할 물건을 갖고있지 않습니다.')
    expect(TRADE_TEXT.notWanted('문주')).toBe('문주가 "난 그런거 필요없어요!"라고 말합니다.')
  })

  it('성공 문구는 조사를 이름에 맞추고 띄어쓰기는 원문을 지킨다', () => {
    expect(TRADE_TEXT.thanksNoReward('허준', '산삼')).toBe(
      '허준이 "고맙습니다! 산삼이 필요했는데 잘됐군요.',
    )
    expect(TRADE_TEXT.thanks('허준', '산삼')).toBe(
      '허준이 "고맙습니다. 절 위해 산삼을 찾아주시다니..',
    )
    expect(TRADE_TEXT.thanksNoReward('문주', '사과')).toBe(
      '문주가 "고맙습니다! 사과가 필요했는데 잘됐군요.',
    )
    expect(TRADE_TEXT.thanks('문주', '사과')).toBe(
      '문주가 "고맙습니다. 절 위해 사과를 찾아주시다니..',
    )
    expect(TRADE_TEXT.repay('영약')).toBe('당신에게 영약으로 보답을 하고싶습니다."라고 말합니다.')
    expect(TRADE_TEXT.repay('사과')).toBe('당신에게 사과로 보답을 하고싶습니다."라고 말합니다.')
    expect(TRADE_TEXT.repay('칼')).toBe('당신에게 칼로 보답을 하고싶습니다."라고 말합니다.')
    expect(TRADE_TEXT.gives('허준', '영약')).toBe('허준이 당신에게 영약을 줍니다.')
    expect(TRADE_TEXT.gives('문주', '사과')).toBe('문주가 당신에게 사과를 줍니다.')
  })

  it('관찰 문구의 조사는 물건 이름에 맞는다', () => {
    expect(TRADE_TEXT.observed('철수', '허준', '산삼')).toBe('철수님이 허준에게 산삼을 교환합니다.')
    expect(TRADE_TEXT.observed('철수', '문주', '사과')).toBe('철수님이 문주에게 사과를 교환합니다.')
  })

  it('표의 키는 스펙 §3.3의 열다섯 개뿐이다', () => {
    expect(Object.keys(TRADE_TEXT).sort()).toEqual(
      [
        'noArgs',
        'usage',
        'notHere',
        'notTrader',
        'notCarried',
        'named',
        'noStock',
        'notWanted',
        'questReward',
        'thanksNoReward',
        'nothingToGive',
        'thanks',
        'repay',
        'gives',
        'observed',
      ].sort(),
    )
  })
})
