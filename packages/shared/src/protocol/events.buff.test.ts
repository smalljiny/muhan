import { describe, it, expect, expectTypeOf } from 'vitest'
import { serverEventSchema } from './events.js'
import {
  buffEffectKindSchema,
  unveilCauseSchema,
  type BuffEffectKind,
  type UnveilCause,
} from './index.js'

/**
 * 버프 시전·투명 해제 프로토콜(v24, #229 D14·D20) — magic:cast outcome buffed, 대상 통지 magic:buffReceived,
 * 관찰자 통지 magic:buffObserved, 투명 해제 통지 world:unveiled, 그리고 nullable이 된 magic:received.actor.
 * 기존 magic:* 스키마 테스트(events.magic.test.ts·events.debuff.test.ts)는 손대지 않고 이 파일에 둔다.
 */

const EFFECTS = [
  'light',
  'protection',
  'bless',
  'invisibility',
  'detectInvisible',
  'detectMagic',
  'levitate',
  'resistFire',
  'fly',
  'resistMagic',
  'knowAlignment',
  'resistCold',
  'breatheWater',
  'earthShield',
] as const

const NON_LIGHT = EFFECTS.filter((effect) => effect !== 'light')

const CAUSES = [
  'offensive',
  'befuddle',
  'blind',
  'fear',
  'silence',
  'attack',
  'skill',
  'turnCooldown',
] as const

const ACTOR = { characterId: 'c1', name: '무한' }
const PLAYER = { kind: 'player', name: '조력자' }

const buffed = (overrides: Record<string, unknown> = {}) => ({
  type: 'magic:cast',
  outcome: 'buffed',
  spellName: '수호진',
  target: { kind: 'self' },
  effect: 'protection',
  extended: false,
  ...overrides,
})

const buffReceived = (overrides: Record<string, unknown> = {}) => ({
  type: 'magic:buffReceived',
  actor: ACTOR,
  spellName: '수호진',
  effect: 'protection',
  ...overrides,
})

const buffObserved = (overrides: Record<string, unknown> = {}) => ({
  type: 'magic:buffObserved',
  actor: ACTOR,
  spellName: '수호진',
  effect: 'protection',
  target: { kind: 'self' },
  ...overrides,
})

const unveiled = (overrides: Record<string, unknown> = {}) => ({
  type: 'world:unveiled',
  actor: ACTOR,
  cause: 'offensive',
  ...overrides,
})

const parses = (value: unknown): boolean => serverEventSchema.safeParse(value).success

describe('buffEffectKindSchema·unveilCauseSchema', () => {
  it('버프 효과 종류는 14종이다', () => {
    expect([...buffEffectKindSchema.options].sort()).toEqual([...EFFECTS].sort())
  })

  it('투명 해제 원인은 7종이다', () => {
    expect([...unveilCauseSchema.options].sort()).toEqual([...CAUSES].sort())
  })

  it('BuffEffectKind·UnveilCause 타입을 배럴로 노출한다', () => {
    expectTypeOf<'light'>().toMatchTypeOf<BuffEffectKind>()
    expectTypeOf<'attack'>().toMatchTypeOf<UnveilCause>()
  })
})

describe('magic:cast outcome buffed', () => {
  it.each(EFFECTS)('effect %s, self 대상을 통과시킨다', (effect) => {
    expect(parses(buffed({ effect }))).toBe(true)
  })

  it.each(NON_LIGHT)('effect %s, player 대상을 통과시킨다', (effect) => {
    expect(parses(buffed({ effect, target: PLAYER }))).toBe(true)
  })

  it('발광(light)의 player 대상을 거부한다 (발광은 자기 시전만 있다)', () => {
    expect(parses(buffed({ effect: 'light', target: PLAYER }))).toBe(false)
  })

  it('extended: true를 통과시킨다 (RPMEXT 방)', () => {
    expect(parses(buffed({ extended: true }))).toBe(true)
  })

  it('extended 누락을 거부한다', () => {
    const { extended: _omit, ...rest } = buffed()
    expect(parses(rest)).toBe(false)
  })

  it('추가 필드를 거부한다', () => {
    expect(parses(buffed({ dur: 1200 }))).toBe(false)
  })

  it('correlationId를 거부한다 (상태 이벤트)', () => {
    expect(parses(buffed({ correlationId: 'r1' }))).toBe(false)
  })

  it('범위 밖 effect를 거부한다', () => {
    expect(parses(buffed({ effect: 'haste' }))).toBe(false)
  })

  it('room·creature 대상을 거부한다', () => {
    expect(parses(buffed({ target: { kind: 'room' } }))).toBe(false)
    expect(parses(buffed({ target: { kind: 'creature', name: '도깨비' } }))).toBe(false)
  })

  it('player 대상의 빈 이름을 거부한다', () => {
    expect(parses(buffed({ target: { kind: 'player', name: '' } }))).toBe(false)
  })
})

