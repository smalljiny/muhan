import { describe, it, expect, vi } from 'vitest'
import { SPELL_NO, type ServerEvent } from 'shared'
import type { CombatStateCarry } from '../../combat/assemblePlayerCombatState.js'
import { maxRollRng } from '../../combat/dice.testutil.js'
import { CARETAKER, CLERIC, FIGHTER, MAGE } from '../../combat/constants.js'
import { grantBlind } from '../../combat/statusEffects.js'
import { OCLSEL, OEVILO, OGOODO } from '../../items/flags.js'
import { setFlag } from '../../world/door.js'
import { F_SET } from '../../world/hexFlags.js'
import { NO_FLAGS } from '../../world/roomFixtures.testutil.js'
import { RNOMAG } from '../../world/roomFlags.js'
import { SPELL_NOT_WIRED_MESSAGE } from '../castGates.js'
import { castCommand, expectWireValid, knownSpells, nameOf } from '../castFixtures.testutil.js'
import { makeToughCreature, NOW } from './attack.testutil.js'
import { makeGrowthCreature, observer } from './castHandler.testutil.js'
import {
  actor,
  drinker,
  eventsOf,
  innerFailRng,
  liveOf,
  makeWand,
  runZap as run,
  setupItemUse,
  typesOf,
  zapCommand,
  type ItemUseHarness,
} from './itemUse.testutil.js'

/**
 * item:zap — 원본 `zap()`·`zap_obj()`(magic1.c:673-811) 게이트 순서·문구·소비 규칙(스펙 §3.2 zap 열, G4·D10·D11·
 * D13·D13 확장). 거부 케이스는 원본 문구와 "부수효과 없음"(소지품·충전·방 바닥·은신 불변, 마킹·은신 해제·rng·전투
 * 등록 없음 → 시전 대기 미기록)을 함께 본다.
 */

// 시전 하네스(attack.testutil `setup`)가 `composeCharacterFlags` 계수를 `vi.mocked(...).mockClear()`로 비우므로
// 이 파일이 직접 단정하지 않아도 부분 mock이 있어야 한다(없으면 setup이 던진다).
vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

const HIDDEN_UNTIL = 10_000
const hidden = { hidden: { until: HIDDEN_UNTIL } }
/** zap 시전 대기 간격(magic1.c:759) — 직업 무관. */
const ZAP_WAIT = 3

/** 이미 등록된 전투상태의 carry — 시전 대기 시각만 바꾼다. */
function registeredCarry(nextCastAt = 0): CombatStateCarry {
  return {
    hpCurrent: 42,
    mpCurrent: 5,
    nextAttackAt: 0,
    nextCastAt,
    charmList: [],
    charmedPlayers: [],
    charmedUntil: 0,
  }
}

/** 거부 단정 — 원본 문구 하나, 부수효과 없음, 전투 미등록(시전 대기 미기록). */
function expectZapRejected(h: ItemUseHarness, events: readonly ServerEvent[], message: string) {
  expect(events).toEqual([{ type: 'error', code: 'rule_rejected', message, correlationId: 'z1' }])
  expect(h.marks).toEqual([])
  expect(h.releaseStealth).not.toHaveBeenCalled()
  expect(h.rngSpy).not.toHaveBeenCalled()
  expect(h.room.items).toEqual([])
  expect(h.combatRegistry.get(actor.characterId)).toBeUndefined()
}

/** 소지품의 막대 충전 — 없으면 undefined. */
function chargeOf(h: ItemUseHarness, objectId = 'wand-1'): number | undefined {
  return liveOf(h).inventory.find((doc) => doc._id === objectId)?.shotscur
}

