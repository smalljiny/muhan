import { describe, it, expect } from 'vitest'
import { maxWeight, type ObjectInstance } from 'shared'
import { planRetrieveAll, planStoreAll } from '../bank/bankVault.js'
import { DM, SUB_DM } from '../combat/constants.js'
import { carryState } from '../items/carryState.js'
import { OEVENT, ONEWEV } from '../items/flags.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { OCONTN, OHIDDN, OINVIS, ONOTAK, OSCENE, PDINVI } from '../world/hexFlags.js'
import { RBANK } from '../world/roomFlags.js'
import { flagsHex, roomFlags } from '../world/roomFixtures.testutil.js'
import {
  BANK_MESSAGES,
  checkBankRetrieveApply,
  checkBankStoreApply,
  checkBankStorePrepare,
} from './bankGates.js'
import { applyRetrieve } from './handlers/bankVaultTrade.js'
import { held, scene, setupTrade, vaultOf } from './handlers/bankVaultTrade.testutil.js'

/**
 * 단일과 `모두`가 거르는 조건의 차이(bank-vault-followups 스펙 §3.4 표) — 원본도 단일이 `모두`보다 덜 거른다.
 *
 * 줄 번호는 `iconv -f euc-kr -t utf-8 -c legacy/muhan/src/bank.c`(object.c 같음) 출력 기준이다. 단일은
 * `find_obj`(object.c:145-147)가 이름과 OINVIS만 보고, `모두`는 bank.c의 순회가 따로 거른다.
 */

const NAME = '장검'
const SEES_INVISIBLE = flagsHex(PDINVI)

function item(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({ _id: 'o-1', name: NAME, keys: [NAME], ...overrides })
}

const PLAIN = item()
const INVISIBLE = item({ flags: flagsHex(OINVIS) })
const HIDDEN = item({ flags: flagsHex(OHIDDN) })
const SCENERY = item({ flags: flagsHex(OSCENE) })
const NO_TAKE = item({ flags: flagsHex(ONOTAK) })
const QUEST = item({ questnum: 7 })
const EVENT = item({ flags: flagsHex(OEVENT) })
const BOUND_EVENT = item({ flags: flagsHex(OEVENT, ONEWEV) })
const BAG = item({ flags: flagsHex(OCONTN) })

const EMPTY_HANDED = carryState({ character: makeCharacter(), inventory: [] }, '')
/** 빈손이어도 들 수 없는 물건 — 한도보다 1 무겁다. */
const TOO_HEAVY = item({ weight: maxWeight(EMPTY_HANDED.context) + 1 })

interface Row {
  readonly label: string
  /** 근거 줄. */
  readonly source: string
  readonly object: ObjectInstance
  readonly actorFlags?: string
  readonly actorClass?: number
  readonly expected: string
}

/** 단일 보관 — 동기 지목과 적용 판정을 이어서 본다. */
function storeOne({ object, actorFlags = '' }: Row): string {
  const prepared = checkBankStorePrepare({
    roomFlags: roomFlags(RBANK),
    target: NAME,
    inventory: [object],
    actorFlags,
  })
  if (!prepared.ok) return prepared.message
  if (prepared.object === undefined) throw new Error('단일 보관인데 지목한 물건이 없다')
  const applied = checkBankStoreApply({ vaultSize: 0, object: prepared.object })
  return applied.ok ? '됨' : applied.message
}

/**
 * `모두` 보관 — 거른 물건과 건너뛴 물건은 어느 쪽에도 없다. 결과로 둘을 가를 수 없어 스펙 표의 "거름"도
 * '건너뜀'으로 적는다.
 */
function storeAll({ object, actorFlags = '', actorClass = 1 }: Row): string {
  const plan = planStoreAll({
    inventory: [object],
    vaultSize: 0,
    observerFlags: actorFlags,
    observerClass: actorClass,
  })
  if (plan.stored.length > 0) return '됨'
  return plan.failed.length > 0 ? '못 넣음' : '건너뜀'
}

/** 단일 받아 — 지목과 개수 판정. 받은 뒤 사라지는지는 `applyRetrieve`가 정한다. */
function retrieveOne({ object, actorFlags = '' }: Row): string {
  const gate = checkBankRetrieveApply({
    vault: [object],
    target: NAME,
    observerFlags: actorFlags,
    carrier: EMPTY_HANDED,
  })
  return gate.ok ? '됨' : gate.message
}

