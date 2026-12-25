import { describe, it, expect, vi } from 'vitest'
import { SPELL_NO } from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { CARETAKER, INVINCIBLE } from '../../combat/constants.js'
import { OCLSEL, OEVILO, OGOODO, oclselBlocks } from '../../items/flags.js'
import { F_SET } from '../../world/hexFlags.js'
import { NO_FLAGS } from '../../world/roomFixtures.testutil.js'
import { SPELL_NOT_WIRED_MESSAGE } from '../castGates.js'
import {
  isAlignmentBounced,
  isClassForbidden,
  itemCastSelectorOf,
  prepareItemSpell,
  resolveUsedItem,
  type ItemSpellScene,
} from './itemUseCommon.js'
import { makeToughCreature } from './attack.testutil.js'
import { observer } from './castHandler.testutil.js'
import { executeItemSpell } from './itemUseExecute.js'
import { actor, makePotion, setupItemUse, type ItemUseHarness } from './itemUse.testutil.js'

/**
 * itemUseCommon — 아이템 사용 명령 공용 조각. 핵심은 8단계(분류) 직후 대상 해석·아이템 사전 게이트를 부수효과
 * 없이 판정하는 `prepareItemSpell`이다(D13·D13 확장). 거부든 통과든 은신 해제·마킹·rng를 부르지 않는다.
 */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

function sceneOf(
  h: ItemUseHarness,
  delivery: ItemSpellScene['delivery'] = 'potion',
): ItemSpellScene {
  const live = h.liveRegistry.get(actor.characterId)
  if (live === undefined) throw new Error('라이브 엔트리 없음')
  return {
    casterId: actor.characterId,
    live,
    flags: composeCharacterFlags(live.character, h.now),
    room: h.room,
    now: h.now,
    registered: undefined,
    delivery,
    selector: { kind: 'none' },
  }
}

function expectNoSideEffects(h: ItemUseHarness) {
  expect(h.releaseStealth).not.toHaveBeenCalled()
  expect(h.markObjectDirty).not.toHaveBeenCalled()
  expect(h.markObjectDeleted).not.toHaveBeenCalled()
  expect(h.markCharacterDirty).not.toHaveBeenCalled()
  expect(h.rngSpy).not.toHaveBeenCalled()
  expect(h.combatRegistry.get(actor.characterId)).toBeUndefined()
}

describe('prepareItemSpell — 8단계 직후 판정(부수효과 없음)', () => {
  it.each([
    ['미이식 주문(D5)', SPELL_NO.SRECAL, SPELL_NOT_WIRED_MESSAGE],
    ['대상 없는 디버프(D12)', SPELL_NO.SBLIND, SPELL_NOT_WIRED_MESSAGE],
    ['전회복 물약 사전 게이트(D11)', SPELL_NO.SRVIGO, '주문이 실패했습니다.'],
  ])('%s는 원본 문구로 거부하고 은신 해제·마킹·rng를 부르지 않는다', (_label, spellNo, message) => {
    const h = setupItemUse({ character: { hidden: { until: 10_000 } } })

    const result = prepareItemSpell(h.itemDeps, sceneOf(h), spellNo + 1)

    expect(result).toEqual({ ok: false, code: 'rule_rejected', message })
    expectNoSideEffects(h)
  })

  it('전회복 두루마리는 습득·직업·마나 사전 게이트로 거부한다(D13 확장, 소비 없는 거부)', () => {
    const h = setupItemUse()

    const result = prepareItemSpell(h.itemDeps, sceneOf(h, 'scroll'), SPELL_NO.SRVIGO + 1)

    expect(result.ok).toBe(false)
    expectNoSideEffects(h)
  })

  it.each([
    ['지원', SPELL_NO.SVIGOR, 'support'],
    ['버프', SPELL_NO.SPROTE, 'buff'],
    ['공격', SPELL_NO.SHURTS, 'offensive'],
  ])('%s 물약은 대상 해석을 마친 실행 계획을 돌려주고 부수효과가 없다', (_label, spellNo, kind) => {
    const h = setupItemUse()

    const result = prepareItemSpell(h.itemDeps, sceneOf(h), spellNo + 1)

    expect(result.ok && result.prepared.kind).toBe(kind)
    expectNoSideEffects(h)
  })

  it('담긴 주문이 없으면(magicpower 0) 계획 none으로 통과한다 — 거부는 명령별 단계가 한다', () => {
    const h = setupItemUse()

    expect(prepareItemSpell(h.itemDeps, sceneOf(h), 0)).toEqual({
      ok: true,
      prepared: { kind: 'none' },
    })
  })
})

