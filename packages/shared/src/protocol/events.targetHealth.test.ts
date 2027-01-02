import { describe, it, expect } from 'vitest'
import { serverEventSchema } from './events.js'

/**
 * 공격한 사람의 결과 이벤트에 싣는 대상의 체력 막대 `targetHealth` 계약 테스트(combat-target-health-bar 스펙 §3.1, v95).
 *
 * 막대는 맞았을 때만 있고, 빗나가면 null이다. 피해자와 구경꾼의 이벤트에는 필드가 없다. 거부 사례는 같은 값에서
 * `targetHealth`만 올바르게 바꾸면 받아지는 것을 함께 단정한다. 그래야 다른 까닭의 거부로 통과하지 않는다.
 */
type Fields = Readonly<Record<string, unknown>>

const accepts = (event: unknown): boolean => serverEventSchema.safeParse(event).success

const BAR = { cells: 8, tier: 'yellow' }
const PLAYER = { characterId: 'char-1', name: '홍길동' }
const OTHER = { characterId: 'char-2', name: '임꺽정' }
const CREATURE = { kind: 'creature', instanceId: '3001:c7', name: '고블린' }

const strike = (hit: boolean) => ({ hit, damage: hit ? 5 : 0, critical: false, fumble: false })
const judgement = (hit: boolean) => ({
  hit,
  damage: hit ? 5 : 0,
  critical: false,
  died: false,
  attacks: [],
})

const attacked = (hit: boolean, health: Fields): Fields => ({
  type: 'combat:attacked',
  targetInstanceId: '3001:c7',
  targetName: '고블린',
  ...judgement(hit),
  fumble: false,
  ...health,
})
const pvpAttacked = (hit: boolean, health: Fields): Fields => ({
  type: 'combat:pvpAttacked',
  target: OTHER,
  ...judgement(hit),
  fumble: false,
  ...health,
})
const round = (over: Fields): Fields => ({
  type: 'combat:round',
  creatureInstanceId: '3001:c7',
  creatureName: '고블린',
  received: null,
  counter: null,
  monsterDied: false,
  youDied: false,
  ...over,
})
const countered = (hit: boolean, health: Fields): Fields =>
  round({ counter: { ...strike(hit), ...health } })
const melee =
  (skill: string) =>
  (succeeded: boolean, health: Fields): Fields => ({
    type: 'skill:meleeResult',
    skill,
    target: CREATURE,
    succeeded,
    damage: succeeded && skill !== 'circle' ? 5 : 0,
    died: false,
    ...health,
  })
const castHit = (health: Fields): Fields => ({
  type: 'magic:cast',
  outcome: 'hit',
  spellName: '화염',
  targetName: '고블린',
  damage: 5,
  killed: false,
  ...health,
})

/** 명중 여부에 따라 막대나 null을 싣는 네 이벤트. 주문은 명중 갈래가 따로라 아래에서 본다. */
const HIT_OR_NULL = [
  ['combat:attacked', attacked],
  ['combat:pvpAttacked', pvpAttacked],
  ['combat:round의 counter', countered],
  ['skill:meleeResult 차기', melee('kick')],
] as const

describe('targetHealth — 공격한 사람의 결과', () => {
  it.each(HIT_OR_NULL)('%s: 맞으면 막대가 있어야 한다', (_label, build) => {
    expect(accepts(build(true, { targetHealth: BAR }))).toBe(true)
    expect(accepts(build(true, { targetHealth: null }))).toBe(false)
    expect(accepts(build(true, {}))).toBe(false)
  })

  it.each(HIT_OR_NULL)('%s: 빗나가면 null이어야 한다', (_label, build) => {
    expect(accepts(build(false, { targetHealth: null }))).toBe(true)
    expect(accepts(build(false, { targetHealth: BAR }))).toBe(false)
    expect(accepts(build(false, {}))).toBe(false)
  })

  it.each(['backstab', 'bash', 'circle'])('%s는 성공해도 null이어야 한다', (skill) => {
    expect(accepts(melee(skill)(true, { targetHealth: null }))).toBe(true)
    expect(accepts(melee(skill)(true, { targetHealth: BAR }))).toBe(false)
  })

  it('magic:cast 명중은 막대가 있어야 하고 null을 받지 않는다', () => {
    expect(accepts(castHit({ targetHealth: BAR }))).toBe(true)
    expect(accepts(castHit({ targetHealth: null }))).toBe(false)
    expect(accepts(castHit({}))).toBe(false)
  })

  it.each([
    ['failed', { type: 'magic:cast', outcome: 'failed', spellName: '화염' }],
    [
      'self',
      { type: 'magic:cast', outcome: 'self', spellName: '화염', damage: 5, clampedToOne: false },
    ],
  ])('magic:cast %s에는 없는 필드다', (_label, event) => {
    expect(accepts(event)).toBe(true)
    expect(accepts({ ...event, targetHealth: BAR })).toBe(false)
    expect(accepts({ ...event, targetHealth: null })).toBe(false)
  })
})

