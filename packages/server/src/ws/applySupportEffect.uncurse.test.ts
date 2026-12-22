import { describe, it, expect, vi } from 'vitest'
import type { Character, ObjectInstance, SupportEffect } from 'shared'
import { composeCharacterFlags } from '../character/flags.js'
import { assemblePlayerCombatState } from '../combat/assemblePlayerCombatState.js'
import { createCombatRegistry } from '../combat/combatRegistry.js'
import { grantBlind, grantFear, INDEFINITE_UNTIL } from '../combat/statusEffects.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { WIELD_SLOT } from '../items/taxonomy.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { F_ISSET, OCURSE, PFEARS } from '../world/hexFlags.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { flagsHex, NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { applySupportEffect } from './applySupportEffect.js'
import { characterStatsEvent } from './characterStatsEvent.js'
import { makeSpellWorld } from './handlers/spellWorld.testutil.js'

/**
 * applySupportEffect `uncurse` — 저주해소가 대상의 착용품 저주와 공포를 푼다(magic6.c:259-262·296-299, 스펙 §3.4).
 * 레지스트리는 실물이고 송신·저장 표시·로거만 가짜다.
 */

const TARGET = 'tgt-1'
const CASTER = 'cst-1'
const NOW = 100
const UNCURSE: SupportEffect = { kind: 'uncurse' }

const DOC_VITALS = { hpCurrent: 5, mpCurrent: 2 }
/** 문서와 다른 전투상태 값 — 어느 쪽이 남았는지 가린다. */
const STATE_VITALS = { hpCurrent: 9, mpCurrent: 4 }

const CURSED = flagsHex(OCURSE)

function cursedWeapon(owner: string): ObjectInstance {
  return makeObjectInstance({
    _id: `${owner}-weapon`,
    owner: { type: 'character', id: owner },
    type: 0,
    equipped: true,
    slot: WIELD_SLOT,
    flags: CURSED,
  })
}

function cursedArmor(owner: string): ObjectInstance {
  return makeObjectInstance({
    _id: `${owner}-armor`,
    owner: { type: 'character', id: owner },
    equipped: true,
    slot: 0,
    flags: CURSED,
  })
}

const plain = makeObjectInstance({ _id: 'plain', owner: { type: 'character', id: TARGET } })

function setup(opts: {
  readonly withCombat: boolean
  readonly inventory?: readonly ObjectInstance[]
  readonly character?: Character
}) {
  const character =
    opts.character ??
    grantFear(makeCharacter({ _id: TARGET, name: '대상', ...DOC_VITALS }), INDEFINITE_UNTIL)
  const inventory = opts.inventory ?? [cursedWeapon(TARGET), plain, cursedArmor(TARGET)]
  const liveRegistry = createLiveCharacterRegistry()
  const combatRegistry = createCombatRegistry()
  const live = { character, inventory }
  liveRegistry.register(live)
  const caster = {
    character: grantFear(makeCharacter({ _id: CASTER, name: '시전자' }), INDEFINITE_UNTIL),
    inventory: [cursedWeapon(CASTER)],
  }
  liveRegistry.register(caster)
  if (opts.withCombat) {
    combatRegistry.register({
      ...assemblePlayerCombatState(live, composeCharacterFlags(character, NOW)),
      ...STATE_VITALS,
    })
  }
  const spellWorld = makeSpellWorld()
  const markCharacterDirty = vi.fn()
  const sendToCharacter = vi.fn()
  const deps = {
    liveRegistry,
    combatRegistry,
    markCharacterDirty,
    sendToCharacter,
    logger: { error: vi.fn() },
    spellWorld,
  }
  const register = vi.spyOn(liveRegistry, 'register')
  const liveOf = () => {
    const entry = liveRegistry.get(TARGET)
    if (entry === undefined) throw new Error('대상 라이브 엔트리 없음')
    return entry
  }
  const { markObjectDirty } = spellWorld
  return { ...deps, deps, live, caster, register, liveOf, markObjectDirty }
}