/** `모두` 받아 — 거른 물건은 대상 수(`found`)에 들지 않고, 건너뛴 물건은 든다. */
function retrieveAll({ object, actorFlags = '' }: Row): string {
  const plan = planRetrieveAll({
    vault: [object],
    observerFlags: actorFlags,
    gold: 0,
    carrier: EMPTY_HANDED,
  })
  if (plan.taken.length > 0) return '됨'
  if (plan.heavy.length > 0) return '못 받음'
  return plan.found === 0 ? '거름' : '건너뜀'
}

describe('단일 보관(bank.c:159-175)', () => {
  it.each<Row>([
    { label: '보통 물건', source: 'bank.c:159-179', object: PLAIN, expected: '됨' },
    {
      label: '투명, 감지 없음',
      source: 'object.c:145-147',
      object: INVISIBLE,
      expected: BANK_MESSAGES.notCarried,
    },
    {
      label: '투명, 감지 있음',
      source: 'object.c:146',
      object: INVISIBLE,
      actorFlags: SEES_INVISIBLE,
      expected: '됨',
    },
    { label: '숨긴 물건', source: 'object.c:145-147', object: HIDDEN, expected: '됨' },
    { label: '배경 물건', source: 'object.c:145-147', object: SCENERY, expected: '됨' },
    { label: '못 줍는 물건', source: 'object.c:145-147', object: NO_TAKE, expected: '됨' },
    // 직업을 보지 않는다 — 판정 입력에도 없다.
    { label: '임무 물건', source: 'bank.c:159-175', object: QUEST, expected: '됨' },
    { label: '이벤트 물건', source: 'bank.c:159-175', object: EVENT, expected: '됨' },
    {
      label: '이벤트 물건(ONEWEV)',
      source: 'bank.c:159-175',
      object: BOUND_EVENT,
      expected: '됨',
    },
    {
      label: '보따리',
      source: 'bank.c:172-175',
      object: BAG,
      expected: BANK_MESSAGES.storeContainer,
    },
    // 무게 조건이 없다(표의 "해당 없음").
    { label: '무게 초과', source: 'bank.c:159-179', object: TOO_HEAVY, expected: '됨' },
  ])('$label → $expected ($source)', (row) => {
    expect(storeOne(row)).toBe(row.expected)
  })
})

describe('`모두` 보관(bank.c:410-444)', () => {
  it.each<Row>([
    { label: '보통 물건', source: 'bank.c:445-447', object: PLAIN, expected: '됨' },
    { label: '투명, 감지 없음', source: 'bank.c:411', object: INVISIBLE, expected: '건너뜀' },
    {
      label: '투명, 감지 있음',
      source: 'bank.c:411',
      object: INVISIBLE,
      actorFlags: SEES_INVISIBLE,
      expected: '됨',
    },
    { label: '숨긴 물건', source: 'bank.c:411-444', object: HIDDEN, expected: '됨' },
    { label: '배경 물건', source: 'bank.c:411-444', object: SCENERY, expected: '됨' },
    { label: '못 줍는 물건', source: 'bank.c:411-444', object: NO_TAKE, expected: '됨' },
    {
      label: '임무 물건, DM 바로 아래 직업',
      source: 'bank.c:426',
      object: QUEST,
      actorClass: SUB_DM,
      expected: '건너뜀',
    },
    {
      label: '임무 물건, DM',
      source: 'bank.c:426',
      object: QUEST,
      actorClass: DM,
      expected: '됨',
    },
    { label: '이벤트 물건', source: 'bank.c:427', object: EVENT, expected: '건너뜀' },
    // 받을 때와 달리 ONEWEV를 보지 않는다.
    {
      label: '이벤트 물건(ONEWEV)',
      source: 'bank.c:427',
      object: BOUND_EVENT,
      expected: '건너뜀',
    },
    { label: '보따리', source: 'bank.c:428-431', object: BAG, expected: '못 넣음' },
    // 무게 조건이 없다(표의 "해당 없음").
    { label: '무게 초과', source: 'bank.c:411-444', object: TOO_HEAVY, expected: '됨' },
  ])('$label → $expected ($source)', (row) => {
    expect(storeAll(row)).toBe(row.expected)
  })
})

