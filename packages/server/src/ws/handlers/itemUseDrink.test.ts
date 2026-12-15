import { describe, it, expect, vi } from 'vitest'
import { SPELL_NO, type ServerEvent } from 'shared'
import { maxRollRng } from '../../combat/dice.testutil.js'
import { CARETAKER } from '../../combat/constants.js'
import { OCLSEL, OEVILO, OGOODO } from '../../items/flags.js'
import { setFlag } from '../../world/door.js'
import { F_SET } from '../../world/hexFlags.js'
import { RSUVIV } from '../../world/moveGates.js'
import { NO_FLAGS } from '../../world/roomFixtures.testutil.js'
import { RNOPOT } from '../../world/roomFlags.js'
import { SPELL_NOT_WIRED_MESSAGE } from '../castGates.js'
import { nameOf } from '../castFixtures.testutil.js'
import { observer } from './castHandler.testutil.js'
import {
  actor,
  drinkCommand,
  eventsOf,
  makePotion,
  setupItemUse,
  type ItemUseHarness,
} from './itemUse.testutil.js'

/**
 * item:drink — 원본 `drink()`(magic1.c:496-664) 게이트 순서·문구·소비 규칙(스펙 §3.2 마셔 열, D3~D6·D10~D13).
 * 거부 케이스는 원본 문구와 "부수효과 없음"(소지품·충전·방 바닥·마나·은신 불변, 마킹·rng 미호출)을 함께 본다.
 */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

const HIDDEN_UNTIL = 10_000

function run(h: ItemUseHarness, command = drinkCommand()): readonly ServerEvent[] {
  return eventsOf(h.drink(command, actor))
}

const typesOf = (events: readonly ServerEvent[]) => events.map((e) => e.type)

function liveOf(h: ItemUseHarness) {
  const live = h.liveRegistry.get(actor.characterId)
  if (live === undefined) throw new Error('라이브 엔트리 없음')
  return live
}

/** 거부 단정 — 원본 문구 하나, 소지품·방 바닥·마나·은신 불변, 마킹·은신 해제·rng 없음. */
function expectRejectedWithoutSideEffects(
  h: ItemUseHarness,
  events: readonly ServerEvent[],
  message: string,
) {
  expect(events).toEqual([{ type: 'error', code: 'rule_rejected', message, correlationId: 'd1' }])
  expect(h.marks).toEqual([])
  expect(h.releaseStealth).not.toHaveBeenCalled()
  expect(h.rngSpy).not.toHaveBeenCalled()
  expect(h.room.items).toEqual([])
  expect(h.combatRegistry.get(actor.characterId)).toBeUndefined()
}

/** 은신 중인 시전자 — 은신 해제 여부를 상태로도 확인한다. */
const hidden = { hidden: { until: HIDDEN_UNTIL } }

