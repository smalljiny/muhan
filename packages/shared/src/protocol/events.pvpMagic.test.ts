import { describe, it, expect } from 'vitest'
import { serverEventSchema } from './events.js'
import {
  magicDebuffReceivedEventSchema,
  magicPvpObservedEventSchema,
  magicPvpReceivedEventSchema,
} from './pvpMagicEvents.js'

/**
 * 공격 주문·디버프 PvP 통지 와이어 계약 테스트(pvp-spell-debuff-opening 스펙 §3.5, D14).
 * - magic:pvpReceived — 공격 주문 피해자. actor는 occupantRef 또는 null(보이지 않는 시전자).
 * - magic:pvpObserved — 시전자·피해자를 뺀 관찰자. actor·target 모두 occupantRef 필수, 피해량 없음.
 * - magic:debuffReceived — 디버프 피해자. resisted:true는 charm만, expLoss는 drainExp ∧ ¬resisted일 때만 필수.
 * 셋 다 상태 이벤트라 correlationId를 싣지 않고, strict라 미정의 키를 거부한다.
 */
const parses = (value: unknown): boolean => serverEventSchema.safeParse(value).success

const EFFECTS = ['befuddle', 'blind', 'charm', 'drainExp', 'fear', 'silence'] as const

const caster = { characterId: 'c1', name: '홍길동' }
const victim = { characterId: 'c2', name: '임꺽정' }

const received = (overrides: Record<string, unknown> = {}) => ({
  type: 'magic:pvpReceived',
  actor: caster,
  spellName: '화염',
  damage: 12,
  died: false,
  ...overrides,
})

const observed = (overrides: Record<string, unknown> = {}) => ({
  type: 'magic:pvpObserved',
  actor: caster,
  target: victim,
  spellName: '화염',
  died: false,
  ...overrides,
})

const debuffReceived = (overrides: Record<string, unknown> = {}) => ({
  type: 'magic:debuffReceived',
  actor: caster,
  spellName: '공포',
  effect: 'fear',
  resisted: false,
  ...overrides,
})

describe('magic:pvpReceived', () => {
  it('생존·처치 통지를 받는다', () => {
    expect(parses(received())).toBe(true)
    expect(parses(received({ died: true }))).toBe(true)
  })

  it('보이지 않는 시전자(actor: null)를 받는다', () => {
    expect(parses(received({ actor: null }))).toBe(true)
  })

  it('damage는 정수만 받는다', () => {
    expect(parses(received({ damage: 0 }))).toBe(true)
    expect(parses(received({ damage: 1.5 }))).toBe(false)
    expect(parses(received({ damage: '12' }))).toBe(false)
    expect(parses(received({ damage: -1 }))).toBe(false)
  })

  it('여분 키를 거부한다(strict)', () => {
    expect(parses(received({ correlationId: 'x' }))).toBe(false)
    expect(parses(received({ actor: { ...caster, extra: 1 } }))).toBe(false)
  })

  it('필수 키 누락과 빈 주문 이름을 거부한다', () => {
    const { died: _died, ...noDied } = received()
    expect(parses(noDied)).toBe(false)
    expect(parses(received({ spellName: '' }))).toBe(false)
  })

  it('개별 스키마도 받는다', () => {
    expect(magicPvpReceivedEventSchema.safeParse(received()).success).toBe(true)
  })
})

describe('magic:pvpObserved', () => {
  it('생존·처치 관찰 통지를 받는다', () => {
    expect(parses(observed())).toBe(true)
    expect(parses(observed({ died: true }))).toBe(true)
  })

  it('actor·target이 null이면 거부한다', () => {
    expect(parses(observed({ actor: null }))).toBe(false)
    expect(parses(observed({ target: null }))).toBe(false)
  })

  it('피해량을 싣지 않는다(damage는 여분 키)', () => {
    expect(parses(observed({ damage: 12 }))).toBe(false)
  })

  it('여분 키를 거부한다(strict)', () => {
    expect(parses(observed({ correlationId: 'x' }))).toBe(false)
    expect(parses(observed({ target: { ...victim, extra: 1 } }))).toBe(false)
  })

  it('개별 스키마도 받는다', () => {
    expect(magicPvpObservedEventSchema.safeParse(observed()).success).toBe(true)
  })
})

describe('magic:debuffReceived', () => {
  it.each(EFFECTS.filter((e) => e !== 'drainExp'))(
    'effect %s, resisted:false를 받는다',
    (effect) => {
      expect(parses(debuffReceived({ effect }))).toBe(true)
    },
  )

  it('보이지 않는 시전자(actor: null)를 받는다', () => {
    expect(parses(debuffReceived({ actor: null }))).toBe(true)
  })

  it('resisted:true는 charm에서만 받는다', () => {
    expect(parses(debuffReceived({ effect: 'charm', resisted: true }))).toBe(true)
  })

  it.each(EFFECTS.filter((e) => e !== 'charm'))('resisted:true는 %s에서 거부한다', (effect) => {
    expect(parses(debuffReceived({ effect, resisted: true }))).toBe(false)
  })

  it('drainExp 적용은 expLoss(0 이상 정수)가 필수다', () => {
    expect(parses(debuffReceived({ effect: 'drainExp', expLoss: 120 }))).toBe(true)
    expect(parses(debuffReceived({ effect: 'drainExp', expLoss: 0 }))).toBe(true)
    expect(parses(debuffReceived({ effect: 'drainExp' }))).toBe(false)
    expect(parses(debuffReceived({ effect: 'drainExp', expLoss: -1 }))).toBe(false)
    expect(parses(debuffReceived({ effect: 'drainExp', expLoss: 1.5 }))).toBe(false)
  })

  it.each(EFFECTS.filter((e) => e !== 'drainExp'))('effect %s에는 expLoss를 금지한다', (effect) => {
    expect(parses(debuffReceived({ effect, expLoss: 10 }))).toBe(false)
  })

  it('반탄(charm resisted)에도 expLoss를 금지한다', () => {
    expect(parses(debuffReceived({ effect: 'charm', resisted: true, expLoss: 10 }))).toBe(false)
  })

  it('알 수 없는 effect와 여분 키를 거부한다', () => {
    expect(parses(debuffReceived({ effect: 'poison' }))).toBe(false)
    expect(parses(debuffReceived({ correlationId: 'x' }))).toBe(false)
  })

  it('개별 스키마도 받는다', () => {
    expect(magicDebuffReceivedEventSchema.safeParse(debuffReceived()).success).toBe(true)
  })
})