const HITS = [
  ...HIT_OR_NULL.map(([label, build]) => [label, (health: Fields) => build(true, health)] as const),
  ['magic:cast 명중', castHit] as const,
]

describe('targetHealth — 막대의 값', () => {
  it.each(HITS)('%s: 빈 막대와 가득 찬 막대를 받고 어긋난 값을 거부한다', (_label, build) => {
    const bar = (over: Fields) => build({ targetHealth: { ...BAR, ...over } })
    expect(accepts(bar({ cells: 0, tier: 'red' }))).toBe(true)
    expect(accepts(bar({ cells: 15, tier: 'cyan' }))).toBe(true)

    for (const cells of [-1, 16, 1.5]) expect(accepts(bar({ cells })), `${cells}칸`).toBe(false)
    expect(accepts(bar({ tier: 'blue' }))).toBe(false)
    // 체력 숫자는 와이어에 싣지 않는다 — strict가 막는다.
    expect(accepts(bar({ hpcur: 80 }))).toBe(false)
  })
})

describe('targetHealth — 피해자와 구경꾼의 이벤트에는 없는 필드다', () => {
  const NOT_FOR_ATTACKER: ReadonlyArray<readonly [string, (health: Fields) => Fields]> = [
    [
      'combat:round의 received 근접',
      (health) =>
        round({ received: { kind: 'melee', ...strike(true), expDrained: null, ...health } }),
    ],
    [
      'combat:round의 received 시전',
      (health) => round({ received: { kind: 'cast', damage: 5, ...health } }),
    ],
    [
      'combat:observed',
      (health) => ({
        type: 'combat:observed',
        attacker: PLAYER,
        targetInstanceId: '3001:c7',
        targetName: '고블린',
        ...judgement(true),
        ...health,
      }),
    ],
    [
      'combat:pvpReceived',
      (health) => ({
        type: 'combat:pvpReceived',
        attacker: PLAYER,
        ...judgement(true),
        ...health,
      }),
    ],
    [
      'combat:pvpObserved',
      (health) => ({
        type: 'combat:pvpObserved',
        attacker: PLAYER,
        target: OTHER,
        ...judgement(true),
        ...health,
      }),
    ],
    [
      'skill:meleeReceived',
      (health) => ({
        type: 'skill:meleeReceived',
        skill: 'kick',
        attacker: PLAYER,
        attackerMale: true,
        succeeded: true,
        damage: 5,
        died: false,
        ...health,
      }),
    ],
    [
      'skill:meleeObserved',
      (health) => ({
        type: 'skill:meleeObserved',
        skill: 'kick',
        actor: PLAYER,
        actorMale: true,
        target: CREATURE,
        succeeded: true,
        died: false,
        ...health,
      }),
    ],
    [
      'magic:observed',
      (health) => ({
        type: 'magic:observed',
        actor: PLAYER,
        spellName: '화염',
        target: { kind: 'creature', name: '고블린' },
        killed: false,
        ...health,
      }),
    ],
    [
      'magic:pvpReceived',
      (health) => ({
        type: 'magic:pvpReceived',
        actor: PLAYER,
        spellName: '화염',
        damage: 5,
        died: false,
        ...health,
      }),
    ],
    [
      'magic:pvpObserved',
      (health) => ({
        type: 'magic:pvpObserved',
        actor: PLAYER,
        target: OTHER,
        spellName: '화염',
        died: false,
        ...health,
      }),
    ],
  ]

  it.each(NOT_FOR_ATTACKER)('%s', (_label, build) => {
    expect(accepts(build({}))).toBe(true)
    expect(accepts(build({ targetHealth: BAR }))).toBe(false)
    expect(accepts(build({ targetHealth: null }))).toBe(false)
  })
})
