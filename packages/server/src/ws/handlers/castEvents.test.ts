import { describe, it, expect } from 'vitest'
import { SPELL_NO, serverEventSchema } from 'shared'
import { DEBUFF_CAST_RULES, type DebuffCastRule } from '../../magic/debuffSpells.js'
import { MBEFUD } from '../../world/hexFlags.js'
import {
  buildDebuffCastEvent,
  buildDebuffObservedEvent,
  buildMagicReceivedEvent,
} from './castEvents.js'

/**
 * 디버프 시전 이벤트 빌더(스펙 §3.3 7단계·D11·D12) — 실행 결과 3종을 본인 `magic:cast`로, 관찰자 통지를
 * `magic:debuffObserved`로 사상한다. 지은 이벤트가 와이어 스키마를 통과하는지도 함께 본다.
 */

function ruleOf(spellNo: number): DebuffCastRule {
  const rule = DEBUFF_CAST_RULES.get(spellNo)
  if (rule === undefined) throw new Error(`DEBUFF_CAST_RULES에 ${spellNo}가 없다`)
  return rule
}

const ACTOR = { characterId: 'char-1', name: '시전자' }

describe('buildDebuffCastEvent', () => {
  it('failed는 기존 magic:cast failed다', () => {
    const event = buildDebuffCastEvent('혼동', '고블린', ruleOf(SPELL_NO.SBEFUD), {
      kind: 'failed',
    })
    expect(event).toEqual({ type: 'magic:cast', outcome: 'failed', spellName: '혼동' })
    expect(serverEventSchema.safeParse(event).success).toBe(true)
  })

  it('resisted는 debuffed{resisted:true}에 표의 effect를 싣는다', () => {
    const event = buildDebuffCastEvent('공포', '고블린', ruleOf(SPELL_NO.SFEARS), {
      kind: 'resisted',
    })
    expect(event).toEqual({
      type: 'magic:cast',
      outcome: 'debuffed',
      spellName: '공포',
      targetName: '고블린',
      effect: 'fear',
      resisted: true,
    })
    expect(serverEventSchema.safeParse(event).success).toBe(true)
  })

  it('applied는 debuffed{resisted:false}다', () => {
    const event = buildDebuffCastEvent('혼동', '고블린', ruleOf(SPELL_NO.SBEFUD), {
      kind: 'applied',
      outcome: { applied: true, flag: MBEFUD, dur: 7 },
    })
    expect(event).toEqual({
      type: 'magic:cast',
      outcome: 'debuffed',
      spellName: '혼동',
      targetName: '고블린',
      effect: 'befuddle',
      resisted: false,
    })
    expect(serverEventSchema.safeParse(event).success).toBe(true)
  })
})

describe('buildDebuffObservedEvent', () => {
  it.each([
    [SPELL_NO.SBEFUD, 'befuddle', false],
    [SPELL_NO.SCHARM, 'charm', true],
  ] as const)('주문 %i → effect %s, resisted %s', (spellNo, effect, resisted) => {
    const event = buildDebuffObservedEvent(ACTOR, '주문', ruleOf(spellNo), '고블린', resisted)
    expect(event).toEqual({
      type: 'magic:debuffObserved',
      actor: ACTOR,
      spellName: '주문',
      effect,
      targetName: '고블린',
      resisted,
    })
    expect(serverEventSchema.safeParse(event).success).toBe(true)
  })
})

describe('buildMagicReceivedEvent', () => {
  it.each([
    ['시전자 참조', ACTOR],
    ['null(시전자가 수신자에게 투명, D20)', null],
  ] as const)('actor %s를 그대로 싣고 와이어를 통과한다', (_label, actor) => {
    const event = buildMagicReceivedEvent(actor, '회복', { kind: 'heal', amount: 4 })
    expect(event).toEqual({
      type: 'magic:received',
      actor,
      spellName: '회복',
      effect: { kind: 'heal', amount: 4 },
    })
    expect(serverEventSchema.safeParse(event).success).toBe(true)
  })
})
