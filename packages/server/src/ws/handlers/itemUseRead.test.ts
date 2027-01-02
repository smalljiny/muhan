import { describe, it, expect, vi } from 'vitest'
import { SPELL_NO, type ServerEvent } from 'shared'
import { maxRollRng } from '../../combat/dice.testutil.js'
import { CARETAKER, CLERIC } from '../../combat/constants.js'
import { grantBlind } from '../../combat/statusEffects.js'
import { OCLSEL, OEVILO, OGOODO } from '../../items/flags.js'
import { setFlag } from '../../world/door.js'
import { F_SET } from '../../world/hexFlags.js'
import { NO_FLAGS } from '../../world/roomFixtures.testutil.js'
import { RSUVIV } from '../../world/moveGates.js'
import { RNOMAG } from '../../world/roomFlags.js'
import { SPELL_NOT_WIRED_MESSAGE } from '../castGates.js'
import { expectWireValid, knownSpells, nameOf } from '../castFixtures.testutil.js'
import { NOW, makeToughCreature } from './attack.testutil.js'
import { makeGrowthCreature, observer } from './castHandler.testutil.js'
import {
  actor,
  drinker,
  makeScroll,
  readCommand,
  setupItemUse,
  type ItemUseHarness,
  innerFailRng,
  liveOf,
  runRead as run,
  typesOf,
} from './itemUse.testutil.js'

/**
 * item:read — 원본 `readscroll()`(magic1.c:352-487) 게이트 순서·문구·소비 규칙(스펙 §3.2 읽어 열, G3·D8·D10·D13).
 * 거부 케이스는 원본 문구와 "부수효과 없음"(소지품·방 바닥·은신 불변, 마킹·은신 해제·rng·전투 등록 없음, 읽기 대기
 * 미기록)을 함께 본다.
 */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

const HIDDEN_UNTIL = 10_000
const hidden = { hidden: { until: HIDDEN_UNTIL } }

/** 거부 단정 — 원본 문구 하나, 부수효과 없음, 읽기 대기 미기록. */
function expectReadRejected(h: ItemUseHarness, events: readonly ServerEvent[], message: string) {
  expect(events).toEqual([{ type: 'error', code: 'rule_rejected', message, correlationId: 'r1' }])
  expect(h.marks).toEqual([])
  expect(h.releaseStealth).not.toHaveBeenCalled()
  expect(h.rngSpy).not.toHaveBeenCalled()
  expect(h.room.items).toEqual([])
  expect(h.combatRegistry.get(actor.characterId)).toBeUndefined()
  expect(h.readCooldowns.remaining(actor.characterId, NOW)).toBe(0)
}