describe('item:drink — 게이트 순서(부수효과 없는 거부)', () => {
  it('1단계: 지목이 없으면 "무엇을 먹습니까?"(magic1.c:511)', () => {
    const h = setupItemUse({ inventory: [makePotion()] })

    const events = run(h, { type: 'item:drink', id: 'd1' })

    expectRejectedWithoutSideEffects(h, events, '무엇을 먹습니까?')
  })

  it('3단계: 소지품·착용 슬롯 어디에도 없으면 "그런것은 존재하지 않습니다."(:532)', () => {
    const h = setupItemUse({ inventory: [makePotion()] })

    const events = run(h, drinkCommand({ target: '칼' }))

    expectRejectedWithoutSideEffects(h, events, '그런것은 존재하지 않습니다.')
    expect(liveOf(h).inventory).toEqual([makePotion()])
  })

  it('4단계: 물약이 아니면 "이것은 먹는 물건이 아닙니다."(:537)', () => {
    const h = setupItemUse({ inventory: [makePotion({ type: 5 })] })

    expectRejectedWithoutSideEffects(h, run(h), '이것은 먹는 물건이 아닙니다.')
  })

  it.each([
    ['충전 0', { shotscur: 0 }],
    ['주문 없음', { magicpower: 0 }],
  ])('6단계: %s이면 "아무것도 들어있지 않습니다."(:603)', (_label, overrides) => {
    const h = setupItemUse({ inventory: [makePotion(overrides)] })

    expectRejectedWithoutSideEffects(h, run(h), '아무것도 들어있지 않습니다.')
  })

  it('7단계: RNOPOT 방은 인조가 훔쳐 간다는 원문으로 거부한다(:608)', () => {
    const h = setupItemUse({ inventory: [makePotion()] })
    setFlag(h.room.flags, RNOPOT)

    expectRejectedWithoutSideEffects(
      h,
      run(h),
      '그것을 먹기전에 인조가 나타나 훔쳐가 버렸습니다.\n 잘먹겠다... 낄낄낄... ',
    )
  })

  it('7단계: 대련장(RSUVIV)은 "대련장에서는 아무 것도 먹을 수 없습니다."(:612)', () => {
    const h = setupItemUse({ inventory: [makePotion()] })
    setFlag(h.room.flags, RSUVIV)

    expectRejectedWithoutSideEffects(h, run(h), '대련장에서는 아무 것도 먹을 수 없습니다.')
  })

  it('8단계: 미이식 주문 물약은 소비·은신 해제·튕김 없이 거부한다(D5) — 성향 위반이어도 튕기지 않는다', () => {
    const potion = makePotion({
      magicpower: SPELL_NO.STELEP + 1,
      flags: F_SET(NO_FLAGS, OGOODO),
    })
    const h = setupItemUse({ inventory: [potion], character: { alignment: -200, ...hidden } })

    expectRejectedWithoutSideEffects(h, run(h), SPELL_NOT_WIRED_MESSAGE)
    expect(liveOf(h).inventory).toEqual([potion])
    expect(liveOf(h).character.hidden).toEqual({ until: HIDDEN_UNTIL })
  })

  it('8단계 직후 대상 해석: 디버프 물약은 대상이 없어 거부한다(D12)', () => {
    const potion = makePotion({ magicpower: SPELL_NO.SBLIND + 1 })
    const h = setupItemUse({ inventory: [potion] })

    expectRejectedWithoutSideEffects(h, run(h), SPELL_NOT_WIRED_MESSAGE)
    expect(liveOf(h).inventory).toEqual([potion])
  })

  it('8단계 직후 사전 게이트: 전회복 물약은 "주문이 실패했습니다."로 거부한다(D11) — 성향 튕김보다 먼저다', () => {
    const potion = makePotion({
      magicpower: SPELL_NO.SRVIGO + 1,
      flags: F_SET(NO_FLAGS, OEVILO),
    })
    const h = setupItemUse({ inventory: [potion], character: { alignment: 200, ...hidden } })

    expectRejectedWithoutSideEffects(h, run(h), '주문이 실패했습니다.')
    expect(liveOf(h).inventory).toEqual([potion])
    expect(liveOf(h).character.hidden).toEqual({ until: HIDDEN_UNTIL })
  })

  it('10단계: OCLSEL 직업 제한이면 "당신직업상 그 물건을 금하고 있기 때문에 먹을 수 없습니다."(:628)', () => {
    const h = setupItemUse({
      inventory: [makePotion({ flags: F_SET(NO_FLAGS, OCLSEL) })],
      character: hidden,
    })

    expectRejectedWithoutSideEffects(
      h,
      run(h),
      '당신직업상 그 물건을 금하고 있기 때문에 먹을 수 없습니다.',
    )
    expect(liveOf(h).character.hidden).toEqual({ until: HIDDEN_UNTIL })
  })

  it('10단계: OCLSEL+직업 비트가 있거나 CARETAKER 이상이면 통과한다', () => {
    const own = setupItemUse({
      inventory: [makePotion({ flags: F_SET(F_SET(NO_FLAGS, OCLSEL), OCLSEL + 4) })],
    })
    const dm = setupItemUse({
      inventory: [makePotion({ flags: F_SET(NO_FLAGS, OCLSEL) })],
      character: { class: CARETAKER },
    })

    expect(typesOf(run(own))).toContain('item:consumed')
    expect(typesOf(run(dm))).toContain('item:consumed')
  })
})