describe('prepareItemSpell·executeItemSpell — 대상이 있는 경로(두루마리·막대)', () => {
  it('디버프 두루마리는 몬스터 대상을 해석하고, 실행하면 debuffed에 delivery만 싣는다(통지 키 cast)', () => {
    const h = setupItemUse({ creatures: [makeToughCreature()] })
    const scene = { ...sceneOf(h, 'scroll'), selector: { kind: 'name', query: '고블린' } as const }

    const result = prepareItemSpell(h.itemDeps, scene, SPELL_NO.SBEFUD + 1)
    if (!result.ok || result.prepared.kind !== 'debuff') throw new Error('디버프 계획이 아니다')
    const { target } = result.prepared
    if (target.kind !== 'creature') throw new Error('몬스터 대상이 아니다')
    expect(target.creature.name).toBe('고블린')
    expectNoSideEffects(h)

    const { succeeded, events } = executeItemSpell(h.itemDeps, result.prepared, {
      casterId: actor.characterId,
      live: scene.live,
      room: h.room,
      now: h.now,
      correlationId: 'r1',
      registered: undefined,
      delivery: 'scroll',
      itemDice: { ndice: 1, sdice: 4, pdice: 0 },
    })

    expect(succeeded).toBe(true)
    expect(events[0]).toEqual(
      expect.objectContaining({ type: 'magic:cast', outcome: 'debuffed', delivery: 'scroll' }),
    )
    expect(events[0]).not.toHaveProperty('notice')
  })

  it('버프 막대는 같은 방 플레이어를 대상으로 해석하고 그 라이브 문서를 싣는다', () => {
    const other = observer()
    const h = setupItemUse({ others: [other] })
    const scene = { ...sceneOf(h, 'wand'), selector: { kind: 'name', query: other.name } as const }

    const result = prepareItemSpell(h.itemDeps, scene, SPELL_NO.SPROTE + 1)

    if (!result.ok || result.prepared.kind !== 'buff') throw new Error('버프 계획이 아니다')
    expect(result.prepared.target).toEqual(expect.objectContaining({ kind: 'player' }))
    expect(result.prepared.targetCharacter?._id).toBe(other._id)
    expectNoSideEffects(h)
  })

  it('공격 두루마리의 대상 오타는 원본 문구로 거부한다(D13 — 부수효과 전)', () => {
    const h = setupItemUse()
    const scene = { ...sceneOf(h, 'scroll'), selector: { kind: 'name', query: '없는놈' } as const }

    const result = prepareItemSpell(h.itemDeps, scene, SPELL_NO.SHURTS + 1)

    expect(result).toEqual({
      ok: false,
      code: 'rule_rejected',
      message: '그런 것은 여기에 존재하지 않습니다.',
    })
    expectNoSideEffects(h)
  })
})

describe('resolveUsedItem — 소지품 → 착용 슬롯', () => {
  const carried = makePotion({ _id: 'a' })
  const worn = makePotion({ _id: 'b', equipped: true, slot: 3 })

  it('id 지목은 미착용·착용 모두 찾는다', () => {
    expect(resolveUsedItem([carried, worn], { kind: 'object', objectId: 'a' }, NO_FLAGS)).toBe(
      carried,
    )
    expect(resolveUsedItem([carried, worn], { kind: 'object', objectId: 'b' }, NO_FLAGS)).toBe(worn)
    expect(resolveUsedItem([carried], { kind: 'object', objectId: 'z' }, NO_FLAGS)).toBeUndefined()
  })

  it('이름 지목은 소지품을 먼저, 없으면 착용 슬롯을 본다(find_obj → ready 스캔)', () => {
    expect(resolveUsedItem([worn, carried], { kind: 'name', query: '회복' }, NO_FLAGS)).toBe(
      carried,
    )
    expect(resolveUsedItem([worn], { kind: 'name', query: '회복' }, NO_FLAGS)).toBe(worn)
    expect(resolveUsedItem([worn], { kind: 'name', query: '칼' }, NO_FLAGS)).toBeUndefined()
  })
})

