import { describe, it, expect, vi } from 'vitest'
import { SPELL_NO, type ServerEvent } from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { assemblePlayerCombatState } from '../../combat/assemblePlayerCombatState.js'
import { FIGHTER } from '../../combat/constants.js'
import { maxRollRng } from '../../combat/dice.testutil.js'
import { ITEM_DELIVERIES, type ItemDelivery } from '../../magic/castContext.js'
import { actor, callsOfType, makeFragileCreature, makeToughCreature } from './attack.testutil.js'
import type { CastHarness } from './cast.testutil.js'
import {
  OSP,
  SPELL_NAME,
  TIER5_NAME,
  TIER5_OSP,
  caster,
  castSetup,
  makeGrowthCreature,
  magicCastOf,
  observer,
  statsOf,
} from './castHandler.testutil.js'
import { castUnveil } from './castUnveil.js'
import {
  executeOffensiveSpell,
  type OffensiveExecutionInput,
  type OffensiveTarget,
} from './executeOffensiveSpell.js'
import type { OffensiveSpellRef } from './offensiveSpellTypes.js'

/**
 * executeOffensiveSpell — ws 공격 시전 경로의 "게이트 뒤 실행부"(등록 → 실행 → 관찰자 통지 → 반영 → 응답)를
 * delivery를 받아 실행한다(magic1.c:894-1200 실행부). 대기시간(`nextCastAt`) 기록은 실행기 밖 CAST 래퍼 몫이라
 * 실행기는 어떤 경로에서도 대기시간을 건드리지 않는다. `succeeded`는 효과 성공(원본 반환 `n`: hit·self)이다.
 */

// 하네스 `setup`이 시드 조립 뒤 `vi.mocked(composeCharacterFlags).mockClear()`를 부르므로 실 구현 위임 spy가
// 있어야 한다(단정에는 쓰지 않는다).
vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

const SINVIS_KEY = String(SPELL_NO.SINVIS)

const DEFAULT_SPELL: OffensiveSpellRef = {
  spellNo: OSP.spellNo,
  osp: OSP,
  spellName: SPELL_NAME,
}
const TIER5_SPELL: OffensiveSpellRef = {
  spellNo: TIER5_OSP.spellNo,
  osp: TIER5_OSP,
  spellName: TIER5_NAME,
}

function creatureTarget(h: CastHarness): OffensiveTarget {
  const creature = h.room.creatures[0]
  if (creature === undefined) throw new Error('하네스 방에 몬스터가 없다')
  return { kind: 'creature', creature }
}

/** 하네스 시전자를 순수 조립한 투명 해제 입력 — 두 경로가 같은 조각을 쓴다. */
function unveilInputOf(h: CastHarness) {
  const live = h.liveRegistry.get(actor.characterId)
  if (live === undefined) throw new Error('시전자 라이브 엔트리가 없다')
  const flags = composeCharacterFlags(live.character, h.now)
  const state = assemblePlayerCombatState(live, flags, undefined)
  return { casterId: actor.characterId, live, flags, state, registered: undefined, now: h.now }
}

const common = (h: CastHarness, target: OffensiveTarget, spell: OffensiveSpellRef) => ({
  casterId: actor.characterId,
  room: h.room,
  now: h.now,
  correlationId: 'x1',
  spell,
  target,
})

/** 아이템 경로 입력 — 투명 해제는 실행기가 실행 직전에 한다. */
function itemInput(
  h: CastHarness,
  delivery: ItemDelivery,
  target: OffensiveTarget,
  spell: OffensiveSpellRef = DEFAULT_SPELL,
): OffensiveExecutionInput {
  return {
    ...common(h, target, spell),
    delivery,
    unveil: { kind: 'release-before-execute', input: unveilInputOf(h) },
  }
}

/**
 * CAST 경로 입력 — 호출자(CAST 래퍼)가 이미 투명을 푼 결과를 넘긴다. `charmList`를 주면 시전자 조립
 * 상태에 심는다(재조립 이월로 목록을 들고 온 시전자와 같다).
 */
function castInput(
  h: CastHarness,
  target: OffensiveTarget,
  spell: OffensiveSpellRef = DEFAULT_SPELL,
  charmList?: readonly string[],
): OffensiveExecutionInput {
  const base = unveilInputOf(h)
  const state = charmList === undefined ? base.state : { ...base.state, charmList }
  const result = castUnveil(h.deps, { ...base, state, cause: 'offensive' })
  return { ...common(h, target, spell), delivery: 'cast', unveil: { kind: 'released', result } }
}

const nextCastAtOf = (h: CastHarness): number | undefined =>
  h.combatRegistry.get(actor.characterId)?.nextCastAt

const typesOf = (events: readonly ServerEvent[]) => events.map((e) => e.type)