describe('item:read — 게이트 순서(부수효과 없는 거부)', () => {
  it('1단계: 지목이 없으면 "무엇을 읽습니까?"(magic1.c:375)', () => {
    const h = setupItemUse({ inventory: [makeScroll()] })

    expectReadRejected(h, run(h, { type: 'item:read', id: 'r1' }), '무엇을 읽습니까?')
  })

  it('2단계: 실명이면 해석 전에 "당신은 그것을 읽을 수 있는 능력이 없습니다."(:380)', () => {
    const h = setupItemUse({
      inventory: [makeScroll()],
      character: grantBlind(drinker(), NOW + 10),
    })

    expectReadRejected(
      h,
      run(h, readCommand({ target: '없는것' })),
      '당신은 그것을 읽을 수 있는 능력이 없습니다.',
    )
  })

  it('3단계: 소지품·착용 슬롯에 없으면 " 그런것이 존재하지 않습니다."(:401, 앞 공백까지 원문)', () => {
    const h = setupItemUse({ inventory: [makeScroll()] })

    expectReadRejected(h, run(h, readCommand({ target: '칼' })), ' 그런것이 존재하지 않습니다.')
  })

  it('4단계: 두루마리가 아니면 "이것은 문서구가 아닙니다."(:411)', () => {
    const h = setupItemUse({ inventory: [makeScroll({ type: 6 })] })

    expectReadRejected(h, run(h), '이것은 문서구가 아닙니다.')
  })

  it('5단계: 습득 레벨(ndice)이 레벨보다 높으면 아이템 이름을 넣은 원문으로 거부한다(:417)', () => {
    const h = setupItemUse({ inventory: [makeScroll({ ndice: 8 })], character: { level: 7 } })

    expectReadRejected(
      h,
      run(h),
      '당신의 능력으로는 상처비서의 내용을 파악하지 못해 연마할 수 없습니다.',
    )
  })

  it('5단계: ndice가 레벨과 같으면 통과한다', () => {
    const h = setupItemUse({
      inventory: [makeScroll({ ndice: 7 })],
      character: { level: 7 },
      creatures: [makeGrowthCreature()],
    })

    expect(typesOf(run(h, readCommand({ objectId: 'scr-1', castTarget: '고블린' })))).toContain(
      'item:consumed',
    )
  })

  it('8단계: 미이식 주문 두루마리는 성향 위반이어도 튕기지 않고 거부한다(D5)', () => {
    const scroll = makeScroll({
      magicpower: SPELL_NO.SRECAL + 1,
      flags: F_SET(NO_FLAGS, OGOODO),
    })
    const h = setupItemUse({ inventory: [scroll], character: { alignment: -200, ...hidden } })

    expectReadRejected(h, run(h), SPELL_NOT_WIRED_MESSAGE)
    expect(liveOf(h).inventory).toEqual([scroll])
    expect(liveOf(h).character.hidden).toEqual({ until: HIDDEN_UNTIL })
  })

  it('8단계 직후 대상 해석: 대상 오타는 대기 기록·파괴·은신 해제 없이 거부한다(D13)', () => {
    const scroll = makeScroll()
    const h = setupItemUse({ inventory: [scroll], character: hidden })

    expectReadRejected(
      h,
      run(h, readCommand({ objectId: 'scr-1', castTarget: '없는놈' })),
      '그런 것은 여기에 존재하지 않습니다.',
    )
    expect(liveOf(h).inventory).toEqual([scroll])
    expect(liveOf(h).character.hidden).toEqual({ until: HIDDEN_UNTIL })
  })

  it('8단계 직후 대상 해석: 공격 두루마리로 사람을 지목하면 PvP 게이트가 부수효과 전에 거부한다(D7)', () => {
    const scroll = makeScroll()
    const h = setupItemUse({
      inventory: [scroll],
      character: hidden,
      others: [observer()],
      othersInCombat: true,
    })
    const victimBefore = h.liveRegistry.get('char-2')

    expectReadRejected(
      h,
      run(h, readCommand({ objectId: 'scr-1', castTarget: '조력자' })),
      // 시전자가 선하다(PCHAOS 없음) — 선악 판정(magic1.c:1058-1077).
      '미안하지만 당신은 선합니다.',
    )
    expect(liveOf(h).inventory).toEqual([scroll])
    expect(liveOf(h).character.hidden).toEqual({ until: HIDDEN_UNTIL })
    expect(h.liveRegistry.get('char-2')).toBe(victimBefore)
  })

  it('8단계 직후 대상 해석: 디버프 두루마리를 대상 없이 읽으면 거부한다(D12)', () => {
    const scroll = makeScroll({ magicpower: SPELL_NO.SBEFUD + 1 })
    const h = setupItemUse({ inventory: [scroll] })

    expectReadRejected(h, run(h), SPELL_NOT_WIRED_MESSAGE)
    expect(liveOf(h).inventory).toEqual([scroll])
  })

  it('10단계: OCLSEL 직업 제한이면 금서 원문으로 거부한다(:434)', () => {
    const h = setupItemUse({
      inventory: [makeScroll({ flags: F_SET(NO_FLAGS, OCLSEL) })],
      character: hidden,
    })

    expectReadRejected(
      h,
      run(h),
      '이것은 당신의 직업에서 금하는 금서이기 때문에 내용을 읽을 수 없습니다.',
    )
    expect(liveOf(h).character.hidden).toEqual({ until: HIDDEN_UNTIL })
  })

  it('10단계: CARETAKER 이상은 OCLSEL을 통과한다', () => {
    const h = setupItemUse({
      inventory: [makeScroll({ flags: F_SET(NO_FLAGS, OCLSEL) })],
      character: { class: CARETAKER },
      creatures: [makeGrowthCreature()],
    })

    expect(typesOf(run(h, readCommand({ objectId: 'scr-1', castTarget: '고블린' })))).toContain(
      'item:consumed',
    )
  })

  it('11단계: 주문 금지 방(RNOMAG)이면 "아무런 일도 일어나지 않았습니다."(:439)', () => {
    const h = setupItemUse({ inventory: [makeScroll()] })
    setFlag(h.room.flags, RNOMAG)

    expectReadRejected(h, run(h), '아무런 일도 일어나지 않았습니다.')
  })

  it('11단계: 담긴 주문이 없으면 "아무런 일도 일어나지 않았습니다."(:439)', () => {
    const h = setupItemUse({ inventory: [makeScroll({ magicpower: 0 })] })

    expectReadRejected(h, run(h), '아무런 일도 일어나지 않았습니다.')
  })

  it('11단계가 12단계보다 먼저다: 대기 중이어도 주문 금지 방이면 "아무런 일도 일어나지 않았습니다."', () => {
    const h = setupItemUse({ inventory: [makeScroll()] })
    setFlag(h.room.flags, RNOMAG)
    h.readCooldowns.consume(actor.characterId, NOW, 3)

    const events = run(h)

    expect(events).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: '아무런 일도 일어나지 않았습니다.',
        correlationId: 'r1',
      },
    ])
    expect(h.readCooldowns.remaining(actor.characterId, NOW)).toBe(3)
  })

  it('12단계: 읽기 대기 중이면 남은 초로 거부하고 은신·두루마리는 그대로다(:443-449)', () => {
    const scroll = makeScroll()
    const h = setupItemUse({ inventory: [scroll], character: hidden })
    h.readCooldowns.consume(actor.characterId, NOW - 1, 3)

    const events = run(h)

    expect(events).toEqual([
      { type: 'error', code: 'rule_rejected', message: '2초동안 기다리세요.', correlationId: 'r1' },
    ])
    expect(h.marks).toEqual([])
    expect(h.releaseStealth).not.toHaveBeenCalled()
    expect(h.rngSpy).not.toHaveBeenCalled()
    expect(liveOf(h).inventory).toEqual([scroll])
    expect(liveOf(h).character.hidden).toEqual({ until: HIDDEN_UNTIL })
  })
})

