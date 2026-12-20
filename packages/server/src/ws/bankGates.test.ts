import { describe, it, expect } from 'vitest'
import { maxWeight } from 'shared'
import { BANK_SLOT_LIMIT, type RetrieveAllPlan } from '../bank/bankVault.js'
import { carryState } from '../items/carryState.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { F_SET, OCONTN, OHIDDN, OINVIS, PDINVI } from '../world/hexFlags.js'
import { RBANK, RPAWNS, RSHOPP } from '../world/roomFlags.js'
import { flagsHex, roomFlags } from '../world/roomFixtures.testutil.js'
import {
  BANK_MESSAGES,
  checkBankGoldGates,
  checkBankListGates,
  checkBankRetrieveAllApply,
  checkBankRetrieveApply,
  checkBankRetrievePrepare,
  checkBankStoreAllApply,
  checkBankStoreApply,
  checkBankStorePrepare,
  type BankGoldGateInput,
  type BankStoreGateInput,
} from './bankGates.js'

/**
 * 은행 금화 거부 문구 표 — 오라클 bank.c print 인자 원문(줄바꿈 포함, D15).
 * 원문 대조: `iconv -f euc-kr -t utf-8 -c legacy/muhan/src/bank.c`.
 * 레인 포화 문구만 원문이 없는 포트 문구다(D5·OQ9).
 */
describe('BANK_MESSAGES — bank.c 원문', () => {
  it.each([
    ['notBank', '은행에서만 가능합니다.'], // bank.c:113·:283·:345
    ['depositHowMuch', '얼마를 입금하시려고요?'], // bank.c:287
    ['depositNoGold', '당신은 그만큼의 돈을 가지고 있지 않습니다.'], // bank.c:302
    ['depositCap', '\n은행에는 3억이상 입금할 수 없습니다. 죄송합니다\n'], // bank.c:315
    ['withdrawHowMuch', '얼마를 출금하시려고요?'], // bank.c:349
    ['withdrawNoBalance', '당신은 그만큼의 돈을 저금해두지 않았습니다.'], // bank.c:371
    ['laneFull', '은행 일을 보고 있습니다. 잠시 후 다시 하세요.'], // 포트 문구(D5)
    ['notCarried', '당신은 그런것을 갖고 있지 않습니다.'], // bank.c:163
    ['vaultFull', '보관함 안에 더이상 넣을 수 없습니다.\n'], // bank.c:168
    ['storeContainer', '보따리 종류는 보관할 수 없습니다.\n'], // bank.c:173
    ['storeAllNothing', '당신은 보관시킬 물건을 아무것도 갖고 있지 않습니다.'], // bank.c:465
    ['storeAllFull', '더이상 물건을 보관시킬 수 없습니다.'], // bank.c:470 — failed 안내(클라이언트 표시)
    ['retrieveWhat', '은행으로부터 무엇을 받으시려고요?'], // bank.c:219
    ['retrieveNotFound', '그 안에 그런것은 없어요.'], // bank.c:236
    ['retrieveCantCarry', '당신은 더이상 가질 수 없습니다.'], // bank.c:242
    ['retrieveAllNothing', '보관품이 아무것도 없습니다.'], // bank.c:571
    ['retrieveAllHeavy', '가지고 있는 물건이 너무 무거워 들 수가 없습니다.\n'], // bank.c:576
  ] as const)('%s는 원문 %j이다', (key, expected) => {
    expect(BANK_MESSAGES[key]).toBe(expected)
  })

  it('상한 초과 문구는 앞뒤 줄바꿈을 지닌다(D15)', () => {
    expect(BANK_MESSAGES.depositCap.startsWith('\n')).toBe(true)
    expect(BANK_MESSAGES.depositCap.endsWith('\n')).toBe(true)
  })
})

const BANK_ROOM = roomFlags(RBANK)

/** 모든 단계를 통과하는 기본 입력 — 행마다 한 필드만 바꿔 한 단계씩 실패시킨다(다층 guard). */
function passing(overrides: Partial<BankGoldGateInput> & Pick<BankGoldGateInput, 'action'>) {
  const base: BankGoldGateInput = {
    action: overrides.action,
    roomFlags: BANK_ROOM,
    amount: 100,
    gold: 1000,
  }
  return { ...base, ...overrides }
}