describe('magic:cast 기존 outcome 회귀', () => {
  it.each([
    [
      'hit',
      {
        type: 'magic:cast',
        outcome: 'hit',
        spellName: '화염',
        targetName: '도깨비',
        damage: 9,
        killed: false,
        targetHealth: { cells: 8, tier: 'yellow' },
      },
    ],
    [
      'restored',
      {
        type: 'magic:cast',
        outcome: 'restored',
        spellName: '회복',
        target: { kind: 'self' },
        effect: { kind: 'heal', amount: 7 },
      },
    ],
    [
      'debuffed',
      {
        type: 'magic:cast',
        outcome: 'debuffed',
        spellName: '공포',
        targetName: '도깨비',
        effect: 'fear',
        resisted: true,
      },
    ],
  ])('%s 대표 1건을 계속 통과시킨다', (_label, event) => {
    expect(parses(event)).toBe(true)
  })
})

describe('magic:buffReceived', () => {
  it('actor 객체를 통과시킨다', () => {
    expect(parses(buffReceived())).toBe(true)
  })

  it('actor null을 통과시킨다 (시전자가 수신자에게 투명, D20)', () => {
    expect(parses(buffReceived({ actor: null }))).toBe(true)
  })

  it('actor 누락을 거부한다', () => {
    const { actor: _omit, ...rest } = buffReceived()
    expect(parses(rest)).toBe(false)
  })

  it('target·extended 같은 추가 필드를 거부한다', () => {
    expect(parses(buffReceived({ target: { kind: 'self' } }))).toBe(false)
    expect(parses(buffReceived({ extended: true }))).toBe(false)
  })

  it('correlationId를 거부한다', () => {
    expect(parses(buffReceived({ correlationId: 'r1' }))).toBe(false)
  })
})

describe('magic:buffObserved', () => {
  it.each(EFFECTS)('effect %s, self 대상을 통과시킨다', (effect) => {
    expect(parses(buffObserved({ effect }))).toBe(true)
  })

  it('발광 외 player 대상을 통과시킨다', () => {
    expect(parses(buffObserved({ target: PLAYER }))).toBe(true)
  })

  it('actor null을 거부한다 (관찰자 이벤트는 가리지 않고 송신 자체를 거른다)', () => {
    expect(parses(buffObserved({ actor: null }))).toBe(false)
  })

  it('발광(light)의 player 대상을 거부한다', () => {
    expect(parses(buffObserved({ effect: 'light', target: PLAYER }))).toBe(false)
  })

  it('target 누락을 거부한다', () => {
    const { target: _omit, ...rest } = buffObserved()
    expect(parses(rest)).toBe(false)
  })

  it('correlationId를 거부한다', () => {
    expect(parses(buffObserved({ correlationId: 'r1' }))).toBe(false)
  })
})

describe('world:unveiled', () => {
  it.each(CAUSES)('cause %s를 통과시킨다', (cause) => {
    expect(parses(unveiled({ cause }))).toBe(true)
  })

  it('범위 밖 cause를 거부한다 (지원·이혼대법·백치술은 해제하지 않는다)', () => {
    expect(parses(unveiled({ cause: 'charm' }))).toBe(false)
    expect(parses(unveiled({ cause: 'heal' }))).toBe(false)
  })

  it('actor null을 거부한다', () => {
    expect(parses(unveiled({ actor: null }))).toBe(false)
  })

  it('correlationId를 거부한다', () => {
    expect(parses(unveiled({ correlationId: 'r1' }))).toBe(false)
  })
})

describe('magic:received actor nullable', () => {
  const received = (actor: unknown) => ({
    type: 'magic:received',
    actor,
    spellName: '회복',
    effect: { kind: 'heal', amount: 5 },
  })

  it('actor null을 통과시킨다 (D20)', () => {
    expect(parses(received(null))).toBe(true)
  })

  it('actor 객체를 계속 통과시킨다', () => {
    expect(parses(received(ACTOR))).toBe(true)
  })

  it('actor 누락을 거부한다', () => {
    const { actor: _omit, ...rest } = received(ACTOR)
    expect(parses(rest)).toBe(false)
  })
})
