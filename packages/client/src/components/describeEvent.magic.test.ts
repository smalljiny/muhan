// describeEvent 마법 이벤트 문구 — magic:cast·magic:observed와 지원 주문.
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ServerEvent, SupportEffect, SupportTarget } from 'shared'

import { unworded } from '../test/serverEventSamples.testutil'
import { describeEvent } from './describeEvent'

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
      targetHealth: { cells: 8, tier: 'yellow' },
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
        '당신은 고블린을 죽였습니다.',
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

  it('renders magic:observed on a creature as "<actor>이/가 <spell> 주문을 <name>에게 외웁니다."', () => {
    expect(describeEvent(observedCreature(false))).toBe(
      '무한도사가 화염 주문을 고블린에게 외웁니다.',
    )
  })

  it('appends the kill sentence to a killing magic:observed on a creature', () => {
    expect(describeEvent(observedCreature(true))).toBe(
      '무한도사가 화염 주문을 고블린에게 외웁니다. 무한도사가 고블린을 죽여버렸습니다.',
    )
  })

  it('renders magic:observed on self as "<actor>이/가 <spell> 주술을 자신에게 걸고 있습니다."', () => {
    expect(describeEvent(OBSERVED_SELF)).toBe('무한도사가 화염 주술을 자신에게 걸고 있습니다.')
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
    const other = unworded()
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
    'renders magic:received with %s as "<actor>이/가 당신에게 <spell> 주문을 걸었습니다. <effect>"',
    (_label, effect, effectText) => {
      expect(describeEvent(received(effect))).toBe(
        `무한도사가 당신에게 회복 주문을 걸었습니다. ${effectText}`,
      )
    },
  )

  it('renders magic:observed on a player as "<actor>이/가 <spell> 주문을 <name>에게 외웁니다." without a kill sentence', () => {
    expect(
      describeEvent({
        type: 'magic:observed',
        actor: ACTOR,
        spellName: '회복',
        target: { kind: 'player', name: '테스토스' },
      }),
    ).toBe('무한도사가 회복 주문을 테스토스에게 외웁니다.')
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
