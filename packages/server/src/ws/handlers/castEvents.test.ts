import { describe, it, expect } from 'vitest'
import { SPELL_NO, serverEventSchema } from 'shared'
import { BUFF_CAST_RULES, type BuffCastRule } from '../../magic/buffSpells.js'
import { DEBUFF_CAST_RULES, type DebuffCastRule } from '../../magic/debuffSpells.js'
import { MBEFUD } from '../../world/hexFlags.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import {
  buildBuffCastEvent,
  buildBuffObservedEvent,
  buildBuffReceivedEvent,
  buildDebuffCastEvent,
  buildDebuffObservedEvent,
  buildMagicCastEvent,
  buildMagicObservedEvent,
  buildMagicReceivedEvent,
  type CastExecution,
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

// ── 버프(#229, 스펙 §3.4·§3.11) ──────────────────────────────────────────────

function buffRuleOf(spellNo: number): BuffCastRule {
  const rule = BUFF_CAST_RULES.get(spellNo)
  if (rule === undefined) throw new Error(`BUFF_CAST_RULES에 ${spellNo}가 없다`)
  return rule
}

const PLAYER_TARGET = { kind: 'player', characterId: 'char-2', name: '조력자' } as const

describe('buildBuffCastEvent', () => {
  it('failed는 기존 magic:cast failed다', () => {
    const event = buildBuffCastEvent('수호진', buffRuleOf(SPELL_NO.SPROTE), { kind: 'failed' }, {
      kind: 'self',
    })
    expect(event).toEqual({ type: 'magic:cast', outcome: 'failed', spellName: '수호진' })
    expect(serverEventSchema.safeParse(event).success).toBe(true)
  })

  it('applied 자기 시전은 buffed{target self, effect, extended}다', () => {
    const applied = { kind: 'applied', target: makeCharacter(), dur: 600, extended: true } as const
    const event = buildBuffCastEvent('발광', buffRuleOf(SPELL_NO.SLIGHT), applied, { kind: 'self' })
    expect(event).toEqual({
      type: 'magic:cast',
      outcome: 'buffed',
      spellName: '발광',
      target: { kind: 'self' },
      effect: 'light',
      extended: true,
    })
    expect(serverEventSchema.safeParse(event).success).toBe(true)
  })

  it('applied 타인 시전은 target player{name}만 싣는다(대상 id는 와이어에 없다)', () => {
    const applied = { kind: 'applied', target: makeCharacter(), dur: 1200, extended: false } as const
    const event = buildBuffCastEvent('수호진', buffRuleOf(SPELL_NO.SPROTE), applied, PLAYER_TARGET)
    expect(event).toEqual({
      type: 'magic:cast',
      outcome: 'buffed',
      spellName: '수호진',
      target: { kind: 'player', name: '조력자' },
      effect: 'protection',
      extended: false,
    })
    expect(serverEventSchema.safeParse(event).success).toBe(true)
  })
})

describe('buildBuffReceivedEvent', () => {
  it.each([
    ['시전자 참조', ACTOR],
    ['null(시전자가 수신자에게 투명, D20)', null],
  ] as const)('actor %s를 그대로 싣고 와이어를 통과한다', (_label, actor) => {
    const event = buildBuffReceivedEvent(actor, '은둔법', 'invisibility')
    expect(event).toEqual({
      type: 'magic:buffReceived',
      actor,
      spellName: '은둔법',
      effect: 'invisibility',
    })
    expect(serverEventSchema.safeParse(event).success).toBe(true)
  })
})

describe('buildBuffObservedEvent', () => {
  it.each([
    ['자기 시전', { kind: 'self' } as const, { kind: 'self' }],
    ['타인 시전', PLAYER_TARGET, { kind: 'player', name: '조력자' }],
  ] as const)('%s의 target을 와이어 모양으로 싣는다', (_label, target, wire) => {
    const event = buildBuffObservedEvent(ACTOR, '방열진', 'resistFire', target)
    expect(event).toEqual({
      type: 'magic:buffObserved',
      actor: ACTOR,
      spellName: '방열진',
      effect: 'resistFire',
      target: wire,
    })
    expect(serverEventSchema.safeParse(event).success).toBe(true)
  })
})

describe('공격 주문 사람 대상 — buildMagicCastEvent·buildMagicObservedEvent(D14)', () => {
  const victim = { characterId: 'char-2', name: '피해자' }
  const BAR = { cells: 8, tier: 'yellow' } as const
  const playerHit = (died: boolean): CastExecution => ({
    kind: 'player',
    victim,
    targetHealth: BAR,
    result: { kind: 'hit', outcome: { dmg: 9, died, realmGrowth: 0 } },
  })

  it.each([false, true])('명중은 hit{targetName: 피해자 이름, damage, killed: %s}다', (died) => {
    const event = buildMagicCastEvent('삭풍', playerHit(died))
    expect(event).toEqual({
      type: 'magic:cast',
      outcome: 'hit',
      spellName: '삭풍',
      targetName: '피해자',
      damage: 9,
      killed: died,
      targetHealth: BAR,
    })
    expect(serverEventSchema.safeParse(event).success).toBe(true)
  })

  it.each([['failed'], ['mage-only']] as const)('%s는 기존 outcome 그대로다', (kind) => {
    const event = buildMagicCastEvent('삭풍', {
      kind: 'player',
      victim,
      targetHealth: BAR,
      result: { kind },
    })
    expect(event).toEqual({ type: 'magic:cast', outcome: kind, spellName: '삭풍' })
  })

  it('관찰자 magic:observed는 짓지 않는다(관찰자는 magic:pvpObserved를 받는다)', () => {
    expect(buildMagicObservedEvent(ACTOR, '삭풍', playerHit(false))).toBeUndefined()
    expect(buildMagicObservedEvent(ACTOR, '삭풍', playerHit(true))).toBeUndefined()
  })
})
