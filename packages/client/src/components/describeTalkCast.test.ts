import { describe, expect, it } from 'vitest'
import {
  buffEffectKindSchema,
  type ServerEvent,
  type TalkActorAction,
  type TalkSeenAction,
} from 'shared/protocol'

import { describeBuffObserved, describeBuffReceived } from './buffMessages'
import { describeEvent } from './describeEvent'
import { describeTalkCastSeen, describeTalkCastToYou } from './describeTalkCast'
import { describeTalkEvent } from './describeTalkEvent'

// 대화한 몬스터의 주문 행동 문구 표(monster-talk-cast 스펙 §3.7). 완성 문장을 그대로 적어 조립 실수를 잡는다.

type ActorResult = Extract<TalkActorAction, { kind: 'cast' }>['result']
type SeenResult = Extract<TalkSeenAction, { kind: 'cast' }>['result']

const toYou = (spellName: string, result: ActorResult): string =>
  describeTalkCastToYou('포졸', { kind: 'cast', spellName, result })
const seen = (spellName: string, result: SeenResult): string =>
  describeTalkCastSeen('포졸', '철수', { kind: 'cast', spellName, result })

const BUFF_KINDS = buffEffectKindSchema.exclude(['light']).options

const LIGHT_LINE = describeBuffObserved('light', '포졸', { kind: 'self' })

const BEFUDDLE_YOU =
  '포졸이(가) 흑기를 땅에 꼿으며 혼동술의 일종인 흑안법을 당신에게 걸었습니다. ' +
  '주술을 걸자 갑자기 흑기에서 검은기류가 피어올라 당신의 정신을 혼수상태에 빠뜨립니다.'
const FEAR_YOU =
  '포졸이(가) 당신에게 지옥구슬을 던졌습니다. ' +
  '갑자기 당신이 무서워하던 것들이 나타나 당신을 둘러쌉니다. ' +
  '"악~~~ 저리가~~" 당신은 괴성을 지르며 공포에 떨기 시작합니다.'
const BEFUDDLE_SEEN =
  '포졸이(가) 흑기를 땅에 꼿으며 혼동술의 일종인 흑안법을 철수님에게 걸었습니다. ' +
  '주술을 걸자 갑자기 흑기에서 검은기류가 피어올라 그의 정신을 혼수상태에 빠뜨립니다.'
const FEAR_SEEN =
  '포졸이(가) 철수님에게 지옥구술을 던졌습니다. ' +
  '구슬이 펑하고 터지자 갑자기 그가 괴성을 지릅니다. 악~~~ 저리가~~ ' +
  '그는 공포에 떨지만 당신의 눈에는 아무것도 보이지 않습니다.'

describe('describeTalkCastToYou — 본인', () => {
  it('거부와 사과는 원문 그대로다', () => {
    expect(describeTalkCastToYou('포졸', { kind: 'castRefused' })).toBe(
      '포졸이(가) 당신에게 어떤 주문을 거는것을 거부했습니다.',
    )
    expect(describeTalkCastToYou('포졸', { kind: 'castApology' })).toBe(
      '포졸이(가) 지금은 당신에게 주문을 걸어줄 수 없다고 사과합니다.',
    )
  })

  it.each([
    [{ kind: 'heal', amount: 12 }, '체력이 12만큼 회복되었습니다.'],
    [{ kind: 'fullHeal' }, '체력이 모두 회복되었습니다.'],
    [
      { kind: 'restore', amount: 5, manaRestored: true },
      '체력이 5만큼 회복되었습니다. 도력이 모두 회복되었습니다.',
    ],
    [{ kind: 'cure', status: 'poison' }, '독이 해독되었습니다.'],
    [{ kind: 'cure', status: 'disease' }, '병이 치료되었습니다.'],
    [{ kind: 'cure', status: 'blind' }, '눈이 다시 보입니다.'],
  ] as const)('지원 %j', (effect, effectLine) => {
    expect(toYou('회복', { kind: 'support', effect })).toBe(
      `포졸이(가) 당신에게 회복 주문을 걸었습니다. ${effectLine}`,
    )
  })

  it.each(BUFF_KINDS)('버프 %s는 버프 대상 문구와 같다', (effect) => {
    const expected = describeBuffReceived(effect, { name: '포졸' })
    expect(expected).toContain('포졸이(가)')
    expect(toYou('주문', { kind: 'buff', effect })).toBe(expected)
  })

  it('발광은 방 전체가 보는 줄이다', () => {
    expect(LIGHT_LINE).toContain('포졸')
    expect(toYou('발광', { kind: 'light' })).toBe(LIGHT_LINE)
  })

  it('디버프는 대상 문구다', () => {
    expect(toYou('혼동', { kind: 'debuff', effect: 'befuddle' })).toBe(BEFUDDLE_YOU)
    expect(toYou('공포', { kind: 'debuff', effect: 'fear' })).toBe(FEAR_YOU)
  })

  // 사망 줄은 뒤이은 사망 통지가 그린다.
  it.each([false, true])('공격은 피해만 그린다(died: %s)', (died) => {
    expect(toYou('화궁', { kind: 'offensive', damage: 30, died })).toBe(
      '포졸이(가) 화궁 주술로 당신에게 30만큼의 피해를 주었습니다.',
    )
  })
})

