import { describe, expect, it } from 'vitest'
import type { ServerEvent, SupportEffect } from 'shared/protocol'

import { describeEvent } from './describeEvent'
import { describeSupportEffect } from './spellEffectText'
import { describeTalkCastToYou } from './describeTalkCast'

// 축지법·저주해소 문구 표(recall-and-uncurse-spells 스펙 §3.6). 완성 문장을 그대로 적어 조립 실수를 잡는다.

type RestoredCast = Extract<ServerEvent, { type: 'magic:cast'; outcome: 'restored' }>
type ReceivedEvent = Extract<ServerEvent, { type: 'magic:received' }>

const UNCURSE: SupportEffect = { kind: 'uncurse' }
const MOVED: SupportEffect = { kind: 'teleport', resisted: false }
const RESISTED: SupportEffect = { kind: 'teleport', resisted: true }

const MOVED_TEXT = '몸이 안개에 휩싸이며 어디론가로 이동됩니다.'
const UNCURSE_TEXT = '몸에서 저주가 물러가는 것이 느껴집니다.'
const RESISTED_CAST_TEXT = '테스토스를 공간이동 시키기엔 당신의 주문이 너무 약합니다.'

const restored = (
  spellName: string,
  effect: SupportEffect,
  extra: Partial<RestoredCast> = {},
): RestoredCast => ({
  type: 'magic:cast',
  outcome: 'restored',
  spellName,
  target: { kind: 'player', name: '테스토스' },
  effect,
  ...extra,
})

const received = (
  spellName: string,
  effect: SupportEffect,
  actor: ReceivedEvent['actor'] = { characterId: 'c2', name: '무한도사' },
): ReceivedEvent => ({ type: 'magic:received', actor, spellName, effect })

describe('describeSupportEffect — 공간이동·저주 해제', () => {
  it.each([
    ['teleport', MOVED, MOVED_TEXT],
    ['uncurse', UNCURSE, UNCURSE_TEXT],
  ])('%s', (_label, effect, text) => {
    expect(describeSupportEffect(effect)).toBe(text)
  })
})

describe('magic:cast — 시전자', () => {
  it.each([
    ['축지법', MOVED, MOVED_TEXT],
    ['저주해소', UNCURSE, UNCURSE_TEXT],
  ])('%s 성공은 시전 앞부분 뒤에 효과 문장을 잇는다', (spellName, effect, text) => {
    expect(describeEvent(restored(spellName, effect, { target: { kind: 'self' } }))).toBe(
      `당신은 ${spellName} 주문을 자신에게 걸었습니다. ${text}`,
    )
    expect(describeEvent(restored(spellName, effect))).toBe(
      `당신은 ${spellName} 주문을 테스토스에게 걸었습니다. ${text}`,
    )
  })

  it('저항이면 시전 앞부분 없이 저항 문구만 쓴다', () => {
    expect(describeEvent(restored('축지법', RESISTED))).toBe(RESISTED_CAST_TEXT)
  })

  it('저항한 두루마리도 같은 저항 문구다', () => {
    expect(describeEvent(restored('축지법', RESISTED, { delivery: 'scroll' }))).toBe(
      RESISTED_CAST_TEXT,
    )
  })
})

describe('magic:cast — 물약(notice item)', () => {
  const potion = { target: { kind: 'self' }, delivery: 'potion', notice: 'item' } as const

  it('저주해소 물약은 물약 원문을 쓴다', () => {
    expect(describeEvent(restored('저주해소', UNCURSE, potion))).toBe(
      '물건안에 담겨있던 성스러운 기운이 당신의 저주를 풀어줍니다.',
    )
  })

  it('축지법은 물약 문구가 따로 없어 시전 문구를 쓴다', () => {
    expect(describeEvent(restored('축지법', MOVED, potion))).toBe(
      `당신은 축지법 주문을 자신에게 걸었습니다. ${MOVED_TEXT}`,
    )
  })
})

describe('magic:received — 대상', () => {
  it.each([
    ['축지법', MOVED, MOVED_TEXT],
    ['저주해소', UNCURSE, UNCURSE_TEXT],
  ])('%s 성공은 시전 앞부분 뒤에 효과 문장을 잇는다', (spellName, effect, text) => {
    expect(describeEvent(received(spellName, effect))).toBe(
      `무한도사가 당신에게 ${spellName} 주문을 걸었습니다. ${text}`,
    )
  })

  it('저항이면 시전자 이름을 넣은 저항 문구만 쓴다', () => {
    expect(describeEvent(received('축지법', RESISTED))).toBe(
      '무한도사가 공간이동술을 사용하여 당신을 이동 시키려 합니다.',
    )
  })

  it('투명한 시전자의 저항은 누군가가로 쓴다', () => {
    expect(describeEvent(received('축지법', RESISTED, null))).toBe(
      '누군가가 공간이동술을 사용하여 당신을 이동 시키려 합니다.',
    )
  })
})

describe('describeTalkCastToYou — 몬스터 대화 시전', () => {
  const toYou = (spellName: string, effect: SupportEffect): string =>
    describeTalkCastToYou('포졸', {
      kind: 'cast',
      spellName,
      result: { kind: 'support', effect },
    })

  it.each([
    ['축지법', MOVED, MOVED_TEXT],
    ['저주해소', UNCURSE, UNCURSE_TEXT],
  ])('%s 성공은 시전 앞부분 뒤에 효과 문장을 잇는다', (spellName, effect, text) => {
    expect(toYou(spellName, effect)).toBe(`포졸이 당신에게 ${spellName} 주문을 걸었습니다. ${text}`)
  })

  it('저항이면 저항 문구 한 줄만 쓴다', () => {
    expect(toYou('축지법', RESISTED)).toBe(
      '포졸이 공간이동술을 사용하여 당신을 이동 시키려 합니다.',
    )
  })
})