describe('item:drink — 9단계 성향 튕김(부수효과)', () => {
  it('OGOODO 물약을 성향 -101이 마시면 방 바닥으로 가고 소비·은신 해제·효과가 없다(:616-621)', () => {
    const potion = makePotion({ flags: F_SET(NO_FLAGS, OGOODO) })
    const h = setupItemUse({ inventory: [potion], character: { alignment: -101, ...hidden } })

    const events = run(h)

    expect(typesOf(events)).toEqual(['inventory:removed', 'item:bounced', 'world:room'])
    expect(events[1]).toEqual({ type: 'item:bounced', action: 'drink', itemName: '회복약' })
    expect(liveOf(h).inventory).toEqual([])
    expect(h.room.items).toEqual([expect.objectContaining({ name: '회복약', shotscur: 2 })])
    expect(h.marks).toEqual([['objectDeleted', 'pot-1']])
    expect(h.releaseStealth).not.toHaveBeenCalled()
    expect(h.rngSpy).not.toHaveBeenCalled()
  })

  it('성향 경계 -100은 튕기지 않는다(원본 기준 ±100, 착용 게이트 ±50과 다르다)', () => {
    const h = setupItemUse({
      inventory: [makePotion({ flags: F_SET(NO_FLAGS, OGOODO) })],
      character: { alignment: -100 },
    })

    expect(typesOf(run(h))).toContain('item:consumed')
  })

  it('착용 슬롯 물약이 튕기면 착용에서도 빠지고 전투상태를 다시 조립한다', () => {
    const potion = makePotion({ flags: F_SET(NO_FLAGS, OEVILO), equipped: true, slot: 0 })
    const h = setupItemUse({
      inventory: [potion],
      character: { alignment: 101 },
      carry: { hpCurrent: 42, mpCurrent: 5, nextAttackAt: 0, nextCastAt: 0 },
    })
    const register = vi.spyOn(h.combatRegistry, 'register')

    const events = run(h, drinkCommand({ target: '회복약' }))

    expect(typesOf(events)).toEqual(['inventory:removed', 'item:bounced', 'world:room'])
    expect(liveOf(h).inventory).toEqual([])
    expect(register).toHaveBeenCalledTimes(1)
  })
})