describe('item:zap — 게이트 순서(부수효과 없는 거부)', () => {
  it('1단계: 지목이 없으면 "무엇을 사용합니까?"(magic1.c:684)', () => {
    const h = setupItemUse({ inventory: [makeWand()] })

    expectZapRejected(h, run(h, { type: 'item:zap', id: 'z1' }), '무엇을 사용합니까?')
  })

  it('2단계: 실명이면 해석 전에 "아무 것도 보이지 않습니다!"(:689)', () => {
    const h = setupItemUse({
      inventory: [makeWand()],
      character: grantBlind(drinker(), NOW + 10),
    })

    expectZapRejected(h, run(h, zapCommand({ target: '없는것' })), '아무 것도 보이지 않습니다!')
  })

  it('3단계: 소지품·착용 슬롯에 없으면 "그런것이 존재하지 않습니다."(:711)', () => {
    const h = setupItemUse({ inventory: [makeWand()] })

    expectZapRejected(h, run(h, zapCommand({ target: '칼' })), '그런것이 존재하지 않습니다.')
  })

  it('4단계: 막대가 아니면 "막대나 지팡이가 아닙니다."(:716)', () => {
    const h = setupItemUse({ inventory: [makeWand({ type: 6 })] })

    expectZapRejected(h, run(h), '막대나 지팡이가 아닙니다.')
  })

  it('5단계: 충전이 1 미만이면 "모두 써버렸습니다."(:721) — 미이식 주문보다 먼저다', () => {
    const h = setupItemUse({
      inventory: [makeWand({ shotscur: 0, magicpower: SPELL_NO.SRECAL + 1 })],
    })

    expectZapRejected(h, run(h), '모두 써버렸습니다.')
  })

  it('8단계: 미이식 주문 막대는 성향 위반이어도 튕기지 않고 거부한다(D5)', () => {
    const wand = makeWand({ magicpower: SPELL_NO.SRECAL + 1, flags: F_SET(NO_FLAGS, OGOODO) })
    const h = setupItemUse({ inventory: [wand], character: { alignment: -200, ...hidden } })

    expectZapRejected(h, run(h), SPELL_NOT_WIRED_MESSAGE)
    expect(liveOf(h).inventory).toEqual([wand])
    expect(liveOf(h).character.hidden).toEqual({ until: HIDDEN_UNTIL })
  })

  it('8단계 직후 대상 해석: 대상 오타는 대기 기록·충전 소모·은신 해제 없이 거부한다(D13)', () => {
    const wand = makeWand()
    const h = setupItemUse({ inventory: [wand], character: hidden })

    expectZapRejected(
      h,
      run(h, zapCommand({ objectId: 'wand-1', castTarget: '없는놈' })),
      '그런 것은 여기에 존재하지 않습니다.',
    )
    expect(liveOf(h).inventory).toEqual([wand])
    expect(liveOf(h).character.hidden).toEqual({ until: HIDDEN_UNTIL })
  })

  it('8단계 직후 대상 해석: 공격 막대로 사람을 지목하면 PvP 게이트가 부수효과 전에 거부한다(D7)', () => {
    const wand = makeWand()
    const h = setupItemUse({
      inventory: [wand],
      character: hidden,
      others: [observer()],
      othersInCombat: true,
    })
    const victimBefore = h.liveRegistry.get('char-2')

    expectZapRejected(
      h,
      run(h, zapCommand({ objectId: 'wand-1', castTarget: '조력자' })),
      // 시전자가 선하다(PCHAOS 없음) — 선악 판정(magic1.c:1058-1077).
      '미안하지만 당신은 선합니다.',
    )
    expect(chargeOf(h)).toBe(2)
    expect(liveOf(h).character.hidden).toEqual({ until: HIDDEN_UNTIL })
    expect(h.liveRegistry.get('char-2')).toBe(victimBefore)
  })

  it('8단계 직후 대상 해석: 디버프 막대를 대상 없이 쓰면 거부한다(D12)', () => {
    const wand = makeWand({ magicpower: SPELL_NO.SBEFUD + 1 })
    const h = setupItemUse({ inventory: [wand] })

    expectZapRejected(h, run(h), SPELL_NOT_WIRED_MESSAGE)
    expect(liveOf(h).inventory).toEqual([wand])
  })

  it('10단계: OCLSEL 직업 제한이면 원문으로 거부한다(:738)', () => {
    const h = setupItemUse({
      inventory: [makeWand({ flags: F_SET(NO_FLAGS, OCLSEL) })],
      character: hidden,
    })

    expectZapRejected(h, run(h), '당신직업세계에서 금하는 물건이기에 사용할 수 없습니다.')
    expect(liveOf(h).character.hidden).toEqual({ until: HIDDEN_UNTIL })
  })

  it('10단계: CARETAKER 이상은 OCLSEL을 통과한다', () => {
    const h = setupItemUse({
      inventory: [makeWand({ flags: F_SET(NO_FLAGS, OCLSEL) })],
      character: { class: CARETAKER },
      creatures: [makeGrowthCreature()],
    })

    const events = run(h, zapCommand({ objectId: 'wand-1', castTarget: '고블린' }))

    expect(events[0]).toMatchObject({ type: 'magic:cast', outcome: 'hit', delivery: 'wand' })
  })

  it('11단계: 주문 금지 방(RNOMAG)이면 "아무런 일도 일어나지 않습니다."(:744)', () => {
    const h = setupItemUse({ inventory: [makeWand()] })
    setFlag(h.room.flags, RNOMAG)

    expectZapRejected(h, run(h), '아무런 일도 일어나지 않습니다.')
  })

  it('11단계: 담긴 주문이 없으면(magicpower < 1) "아무런 일도 일어나지 않습니다."(:744)', () => {
    const h = setupItemUse({ inventory: [makeWand({ magicpower: 0 })] })

    expectZapRejected(h, run(h), '아무런 일도 일어나지 않습니다.')
  })

  it('12단계: 시전 대기 중이면 남은 초로 거부하고 은신·충전은 그대로다(:748-754)', () => {
    const wand = makeWand()
    const h = setupItemUse({
      inventory: [wand],
      character: hidden,
      carry: registeredCarry(NOW + 2),
    })

    const events = run(h)

    expect(events).toEqual([
      { type: 'error', code: 'rule_rejected', message: '2초동안 기다리세요.', correlationId: 'z1' },
    ])
    expect(h.marks).toEqual([])
    expect(h.releaseStealth).not.toHaveBeenCalled()
    expect(h.rngSpy).not.toHaveBeenCalled()
    expect(liveOf(h).inventory).toEqual([wand])
    expect(liveOf(h).character.hidden).toEqual({ until: HIDDEN_UNTIL })
    expect(h.combatRegistry.get(actor.characterId)?.nextCastAt).toBe(NOW + 2)
  })

  it('11단계가 12단계보다 먼저다: 대기 중이어도 주문 금지 방이면 "아무런 일도 일어나지 않습니다."', () => {
    const h = setupItemUse({
      inventory: [makeWand()],
      carry: registeredCarry(NOW + 2),
    })
    setFlag(h.room.flags, RNOMAG)

    expect(run(h)).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: '아무런 일도 일어나지 않습니다.',
        correlationId: 'z1',
      },
    ])
  })
})

