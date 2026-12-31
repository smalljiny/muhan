import { describe, it, expect } from 'vitest'
import { serverEventSchema } from './events.js'

const EFFECTS = ['befuddle', 'blind', 'charm', 'drainExp', 'fear', 'silence'] as const

const debuffed = (overrides: Record<string, unknown> = {}) => ({
  type: 'magic:cast',
  outcome: 'debuffed',
  spellName: '공포',
  targetName: '도깨비',
  effect: 'fear',
  resisted: false,
  ...overrides,
})

const observed = (overrides: Record<string, unknown> = {}) => ({
  type: 'magic:debuffObserved',
  actor: { characterId: 'c1', name: '무한' },
  spellName: '이혼대법',
  effect: 'charm',
  targetName: '도깨비',
  resisted: false,
  ...overrides,
})

const parses = (value: unknown): boolean => serverEventSchema.safeParse(value).success

describe('magic:cast outcome debuffed', () => {
  it.each(EFFECTS)('effect %s, resisted:false를 통과시킨다', (effect) => {
    expect(parses(debuffed({ effect }))).toBe(true)
  })

  it.each(['fear', 'charm'])('resisted:true는 %s에서 통과시킨다 (반탄이 있는 주문)', (effect) => {
    expect(parses(debuffed({ effect, resisted: true }))).toBe(true)
  })

  it.each(['befuddle', 'blind', 'drainExp', 'silence'])(
    'resisted:true는 %s에서 거부한다 (반탄이 없는 주문)',
    (effect) => {
      expect(parses(debuffed({ effect, resisted: true }))).toBe(false)
    },
  )

  it('targetName 누락을 거부한다', () => {
    const { targetName: _omit, ...rest } = debuffed()
    expect(parses(rest)).toBe(false)
  })

  it('빈 targetName을 거부한다', () => {
    expect(parses(debuffed({ targetName: '' }))).toBe(false)
  })

  it('빈 spellName을 거부한다', () => {
    expect(parses(debuffed({ spellName: '' }))).toBe(false)
  })

  it('추가 필드 expLoss를 거부한다 (백치술 손실량은 싣지 않는다)', () => {
    expect(parses(debuffed({ effect: 'drainExp', expLoss: 180 }))).toBe(false)
  })

  it('correlationId를 거부한다', () => {
    expect(parses(debuffed({ correlationId: 'x1' }))).toBe(false)
  })

  it('범위 밖 effect를 거부한다', () => {
    expect(parses(debuffed({ effect: 'poison' }))).toBe(false)
  })

  it('resisted 누락을 거부한다', () => {
    const { resisted: _omit, ...rest } = debuffed()
    expect(parses(rest)).toBe(false)
  })

  it('파싱 결과가 입력 필드를 그대로 보존한다', () => {
    const result = serverEventSchema.safeParse(debuffed({ effect: 'charm', resisted: true }))
    expect(result.success && result.data).toEqual(debuffed({ effect: 'charm', resisted: true }))
  })
})

describe('magic:cast 기존 outcome 회귀', () => {
  it('hit을 계속 통과시킨다', () => {
    expect(
      parses({
        type: 'magic:cast',
        outcome: 'hit',
        spellName: '화염',
        targetName: '도깨비',
        damage: 10,
        killed: false,
        targetHealth: { cells: 8, tier: 'yellow' },
      }),
    ).toBe(true)
  })

  it('failed를 계속 통과시킨다', () => {
    expect(parses({ type: 'magic:cast', outcome: 'failed', spellName: '공포' })).toBe(true)
  })

  it('restored를 계속 통과시킨다', () => {
    expect(
      parses({
        type: 'magic:cast',
        outcome: 'restored',
        spellName: '회복',
        target: { kind: 'self' },
        effect: { kind: 'heal', amount: 5 },
      }),
    ).toBe(true)
  })
})

describe('magic:debuffObserved', () => {
  it.each(EFFECTS)('effect %s, resisted:false를 통과시킨다', (effect) => {
    expect(parses(observed({ effect }))).toBe(true)
  })

  it('resisted:true는 charm에서 통과시킨다 (이혼대법 반탄)', () => {
    expect(parses(observed({ effect: 'charm', resisted: true }))).toBe(true)
  })

  it.each(['befuddle', 'blind', 'drainExp', 'fear', 'silence'])(
    'resisted:true는 %s에서 거부한다',
    (effect) => {
      expect(parses(observed({ effect, resisted: true }))).toBe(false)
    },
  )

  it('actor 누락을 거부한다', () => {
    const { actor: _omit, ...rest } = observed()
    expect(parses(rest)).toBe(false)
  })

  it('actor의 추가 필드를 거부한다', () => {
    expect(parses(observed({ actor: { characterId: 'c1', name: '무한', level: 3 } }))).toBe(false)
  })

  it('추가 필드를 거부한다', () => {
    expect(parses(observed({ expLoss: 10 }))).toBe(false)
  })

  it('correlationId를 거부한다', () => {
    expect(parses(observed({ correlationId: 'x1' }))).toBe(false)
  })

  it('빈 targetName을 거부한다', () => {
    expect(parses(observed({ targetName: '' }))).toBe(false)
  })

  it('범위 밖 effect를 거부한다', () => {
    expect(parses(observed({ effect: 'poison' }))).toBe(false)
  })
})
