// describeEvent 전투 이벤트 문구 — combat:round·observed·aggro·flee와 PvP 세 시점.
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ServerEvent } from 'shared'

import { describeEvent } from './describeEvent'

describe('describeEvent combat:round', () => {
  type CombatRoundEvent = Extract<ServerEvent, { type: 'combat:round' }>

  // 기본값은 아무 세그먼트도 붙지 않는 라운드다 — 각 케이스가 검증할 필드만 덮어쓴다.
  function roundEvent(overrides: Partial<Omit<CombatRoundEvent, 'type'>> = {}): CombatRoundEvent {
    return {
      type: 'combat:round',
      creatureInstanceId: 'm1',
      creatureName: '고블린',
      received: null,
      counter: null,
      monsterDied: false,
      youDied: false,
      ...overrides,
    }
  }

  const MELEE = {
    kind: 'melee',
    hit: true,
    damage: 12,
    critical: false,
    fumble: false,
    expDrained: null,
  } as const
  const COUNTER = { hit: true, damage: 5, critical: false, fumble: false } as const

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('renders the full example "[전투] 고블린 · 피격 12 · 반격 5 · 처치"', () => {
    const event = roundEvent({ received: MELEE, counter: COUNTER, monsterDied: true })

    expect(describeEvent(event)).toBe('[전투] 고블린 · 피격 12 · 반격 5 · 처치')
  })

  it('renders only the header when every segment is absent', () => {
    expect(describeEvent(roundEvent())).toBe('[전투] 고블린')
  })

  it.each([
    ['melee hit', MELEE, '[전투] 고블린 · 피격 12'],
    ['melee critical hit', { ...MELEE, critical: true }, '[전투] 고블린 · 피격 12 치명'],
    ['melee miss', { ...MELEE, hit: false, damage: 0 }, '[전투] 고블린 · 피격 빗나감'],
    ['cast', { kind: 'cast', damage: 7 } as const, '[전투] 고블린 · 주문 7'],
    ['cast without damage', { kind: 'cast', damage: 0 } as const, '[전투] 고블린 · 주문 0'],
  ] as const)('renders received %s', (_label, received, expected) => {
    expect(describeEvent(roundEvent({ received }))).toBe(expected)
  })

  it.each([
    ['hit', COUNTER, '[전투] 고블린 · 반격 5'],
    ['fumble', { ...COUNTER, hit: false, damage: 0, fumble: true }, '[전투] 고블린 · 반격 불발'],
    ['miss', { ...COUNTER, hit: false, damage: 0 }, '[전투] 고블린 · 반격 빗나감'],
  ] as const)('renders counter %s', (_label, counter, expected) => {
    expect(describeEvent(roundEvent({ counter }))).toBe(expected)
  })

  it('renders youDied as "사망"', () => {
    expect(describeEvent(roundEvent({ received: MELEE, youDied: true }))).toBe(
      '[전투] 고블린 · 피격 12 · 사망',
    )
  })

  it('renders both deaths in the order 처치 then 사망', () => {
    expect(describeEvent(roundEvent({ monsterDied: true, youDied: true }))).toBe(
      '[전투] 고블린 · 처치 · 사망',
    )
  })

  it('does not serialize a combat:round event', () => {
    const event = roundEvent({ received: MELEE, counter: COUNTER })
    const other: ServerEvent = { type: 'debug:echo:result', text: '퐁' }
    const spy = vi.spyOn(JSON, 'stringify')

    describeEvent(event)
    describeEvent(other)

    expect(spy.mock.calls.filter(([arg]) => arg === event)).toHaveLength(0)
    // 양성 대조: spy가 실제로 호출을 잡고 있음을 같은 테스트에서 확인한다.
    expect(spy.mock.calls.filter(([arg]) => arg === other)).toHaveLength(1)
  })
})