describe('단일 받아(bank.c:232-265)', () => {
  it.each<Row>([
    { label: '보통 물건', source: 'bank.c:232-255', object: PLAIN, expected: '됨' },
    {
      label: '투명, 감지 없음',
      source: 'object.c:145-147',
      object: INVISIBLE,
      expected: BANK_MESSAGES.retrieveNotFound,
    },
    {
      label: '투명, 감지 있음',
      source: 'object.c:146',
      object: INVISIBLE,
      actorFlags: SEES_INVISIBLE,
      expected: '됨',
    },
    { label: '숨긴 물건', source: 'object.c:145-147', object: HIDDEN, expected: '됨' },
    { label: '배경 물건', source: 'object.c:145-147', object: SCENERY, expected: '됨' },
    { label: '못 줍는 물건', source: 'object.c:145-147', object: NO_TAKE, expected: '됨' },
    // 직업을 보지 않는다 — 판정 입력에도 없다.
    { label: '임무 물건', source: 'bank.c:232-255', object: QUEST, expected: '됨' },
    { label: '보따리', source: 'bank.c:232-255', object: BAG, expected: '됨' },
    // `&& cnt_ptr->parent_rom`이 늘 거짓이라 무게는 걸리지 않는다.
    { label: '무게 초과', source: 'bank.c:240-241', object: TOO_HEAVY, expected: '됨' },
  ])('$label → $expected ($source)', (row) => {
    expect(retrieveOne(row)).toBe(row.expected)
  })

  it('이벤트 물건 → 받은 뒤 사라짐 (bank.c:260-265)', () => {
    const h = setupTrade({ inventory: [] })
    const event = held('o-1', { name: NAME, keys: [NAME], flags: EVENT.flags })

    applyRetrieve(h.deps, scene, vaultOf([event]), { target: NAME })

    expect(h.self()).toEqual([
      { type: 'bank:result', action: 'retrieve', items: [NAME], vanished: [NAME] },
    ])
    expect(h.inventoryIds()).toEqual([])
    expect(h.marks).toEqual(['deleted:o-1'])
  })

  it('이벤트 물건(ONEWEV) → 됨, 소지품에 남는다 (bank.c:260)', () => {
    const h = setupTrade({ inventory: [] })
    const bound = held('o-1', { name: NAME, keys: [NAME], flags: BOUND_EVENT.flags })

    applyRetrieve(h.deps, scene, vaultOf([bound]), { target: NAME })

    expect(h.self()).toContainEqual({ type: 'bank:result', action: 'retrieve', items: [NAME] })
    expect(h.inventoryIds()).toEqual(['o-1'])
    expect(h.marks).toEqual(['object:o-1'])
  })
})

describe('`모두` 받아(bank.c:510-563)', () => {
  it.each<Row>([
    { label: '보통 물건', source: 'bank.c:541-562', object: PLAIN, expected: '됨' },
    { label: '투명, 감지 없음', source: 'bank.c:513', object: INVISIBLE, expected: '거름' },
    {
      label: '투명, 감지 있음',
      source: 'bank.c:513',
      object: INVISIBLE,
      actorFlags: SEES_INVISIBLE,
      expected: '됨',
    },
    { label: '숨긴 물건', source: 'bank.c:512', object: HIDDEN, expected: '거름' },
    { label: '배경 물건', source: 'bank.c:511', object: SCENERY, expected: '거름' },
    { label: '못 줍는 물건', source: 'bank.c:512', object: NO_TAKE, expected: '거름' },
    // 직업을 보지 않는다 — 판정 입력에도 없다.
    { label: '임무 물건', source: 'bank.c:511-562', object: QUEST, expected: '됨' },
    { label: '이벤트 물건', source: 'bank.c:536-538', object: EVENT, expected: '건너뜀' },
    { label: '이벤트 물건(ONEWEV)', source: 'bank.c:536', object: BOUND_EVENT, expected: '됨' },
    { label: '보따리', source: 'bank.c:511-562', object: BAG, expected: '됨' },
    { label: '무게 초과', source: 'bank.c:527-531', object: TOO_HEAVY, expected: '못 받음' },
  ])('$label → $expected ($source)', (row) => {
    expect(retrieveAll(row)).toBe(row.expected)
  })
})