describe('checkBankGoldGates — 잔액(bank.c:102)', () => {
  it('은행 방이면 통과한다', () => {
    expect(checkBankGoldGates(passing({ action: 'balance', amount: undefined }))).toEqual({
      ok: true,
    })
  })

  it.each([
    ['플래그 없음', roomFlags()],
    ['상점', roomFlags(RSHOPP)],
    ['전당포', roomFlags(RPAWNS)],
  ])('RBANK가 아니면(%s) "은행에서만 가능합니다."', (_label, flags) => {
    expect(checkBankGoldGates(passing({ action: 'balance', roomFlags: flags }))).toEqual({
      ok: false,
      message: BANK_MESSAGES.notBank,
    })
  })

  it('잔액은 금액 인자를 보지 않는다', () => {
    expect(checkBankGoldGates(passing({ action: 'balance', amount: undefined, gold: 0 }))).toEqual({
      ok: true,
    })
  })
})

describe('checkBankGoldGates — 입금(bank.c:271)', () => {
  it('은행 방·금액 있음·소지금 충분이면 통과한다', () => {
    expect(checkBankGoldGates(passing({ action: 'deposit' }))).toEqual({ ok: true })
  })

  it('소지금과 같은 금액은 통과한다(경계)', () => {
    expect(checkBankGoldGates(passing({ action: 'deposit', amount: 1000, gold: 1000 }))).toEqual({
      ok: true,
    })
  })

  it('1단계: RBANK가 아니면 금액·소지금이 틀려도 방 문구가 먼저다', () => {
    expect(
      checkBankGoldGates(
        passing({ action: 'deposit', roomFlags: roomFlags(), amount: undefined, gold: 0 }),
      ),
    ).toEqual({ ok: false, message: BANK_MESSAGES.notBank })
  })

  it('2단계: 금액도 all도 없으면 "얼마를 입금하시려고요?" — 소지금 검사보다 먼저다', () => {
    expect(checkBankGoldGates(passing({ action: 'deposit', amount: undefined, gold: 0 }))).toEqual({
      ok: false,
      message: BANK_MESSAGES.depositHowMuch,
    })
  })

  it('3단계: amount가 라이브 소지금보다 크면 소지금 부족 문구', () => {
    expect(checkBankGoldGates(passing({ action: 'deposit', amount: 1001, gold: 1000 }))).toEqual({
      ok: false,
      message: BANK_MESSAGES.depositNoGold,
    })
  })

  it('all은 소지금 검사를 건너뛴다(bank.c:290-293) — 소지금 0도 통과', () => {
    expect(
      checkBankGoldGates(passing({ action: 'deposit', amount: undefined, all: true, gold: 0 })),
    ).toEqual({ ok: true })
  })

  it('all이어도 RBANK가 아니면 방 문구다', () => {
    expect(
      checkBankGoldGates(
        passing({ action: 'deposit', roomFlags: roomFlags(), amount: undefined, all: true }),
      ),
    ).toEqual({ ok: false, message: BANK_MESSAGES.notBank })
  })

  it('all: false는 금액 없음과 같다', () => {
    expect(
      checkBankGoldGates(passing({ action: 'deposit', amount: undefined, all: false })),
    ).toEqual({ ok: false, message: BANK_MESSAGES.depositHowMuch })
  })
})

describe('checkBankGoldGates — 출금(bank.c:333)', () => {
  it('은행 방·금액 있음이면 통과한다', () => {
    expect(checkBankGoldGates(passing({ action: 'withdraw' }))).toEqual({ ok: true })
  })

  it('1단계: RBANK가 아니면 금액이 없어도 방 문구가 먼저다', () => {
    expect(
      checkBankGoldGates(
        passing({ action: 'withdraw', roomFlags: roomFlags(), amount: undefined }),
      ),
    ).toEqual({ ok: false, message: BANK_MESSAGES.notBank })
  })

  it('2단계: 금액도 all도 없으면 "얼마를 출금하시려고요?"', () => {
    expect(checkBankGoldGates(passing({ action: 'withdraw', amount: undefined }))).toEqual({
      ok: false,
      message: BANK_MESSAGES.withdrawHowMuch,
    })
  })

  it('잔고 부족은 동기 표에 없다 — 소지금과 무관하게 큰 금액도 통과한다(DB 판정)', () => {
    expect(
      checkBankGoldGates(passing({ action: 'withdraw', amount: Number.MAX_SAFE_INTEGER, gold: 0 })),
    ).toEqual({ ok: true })
  })

  it('all이면 통과한다', () => {
    expect(
      checkBankGoldGates(passing({ action: 'withdraw', amount: undefined, all: true })),
    ).toEqual({ ok: true })
  })
})