describe('item:zap — 9단계 성향 튕김(부수효과)', () => {
  it.each([
    ['OGOODO', OGOODO, -101],
    ['OEVILO', OEVILO, 101],
  ] as const)(
    '%s 막대를 성향 위반자가 쓰면 방 바닥으로 가고 대기 기록·은신 해제·충전 소모가 없다(:724-730)',
    (_label, flag, alignment) => {
      const h = setupItemUse({
        inventory: [makeWand({ flags: F_SET(NO_FLAGS, flag) })],
        character: { alignment, ...hidden },
      })

      const events = run(h)

      expect(typesOf(events)).toEqual(['inventory:removed', 'item:bounced', 'world:room'])
      expect(events[1]).toEqual({ type: 'item:bounced', action: 'zap', itemName: '삭풍막대' })
      expect(liveOf(h).inventory).toEqual([])
      expect(h.room.items).toEqual([expect.objectContaining({ name: '삭풍막대', shotscur: 2 })])
      expect(h.releaseStealth).not.toHaveBeenCalled()
      expect(h.rngSpy).not.toHaveBeenCalled()
      expect(h.combatRegistry.get(actor.characterId)).toBeUndefined()
    },
  )
})

describe('item:zap — 시전 대기 공유(CAST와 같은 nextCastAt, 간격 3초 직업 무관)', () => {
  it('CAST 직후 zap은 시전 대기로 거부된다', () => {
    const h = setupItemUse({
      inventory: [makeWand()],
      character: { class: MAGE, mpCurrent: 50, spells: knownSpells(SPELL_NO.SHURTS) },
      creatures: [makeToughCreature()],
    })
    eventsOf(h.handler(castCommand(nameOf(SPELL_NO.SHURTS), { target: '고블린' }), actor))
    h.marks.length = 0
    h.rngSpy.mockClear()

    const events = run(h, zapCommand({ objectId: 'wand-1', castTarget: '고블린' }))

    expect(events).toEqual([
      { type: 'error', code: 'rule_rejected', message: '3초동안 기다리세요.', correlationId: 'z1' },
    ])
    expect(chargeOf(h)).toBe(2)
    expect(h.rngSpy).not.toHaveBeenCalled()
  })

  it('zap 직후 CAST는 3초 대기로 거부되고, now === nextCastAt이면 통과한다', () => {
    const h = setupItemUse({
      inventory: [makeWand()],
      character: { class: MAGE, mpCurrent: 50, spells: knownSpells(SPELL_NO.SHURTS) },
      creatures: [makeToughCreature()],
    })
    run(h, zapCommand({ objectId: 'wand-1', castTarget: '고블린' }))
    const cast = () =>
      eventsOf(h.handler(castCommand(nameOf(SPELL_NO.SHURTS), { target: '고블린' }), actor))

    expect(cast()).toEqual([
      { type: 'error', code: 'rule_rejected', message: '3초동안 기다리세요.' },
    ])
    h.nowFn.mockReturnValue(NOW + ZAP_WAIT)
    expect(cast()[0]).toMatchObject({ type: 'magic:cast', outcome: 'hit' })
  })

  it('미등록 시전자는 조립·등록 뒤 대기를 쓰고, 실행기 재조립(영역 성장)도 값을 잇는다(T10.2)', () => {
    const h = setupItemUse({ inventory: [makeWand()], creatures: [makeGrowthCreature()] })
    expect(h.combatRegistry.get(actor.characterId)).toBeUndefined()

    run(h, zapCommand({ objectId: 'wand-1', castTarget: '고블린' }))

    // 전제 — 영역 성장이 refreshCombatState 재조립을 일으켰다.
    expect(liveOf(h).character.realm.some((value) => value > 0)).toBe(true)
    expect(h.combatRegistry.get(actor.characterId)?.nextCastAt).toBe(NOW + ZAP_WAIT)
  })

  it('등록된 FIGHTER도 간격은 3초다(CAST 간격 5초와 무관, :759)', () => {
    const h = setupItemUse({
      inventory: [makeWand({ magicpower: SPELL_NO.SPROTE + 1 })],
      character: { class: FIGHTER },
      carry: registeredCarry(),
    })

    run(h)

    expect(h.combatRegistry.get(actor.characterId)?.nextCastAt).toBe(NOW + ZAP_WAIT)
    expect(h.combatRegistry.get(actor.characterId)?.hpCurrent).toBe(42)
  })
})