describe('item:drink — 실행과 소비(13·16·17단계)', () => {
  it('회복 물약: 회복량은 mrand(1,6) 한 번이고 spell_fail을 굴리지 않는다. 충전 2 → 1로 남는다', () => {
    const h = setupItemUse({ inventory: [makePotion()], character: { hpCurrent: 10 } })

    const events = run(h)

    expect(h.rngSpy.mock.calls).toEqual([[1, 6]])
    expect(typesOf(events)).toEqual([
      'magic:cast',
      'character:stats',
      'item:consumed',
      'inventory:updated',
    ])
    expect(events[0]).toEqual({
      type: 'magic:cast',
      outcome: 'restored',
      spellName: nameOf(SPELL_NO.SVIGOR),
      target: { kind: 'self' },
      effect: { kind: 'heal', amount: 1 },
      delivery: 'potion',
      notice: 'item',
    })
    expect(events[2]).toEqual({ type: 'item:consumed', action: 'drink', itemName: '회복약' })
    expect(events[3]).toEqual({
      type: 'inventory:updated',
      items: [{ id: 'pot-1', name: '회복약', equipped: false, slot: null }],
    })
    expect(liveOf(h).inventory[0]?.shotscur).toBe(1)
    expect(liveOf(h).character.hpCurrent).toBe(11)
    expect(liveOf(h).character.mpCurrent).toBe(5)
    expect(h.marks.at(-1)).toEqual(['objectDirty', 'pot-1'])
  })

  it('충전 1이면 마신 뒤 파괴한다 — inventory:removed와 툼스톤 마킹', () => {
    const h = setupItemUse({ inventory: [makePotion({ shotscur: 1 })] })

    const events = run(h)

    expect(typesOf(events).slice(-2)).toEqual(['item:consumed', 'inventory:removed'])
    expect(events.at(-1)).toEqual({ type: 'inventory:removed', ids: ['pot-1'] })
    expect(liveOf(h).inventory).toEqual([])
    expect(h.marks.at(-1)).toEqual(['objectDeleted', 'pot-1'])
  })

  it('착용 슬롯 물약을 이름으로 마셔 파괴하면 착용에서도 빠지고 전투상태를 다시 조립한다', () => {
    const potion = makePotion({ shotscur: 1, equipped: true, slot: 0 })
    const h = setupItemUse({
      inventory: [potion],
      carry: { hpCurrent: 42, mpCurrent: 5, nextAttackAt: 0, nextCastAt: 0 },
    })

    const events = run(h, drinkCommand({ target: '회복약' }))

    expect(events.at(-1)).toEqual({ type: 'inventory:removed', ids: ['pot-1'] })
    expect(liveOf(h).inventory).toEqual([])
    expect(h.combatRegistry.get(actor.characterId)).toBeDefined()
  })

  it('해독 물약은 최대 굴림이어도 spell_fail이 없다(D10 물약 면제)', () => {
    const potion = makePotion({ magicpower: SPELL_NO.SCUREP + 1 })
    const h = setupItemUse({ inventory: [potion], rng: maxRollRng })

    const events = run(h)

    expect(events[0]).toEqual(expect.objectContaining({ outcome: 'restored', delivery: 'potion' }))
    expect(h.rngSpy).not.toHaveBeenCalled()
  })

  it('은신 중이면 실행 전에 은신을 푼다(:632)', () => {
    const h = setupItemUse({ inventory: [makePotion()], character: hidden })

    run(h)

    expect(h.releaseStealth).toHaveBeenCalledWith(actor.characterId)
    expect(liveOf(h).character.hidden).toBeNull()
  })

  it('관찰자는 item:observed{drink}를 받고 방 뷰는 받지 않는다(:652)', () => {
    const h = setupItemUse({ inventory: [makePotion()], others: [observer()] })

    run(h)

    const observed = h.sendToCharacter.mock.calls.filter(([, e]) => e.type === 'item:observed')
    expect(observed).toEqual([
      [
        'char-2',
        {
          type: 'item:observed',
          actor: { characterId: actor.characterId, name: '무한도사' },
          action: 'drink',
          itemNames: ['회복약'],
          containerName: null,
          amount: null,
          wearflag: null,
        },
      ],
    ])
    expect(h.sendToCharacter.mock.calls.some(([, e]) => e.type === 'world:room')).toBe(false)
  })

  it('공격 물약은 자기 대상 피해이고 delivery만 싣는다 — 관찰자 시전 통지는 없다', () => {
    const potion = makePotion({ magicpower: SPELL_NO.SHURTS + 1 })
    const h = setupItemUse({ inventory: [potion], others: [observer()] })

    const events = run(h)

    expect(events[0]).toEqual(expect.objectContaining({ outcome: 'self', delivery: 'potion' }))
    expect(events[0]).not.toHaveProperty('notice')
    expect(h.sendToCharacter.mock.calls.some(([, e]) => e.type === 'magic:observed')).toBe(false)
    expect(typesOf(events)).toContain('item:consumed')
  })

  it('spell_fail로 실패하면 소비하지 않는다(원본 n=0) — 버프 물약, magic:cast{failed, delivery}만 남는다', () => {
    const potion = makePotion({ magicpower: SPELL_NO.SPROTE + 1 })
    const h = setupItemUse({ inventory: [potion], rng: maxRollRng, others: [observer()] })

    const events = run(h)

    expect(typesOf(events)).toEqual(['magic:cast', 'character:stats'])
    expect(events[0]).toEqual(expect.objectContaining({ outcome: 'failed', delivery: 'potion' }))
    expect(liveOf(h).inventory[0]?.shotscur).toBe(2)
    expect(h.markObjectDirty).not.toHaveBeenCalled()
    expect(h.sendToCharacter.mock.calls.some(([, e]) => e.type === 'item:observed')).toBe(false)
  })

  it('버프 물약은 통지 키가 cast가 아니면 notice를 싣는다(수호진 → item)', () => {
    const potion = makePotion({ magicpower: SPELL_NO.SPROTE + 1 })
    const h = setupItemUse({ inventory: [potion] })

    const events = run(h)

    expect(events[0]).toEqual(
      expect.objectContaining({ outcome: 'buffed', delivery: 'potion', notice: 'item' }),
    )
  })

  it('통지 키가 cast면 와이어 notice를 생략한다(발광 물약)', () => {
    const potion = makePotion({ magicpower: SPELL_NO.SLIGHT + 1 })
    const h = setupItemUse({ inventory: [potion] })

    const events = run(h)

    expect(events[0]).toEqual(expect.objectContaining({ outcome: 'buffed', delivery: 'potion' }))
    expect(events[0]).not.toHaveProperty('notice')
  })

  it('되쓰기(라이브 재조회) 실패로 succeeded=false면 소비하지 않는다', () => {
    const h = setupItemUse({ inventory: [makePotion()] })
    // 실행기가 전투상태를 등록한 뒤의 라이브 조회(시전자 반영 재조회)만 실패시킨다.
    h.liveGet.mockRestore()
    const rawGet = h.liveRegistry.get.bind(h.liveRegistry)
    const rawRegister = h.combatRegistry.register.bind(h.combatRegistry)
    let executed = false
    vi.spyOn(h.liveRegistry, 'get').mockImplementation((id) => (executed ? undefined : rawGet(id)))
    vi.spyOn(h.combatRegistry, 'register').mockImplementation((state) => {
      executed = true
      rawRegister(state)
    })

    const events = run(h)

    expect(events.at(-1)).toEqual(expect.objectContaining({ type: 'error', code: 'internal' }))
    expect(h.markObjectDirty).not.toHaveBeenCalled()
    expect(h.markObjectDeleted).not.toHaveBeenCalled()
    expect(typesOf(events)).not.toContain('item:consumed')
  })
})