describe('item:read — 9단계 성향 튕김(부수효과)', () => {
  it('OEVILO 두루마리를 성향 101이 읽으면 방 바닥으로 간다(:420-426)', () => {
    const h = setupItemUse({
      inventory: [makeScroll({ flags: F_SET(NO_FLAGS, OEVILO) })],
      character: { alignment: 101 },
    })

    const events = run(h)

    expect(typesOf(events)).toEqual(['inventory:removed', 'item:bounced', 'world:room'])
    expect(liveOf(h).inventory).toEqual([])
    expect(h.readCooldowns.remaining(actor.characterId, NOW)).toBe(0)
  })

  it('OGOODO 두루마리를 성향 -101이 읽으면 방 바닥으로 가고 대기 기록·은신 해제·효과가 없다(:420-426)', () => {
    const scroll = makeScroll({ flags: F_SET(NO_FLAGS, OGOODO) })
    const h = setupItemUse({ inventory: [scroll], character: { alignment: -101, ...hidden } })

    const events = run(h)

    expect(typesOf(events)).toEqual(['inventory:removed', 'item:bounced', 'world:room'])
    expect(events[1]).toEqual({ type: 'item:bounced', action: 'read', itemName: '상처비서' })
    expect(liveOf(h).inventory).toEqual([])
    expect(h.room.items).toEqual([expect.objectContaining({ name: '상처비서' })])
    expect(h.releaseStealth).not.toHaveBeenCalled()
    expect(h.rngSpy).not.toHaveBeenCalled()
    expect(h.readCooldowns.remaining(actor.characterId, NOW)).toBe(0)
  })
})