describe('describeTalkCastSeen — 관찰자', () => {
  it('지원은 외우는 줄만 그린다', () => {
    expect(seen('회복', { kind: 'support' })).toBe('포졸이(가) 회복 주문을 철수님에게 외웁니다.')
  })

  it.each(BUFF_KINDS)('버프 %s는 버프 관찰 문구와 같다', (effect) => {
    const expected = describeBuffObserved(effect, '포졸', { kind: 'player', name: '철수님' })
    expect(expected).toContain('철수님')
    expect(seen('주문', { kind: 'buff', effect })).toBe(expected)
  })

  it('발광은 본인과 같은 줄이다', () => {
    expect(seen('발광', { kind: 'light' })).toBe(LIGHT_LINE)
  })

  it('디버프는 관찰 문구다', () => {
    expect(seen('혼동', { kind: 'debuff', effect: 'befuddle' })).toBe(BEFUDDLE_SEEN)
    expect(seen('공포', { kind: 'debuff', effect: 'fear' })).toBe(FEAR_SEEN)
  })

  it('공격은 죽었을 때만 사망 줄을 잇는다', () => {
    const line = '포졸이(가) 화궁 주문을 철수님에게 외웁니다.'
    expect(seen('화궁', { kind: 'offensive', died: false })).toBe(line)
    expect(seen('화궁', { kind: 'offensive', died: true })).toBe(
      `${line} 포졸이(가) 철수님을 죽여버렸습니다.`,
    )
  })
})

describe('describeTalkEvent 위임 — 응답 줄 뒤에 공백 하나로 잇는다', () => {
  const reply = { kind: 'said', text: '어서 오게' } as const
  const says = '포졸이(가) 당신에게 "어서 오게"라고 이야기합니다.'

  it.each<readonly [TalkActorAction, string]>([
    [
      { kind: 'cast', spellName: '화궁', result: { kind: 'offensive', damage: 3, died: false } },
      '포졸이(가) 화궁 주술로 당신에게 3만큼의 피해를 주었습니다.',
    ],
    [{ kind: 'castRefused' }, '포졸이(가) 당신에게 어떤 주문을 거는것을 거부했습니다.'],
    [{ kind: 'castApology' }, '포졸이(가) 지금은 당신에게 주문을 걸어줄 수 없다고 사과합니다.'],
  ])('본인 %j', (action, line) => {
    const event: ServerEvent = { type: 'talk:replied', creatureName: '포졸', reply, action }
    expect(describeTalkEvent(event)).toBe(`${says} ${line}`)
    expect(describeEvent(event)).toBe(`${says} ${line}`)
  })

  it('관찰자', () => {
    const event: ServerEvent = {
      type: 'talk:observed',
      actor: { characterId: 'c-1', name: '철수' },
      creatureName: '포졸',
      keyword: '치료',
      reply,
      action: { kind: 'cast', spellName: '회복', result: { kind: 'support' } },
    }
    const expected =
      '철수님이 포졸에게 "치료"에 관해 물어봅니다. 포졸이(가) 철수님에게 "어서 오게"라고 이야기합니다. ' +
      '포졸이(가) 회복 주문을 철수님에게 외웁니다.'
    expect(describeTalkEvent(event)).toBe(expected)
    expect(describeEvent(event)).toBe(expected)
  })
})
