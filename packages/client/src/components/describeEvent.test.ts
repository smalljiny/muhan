import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ServerEvent, SupportEffect, SupportTarget } from 'shared'

import { makeRoom, roomEvent } from '../test/roomFixtures.testutil'
import { describeEvent } from './describeEvent'

describe('describeEvent', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('summarizes world:room as "<room name> (#<roomId>)"', () => {
    expect(describeEvent(roomEvent(makeRoom()))).toBe('무한의 광장 (#1)')
  })

  it('keeps the roomId suffix when the room name is empty', () => {
    expect(describeEvent(roomEvent(makeRoom({ name: '', roomId: 5 })))).toBe(' (#5)')
  })

  it('renders the blind lines instead of "<name> (#id)" for an obscured blind world:room', () => {
    const event = roomEvent(makeRoom({ name: '', obscured: 'blind' }))
    expect(describeEvent(event)).toBe(
      '당신은 눈이 멀어 아무것도 볼 수 없습니다.\n너무 어두워서 볼 수가 없습니다.',
    )
  })

  it('renders the dark line for an obscured dark world:room', () => {
    const event = roomEvent(makeRoom({ name: '', obscured: 'dark' }))
    expect(describeEvent(event)).toBe('너무 어두워서 볼 수가 없습니다.')
  })

  it('renders other event types as their raw JSON', () => {
    const event: ServerEvent = { type: 'debug:echo:result', text: '퐁' }

    expect(describeEvent(event)).toBe(JSON.stringify(event))
  })

  it('does not serialize a world:room event', () => {
    const event = roomEvent(makeRoom())
    const other: ServerEvent = { type: 'debug:echo:result', text: '퐁' }
    const spy = vi.spyOn(JSON, 'stringify')

    describeEvent(event)
    describeEvent(other)

    expect(spy.mock.calls.filter(([arg]) => arg === event)).toHaveLength(0)
    // 양성 대조: spy가 실제로 호출을 잡고 있음을 같은 테스트에서 확인한다.
    expect(spy.mock.calls.filter(([arg]) => arg === other)).toHaveLength(1)
  })
})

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

  it('renders "고블린이(가) 당신을 공격합니다." when the target is self', () => {
    expect(describeEvent(AGGRO, 'c1')).toBe('고블린이(가) 당신을 공격합니다.')
  })

  it('renders "고블린이(가) 개발전사을(를) 공격합니다." when the target is another player', () => {
    expect(describeEvent(AGGRO, 'c2')).toBe('고블린이(가) 개발전사을(를) 공격합니다.')
  })

  it('renders the other-player sentence when selfCharacterId is omitted', () => {
    expect(describeEvent(AGGRO)).toBe('고블린이(가) 개발전사을(를) 공격합니다.')
  })

  it('renders the other-player sentence when selfCharacterId is null', () => {
    expect(describeEvent(AGGRO, null)).toBe('고블린이(가) 개발전사을(를) 공격합니다.')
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

describe('describeEvent item events', () => {
  const GOT_GOLD: ServerEvent = { type: 'item:gotGold', name: '37냥', amount: 37, gold: 537 }
  const OBSERVED: ServerEvent = {
    type: 'item:observed',
    actor: { characterId: 'c2', name: '무한도사' },
    action: 'get',
    itemNames: ['37냥'],
    containerName: null,
    amount: null,
    wearflag: null,
  }

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('renders item:gotGold as the pickup sentence followed by the new gold total', () => {
    expect(describeEvent(GOT_GOLD)).toBe(
      '당신은 37냥을(를) 줍습니다. 당신은 이제 537냥을 갖고 있습니다.',
    )
  })

  it('renders item:observed as "<actor>이(가) <item>을(를) 줍습니다."', () => {
    expect(describeEvent(OBSERVED)).toBe('무한도사이(가) 37냥을(를) 줍습니다.')
  })

  it('renders item:observed the same way even when the actor is self', () => {
    expect(describeEvent(OBSERVED, 'c2')).toBe('무한도사이(가) 37냥을(를) 줍습니다.')
  })

  it('keeps both item summaries on a single line', () => {
    expect(describeEvent(GOT_GOLD)).not.toMatch(/[\r\n]/)
    expect(describeEvent(OBSERVED)).not.toMatch(/[\r\n]/)
  })

  it('does not serialize item events', () => {
    const other: ServerEvent = { type: 'debug:echo:result', text: '퐁' }
    const spy = vi.spyOn(JSON, 'stringify')

    describeEvent(GOT_GOLD)
    describeEvent(OBSERVED)
    describeEvent(other)

    expect(spy.mock.calls.filter(([arg]) => arg === GOT_GOLD || arg === OBSERVED)).toHaveLength(0)
    // 양성 대조: spy가 실제로 호출을 잡고 있음을 같은 테스트에서 확인한다.
    expect(spy.mock.calls.filter(([arg]) => arg === other)).toHaveLength(1)
  })
})

describe('describeEvent magic events', () => {
  type MagicCastEvent = Extract<ServerEvent, { type: 'magic:cast' }>
  type MagicObservedEvent = Extract<ServerEvent, { type: 'magic:observed' }>

  const ACTOR = { characterId: 'c2', name: '무한도사' }

  function hit(killed: boolean): MagicCastEvent {
    return {
      type: 'magic:cast',
      outcome: 'hit',
      spellName: '화염',
      targetName: '고블린',
      damage: 12,
      killed,
    }
  }

  function self(clampedToOne: boolean): MagicCastEvent {
    return { type: 'magic:cast', outcome: 'self', spellName: '화염', damage: 7, clampedToOne }
  }

  function observedCreature(killed: boolean): MagicObservedEvent {
    return {
      type: 'magic:observed',
      actor: ACTOR,
      spellName: '화염',
      target: { kind: 'creature', name: '고블린' },
      killed,
    }
  }

  const OBSERVED_SELF: MagicObservedEvent = {
    type: 'magic:observed',
    actor: ACTOR,
    spellName: '화염',
    target: { kind: 'self' },
  }

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('renders a magic:cast hit as the cast sentence followed by the damage sentence', () => {
    expect(describeEvent(hit(false))).toBe(
      '당신은 화염 주문을 고블린에게 걸었습니다. 주문이 12만큼의 피해를 주었습니다.',
    )
  })

  it('appends the kill sentence to a killing magic:cast hit', () => {
    expect(describeEvent(hit(true))).toBe(
      '당신은 화염 주문을 고블린에게 걸었습니다. 주문이 12만큼의 피해를 주었습니다. ' +
        '당신은 고블린을(를) 죽였습니다.',
    )
  })

  it('renders a magic:cast self as the self-cast sentence followed by the damage sentence', () => {
    expect(describeEvent(self(false))).toBe(
      '당신은 화염 주문을 자신에게 겁니다. 주술이 7만큼의 피해를 주었습니다.',
    )
  })

  it('appends the clamp sentence when a self cast stopped at 1 HP', () => {
    expect(describeEvent(self(true))).toBe(
      '당신은 화염 주문을 자신에게 겁니다. 주술이 7만큼의 피해를 주었습니다. ' +
        '!! 좋아요.. 죽을려면 무슨짓을 못하겠어요. !!',
    )
  })

  it('renders a failed magic:cast as the spell-fail sentence', () => {
    expect(describeEvent({ type: 'magic:cast', outcome: 'failed', spellName: '화염' })).toBe(
      '당신의 주문이 실패했습니다.',
    )
  })

  it('renders a mage-only magic:cast as the mage-only sentence', () => {
    expect(describeEvent({ type: 'magic:cast', outcome: 'mage-only', spellName: '지옥불' })).toBe(
      '도술사만이 쓸 수 있는 마법입니다.',
    )
  })

  it('renders magic:observed on a creature as "<actor>이(가) <spell> 주문을 <name>에게 외웁니다."', () => {
    expect(describeEvent(observedCreature(false))).toBe(
      '무한도사이(가) 화염 주문을 고블린에게 외웁니다.',
    )
  })

  it('appends the kill sentence to a killing magic:observed on a creature', () => {
    expect(describeEvent(observedCreature(true))).toBe(
      '무한도사이(가) 화염 주문을 고블린에게 외웁니다. 무한도사이(가) 고블린을(를) 죽여버렸습니다.',
    )
  })

  it('renders magic:observed on self as "<actor>이(가) <spell> 주술을 자신에게 걸고 있습니다."', () => {
    expect(describeEvent(OBSERVED_SELF)).toBe('무한도사이(가) 화염 주술을 자신에게 걸고 있습니다.')
  })

  it('falls back to raw JSON for a magic:observed that violates the killed invariant', () => {
    // 스키마 refine이 막는 형태라 와이어로는 오지 않는다 — 정확한 판별 타입으로 좁히지 못하면 원시 JSON을 쓴다.
    const selfWithKilled: ServerEvent = { ...OBSERVED_SELF, killed: true }
    const { killed: _killed, ...creatureWithoutKilled } = observedCreature(false)
    expect(describeEvent(selfWithKilled)).toBe(JSON.stringify(selfWithKilled))
    expect(describeEvent(creatureWithoutKilled)).toBe(JSON.stringify(creatureWithoutKilled))
  })

  const MAGIC_EVENTS: readonly ServerEvent[] = [
    hit(true),
    self(true),
    observedCreature(true),
    OBSERVED_SELF,
  ]

  it('keeps every magic summary on a single line', () => {
    for (const event of MAGIC_EVENTS) {
      expect(describeEvent(event)).not.toMatch(/[\r\n]/)
    }
  })

  it('does not serialize magic events', () => {
    const magicEvents = MAGIC_EVENTS
    const other: ServerEvent = { type: 'debug:echo:result', text: '퐁' }
    const spy = vi.spyOn(JSON, 'stringify')

    magicEvents.forEach((event) => describeEvent(event))
    describeEvent(other)

    expect(spy.mock.calls.filter(([arg]) => magicEvents.includes(arg as ServerEvent))).toHaveLength(
      0,
    )
    // 양성 대조: spy가 실제로 호출을 잡고 있음을 같은 테스트에서 확인한다.
    expect(spy.mock.calls.filter(([arg]) => arg === other)).toHaveLength(1)
  })
})

describe('describeEvent inventory events', () => {
  type InventorySnapshot = Extract<ServerEvent, { type: 'inventory:snapshot' }>
  type Item = InventorySnapshot['items'][number]

  function item(name: string, overrides: Partial<Item> = {}): Item {
    return { id: `obj-${name}`, name, equipped: false, slot: null, ...overrides }
  }

  function snapshot(reason: InventorySnapshot['reason'], items: Item[]): InventorySnapshot {
    return { type: 'inventory:snapshot', reason, items }
  }

  it('lists carried items comma-separated with adjacent same names grouped as "<name> N개"', () => {
    expect(describeEvent(snapshot('list', [item('A'), item('B'), item('B')]))).toBe(
      '소지품: A, B 2개.',
    )
  })

  it('groups only adjacent same names (non-adjacent duplicates stay separate)', () => {
    expect(
      describeEvent(snapshot('list', [item('A'), item('B'), item('A'), item('A'), item('A')])),
    ).toBe('소지품: A, B, A 3개.')
  })

  it('excludes equipped items from the list', () => {
    const event = snapshot('list', [
      item('갑옷', { equipped: true, slot: 1 }),
      item('단검'),
      item('갑옷'),
    ])
    expect(describeEvent(event)).toBe('소지품: 단검, 갑옷.')
  })

  it('groups items across an equipped item that was excluded in between', () => {
    const event = snapshot('list', [
      item('단검'),
      item('갑옷', { equipped: true, slot: 1 }),
      item('단검'),
    ])
    expect(describeEvent(event)).toBe('소지품: 단검 2개.')
  })

  it('renders "소지품: 없음." when the inventory is empty', () => {
    expect(describeEvent(snapshot('list', []))).toBe('소지품: 없음.')
  })

  it('renders "소지품: 없음." when every item is equipped', () => {
    expect(describeEvent(snapshot('list', [item('갑옷', { equipped: true, slot: 1 })]))).toBe(
      '소지품: 없음.',
    )
  })

  it('returns null for an entry snapshot (state sync only, no log line)', () => {
    expect(describeEvent(snapshot('entry', [item('A')]))).toBeNull()
    expect(describeEvent(snapshot('entry', []))).toBeNull()
  })

  it('사망 스냅샷은 "당신은 죽으면서 몇가지 물건을 떨어뜨렸습니다."를 쓴다', () => {
    const event = snapshot('death', [item('단검'), item('갑옷', { equipped: true, slot: 1 })])
    expect(describeEvent(event)).toBe('당신은 죽으면서 몇가지 물건을 떨어뜨렸습니다.')
  })

  it('사망 스냅샷은 소지품이 비어도 같은 문구를 쓴다', () => {
    // 오라클은 낙하 여부와 무관하게 무조건 출력한다 — 빈 소지품도 같은 문구다.
    expect(describeEvent(snapshot('death', []))).toBe(
      '당신은 죽으면서 몇가지 물건을 떨어뜨렸습니다.',
    )
  })

  it('renders item:got as "당신은 <itemName>을(를) 줍습니다."', () => {
    expect(describeEvent({ type: 'item:got', itemName: '단검' })).toBe(
      '당신은 단검을(를) 줍습니다.',
    )
  })

  it('renders inventory:added with the default raw JSON display', () => {
    const event: ServerEvent = { type: 'inventory:added', item: item('단검'), index: 0 }
    expect(describeEvent(event)).toBe(JSON.stringify(event))
  })
})

describe('describeEvent support spell events', () => {
  type MagicCastEvent = Extract<ServerEvent, { type: 'magic:cast' }>

  const ACTOR = { characterId: 'c2', name: '무한도사' }

  function restored(target: SupportTarget, effect: SupportEffect): MagicCastEvent {
    return { type: 'magic:cast', outcome: 'restored', spellName: '회복', target, effect }
  }

  function received(effect: SupportEffect): ServerEvent {
    return { type: 'magic:received', actor: ACTOR, spellName: '회복', effect }
  }

  // 효과 문장 E(effect) — 계획 결정 P3 문구.
  const EFFECTS: ReadonlyArray<readonly [string, SupportEffect, string]> = [
    ['heal', { kind: 'heal', amount: 12 }, '체력이 12만큼 회복되었습니다.'],
    ['fullHeal', { kind: 'fullHeal' }, '체력이 모두 회복되었습니다.'],
    [
      'restore (mana restored)',
      { kind: 'restore', amount: 30, manaRestored: true },
      '체력이 30만큼 회복되었습니다. 도력이 모두 회복되었습니다.',
    ],
    [
      'restore (mana not restored)',
      { kind: 'restore', amount: 30, manaRestored: false },
      '체력이 30만큼 회복되었습니다.',
    ],
    ['cure poison', { kind: 'cure', status: 'poison' }, '독이 해독되었습니다.'],
    ['cure disease', { kind: 'cure', status: 'disease' }, '병이 치료되었습니다.'],
    ['cure blind', { kind: 'cure', status: 'blind' }, '눈이 다시 보입니다.'],
  ]

  const TARGETS: ReadonlyArray<readonly [string, SupportTarget, string]> = [
    ['self', { kind: 'self' }, '자신에게'],
    ['player', { kind: 'player', name: '테스토스' }, '테스토스에게'],
    ['room', { kind: 'room' }, '방 안의 모두에게'],
  ]

  const RESTORED_CASES = TARGETS.flatMap(([targetLabel, target, targetText]) =>
    EFFECTS.map(
      ([effectLabel, effect, effectText]) =>
        [
          targetLabel,
          effectLabel,
          target,
          effect,
          `당신은 회복 주문을 ${targetText} 걸었습니다. ${effectText}`,
        ] as const,
    ),
  )

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it.each(RESTORED_CASES)(
    'renders a restored magic:cast on %s with %s as the cast sentence followed by the effect sentence',
    (_targetLabel, _effectLabel, target, effect, expected) => {
      expect(describeEvent(restored(target, effect))).toBe(expected)
    },
  )

  it.each(EFFECTS)(
    'renders magic:received with %s as "<actor>이(가) 당신에게 <spell> 주문을 걸었습니다. <effect>"',
    (_label, effect, effectText) => {
      expect(describeEvent(received(effect))).toBe(
        `무한도사이(가) 당신에게 회복 주문을 걸었습니다. ${effectText}`,
      )
    },
  )

  it('renders magic:observed on a player as "<actor>이(가) <spell> 주문을 <name>에게 외웁니다." without a kill sentence', () => {
    expect(
      describeEvent({
        type: 'magic:observed',
        actor: ACTOR,
        spellName: '회복',
        target: { kind: 'player', name: '테스토스' },
      }),
    ).toBe('무한도사이(가) 회복 주문을 테스토스에게 외웁니다.')
  })

  it('falls back to raw JSON for a magic:observed on a player that carries killed', () => {
    const playerWithKilled: ServerEvent = {
      type: 'magic:observed',
      actor: ACTOR,
      spellName: '회복',
      target: { kind: 'player', name: '테스토스' },
      killed: false,
    }
    expect(describeEvent(playerWithKilled)).toBe(JSON.stringify(playerWithKilled))
  })

  it('keeps every support summary on a single line and does not serialize it', () => {
    const events: readonly ServerEvent[] = [
      ...RESTORED_CASES.map(([, , target, effect]) => restored(target, effect)),
      ...EFFECTS.map(([, effect]) => received(effect)),
    ]
    const spy = vi.spyOn(JSON, 'stringify')
    for (const event of events) {
      expect(describeEvent(event)).not.toMatch(/[\r\n]/)
    }
    expect(spy.mock.calls.filter(([arg]) => events.includes(arg as ServerEvent))).toHaveLength(0)
  })
})

describe('describeEvent chat:said', () => {
  type ChatSaidEvent = Extract<ServerEvent, { type: 'chat:said' }>

  function chatSaid(overrides: Partial<ChatSaidEvent> = {}): ChatSaidEvent {
    return {
      type: 'chat:said',
      channel: 'say',
      speakerCharacterId: 'c2',
      speakerName: '가람',
      text: '안녕',
      ...overrides,
    }
  }

  it('summarizes the say channel as "[말] <speakerName>: <text>"', () => {
    expect(describeEvent(chatSaid())).toBe('[말] 가람: 안녕')
  })

  it.each([
    ['yell', '외침'],
    ['broadcast', '잡담'],
    ['pose', '표현'],
  ] as const)('prefixes the %s channel with its Korean label %s', (channel, label) => {
    expect(describeEvent(chatSaid({ channel, text: '모두 들어라' }))).toBe(
      `[${label}] 가람: 모두 들어라`,
    )
  })

  it('renders the summary for the speaker too (self speech is not distinguished)', () => {
    expect(describeEvent(chatSaid({ speakerCharacterId: 'c1' }), 'c1')).toBe('[말] 가람: 안녕')
  })
})

describe('describeEvent stealth events', () => {
  const actor = { characterId: 'c2', name: '가람' }

  it.each([
    [true, '당신은 애써 숨어보려고 합니다. 당신은 성공적으로 숨었습니다.'],
    [false, '당신은 애써 숨어보려고 합니다.'],
  ] as const)('renders world:hid{succeeded:%s} with the oracle sentences', (succeeded, line) => {
    expect(describeEvent({ type: 'world:hid', succeeded })).toBe(line)
  })

  it.each([
    [true, '가람이(가) 그림자 사이로 숨었습니다.'],
    [false, '가람이(가) 애써 숨어보려고 합니다.'],
  ] as const)(
    'renders world:hideObserved{succeeded:%s} from actor.name alone',
    (succeeded, line) => {
      expect(describeEvent({ type: 'world:hideObserved', actor, succeeded })).toBe(line)
    },
  )

  it('renders world:stealthFailed with the oracle sentence', () => {
    expect(describeEvent({ type: 'world:stealthFailed' })).toBe(
      '당신은 은신술을 사용하는데 실패하였습니다.',
    )
  })
})

describe('describeEvent fall events', () => {
  const actor = { characterId: 'c2', name: '가람' }

  it.each([
    [{ kind: 'hurt', damage: 7 }, '당신은 구덩이에 떨어져서 7 만큼의 상처를 입었습니다'],
    [{ kind: 'died' }, '당신은 죽음이 다가오는것같은 느낌이 듭니다.'],
  ] as const)('renders world:fell %o with the oracle sentence', (outcome, line) => {
    expect(describeEvent({ type: 'world:fell', outcome })).toBe(line)
  })

  it.each([
    [false, '가람이(가) 구덩이에 떨어졌습니다.'],
    [true, '가람이(가) 구덩이에 떨어져서 죽었습니다.'],
  ] as const)('renders world:fellObserved{died:%s} from actor.name alone', (died, line) => {
    expect(describeEvent({ type: 'world:fellObserved', actor, died })).toBe(line)
  })
})

describe('describeEvent up-damage events', () => {
  const actor = { characterId: 'c2', name: '가람' }

  it.each([
    [
      true,
      '당신은 자신의 혈도를 짚으며 몸의 잠력을 격발시킵니다. 온몸으로 기가 퍼져나가는것을 느낍니다.',
    ],
    [false, '힘을 격발시키는데 실패했습니다.'],
  ] as const)(
    'renders combat:upDmgResult{succeeded:%s} with the oracle sentences',
    (succeeded, line) => {
      expect(describeEvent({ type: 'combat:upDmgResult', succeeded })).toBe(line)
    },
  )

  it.each([
    [true, '가람이(가) 자신의 혈도를 짚으며 힘을 끌어들입니다.'],
    [false, '가람이(가) 잠력격발을 시도합니다.'],
  ] as const)(
    'renders combat:upDmgObserved{succeeded:%s} from actor.name alone',
    (succeeded, line) => {
      expect(describeEvent({ type: 'combat:upDmgObserved', actor, succeeded })).toBe(line)
    },
  )

  it('renders combat:upDmgExpired with the oracle sentence', () => {
    expect(describeEvent({ type: 'combat:upDmgExpired' })).toBe('당신의 기가 빠져나갑니다.')
  })

  it('does not serialize up-damage events', () => {
    const events: ServerEvent[] = [
      { type: 'combat:upDmgResult', succeeded: true },
      { type: 'combat:upDmgResult', succeeded: false },
      { type: 'combat:upDmgObserved', actor, succeeded: true },
      { type: 'combat:upDmgExpired' },
    ]
    const spy = vi.spyOn(JSON, 'stringify')

    for (const event of events) {
      expect(describeEvent(event)).not.toMatch(/[\r\n]/)
    }
    expect(spy.mock.calls.filter(([arg]) => events.includes(arg as ServerEvent))).toHaveLength(0)
    spy.mockRestore()
  })
})

describe('describeEvent teach events', () => {
  it('renders the three teach result events as oracle sentences, not raw JSON', () => {
    const events: ServerEvent[] = [
      { type: 'progress:taught', targetName: '철수', spellNo: 3, spellName: '회복' },
      {
        type: 'progress:learned',
        teacherName: '무한도사',
        spellNo: 3,
        spellName: '회복',
        spells: Array.from({ length: 16 }, () => 0),
      },
      {
        type: 'progress:teachObserved',
        teacherName: '무한도사',
        targetName: '철수',
        spellName: '회복',
      },
    ]

    for (const event of events) {
      const text = describeEvent(event)
      expect(text).not.toBe(JSON.stringify(event))
      expect(text).toContain('회복 주술')
      expect(text).not.toMatch(/[\r\n]/)
    }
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