describe('item:read — 대기·명령 단계 spell_fail·실행·소비(13~17단계)', () => {
  it('15단계: 명령 단계 spell_fail에 실패하면 파괴하고 대기는 기록된다 — 효과 없음(:456-460)', () => {
    const scroll = makeScroll()
    const h = setupItemUse({
      inventory: [scroll],
      character: hidden,
      creatures: [makeGrowthCreature()],
      rng: maxRollRng,
    })

    const events = run(h, readCommand({ objectId: 'scr-1', castTarget: '고블린' }))

    expect(events).toEqual([
      {
        type: 'magic:cast',
        outcome: 'failed',
        spellName: nameOf(SPELL_NO.SHURTS),
        delivery: 'scroll',
      },
      { type: 'item:consumed', action: 'read', itemName: '상처비서' },
      { type: 'inventory:removed', ids: ['scr-1'] },
    ])
    expectWireValid(events)
    expect(h.rngSpy.mock.calls).toEqual([[1, 100]])
    expect(liveOf(h).inventory).toEqual([])
    expect(h.marks).toContainEqual(['objectDeleted', 'scr-1'])
    expect(h.releaseStealth).toHaveBeenCalledWith(actor.characterId)
    expect(liveOf(h).character.hidden).toBeNull()
    expect(h.readCooldowns.remaining(actor.characterId, NOW)).toBe(3)
    expect(h.room.creatures[0]?.hpcur).toBe(makeGrowthCreature().hpcur)
  })

  it('공격 두루마리로 몬스터를 맞히면 주문과 같은 체력 막대가 있다', () => {
    const h = setupItemUse({
      inventory: [makeScroll()],
      creatures: [makeToughCreature({ hpmax: 1600, hpcur: 854 })],
    })

    const events = run(h, readCommand({ objectId: 'scr-1', castTarget: '고블린' }))

    expect(h.room.creatures[0]?.hpcur).toBeLessThan(854)
    expect(events[0]).toMatchObject({
      outcome: 'hit',
      delivery: 'scroll',
      targetHealth: { cells: 8, tier: 'yellow' },
    })
  })

  it('16·17단계: 공격 두루마리로 몬스터를 맞히면 영역이 자라고 두루마리가 사라진다(:476-483)', () => {
    const h = setupItemUse({
      inventory: [makeScroll()],
      creatures: [makeGrowthCreature()],
      others: [observer()],
    })

    const events = run(h, readCommand({ objectId: 'scr-1', castTarget: '고블린' }))

    expect(events[0]).toEqual(
      expect.objectContaining({ type: 'magic:cast', outcome: 'hit', delivery: 'scroll' }),
    )
    expect(typesOf(events).slice(-2)).toEqual(['item:consumed', 'inventory:removed'])
    expect(events.at(-2)).toEqual({ type: 'item:consumed', action: 'read', itemName: '상처비서' })
    expectWireValid(events)
    expect(liveOf(h).inventory).toEqual([])
    expect(liveOf(h).character.realm.some((value) => value > 0)).toBe(true)
    expect(liveOf(h).character.mpCurrent).toBe(5)
    // 두루마리 공격은 관찰 통지가 있다(물약만 생략).
    expect(h.sendToCharacter.mock.calls.some(([, e]) => e.type === 'magic:observed')).toBe(true)
    // 원본 읽기 소비에는 방 문구가 없다.
    expect(h.sendToCharacter.mock.calls.some(([, e]) => e.type === 'item:observed')).toBe(false)
  })

  it('버프 두루마리를 같은 방 다른 플레이어에게 읽어 준다', () => {
    const other = observer()
    const h = setupItemUse({
      inventory: [makeScroll({ magicpower: SPELL_NO.SPROTE + 1 })],
      others: [other],
    })

    const events = run(h, readCommand({ objectId: 'scr-1', castTarget: other.name }))

    expect(events[0]).toMatchObject({
      type: 'magic:cast',
      outcome: 'buffed',
      delivery: 'scroll',
      target: { kind: 'player' },
    })
    expect(events.at(-1)).toEqual({ type: 'inventory:removed', ids: ['scr-1'] })
    expectWireValid(events)
  })

  it('주문 안쪽 spell_fail로 실패하면(succeeded=false) 두루마리가 남고 대기는 기록된다(원본 n = 0)', () => {
    const scroll = makeScroll({ magicpower: SPELL_NO.SPROTE + 1 })
    const h = setupItemUse({ inventory: [scroll], rng: innerFailRng() })

    const events = run(h)

    expect(events[0]).toEqual(
      expect.objectContaining({ type: 'magic:cast', outcome: 'failed', delivery: 'scroll' }),
    )
    expect(typesOf(events)).not.toContain('item:consumed')
    expect(liveOf(h).inventory).toEqual([scroll])
    expect(h.markObjectDeleted).not.toHaveBeenCalled()
    expect(h.readCooldowns.remaining(actor.characterId, NOW)).toBe(3)
  })

  it('읽은 직후 다른 두루마리는 대기로 거부되고, 3초 뒤(now === nextAt)에는 읽힌다', () => {
    const second = makeScroll({ _id: 'scr-2', name: '두번째비서', keys: ['두번째비서'] })
    const h = setupItemUse({
      inventory: [makeScroll({ magicpower: SPELL_NO.SPROTE + 1 }), second],
    })

    run(h)
    const waiting = run(h, readCommand({ objectId: 'scr-2' }))
    h.nowFn.mockReturnValue(NOW + 3)
    const after = run(h, readCommand({ objectId: 'scr-2' }))

    expect(waiting).toEqual([
      { type: 'error', code: 'rule_rejected', message: '3초동안 기다리세요.', correlationId: 'r1' },
    ])
    expect(after.at(-1)).toEqual({ type: 'inventory:removed', ids: ['scr-2'] })
  })

  it('착용 슬롯 두루마리도 이름으로 찾아 읽고, 파괴되면 착용에서 빠진다', () => {
    const scroll = makeScroll({ magicpower: SPELL_NO.SPROTE + 1, equipped: true, slot: 0 })
    const h = setupItemUse({
      inventory: [scroll],
      carry: {
        hpCurrent: 42,
        mpCurrent: 5,
        nextAttackAt: 0,
        nextCastAt: 0,
        charmList: [],
        charmedPlayers: [],
        charmedUntil: 0,
      },
    })

    const events = run(h, readCommand({ target: '상처비서' }))

    expect(events.at(-1)).toEqual({ type: 'inventory:removed', ids: ['scr-1'] })
    expect(liveOf(h).inventory).toEqual([])
  })
})