describe('isAlignmentBounced — 원본 ±100 기준(magic1.c:616·421·725)', () => {
  it.each([
    [OGOODO, -101, true],
    [OGOODO, -100, false],
    [OEVILO, 101, true],
    [OEVILO, 100, false],
  ])('플래그 %i·성향 %i → %s', (flag, alignment, bounced) => {
    expect(isAlignmentBounced(F_SET(NO_FLAGS, flag), alignment)).toBe(bounced)
  })

  it('성향 플래그가 없으면 튕기지 않는다', () => {
    expect(isAlignmentBounced(NO_FLAGS, -1000)).toBe(false)
  })
})

describe('isClassForbidden — OCLSEL, CARETAKER 기준(magic1.c:626·432·736)', () => {
  const restricted = F_SET(NO_FLAGS, OCLSEL)

  it('OCLSEL만 있으면 CARETAKER 미만을 막는다', () => {
    expect(isClassForbidden(restricted, CARETAKER - 1)).toBe(true)
    expect(isClassForbidden(restricted, CARETAKER)).toBe(false)
  })

  it('OCLSEL+직업 비트가 있으면 허용한다', () => {
    expect(isClassForbidden(F_SET(restricted, OCLSEL + 4), 4)).toBe(false)
  })

  it('착용 게이트(INVINCIBLE 미만만 막음)와 달리 INVINCIBLE도 막는다', () => {
    expect(INVINCIBLE).toBeLessThan(CARETAKER)
    expect(oclselBlocks(restricted, INVINCIBLE)).toBe(false)
    expect(isClassForbidden(restricted, INVINCIBLE)).toBe(true)
  })

  it('OCLSEL이 없으면 막지 않는다', () => {
    expect(isClassForbidden(NO_FLAGS, 1)).toBe(false)
  })
})

describe('itemCastSelectorOf — 접두 주문 대상 필드(R8)', () => {
  it('castTarget·castOrdinal을 이름 selector로 옮긴다', () => {
    expect(itemCastSelectorOf({ castTarget: '고블린', castOrdinal: 2 }, 'r1')).toEqual({
      ok: true,
      selector: { kind: 'name', query: '고블린', ordinal: 2 },
    })
  })

  it('대상 필드가 없으면 none이다', () => {
    expect(itemCastSelectorOf({}, 'r1')).toEqual({ ok: true, selector: { kind: 'none' } })
  })

  it('둘 이상 실리면(스키마가 막는 조합) bad_payload로 거부한다', () => {
    expect(itemCastSelectorOf({ castTarget: '고블린', instanceId: '1:c0' }, 'r1')).toEqual({
      ok: false,
      error: {
        type: 'error',
        code: 'bad_payload',
        message: '주문 대상 지목이 올바르지 않습니다',
        correlationId: 'r1',
      },
    })
  })
})

describe('prepareItemSpell — 명령 단계 spell_fail 입력', () => {
  it('실행 계획에 시전자의 직업·레벨·지능 보너스를 싣는다', () => {
    const h = setupItemUse({ character: { class: 4, level: 7 } })

    const result = prepareItemSpell(h.itemDeps, sceneOf(h, 'scroll'), SPELL_NO.SVIGOR + 1)

    if (!result.ok || result.prepared.kind === 'none') throw new Error('실행 계획이 아니다')
    expect(result.prepared.caster).toMatchObject({ class: 4, level: 7 })
    expect(typeof result.prepared.caster.intBonus).toBe('number')
  })
})

describe('성향 경계(원본 임계값)', () => {
  // magic1.c:616·421·725 — 사용 튕김은 OGOODO 성향 < -100, OEVILO 성향 > 100. 경계값 자체는 튕기지 않는다.
  it.each([
    { label: 'OGOODO', flag: OGOODO, alignment: -101, bounced: true },
    { label: 'OGOODO', flag: OGOODO, alignment: -100, bounced: false },
    { label: 'OEVILO', flag: OEVILO, alignment: 101, bounced: true },
    { label: 'OEVILO', flag: OEVILO, alignment: 100, bounced: false },
  ])('$label·성향 $alignment → 튕김 $bounced', ({ flag, alignment, bounced }) => {
    expect(isAlignmentBounced(F_SET(NO_FLAGS, flag), alignment)).toBe(bounced)
  })
})