describe('executeOffensiveSpell — 입력 타입', () => {
  it('delivery와 투명 해제 단계가 어긋난 조합은 컴파일 오류다', () => {
    const h = castSetup({ creatures: [makeToughCreature()] })
    const item = itemInput(h, 'scroll', creatureTarget(h))
    const cast = castInput(h, creatureTarget(h))
    if (item.delivery === 'cast' || cast.delivery !== 'cast') throw new Error('입력 형태')

    // @ts-expect-error — CAST는 이미 해제한 결과만 받는다.
    const castWithLateUnveil: OffensiveExecutionInput = { ...cast, unveil: item.unveil }
    // @ts-expect-error — 아이템 경로는 실행 직전 해제만 받는다.
    const itemWithReleased: OffensiveExecutionInput = { ...item, unveil: cast.unveil }

    expect([castWithLateUnveil, itemWithReleased]).toHaveLength(2)
  })
})

describe('executeOffensiveSpell — 아이템 경로', () => {
  it.each(ITEM_DELIVERIES)(
    '몬스터 명중은 succeeded=true이고 nextCastAt·마나는 그대로, 영역은 자란다 — %s',
    (delivery) => {
      const h = castSetup({ creatures: [makeGrowthCreature()] })

      const { succeeded, events } = executeOffensiveSpell(
        h.deps,
        itemInput(h, delivery, creatureTarget(h)),
      )

      expect(succeeded).toBe(true)
      expect(typesOf(events)).toEqual(['magic:cast', 'character:stats'])
      expect(magicCastOf(events).outcome).toBe('hit')
      expect(statsOf(events).mpCurrent).toBe(50)
      expect(nextCastAtOf(h)).toBe(0)
      const realm = h.liveRegistry.get(actor.characterId)?.character.realm ?? []
      expect(realm[OSP.realm - 1] ?? 0).toBeGreaterThan(0)
    },
  )

  it.each(ITEM_DELIVERIES)(
    '몬스터 명중은 원장에 피해를 누적하고 적대로 등록한다(분기 표 9행) — %s',
    (delivery) => {
      const h = castSetup({ creatures: [makeToughCreature()] })
      const target = creatureTarget(h)
      if (target.kind !== 'creature') throw new Error('대상 형태')

      executeOffensiveSpell(h.deps, itemInput(h, delivery, target))

      const ledger = h.ledgers.for(target.creature.instanceId)
      expect(ledger.get(actor.characterId) ?? 0).toBe(500 - (h.room.creatures[0]?.hpcur ?? 500))
      expect(ledger.get(actor.characterId) ?? 0).toBeGreaterThan(0)
      expect(h.room.creatures[0]?.enemies).toContain(actor.characterId)
    },
  )

  it.each(ITEM_DELIVERIES)(
    '자기대상은 succeeded=true이고 nextCastAt은 그대로다 — %s',
    (delivery) => {
      const h = castSetup()

      const { succeeded, events } = executeOffensiveSpell(
        h.deps,
        itemInput(h, delivery, { kind: 'self' }),
      )

      expect(succeeded).toBe(true)
      expect(magicCastOf(events).outcome).toBe('self')
      expect(statsOf(events).mpCurrent).toBe(50)
      expect(nextCastAtOf(h)).toBe(0)
    },
  )

  it.each(ITEM_DELIVERIES)('spell_fail 실패는 succeeded=false다 — %s', (delivery) => {
    // MAGE spell_fail 확률 85 — 최대 굴림(100)이면 실패한다.
    const h = castSetup({ rng: maxRollRng, creatures: [makeToughCreature()] })

    const { succeeded, events } = executeOffensiveSpell(
      h.deps,
      itemInput(h, delivery, creatureTarget(h)),
    )

    expect(succeeded).toBe(false)
    expect(magicCastOf(events).outcome).toBe('failed')
    expect(h.room.creatures[0]?.hpcur).toBe(500)
    expect(nextCastAtOf(h)).toBe(0)
  })

  it('물약 자기 대상은 관찰자 통지가 없다(magic1.c:925-1008, 본인 문구만)', () => {
    const h = castSetup({ others: [observer()] })

    const { succeeded } = executeOffensiveSpell(h.deps, itemInput(h, 'potion', { kind: 'self' }))

    expect(succeeded).toBe(true)
    expect(callsOfType(h.sendToCharacter, 'magic:observed')).toEqual([])
  })

  it.each(['scroll', 'wand'] as const)(
    '두루마리·막대 자기 대상은 관찰자 통지를 보낸다(how가 potion이 아니면 CAST와 같은 방 문구) — %s',
    (delivery) => {
      const h = castSetup({ others: [observer()] })

      executeOffensiveSpell(h.deps, itemInput(h, delivery, { kind: 'self' }))

      expect(callsOfType(h.sendToCharacter, 'magic:observed')).toHaveLength(1)
    },
  )

  it.each(ITEM_DELIVERIES)('실행 직전 투명 해제를 1회 부른다 — %s', (delivery) => {
    const h = castSetup({ creatures: [makeToughCreature()] })

    executeOffensiveSpell(h.deps, itemInput(h, delivery, creatureTarget(h)))

    expect(h.releaseInvisibility).toHaveBeenCalledTimes(1)
    expect(h.releaseInvisibility).toHaveBeenCalledWith(actor.characterId, 'offensive')
  })

  it('투명을 푼 뒤 재조회에 실패하면 [world:unveiled, error{internal}] 순서이고 succeeded=false다', () => {
    const h = castSetup({
      character: caster({ buffs: { [SINVIS_KEY]: { until: 10_000 } } }),
      creatures: [makeToughCreature()],
      invisibilityRelease: true,
      resolveCharacterName: () => '시전자',
    })
    const input = itemInput(h, 'scroll', creatureTarget(h))
    // 투명 해제 헬퍼는 원본 get을 쓰므로 이 스텁은 되쓰기 재조회만 겨눈다.
    h.liveGet.mockReturnValueOnce(undefined)

    const { succeeded, events } = executeOffensiveSpell(h.deps, input)

    expect(succeeded).toBe(false)
    expect(events).toEqual([
      expect.objectContaining({ type: 'world:unveiled' }),
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'x1' }),
    ])
  })
})