describe('checkBankGoldGates — 순수성', () => {
  it('입력을 바꾸지 않는다', () => {
    const input = passing({ action: 'deposit', amount: 5000 })
    const snapshot = structuredClone(input)
    checkBankGoldGates(input)
    expect(input).toEqual(snapshot)
  })
})

describe('checkBankListGates — 보관물(bank.c:63)', () => {
  it('은행 방이면 통과한다', () => {
    expect(checkBankListGates({ roomFlags: BANK_ROOM })).toEqual({ ok: true })
  })

  it('RBANK가 아니면 "은행에서만 가능합니다."', () => {
    expect(checkBankListGates({ roomFlags: roomFlags(RSHOPP) })).toEqual({
      ok: false,
      message: BANK_MESSAGES.notBank,
    })
  })
})

const SWORD = makeObjectInstance({ _id: 'obj-sword', name: '장검', keys: ['장검'] })
const SWORD2 = makeObjectInstance({ _id: 'obj-sword2', name: '장검', keys: ['장검'] })
const WORN = makeObjectInstance({ _id: 'obj-worn', name: '갑옷', equipped: true, slot: 0 })
const GHOST = makeObjectInstance({ _id: 'obj-ghost', name: '유령검', flags: flagsHex(OINVIS) })
const BAG = makeObjectInstance({ _id: 'obj-bag', name: '보따리', flags: flagsHex(OCONTN) })

/** 보관 동기 단계 기본 입력 — 행마다 한 필드만 바꾼다. */
function storeInput(overrides: Partial<BankStoreGateInput> = {}): BankStoreGateInput {
  return {
    roomFlags: BANK_ROOM,
    target: '장검',
    inventory: [SWORD, SWORD2, WORN, GHOST],
    actorFlags: '',
    ...overrides,
  }
}

describe('checkBankStorePrepare — 보관물 X 동기 단계(bank.c:128-164)', () => {
  it('미착용 소지품을 이름으로 지목해 그 물건을 싣는다', () => {
    expect(checkBankStorePrepare(storeInput())).toEqual({ ok: true, object: SWORD })
  })

  it('서수로 같은 이름의 둘째를 고른다', () => {
    expect(checkBankStorePrepare(storeInput({ ordinal: 2 }))).toEqual({ ok: true, object: SWORD2 })
  })

  it('1단계: RBANK가 아니면 지목 실패여도 방 문구가 먼저다', () => {
    expect(checkBankStorePrepare(storeInput({ roomFlags: roomFlags(), target: '없음' }))).toEqual({
      ok: false,
      message: BANK_MESSAGES.notBank,
    })
  })

  it.each([
    ['이름 없음', { target: '방패' }],
    ['서수 범위 밖', { ordinal: 3 }],
    ['착용품', { target: '갑옷' }],
    ['PDINVI 없이 투명 물건', { target: '유령검' }],
  ] as const)('2단계: 지목 실패(%s) "당신은 그런것을 갖고 있지 않습니다."', (_label, overrides) => {
    expect(checkBankStorePrepare(storeInput(overrides))).toEqual({
      ok: false,
      message: BANK_MESSAGES.notCarried,
    })
  })

  it('PDINVI면 투명 물건도 지목한다', () => {
    expect(
      checkBankStorePrepare(storeInput({ target: '유령검', actorFlags: F_SET('', PDINVI) })),
    ).toEqual({ ok: true, object: GHOST })
  })

  it('모두는 지목하지 않는다 — 은행 방이면 물건 없이 통과한다(빈 소지품 포함)', () => {
    expect(
      checkBankStorePrepare(storeInput({ all: true, target: undefined, inventory: [] })),
    ).toEqual({ ok: true, object: undefined })
    expect(checkBankStorePrepare(storeInput({ all: true, target: '없음' }))).toEqual({
      ok: true,
      object: undefined,
    })
  })

  it('모두여도 RBANK가 아니면 방 문구다', () => {
    expect(checkBankStorePrepare(storeInput({ all: true, roomFlags: roomFlags() }))).toEqual({
      ok: false,
      message: BANK_MESSAGES.notBank,
    })
  })
})