describe.each([
  { label: '전투상태 있음', withCombat: true, vitals: STATE_VITALS },
  { label: '전투상태 없음', withCombat: false, vitals: DOC_VITALS },
])('applySupportEffect uncurse — $label', ({ withCombat, vitals }) => {
  it('착용품의 저주와 공포를 풀고 HP·MP는 기준값 그대로 둔다', () => {
    const s = setup({ withCombat })

    expect(applySupportEffect(s.deps, TARGET, UNCURSE, NOW, CASTER)).toBe(true)

    const { character, inventory } = s.liveOf()
    expect(inventory.map(({ _id, flags }) => [_id, flags])).toEqual([
      ['tgt-1-weapon', NO_FLAGS],
      ['plain', NO_FLAGS],
      ['tgt-1-armor', NO_FLAGS],
    ])
    expect(character.statusEffects?.fear).toBeUndefined()
    expect(character).toMatchObject(vitals)
    if (withCombat) expect(s.combatRegistry.get(TARGET)).toMatchObject(vitals)
    else expect(s.combatRegistry.get(TARGET)).toBeUndefined()
  })

  it('바뀐 물건마다 새 문서로 저장 표시를 한 번씩 한다', () => {
    const s = setup({ withCombat })
    applySupportEffect(s.deps, TARGET, UNCURSE, NOW, CASTER)

    const [weapon, , armor] = s.liveOf().inventory
    expect(s.markObjectDirty.mock.calls).toEqual([[weapon], [armor]])
    expect(s.markObjectDirty.mock.calls[0]?.[0]).toBe(weapon)
  })

  it('문서와 소지품을 한 번의 register로 쓴다', () => {
    const s = setup({ withCombat })
    applySupportEffect(s.deps, TARGET, UNCURSE, NOW, CASTER)

    expect(s.register).toHaveBeenCalledTimes(1)
    const written = s.register.mock.calls[0]?.[0]
    expect(written?.character.statusEffects?.fear).toBeUndefined()
    expect(written?.inventory.some((doc) => F_ISSET(doc.flags, OCURSE))).toBe(false)
  })

  it('풀 저주가 없으면 물건 저장 표시를 하지 않고 소지품도 같은 참조다 — 공포는 풀린다', () => {
    const carried = makeObjectInstance({ _id: 'carried', flags: CURSED })
    const s = setup({ withCombat, inventory: [plain, carried] })

    expect(applySupportEffect(s.deps, TARGET, UNCURSE, NOW, CASTER)).toBe(true)

    expect(s.markObjectDirty).not.toHaveBeenCalled()
    expect(s.liveOf().inventory).toBe(s.live.inventory)
    expect(s.liveOf().character.statusEffects?.fear).toBeUndefined()
  })

  it('대상이 다른 사람이면 시전자의 물건과 공포는 그대로고 대상을 저장 표시한다', () => {
    const s = setup({ withCombat })
    applySupportEffect(s.deps, TARGET, UNCURSE, NOW, CASTER)

    expect(s.liveRegistry.get(CASTER)).toBe(s.caster)
    expect(s.markObjectDirty.mock.calls.map(([doc]) => doc.owner)).toEqual([
      { type: 'character', id: TARGET },
      { type: 'character', id: TARGET },
    ])
    const { character } = s.liveOf()
    expect(character.statusEffects?.fear).toBeUndefined()
    expect(s.markCharacterDirty.mock.calls).toEqual([[TARGET, character]])
    expect(s.sendToCharacter.mock.calls).toEqual([[TARGET, characterStatsEvent(character, NOW)]])
  })

  it('대상이 시전자면 물건만 저장 표시하고 캐릭터 저장 표시와 능력치 송신은 하지 않는다', () => {
    const s = setup({ withCombat })
    applySupportEffect(s.deps, TARGET, UNCURSE, NOW, TARGET)

    expect(s.markObjectDirty).toHaveBeenCalledTimes(2)
    expect(s.markCharacterDirty).not.toHaveBeenCalled()
    expect(s.sendToCharacter).not.toHaveBeenCalled()
  })
})

describe('applySupportEffect uncurse — 전투상태 재조립과 범위', () => {
  it('등록 전투상태의 무기 플래그에서 저주가, P-flag에서 공포가 빠진다', () => {
    const s = setup({ withCombat: true })
    const before = s.combatRegistry.get(TARGET)
    expect(F_ISSET(before?.weapon?.flags ?? '', OCURSE)).toBe(true)
    expect(F_ISSET(before?.flags ?? '', PFEARS)).toBe(true)

    applySupportEffect(s.deps, TARGET, UNCURSE, NOW, CASTER)

    const after = s.combatRegistry.get(TARGET)
    expect(after?.weapon?.flags).toBe(NO_FLAGS)
    expect(F_ISSET(after?.flags ?? '', PFEARS)).toBe(false)
  })

  it('공포 말고 다른 상태 이상은 남는다', () => {
    const blindAndAfraid = grantBlind(
      grantFear(makeCharacter({ _id: TARGET, ...DOC_VITALS }), INDEFINITE_UNTIL),
      INDEFINITE_UNTIL,
    )
    const s = setup({ withCombat: false, character: blindAndAfraid })
    applySupportEffect(s.deps, TARGET, UNCURSE, NOW, CASTER)

    const { statusEffects } = s.liveOf().character
    expect(statusEffects).toEqual({ blind: blindAndAfraid.statusEffects?.blind })
  })

  it('다른 효과는 착용품 저주를 건드리지 않는다', () => {
    const s = setup({ withCombat: false })
    applySupportEffect(s.deps, TARGET, { kind: 'heal', amount: 1 }, NOW, CASTER)

    expect(s.liveOf().inventory).toBe(s.live.inventory)
    expect(s.markObjectDirty).not.toHaveBeenCalled()
  })
})