describe('executeOffensiveSpell — CAST 경로', () => {
  it('명중해도 실행기는 nextCastAt을 쓰지 않는다(대기시간은 CAST 래퍼 몫)', () => {
    const h = castSetup({ creatures: [makeToughCreature()] })

    const { succeeded, events } = executeOffensiveSpell(h.deps, castInput(h, creatureTarget(h)))

    expect(succeeded).toBe(true)
    expect(statsOf(events).mpCurrent).toBe(50 - OSP.mp)
    expect(nextCastAtOf(h)).toBe(0)
  })

  it('mage-only(비-MAGE tier5)는 succeeded=false다', () => {
    const h = castSetup({
      character: caster({ class: FIGHTER }),
      creatures: [makeToughCreature()],
    })

    const { succeeded, events } = executeOffensiveSpell(
      h.deps,
      castInput(h, creatureTarget(h), TIER5_SPELL),
    )

    expect(succeeded).toBe(false)
    expect(magicCastOf(events).outcome).toBe('mage-only')
  })

  it('이미 해제된 결과를 받으면 투명 해제를 다시 부르지 않는다', () => {
    const h = castSetup({ creatures: [makeToughCreature()] })
    const input = castInput(h, creatureTarget(h))
    h.releaseInvisibility.mockClear()

    executeOffensiveSpell(h.deps, input)

    expect(h.releaseInvisibility).not.toHaveBeenCalled()
  })

  it('라이브 재조회에 실패하면 error{internal}이고 succeeded=false다', () => {
    // 이름 해석을 레지스트리와 떼어 재조회 지점만 겨눈다.
    const h = castSetup({ creatures: [makeToughCreature()], resolveCharacterName: () => '시전자' })
    const input = castInput(h, creatureTarget(h))
    h.liveGet.mockReturnValueOnce(undefined)

    const { succeeded, events } = executeOffensiveSpell(h.deps, input)

    expect(succeeded).toBe(false)
    expect(events).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'x1' }),
    ])
  })
})

describe('executeOffensiveSpell — 처치 시 시전자 매혹 목록 정리(creature.c die()의 del_charm_crt)', () => {
  const charmListOf = (h: CastHarness) => h.combatRegistry.get(actor.characterId)?.charmList

  it('CAST로 몬스터를 죽이면 등록 전투상태 목록에서 그 이름을 지운다', () => {
    const h = castSetup({ creatures: [makeFragileCreature()] })
    const name = h.room.creatures[0]?.name

    const { succeeded, events } = executeOffensiveSpell(
      h.deps,
      castInput(h, creatureTarget(h), DEFAULT_SPELL, [name!, '오크']),
    )

    expect(succeeded).toBe(true)
    expect(magicCastOf(events).outcome).toBe('hit')
    expect(h.room.creatures).toHaveLength(0)
    expect(charmListOf(h)).toEqual(['오크'])
  })

  it('CAST가 명중했지만 죽이지 못하면 목록을 그대로 둔다', () => {
    const h = castSetup({ creatures: [makeToughCreature()] })
    const name = h.room.creatures[0]?.name

    const { succeeded } = executeOffensiveSpell(
      h.deps,
      castInput(h, creatureTarget(h), DEFAULT_SPELL, [name!]),
    )

    expect(succeeded).toBe(true)
    expect(h.room.creatures[0]?.hpcur).toBeLessThan(500)
    expect(charmListOf(h)).toEqual([name])
  })
})