describe('describeEvent combat:observed', () => {
  type CombatObservedEvent = Extract<ServerEvent, { type: 'combat:observed' }>
  type WireAttack = CombatObservedEvent['attacks'][number]

  // 명중 타격 1건 — 각 케이스가 검증할 필드만 덮어쓴다.
  const ATTACK: WireAttack = {
    hit: true,
    damage: 12,
    critical: false,
    fumble: false,
    durabilityHit: false,
    weaponDropped: false,
  }
  const MISS: WireAttack = { ...ATTACK, hit: false, damage: 0 }

  // 기본값은 처치 없는 단일 명중이다 — 각 케이스가 검증할 필드만 덮어쓴다.
  function observedEvent(
    overrides: Partial<Omit<CombatObservedEvent, 'type'>> = {},
  ): CombatObservedEvent {
    return {
      type: 'combat:observed',
      attacker: { characterId: 'char-1', name: '갑돌' },
      targetInstanceId: '3001:c7',
      targetName: '고블린',
      hit: true,
      damage: 12,
      critical: false,
      died: false,
      attacks: [ATTACK],
      ...overrides,
    }
  }

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('renders a hit as "[전투] 갑돌 → 고블린 · 피해 12"', () => {
    expect(describeEvent(observedEvent())).toBe('[전투] 갑돌 → 고블린 · 피해 12')
  })

  it('renders a critical hit as "피해 12 치명"', () => {
    const event = observedEvent({ critical: true, attacks: [{ ...ATTACK, critical: true }] })

    expect(describeEvent(event)).toBe('[전투] 갑돌 → 고블린 · 피해 12 치명')
  })

  it('renders "빗나감" when every attack missed', () => {
    const event = observedEvent({ hit: false, damage: 0, attacks: [MISS, MISS] })

    expect(describeEvent(event)).toBe('[전투] 갑돌 → 고블린 · 빗나감')
  })

  it('appends "무기 떨굼" when any attack has weaponDropped', () => {
    const event = observedEvent({
      hit: false,
      damage: 0,
      attacks: [MISS, { ...MISS, fumble: true, weaponDropped: true }],
    })

    expect(describeEvent(event)).toBe('[전투] 갑돌 → 고블린 · 빗나감 · 무기 떨굼')
  })

  it('appends "처치" when the target died', () => {
    expect(describeEvent(observedEvent({ died: true }))).toBe(
      '[전투] 갑돌 → 고블린 · 피해 12 · 처치',
    )
  })

  it('combines critical and kill as "[전투] 갑돌 → 고블린 · 피해 12 치명 · 처치"', () => {
    const event = observedEvent({
      critical: true,
      died: true,
      attacks: [{ ...ATTACK, critical: true }],
    })

    expect(describeEvent(event)).toBe('[전투] 갑돌 → 고블린 · 피해 12 치명 · 처치')
  })

  it('ignores durabilityHit — no segment is added', () => {
    const event = observedEvent({ attacks: [{ ...ATTACK, durabilityHit: true }] })

    expect(describeEvent(event)).toBe('[전투] 갑돌 → 고블린 · 피해 12')
  })

  it('does not serialize a combat:observed event', () => {
    const event = observedEvent({ died: true })
    const other: ServerEvent = { type: 'debug:echo:result', text: '퐁' }
    const spy = vi.spyOn(JSON, 'stringify')

    describeEvent(event)
    describeEvent(other)

    expect(spy.mock.calls.filter(([arg]) => arg === event)).toHaveLength(0)
    // 양성 대조: spy가 실제로 호출을 잡고 있음을 같은 테스트에서 확인한다.
    expect(spy.mock.calls.filter(([arg]) => arg === other)).toHaveLength(1)
  })
})