describe('item:zap — 명령 단계 spell_fail·실행·소비(13~17단계)', () => {
  it('15단계: 명령 단계 spell_fail에 실패하면 충전 1만 쓰고 파괴하지 않는다 — 효과 없음(:761-764)', () => {
    const h = setupItemUse({
      inventory: [makeWand()],
      character: hidden,
      creatures: [makeGrowthCreature()],
      rng: maxRollRng,
    })

    const events = run(h, zapCommand({ objectId: 'wand-1', castTarget: '고블린' }))

    expect(events).toEqual([
      {
        type: 'magic:cast',
        outcome: 'failed',
        spellName: nameOf(SPELL_NO.SHURTS),
        delivery: 'wand',
      },
      { type: 'inventory:updated', items: [expect.objectContaining({ id: 'wand-1' })] },
    ])
    expectWireValid(events)
    expect(h.rngSpy.mock.calls).toEqual([[1, 100]])
    expect(chargeOf(h)).toBe(1)
    expect(h.markObjectDeleted).not.toHaveBeenCalled()
    expect(h.marks).toContainEqual(['objectDirty', 'wand-1'])
    expect(h.releaseStealth).toHaveBeenCalledWith(actor.characterId)
    expect(liveOf(h).character.hidden).toBeNull()
    expect(h.combatRegistry.get(actor.characterId)?.nextCastAt).toBe(NOW + ZAP_WAIT)
    expect(h.room.creatures[0]?.hpcur).toBe(makeGrowthCreature().hpcur)
  })

  it('공격 막대로 몬스터를 맞히면 주문과 같은 체력 막대가 있다', () => {
    const h = setupItemUse({
      inventory: [makeWand()],
      creatures: [makeToughCreature({ hpmax: 1600, hpcur: 854 })],
    })

    const events = run(h, zapCommand({ objectId: 'wand-1', castTarget: '고블린' }))

    expect(h.room.creatures[0]?.hpcur).toBeLessThan(854)
    expect(events[0]).toMatchObject({
      outcome: 'hit',
      delivery: 'wand',
      targetHealth: { cells: 8, tier: 'yellow' },
    })
  })

  it('16·17단계: 공격 막대로 몬스터를 맞히면 충전 1 → 0이 되어도 소지품에 남는다(:802-807)', () => {
    const h = setupItemUse({
      inventory: [makeWand({ shotscur: 1 })],
      creatures: [makeGrowthCreature()],
      others: [observer()],
    })

    const events = run(h, zapCommand({ objectId: 'wand-1', castTarget: '고블린' }))

    expect(events[0]).toEqual(
      expect.objectContaining({ type: 'magic:cast', outcome: 'hit', delivery: 'wand' }),
    )
    expect(events.at(-1)).toEqual({
      type: 'inventory:updated',
      items: [expect.objectContaining({ id: 'wand-1' })],
    })
    // 원본 zap 소비에는 문구가 없다(use_output은 포트 스키마 밖) — item:consumed를 보내지 않는다.
    expect(typesOf(events)).not.toContain('item:consumed')
    expect(typesOf(events)).not.toContain('inventory:removed')
    expectWireValid(events)
    expect(chargeOf(h)).toBe(0)
    expect(h.markObjectDeleted).not.toHaveBeenCalled()
    expect(liveOf(h).character.mpCurrent).toBe(5)
    expect(h.sendToCharacter.mock.calls.some(([, e]) => e.type === 'magic:observed')).toBe(true)
    expect(h.sendToCharacter.mock.calls.some(([, e]) => e.type === 'item:observed')).toBe(false)
  })

  it('충전이 0이 된 막대는 다음 zap에서 "모두 써버렸습니다."로 거부된다', () => {
    const h = setupItemUse({
      inventory: [makeWand({ magicpower: SPELL_NO.SPROTE + 1, shotscur: 1 })],
    })

    run(h)
    h.nowFn.mockReturnValue(NOW + ZAP_WAIT)

    expect(run(h)).toEqual([
      { type: 'error', code: 'rule_rejected', message: '모두 써버렸습니다.', correlationId: 'z1' },
    ])
  })

  it('버프 막대를 같은 방 다른 플레이어에게 쓴다', () => {
    const other = observer()
    const h = setupItemUse({
      inventory: [makeWand({ magicpower: SPELL_NO.SPROTE + 1 })],
      others: [other],
    })

    const events = run(h, zapCommand({ objectId: 'wand-1', castTarget: other.name }))

    expect(events[0]).toMatchObject({
      type: 'magic:cast',
      outcome: 'buffed',
      delivery: 'wand',
      target: { kind: 'player' },
    })
    expect(chargeOf(h)).toBe(1)
    expectWireValid(events)
  })

  it('주문 안쪽 spell_fail로 실패하면(succeeded=false) 충전이 남고 대기는 기록된다(원본 n = 0)', () => {
    const wand = makeWand({ magicpower: SPELL_NO.SPROTE + 1 })
    const h = setupItemUse({ inventory: [wand], rng: innerFailRng() })

    const events = run(h)

    expect(events[0]).toEqual(
      expect.objectContaining({ type: 'magic:cast', outcome: 'failed', delivery: 'wand' }),
    )
    expect(typesOf(events)).not.toContain('inventory:updated')
    expect(liveOf(h).inventory).toEqual([wand])
    expect(h.markObjectDirty).not.toHaveBeenCalled()
    expect(h.combatRegistry.get(actor.characterId)?.nextCastAt).toBe(NOW + ZAP_WAIT)
  })

  it('되쓰기(라이브 재조회) 실패로 succeeded=false면 충전을 쓰지 않는다', () => {
    const wand = makeWand({ magicpower: SPELL_NO.SPROTE + 1 })
    const h = setupItemUse({ inventory: [wand], carry: registeredCarry() })
    // 등록 상태가 있어 14단계는 등록하지 않는다 — 실행기 등록 뒤 첫 라이브 조회(시전자 반영 재조회)만 실패시킨다.
    // 그 뒤 조회는 되살려, 소비를 잘못 부르면 충전이 실제로 줄어 이 케이스가 깨지게 한다.
    h.liveGet.mockRestore()
    const rawGet = h.liveRegistry.get.bind(h.liveRegistry)
    const rawRegister = h.combatRegistry.register.bind(h.combatRegistry)
    let failNext = false
    vi.spyOn(h.liveRegistry, 'get').mockImplementation((id) => {
      if (!failNext) return rawGet(id)
      failNext = false
      return undefined
    })
    vi.spyOn(h.combatRegistry, 'register').mockImplementation((state) => {
      failNext = true
      rawRegister(state)
    })

    const events = run(h)

    expect(events.at(-1)).toEqual(expect.objectContaining({ type: 'error', code: 'internal' }))
    expect(typesOf(events)).not.toContain('inventory:updated')
    expect(h.markObjectDirty).not.toHaveBeenCalled()
    expect(rawGet(actor.characterId)?.inventory).toEqual([wand])
  })

  it('착용 슬롯 막대도 이름으로 찾아 쓰고, 충전만 줄어 착용은 유지된다', () => {
    const h = setupItemUse({
      inventory: [makeWand({ magicpower: SPELL_NO.SPROTE + 1, equipped: true, slot: 0 })],
      carry: registeredCarry(),
    })

    const events = run(h, zapCommand({ target: '삭풍막대' }))

    expect(events.at(-1)).toEqual({
      type: 'inventory:updated',
      items: [expect.objectContaining({ id: 'wand-1' })],
    })
    expect(liveOf(h).inventory).toEqual([
      expect.objectContaining({ _id: 'wand-1', equipped: true, shotscur: 1 }),
    ])
  })

  it('백치술 막대는 몬스터 손실량을 막대 주사위(ndice·sdice·pdice)로 굴린다(D11, magic7.c:481-482)', () => {
    const h = setupItemUse({
      inventory: [makeWand({ magicpower: SPELL_NO.SDREXP + 1, ndice: 2, sdice: 6, pdice: 3 })],
      creatures: [makeToughCreature({ experience: 1000 })],
    })

    const events = run(h, zapCommand({ objectId: 'wand-1', castTarget: '고블린' }))

    expect(events[0]).toMatchObject({ type: 'magic:cast', outcome: 'debuffed', delivery: 'wand' })
    // 명령 단계 spell_fail 1회 → 손실량 dice(2,6,3) 2회(최소 굴림 1+1+3 = 5, 30배 없음).
    expect(h.rngSpy.mock.calls).toEqual([
      [1, 100],
      [1, 6],
      [1, 6],
    ])
    expect(h.room.creatures[0]?.experience).toBe(1000 - 5)
    expect(chargeOf(h)).toBe(1)
  })
})