describe('checkBankStoreApply — 보관물 X 적용 단계(bank.c:166-174)', () => {
  it('slot 여유가 있고 보따리가 아니면 통과한다(경계 199)', () => {
    expect(checkBankStoreApply({ vaultSize: BANK_SLOT_LIMIT - 1, object: SWORD })).toEqual({
      ok: true,
    })
  })

  it('보관 집합이 200 이상이면 "보관함 안에 더이상 넣을 수 없습니다.\\n"', () => {
    for (const vaultSize of [BANK_SLOT_LIMIT, BANK_SLOT_LIMIT + 5]) {
      expect(checkBankStoreApply({ vaultSize, object: SWORD })).toEqual({
        ok: false,
        message: BANK_MESSAGES.vaultFull,
      })
    }
  })

  it('OCONTN이면 "보따리 종류는 보관할 수 없습니다.\\n"', () => {
    expect(checkBankStoreApply({ vaultSize: 0, object: BAG })).toEqual({
      ok: false,
      message: BANK_MESSAGES.storeContainer,
    })
  })

  it('가득 찬 보관함에 보따리를 넣으면 slot 문구가 먼저다', () => {
    expect(checkBankStoreApply({ vaultSize: BANK_SLOT_LIMIT, object: BAG })).toEqual({
      ok: false,
      message: BANK_MESSAGES.vaultFull,
    })
  })
})

describe('checkBankStoreAllApply — 보관물 모두 결과(bank.c:463-472)', () => {
  it('보관한 것이 있으면 실패가 섞여도 통과한다(실패는 결과의 failed 안내)', () => {
    expect(checkBankStoreAllApply({ stored: [SWORD], failed: [] })).toEqual({ ok: true })
    expect(checkBankStoreAllApply({ stored: [SWORD], failed: [BAG] })).toEqual({ ok: true })
  })

  it('넣은 것도 실패도 없으면 "당신은 보관시킬 물건을 아무것도 갖고 있지 않습니다."', () => {
    expect(checkBankStoreAllApply({ stored: [], failed: [] })).toEqual({
      ok: false,
      message: BANK_MESSAGES.storeAllNothing,
    })
  })

  it('실패만 있어도 같은 문구다 — 오라클은 last_obj가 없으면 full 안내 없이 끝난다(bank.c:462-466)', () => {
    expect(checkBankStoreAllApply({ stored: [], failed: [BAG] })).toEqual({
      ok: false,
      message: BANK_MESSAGES.storeAllNothing,
    })
  })
})

// ── 받아(bank.c `output_bank` :190-269, `get_all_bank` :484-588) ─────────────────────────────────────────

describe('checkBankRetrievePrepare — 받아 동기 단계(bank.c:201-232)', () => {
  it('은행 방이고 이름이 있으면 통과한다', () => {
    expect(checkBankRetrievePrepare({ roomFlags: BANK_ROOM, target: '장검' })).toEqual({ ok: true })
  })

  it('1단계: RBANK가 아니면 인자가 없어도 방 문구가 먼저다', () => {
    expect(checkBankRetrievePrepare({ roomFlags: roomFlags() })).toEqual({
      ok: false,
      message: BANK_MESSAGES.notBank,
    })
  })

  it('2단계: 인자가 없으면 "은행으로부터 무엇을 받으시려고요?"', () => {
    expect(checkBankRetrievePrepare({ roomFlags: BANK_ROOM })).toEqual({
      ok: false,
      message: BANK_MESSAGES.retrieveWhat,
    })
  })

  it('모두·모든X는 이름 없이 통과한다', () => {
    expect(checkBankRetrievePrepare({ roomFlags: BANK_ROOM, all: true })).toEqual({ ok: true })
    expect(checkBankRetrievePrepare({ roomFlags: BANK_ROOM, all: true, target: '장' })).toEqual({
      ok: true,
    })
  })
})

const ROOMY = carryState({ character: makeCharacter(), inventory: [] }, '')
const HIDDEN = makeObjectInstance({ _id: 'obj-hid', name: '장검', flags: flagsHex(OHIDDN) })