describe('item:read — 아이템 사전 게이트(D13 확장): 소비·대기·은신 해제·spell_fail 없이 거부', () => {
  /** 사전 게이트 거부 공통 — 두루마리 유지·대기 미기록(직후 다른 두루마리를 바로 읽을 수 있음)·은신 유지. */
  function expectPreGateRejected(
    h: ItemUseHarness,
    events: readonly ServerEvent[],
    message: string,
  ) {
    expectReadRejected(h, events, message)
    expect(liveOf(h).inventory).toHaveLength(1)
    expect(liveOf(h).character.hidden).toEqual({ until: HIDDEN_UNTIL })
  }

  it('실명지전(53): SUB_DM 미만 시전자는 실명 직업 문구로 거부한다(magic8.c:204)', () => {
    const h = setupItemUse({
      inventory: [makeScroll({ magicpower: SPELL_NO.SBLIND + 1 })],
      character: hidden,
      creatures: [makeGrowthCreature()],
    })

    expectPreGateRejected(
      h,
      run(h, readCommand({ objectId: 'scr-1', castTarget: '고블린' })),
      '당신은 사용할 권한이 없는 주문입니다.',
    )
  })

  it('이혼대법전(55): 대련장(RSUVIV)에서는 대련장 문구로 거부한다(magic8.c:684)', () => {
    const h = setupItemUse({
      inventory: [makeScroll({ magicpower: SPELL_NO.SCHARM + 1 })],
      character: hidden,
      creatures: [makeGrowthCreature()],
    })
    setFlag(h.room.flags, RSUVIV)

    expectPreGateRejected(
      h,
      run(h, readCommand({ objectId: 'scr-1', castTarget: '고블린' })),
      '대련장에서는 이 주문을 사용할 수 없습니다.',
    )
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
  ])('전회복지: %s이면 원본 문구로 거부한다(magic8.c:30-41)', (_label, character, message) => {
    const h = setupItemUse({
      inventory: [makeScroll({ magicpower: SPELL_NO.SRVIGO + 1 })],
      character: { ...character, ...hidden },
    })

    expectPreGateRejected(h, run(h), message)
  })

  it('전회복지: 습득한 불제자가 마나 12면 마나를 쓰지 않고 펼치고 두루마리가 사라진다', () => {
    const h = setupItemUse({
      inventory: [makeScroll({ magicpower: SPELL_NO.SRVIGO + 1 })],
      character: { spells: knownSpells(SPELL_NO.SRVIGO), class: CLERIC, mpCurrent: 12 },
    })

    const events = run(h)

    expect(events[0]).toEqual(
      expect.objectContaining({ type: 'magic:cast', outcome: 'restored', delivery: 'scroll' }),
    )
    expect(events.at(-1)).toEqual({ type: 'inventory:removed', ids: ['scr-1'] })
    expect(liveOf(h).character.mpCurrent).toBe(12)
  })

  it('백치술 두루마리는 "그런 주문을 외울수 없습니다."로 거부한다(D11, magic7.c:447 — 데이터에 없어 고정 행)', () => {
    const h = setupItemUse({
      inventory: [makeScroll({ magicpower: SPELL_NO.SDREXP + 1 })],
      character: hidden,
      creatures: [makeGrowthCreature()],
    })

    expectPreGateRejected(
      h,
      run(h, readCommand({ objectId: 'scr-1', castTarget: '고블린' })),
      '그런 주문을 외울수 없습니다.',
    )
  })
})