describe('describeEvent combat:aggro', () => {
  type CombatAggroEvent = Extract<ServerEvent, { type: 'combat:aggro' }>

  // 고블린(3001:c7)이 개발전사(c1)를 선공하는 이벤트.
  const AGGRO: CombatAggroEvent = {
    type: 'combat:aggro',
    creature: { instanceId: '3001:c7', name: '고블린' },
    target: { characterId: 'c1', name: '개발전사' },
  }

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('renders "고블린이 당신을 공격합니다." when the target is self', () => {
    expect(describeEvent(AGGRO, 'c1')).toBe('고블린이 당신을 공격합니다.')
  })

  it('renders "고블린이 개발전사를 공격합니다." when the target is another player', () => {
    expect(describeEvent(AGGRO, 'c2')).toBe('고블린이 개발전사를 공격합니다.')
  })

  it('renders the other-player sentence when selfCharacterId is omitted', () => {
    expect(describeEvent(AGGRO)).toBe('고블린이 개발전사를 공격합니다.')
  })

  it('renders the other-player sentence when selfCharacterId is null', () => {
    expect(describeEvent(AGGRO, null)).toBe('고블린이 개발전사를 공격합니다.')
  })

  it('does not serialize a combat:aggro event', () => {
    const other: ServerEvent = { type: 'debug:echo:result', text: '퐁' }
    const spy = vi.spyOn(JSON, 'stringify')

    describeEvent(AGGRO, 'c1')
    describeEvent(other)

    expect(spy.mock.calls.filter(([arg]) => arg === AGGRO)).toHaveLength(0)
    // 양성 대조: spy가 실제로 호출을 잡고 있음을 같은 테스트에서 확인한다.
    expect(spy.mock.calls.filter(([arg]) => arg === other)).toHaveLength(1)
  })
})

describe('describeEvent combat:flee', () => {
  type CombatFleeEvent = Extract<ServerEvent, { type: 'combat:flee' }>
  type FleeOutcome = CombatFleeEvent['outcome']

  const FLED: FleeOutcome = { kind: 'fled', direction: '북' }
  const FAILED: FleeOutcome = { kind: 'failed' }
  const BOUNCED: FleeOutcome = { kind: 'bounced', reason: '어떤 힘에 의해 다시 되돌아 왔습니다.' }

  function flee(outcome: FleeOutcome, expLost = 0): CombatFleeEvent {
    return { type: 'combat:flee', outcome, expLost }
  }

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it.each([
    ['fled', FLED, '당신은 줄행랑을 칩니다.'],
    ['failed', FAILED, '당신은 겁에 질려 다리가 떨어지지 않습니다!'],
    ['bounced', BOUNCED, '어떤 힘에 의해 다시 되돌아 왔습니다.'],
  ] as const)(
    'renders a %s outcome without exp loss as its sentence alone',
    (_l, outcome, line) => {
      expect(describeEvent(flee(outcome))).toBe(line)
    },
  )

  it.each([
    ['fled', FLED, '당신은 줄행랑을 칩니다.'],
    ['failed', FAILED, '당신은 겁에 질려 다리가 떨어지지 않습니다!'],
    ['bounced', BOUNCED, '어떤 힘에 의해 다시 되돌아 왔습니다.'],
  ] as const)(
    'appends the exp loss sentence to a %s outcome when expLost > 0',
    (_l, outcome, line) => {
      expect(describeEvent(flee(outcome, 60))).toBe(
        `${line} 당신은 도망을 간 댓가로 60 만큼의 경험치를 잃었습니다.`,
      )
    },
  )

  it('does not serialize a combat:flee event', () => {
    const event = flee(FLED)
    const other: ServerEvent = { type: 'debug:echo:result', text: '퐁' }
    const spy = vi.spyOn(JSON, 'stringify')

    describeEvent(event)
    describeEvent(other)

    expect(spy.mock.calls.filter(([arg]) => arg === event)).toHaveLength(0)
    // 양성 대조: spy가 실제로 호출을 잡고 있음을 같은 테스트에서 확인한다.
    expect(spy.mock.calls.filter(([arg]) => arg === other)).toHaveLength(1)
  })
})