describe('item:zap — 아이템 사전 게이트(D13 확장): 충전·대기·은신 해제·spell_fail 없이 거부', () => {
  /** 사전 게이트 거부 공통 — 충전 유지·대기 미기록·은신 유지. */
  function expectPreGateRejected(
    h: ItemUseHarness,
    events: readonly ServerEvent[],
    message: string,
  ) {
    expectZapRejected(h, events, message)
    expect(chargeOf(h)).toBe(2)
    expect(liveOf(h).character.hidden).toEqual({ until: HIDDEN_UNTIL })
  }

  it('경로 지팡이(봉합구, 54): SUB_DM 미만 시전자는 봉합구 직업 문구로 거부하고 직후 CAST는 대기 없이 통과한다', () => {
    const h = setupItemUse({
      inventory: [makeWand({ name: '경로 지팡이', magicpower: SPELL_NO.SSILNC + 1 })],
      character: {
        class: MAGE,
        mpCurrent: 50,
        spells: knownSpells(SPELL_NO.SHURTS),
        ...hidden,
      },
      creatures: [makeToughCreature()],
    })

    expectPreGateRejected(
      h,
      run(h, zapCommand({ objectId: 'wand-1', castTarget: '고블린' })),
      '그 주문을 펼치기엔 당신의 능력이 부족합니다.',
    )
    const cast = eventsOf(
      h.handler(castCommand(nameOf(SPELL_NO.SHURTS), { target: '고블린' }), actor),
    )
    expect(cast.find((e) => e.type === 'magic:cast')).toMatchObject({ outcome: 'hit' })
  })

  it.each([
    ['미습득', {}, '당신은 아직 그런 주문을 터득하지 못했습니다.'],
    [
      '비불제자(원본 PROMPT 소비 버그 대신 소비 없는 거부)',
      { spells: knownSpells(SPELL_NO.SRVIGO) },
      '이 주술은 불제자만이 사용할 수 있습니다.',
    ],
    [
      '마나 12 미만',
      { spells: knownSpells(SPELL_NO.SRVIGO), class: CLERIC, mpCurrent: 11 },
      '당신의 도력이 부족합니다',
    ],
  ])('목탁(전회복): %s이면 원본 문구로 거부한다(magic8.c:30-41)', (_label, character, message) => {
    const h = setupItemUse({
      inventory: [makeWand({ name: '목탁', magicpower: SPELL_NO.SRVIGO + 1 })],
      character: { ...character, ...hidden },
    })

    expectPreGateRejected(h, run(h), message)
  })

  it('목탁: 습득한 불제자가 마나 12면 마나를 쓰지 않고 펼치고 충전 1을 쓴다', () => {
    const h = setupItemUse({
      inventory: [makeWand({ name: '목탁', magicpower: SPELL_NO.SRVIGO + 1 })],
      character: { spells: knownSpells(SPELL_NO.SRVIGO), class: CLERIC, mpCurrent: 12 },
    })

    const events = run(h)

    expect(events[0]).toEqual(
      expect.objectContaining({ type: 'magic:cast', outcome: 'restored', delivery: 'wand' }),
    )
    expect(events.at(-1)).toMatchObject({ type: 'inventory:updated' })
    expect(chargeOf(h)).toBe(1)
    expect(liveOf(h).character.mpCurrent).toBe(12)
  })
})