describe('checkBankRetrieveApply — 받아 X 적용 단계(bank.c:233-244, D16)', () => {
  const vault = [SWORD, SWORD2, GHOST]
  const base = { vault, target: '장검', observerFlags: '', carrier: ROOMY }

  it('보관함에서 이름으로 지목해 그 물건을 싣는다', () => {
    expect(checkBankRetrieveApply(base)).toEqual({ ok: true, object: SWORD })
  })

  it('서수로 같은 이름의 둘째를 고른다', () => {
    expect(checkBankRetrieveApply({ ...base, ordinal: 2 })).toEqual({ ok: true, object: SWORD2 })
  })

  it.each([
    ['이름 없음', { target: '방패' }],
    ['서수 범위 밖', { ordinal: 3 }],
    ['PDINVI 없이 투명 물건', { target: '유령검' }],
  ] as const)('1단계: 지목 실패(%s) "그 안에 그런것은 없어요."', (_label, overrides) => {
    expect(checkBankRetrieveApply({ ...base, ...overrides })).toEqual({
      ok: false,
      message: BANK_MESSAGES.retrieveNotFound,
    })
  })

  it('PDINVI면 투명 물건도 지목한다', () => {
    expect(
      checkBankRetrieveApply({ ...base, target: '유령검', observerFlags: F_SET('', PDINVI) }),
    ).toEqual({ ok: true, object: GHOST })
  })

  it('find_obj는 OHIDDN을 가리지 않는다 — 숨은 물건도 지목한다', () => {
    expect(checkBankRetrieveApply({ ...base, vault: [HIDDEN] })).toEqual({
      ok: true,
      object: HIDDEN,
    })
  })

  it('2단계: 개수 > 150이면 "당신은 더이상 가질 수 없습니다."', () => {
    expect(checkBankRetrieveApply({ ...base, carrier: { ...ROOMY, invCount: 151 } })).toEqual({
      ok: false,
      message: BANK_MESSAGES.retrieveCantCarry,
    })
  })

  it('지목 실패가 개수보다 먼저다', () => {
    expect(
      checkBankRetrieveApply({ ...base, target: '방패', carrier: { ...ROOMY, invCount: 151 } }),
    ).toEqual({ ok: false, message: BANK_MESSAGES.retrieveNotFound })
  })

  it('무게 초과여도 개수 ≤ 150이면 통과한다(D16 — 오라클 무게 조건은 늘 거짓)', () => {
    const carrier = { ...ROOMY, invCount: 150, weightCarried: maxWeight(ROOMY.context) + 1000 }
    expect(checkBankRetrieveApply({ ...base, carrier })).toEqual({ ok: true, object: SWORD })
  })
})

function plan(overrides: Partial<RetrieveAllPlan> = {}): RetrieveAllPlan {
  return { taken: [], money: [], heavy: [], goldNow: [], found: 0, ...overrides }
}

describe('checkBankRetrieveAllApply — 받아 모두 결과(bank.c:566-580)', () => {
  it('대상이 없으면 "보관품이 아무것도 없습니다."', () => {
    expect(checkBankRetrieveAllApply(plan())).toEqual({
      kind: 'reject',
      message: BANK_MESSAGES.retrieveAllNothing,
    })
  })

  it('대상이 전부 heavy면 "가지고 있는 물건이 너무 무거워 들 수가 없습니다.\\n"', () => {
    expect(checkBankRetrieveAllApply(plan({ heavy: [SWORD], found: 1 }))).toEqual({
      kind: 'reject',
      message: BANK_MESSAGES.retrieveAllHeavy,
    })
  })

  it('heavy와 건너뛴 물건만 있으면 heavy 문구 뒤 받은 것이 없어 끝난다 — 같은 거부다', () => {
    expect(checkBankRetrieveAllApply(plan({ heavy: [SWORD], found: 2 }))).toEqual({
      kind: 'reject',
      message: BANK_MESSAGES.retrieveAllHeavy,
    })
  })

  it('대상이 있었지만 전부 건너뛰었으면(OEVENT 등) 아무 문구 없이 끝난다(bank.c:578)', () => {
    expect(checkBankRetrieveAllApply(plan({ found: 2 }))).toEqual({ kind: 'silent' })
  })

  it('받은 물건이나 금화가 있으면 적용한다(heavy가 섞여도)', () => {
    expect(checkBankRetrieveAllApply(plan({ taken: [SWORD], found: 1 }))).toEqual({
      kind: 'apply',
    })
    expect(
      checkBankRetrieveAllApply(plan({ money: [SWORD], goldNow: [10], heavy: [BAG], found: 2 })),
    ).toEqual({ kind: 'apply' })
  })
})