// PvP 세 시점 요약 — 기대값은 스펙 §3.8 표의 예시 문자열 그대로다(D17).
describe('describeEvent PvP events', () => {
  type PvpAttackedEvent = Extract<ServerEvent, { type: 'combat:pvpAttacked' }>
  type PvpReceivedEvent = Extract<ServerEvent, { type: 'combat:pvpReceived' }>
  type PvpObservedEvent = Extract<ServerEvent, { type: 'combat:pvpObserved' }>
  type WireAttack = PvpAttackedEvent['attacks'][number]

  const HIT: WireAttack = {
    hit: true,
    damage: 34,
    critical: true,
    fumble: false,
    durabilityHit: false,
    weaponDropped: false,
  }
  const FUMBLE_DROP: WireAttack = {
    ...HIT,
    hit: false,
    damage: 0,
    critical: false,
    fumble: true,
    weaponDropped: true,
  }
  const KILL: WireAttack = { ...HIT, damage: 12, critical: false }
  const CRITICAL = { hit: true, damage: 34, critical: true, died: false, attacks: [HIT] }
  const MISS = { hit: false, damage: 0, critical: false, died: false, attacks: [FUMBLE_DROP] }
  const LETHAL = { hit: true, damage: 12, critical: false, died: true, attacks: [KILL] }
  const HONG = { characterId: 'c-hong', name: '홍길동' }
  const LIM = { characterId: 'c-lim', name: '임꺽정' }

  function attacked(judgement: typeof CRITICAL, fumble = false): PvpAttackedEvent {
    return { type: 'combat:pvpAttacked', target: HONG, ...judgement, fumble }
  }
  function received(
    judgement: typeof CRITICAL,
    attacker: PvpReceivedEvent['attacker'] = LIM,
  ): PvpReceivedEvent {
    return { type: 'combat:pvpReceived', attacker, ...judgement }
  }
  function observed(judgement: typeof CRITICAL): PvpObservedEvent {
    return { type: 'combat:pvpObserved', attacker: LIM, target: HONG, ...judgement }
  }

  it('renders the attacker view with result, weapon drop, fumble and kill segments', () => {
    expect(describeEvent(attacked(CRITICAL))).toBe('[전투] 당신 → 홍길동 · 피해 34 치명')
    expect(describeEvent(attacked(MISS, true))).toBe(
      '[전투] 당신 → 홍길동 · 빗나감 · 무기 떨굼 · 실수',
    )
    expect(describeEvent(attacked(LETHAL))).toBe('[전투] 당신 → 홍길동 · 피해 12 · 처치')
  })

  it('renders the victim view with hit-received wording and death', () => {
    expect(describeEvent(received(CRITICAL))).toBe('[전투] 임꺽정 → 당신 · 피격 34 치명')
    const plainMiss = { ...MISS, attacks: [{ ...FUMBLE_DROP, weaponDropped: false }] }
    expect(describeEvent(received(plainMiss))).toBe('[전투] 임꺽정 → 당신 · 피격 빗나감')
    expect(describeEvent(received(LETHAL, null))).toBe('[전투] 누군가 → 당신 · 피격 12 · 사망')
  })

  it('omits "실수" for the victim even with a fumbled attack and shows weaponDropped', () => {
    expect(describeEvent(received(MISS))).toBe('[전투] 임꺽정 → 당신 · 피격 빗나감 · 무기 떨굼')
  })

  it('renders the observer view with result and kill segments', () => {
    expect(describeEvent(observed(CRITICAL))).toBe('[전투] 임꺽정 → 홍길동 · 피해 34 치명')
    expect(describeEvent(observed(LETHAL))).toBe('[전투] 임꺽정 → 홍길동 · 피해 12 · 처치')
  })

  it('renders a non-critical hit for the victim as "피격 <damage>"', () => {
    expect(describeEvent(received({ ...LETHAL, died: false }))).toBe(
      '[전투] 임꺽정 → 당신 · 피격 12',
    )
  })

  it('does not serialize PvP events', () => {
    const events = [attacked(CRITICAL), received(CRITICAL), observed(CRITICAL)]
    const spy = vi.spyOn(JSON, 'stringify')

    for (const event of events) describeEvent(event)

    const other: ServerEvent = { type: 'debug:echo:result', text: '퐁' }
    describeEvent(other)

    expect(spy.mock.calls.filter(([arg]) => events.some((event) => event === arg))).toHaveLength(0)
    // 양성 대조: spy가 실제로 호출을 잡고 있음을 같은 테스트에서 확인한다.
    expect(spy.mock.calls.filter(([arg]) => arg === other)).toHaveLength(1)
    spy.mockRestore()
  })
})
