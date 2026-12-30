import { afterEach, describe, it, expect, vi } from 'vitest'
import type { Character } from 'shared'
import type { AttackOutcome, CombatRoundReport } from '../combat/index.js'
import { assemblePlayerCombatState } from '../combat/assemblePlayerCombatState.js'
import { createCombatRegistry } from '../combat/combatRegistry.js'
import type { SpecialAttackResult } from '../combat/specialAttack.js'
import { grantPoison, INDEFINITE_UNTIL } from '../combat/statusEffects.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { F_ISSET, PBLIND, PDISEA, PPOISN } from '../world/hexFlags.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { makeCreature, makeRoom, NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { createStatusGrant, type StatusGrantDeps } from './statusGrant.js'

/**
 * 특수공격 상태 부여(스펙 §3.4) — 라운드 보고서의 근접 `specialAttack` 마커를 표적 라이브 문서에 무기한
 * 부여하고 전투상태를 재조립한다. 레지스트리는 실물을 쓰고 영속 마킹만 spy로 관측한다.
 */

const T = 'char-t'
const NOW = 50
/** 등록 전투상태의 carry — 캐릭터 문서(hp 42·mp 15)와 일부러 다르게 둬 재조립이 이어받는지 가른다. */
const CARRY = { hpCurrent: 20, mpCurrent: 4, nextAttackAt: 57 } as const

const NO_SPECIAL: SpecialAttackResult = {
  breathDamage: null,
  breathType: null,
  expDrain: 0,
  poison: false,
  disease: false,
  blind: false,
  dissolveItemRolled: false,
}

function meleeHit(
  special: Partial<SpecialAttackResult> | null,
  damage = 5,
): CombatRoundReport['incoming'] {
  const outcome: AttackOutcome = {
    hit: true,
    damage,
    critical: false,
    fumble: false,
    died: false,
    specialAttack: special === null ? null : { ...NO_SPECIAL, ...special },
    droppedWeapon: null,
    messageInputs: { attacks: [] },
  }
  return { kind: 'melee', outcome }
}

function makeReport(overrides: Partial<CombatRoundReport> = {}): CombatRoundReport {
  return {
    creature: makeCreature('100:c0', '독거미'),
    room: makeRoom({ roomId: 100 }),
    targetId: T,
    incoming: meleeHit({ blind: true }),
    counters: [],
    monsterDied: false,
    playerDeaths: [],
    expDrained: null,
    statsBefore: new Map(),
    ...overrides,
  }
}

function setup(character: Character = makeCharacter({ _id: T }), withState = true) {
  const liveRegistry = createLiveCharacterRegistry()
  const combatRegistry = createCombatRegistry()
  const live = { character, inventory: [] }
  liveRegistry.register(live)
  if (withState) {
    combatRegistry.register({
      ...assemblePlayerCombatState(live, NO_FLAGS),
      ...CARRY,
    })
  }
  const deps = {
    liveRegistry,
    combatRegistry,
    now: () => NOW,
    markCharacterDirty: vi.fn(),
  } satisfies StatusGrantDeps
  const grant = createStatusGrant(deps)
  // 픽스처 등록 뒤에 spy를 건다 — 부여가 일으킨 등록만 센다.
  const liveRegister = vi.spyOn(liveRegistry, 'register')
  const stateRegister = vi.spyOn(combatRegistry, 'register')
  /** 부여가 일어나지 않았음을 단언한다 — 라이브 문서·전투상태 참조가 그대로이고 영속 마킹이 없다. */
  const expectUntouched = (): void => {
    expect(liveRegistry.get(T)).toBe(live)
    expect(combatRegistry.get(T)?.flags).toBe(NO_FLAGS)
    expect(deps.markCharacterDirty).not.toHaveBeenCalled()
  }
  return {
    deps,
    grant,
    liveRegistry,
    combatRegistry,
    liveRegister,
    stateRegister,
    expectUntouched,
  }
}

function liveDoc(h: ReturnType<typeof setup>): Character {
  const live = h.liveRegistry.get(T)
  if (live === undefined) throw new Error('라이브 엔트리 없음')
  return live.character
}

describe('createStatusGrant', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it.each([
    { marker: 'poison', effect: { until: INDEFINITE_UNTIL, interval: 0 }, bit: PPOISN },
    { marker: 'disease', effect: { until: INDEFINITE_UNTIL, interval: 0 }, bit: PDISEA },
    { marker: 'blind', effect: { until: INDEFINITE_UNTIL }, bit: PBLIND },
  ] as const)(
    '$marker 마커 → 라이브 문서에 무기한 부여하고 재조립 전투상태 flags에 반영한다',
    ({ marker, effect, bit }) => {
      const h = setup()

      h.grant(makeReport({ incoming: meleeHit({ [marker]: true }) }))

      expect(liveDoc(h).statusEffects).toEqual({ [marker]: effect })
      expect(F_ISSET(h.combatRegistry.get(T)?.flags ?? NO_FLAGS, bit)).toBe(true)
    },
  )

  it('재조립은 hp·mp·nextAttackAt carry를 보존하고, 그 hp·mp를 얹은 문서 하나를 등록·마킹한다(0 피해 명중)', () => {
    const h = setup()

    // 0 피해 명중 — 통지기 되쓰기 대상이 아니므로 이 지점의 등록·마킹이 라운드의 최종 문서다.
    h.grant(makeReport({ incoming: meleeHit({ poison: true, disease: true, blind: true }, 0) }))

    expect(h.combatRegistry.get(T)).toMatchObject(CARRY)
    expect(liveDoc(h)).toMatchObject({ hpCurrent: CARRY.hpCurrent, mpCurrent: CARRY.mpCurrent })
    expect(h.liveRegister).toHaveBeenCalledTimes(1)
    expect(h.deps.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(h.deps.markCharacterDirty.mock.calls[0]?.[1]).toBe(liveDoc(h))
  })

  it('이미 무기한으로 걸린 마커만 오면 재조립·등록·마킹을 하지 않는다', () => {
    const h = setup(grantPoison(makeCharacter({ _id: T }), INDEFINITE_UNTIL, 0))
    const before = liveDoc(h)

    h.grant(makeReport({ incoming: meleeHit({ poison: true }) }))

    expect(liveDoc(h)).toBe(before)
    h.expectUntouched()
  })

  it('이미 걸린 마커는 건너뛰고 새 마커만 부여한다', () => {
    const h = setup(grantPoison(makeCharacter({ _id: T }), INDEFINITE_UNTIL, 0))

    h.grant(makeReport({ incoming: meleeHit({ poison: true, blind: true }) }))

    expect(liveDoc(h).statusEffects).toEqual({
      poison: { until: INDEFINITE_UNTIL, interval: 0 },
      blind: { until: INDEFINITE_UNTIL },
    })
    expect(h.stateRegister).toHaveBeenCalledTimes(1)
    expect(h.deps.markCharacterDirty).toHaveBeenCalledTimes(1)
  })

  it('그 라운드에 사망한 표적에게는 부여하지 않는다(D13)', () => {
    const h = setup()

    h.grant(makeReport({ incoming: meleeHit({ poison: true, blind: true }), playerDeaths: [T] }))

    h.expectUntouched()
  })

  it.each([
    { label: '시전 행동', incoming: { kind: 'cast', damage: 3 } as const },
    { label: '특수공격 없음(null)', incoming: meleeHit(null) },
    {
      label: '부여 마커 없음(브레스만)',
      incoming: meleeHit({ breathDamage: 9, breathType: 'fire' }),
    },
  ])('$label이면 아무것도 하지 않는다', ({ incoming }) => {
    const h = setup()

    h.grant(makeReport({ incoming }))

    h.expectUntouched()
  })

  it('표적 전투상태가 없으면 라이브 문서에만 부여하고 그 문서로 영속 마킹한다', () => {
    const h = setup(makeCharacter({ _id: T }), false)

    h.grant(makeReport())

    expect(liveDoc(h).statusEffects).toEqual({ blind: { until: INDEFINITE_UNTIL } })
    expect(h.combatRegistry.has(T)).toBe(false)
    expect(h.deps.markCharacterDirty).toHaveBeenCalledWith(T, liveDoc(h))
  })

  it('표적 라이브 엔트리가 없으면 던지지 않고 아무것도 하지 않는다', () => {
    const h = setup()
    const report = makeReport({ targetId: 'char-gone' })

    expect(() => h.grant(report)).not.toThrow()
    h.expectUntouched()
  })
})
