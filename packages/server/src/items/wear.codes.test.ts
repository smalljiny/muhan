import { describe, it, expect } from 'vitest'
import type { ObjectInstance } from 'shared'
import { F_SET, OALCRT } from '../world/hexFlags.js'
import { NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { MAGE, FIGHTER } from '../combat/constants.js'
import {
  SHARP,
  ARMOR,
  BODY,
  NECK1,
  NECK2,
  HEAD,
  FINGER1,
  FINGER2,
  FINGER3,
  FINGER8,
  HELD,
  WIELD,
  MAXWEAR,
} from './taxonomy.js'
import {
  ONOMAG,
  ONOFEM,
  ONOMAL,
  OMARRI,
  OGOODO,
  OEVILO,
  OCLSEL,
  OSIZE1,
  OSIZE2,
  ONEWEV,
  ONSHAT,
  OEVENT,
  MALE,
  FEMALE,
  HUMAN,
} from './flags.js'
import {
  wearGate,
  readyGate,
  holdGate,
  isWearAcBurn,
  WEAR_GATE_REJECT_CODES,
  READY_GATE_REJECT_CODES,
  HOLD_GATE_REJECT_CODES,
  type WearActor,
  type WearParams,
  type ReadyParams,
  type HoldParams,
} from './wear.js'
import { makeObjectInstance } from './objectFixtures.testutil.js'

/**
 * 착용 게이트 거부 코드 표 — 오라클 command3.c wear(52-194)·ready(710-835)·hold(880-937)의 게이트 행마다
 * 거부·소각·튕김 코드를 고정한다.
 *
 * 다층 guard 원칙: 각 행은 기준 입력(모든 게이트 통과)에서 필드 하나만 바꿔 **검증 대상 게이트 앞의 게이트를
 * 모두 통과**하게 만든다. flags는 항상 `F_SET(NO_FLAGS, …)`로 만들어 16자리를 유지한다.
 */

/** NO_FLAGS 위에 비트를 차례로 켠다(16자리 hex 유지). */
function withFlags(...bits: readonly number[]): string {
  return bits.reduce((hex, bit) => F_SET(hex, bit), NO_FLAGS)
}

function baseInstance(): ObjectInstance {
  return makeObjectInstance({ type: ARMOR, wearflag: BODY, shotsmax: 10, shotscur: 10 })
}

/** 기준 액터 — FIGHTER·레벨 1·남성·인간·성향 0·미혼. */
function baseActor(): WearActor {
  return { class: FIGHTER, level: 1, gender: MALE, alignment: 0, race: HUMAN, married: false }
}

/** wearGate 기준 입력 — BODY 방어구, armor 0(check_ac 0 → 레벨 면제), 빈 슬롯. */
function wearParams(overrides: Partial<WearParams> = {}): WearParams {
  return {
    flags: NO_FLAGS,
    type: ARMOR,
    wearflag: BODY,
    armor: 0,
    shotsmax: 10,
    shotscur: 10,
    questnum: 0,
    instance: baseInstance(),
    occupiedSlots: new Set<number>(),
    actor: baseActor(),
    ...overrides,
  }
}

/** readyGate 기준 입력 — SHARP 무기, 1d4(dmg 4), 빈 WIELD 슬롯, 소유자 일치. */
function readyParams(overrides: Partial<ReadyParams> = {}): ReadyParams {
  return {
    flags: NO_FLAGS,
    type: SHARP,
    wearflag: WIELD,
    ndice: 1,
    sdice: 4,
    pdice: 0,
    shotsmax: 10,
    shotscur: 10,
    questnum: 0,
    instance: baseInstance(),
    occupiedSlots: new Set<number>(),
    actor: baseActor(),
    isBoundOwner: true,
    ...overrides,
  }
}

/** holdGate 기준 입력 — HELD 아이템, 1d4, 빈 HELD 슬롯. */
function holdParams(overrides: Partial<HoldParams> = {}): HoldParams {
  return {
    flags: NO_FLAGS,
    type: SHARP,
    wearflag: HELD,
    ndice: 1,
    sdice: 4,
    pdice: 0,
    questnum: 0,
    instance: baseInstance(),
    occupiedSlots: new Set<number>(),
    actor: baseActor(),
    ...overrides,
  }
}

function actor(overrides: Partial<WearActor>): WearActor {
  return { ...baseActor(), ...overrides }
}

/** 손가락 8칸(slot 8~15) 전부 점유. */
const ALL_FINGERS = new Set<number>(
  Array.from({ length: FINGER8 - FINGER1 + 1 }, (_, i) => FINGER1 - 1 + i),
)

describe('기준 입력은 세 게이트를 모두 통과한다', () => {
  it('wearGate 기준 입력은 equipped(slot BODY−1)', () => {
    const outcome = wearGate(wearParams())
    expect(outcome.kind).toBe('equipped')
    if (outcome.kind === 'equipped') expect(outcome.object.slot).toBe(BODY - 1)
  })

  it('readyGate 기준 입력은 equipped(slot WIELD−1)', () => {
    const outcome = readyGate(readyParams())
    expect(outcome.kind).toBe('equipped')
    if (outcome.kind === 'equipped') expect(outcome.object.slot).toBe(WIELD - 1)
  })

  it('holdGate 기준 입력은 equipped(slot HELD−1)', () => {
    const outcome = holdGate(holdParams())
    expect(outcome.kind).toBe('equipped')
    if (outcome.kind === 'equipped') expect(outcome.object.slot).toBe(HELD - 1)
  })
})

// ── wearGate ─────────────────────────────────────────────────────────────────

interface GateRow<P> {
  readonly label: string
  readonly params: P
  readonly expected: object
}

const WEAR_REJECT_ROWS: readonly GateRow<WearParams>[] = [
  {
    label: 'wearflag 0',
    params: wearParams({ wearflag: 0 }),
    expected: { kind: 'rejected', code: 'not-wearable' },
  },
  {
    label: 'wearflag WIELD',
    params: wearParams({ wearflag: WIELD }),
    expected: { kind: 'rejected', code: 'not-wearable' },
  },
  {
    label: 'wearflag HELD',
    params: wearParams({ wearflag: HELD }),
    expected: { kind: 'rejected', code: 'not-wearable' },
  },
  {
    label: 'ARMOR+ONOMAG+MAGE',
    params: wearParams({ flags: withFlags(ONOMAG), actor: actor({ class: MAGE }) }),
    expected: { kind: 'rejected', code: 'mage-armor' },
  },
  {
    label: 'ARMOR+ONOFEM+여성',
    params: wearParams({ flags: withFlags(ONOFEM), actor: actor({ gender: FEMALE }) }),
    expected: { kind: 'rejected', code: 'male-only' },
  },
  {
    label: 'ARMOR+ONOFEM+성별 미설정(PMALES 아님)',
    params: wearParams({ flags: withFlags(ONOFEM), actor: actor({ gender: 0 }) }),
    expected: { kind: 'rejected', code: 'male-only' },
  },
  {
    label: 'ARMOR+ONOMAL+남성',
    params: wearParams({ flags: withFlags(ONOMAL), actor: actor({ gender: MALE }) }),
    expected: { kind: 'rejected', code: 'female-only' },
  },
  {
    // HEAD armor 30 → check_ac 150(소각 임계 아래), ONEWEV 없음 → 레벨 1 < 150
    label: '레벨 < check_ac',
    params: wearParams({ wearflag: HEAD, armor: 30 }),
    expected: { kind: 'rejected', code: 'level' },
  },
  {
    label: 'ARMOR+OMARRI+미혼',
    params: wearParams({ flags: withFlags(OMARRI) }),
    expected: { kind: 'rejected', code: 'married-only' },
  },
  {
    label: '목 두 칸 점유',
    params: wearParams({ wearflag: NECK1, occupiedSlots: new Set([NECK1 - 1, NECK2 - 1]) }),
    expected: { kind: 'rejected', code: 'neck-full' },
  },
  {
    label: '손가락 여덟 칸 점유',
    params: wearParams({ wearflag: FINGER1, occupiedSlots: ALL_FINGERS }),
    expected: { kind: 'rejected', code: 'finger-full' },
  },
  {
    label: 'HEAD 점유',
    params: wearParams({ wearflag: HEAD, occupiedSlots: new Set([HEAD - 1]) }),
    expected: { kind: 'rejected', code: 'occupied-head', slot: HEAD - 1 },
  },
  {
    label: 'BODY 점유',
    params: wearParams({ occupiedSlots: new Set([BODY - 1]) }),
    expected: { kind: 'rejected', code: 'occupied', slot: BODY - 1 },
  },
  {
    // 개별 손가락 wearflag(10~16)는 NECK·FINGER 그룹이 아니라 단일 칸 점유로 본다(오라클 126-136)
    label: 'FINGER2 단일 칸 점유',
    params: wearParams({ wearflag: FINGER2, occupiedSlots: new Set([FINGER2 - 1]) }),
    expected: { kind: 'rejected', code: 'occupied', slot: FINGER2 - 1 },
  },
  {
    label: 'shotscur < 1',
    params: wearParams({ shotscur: 0 }),
    expected: { kind: 'rejected', code: 'broken' },
  },
  {
    label: 'OCLSEL + 직업 비트 없음',
    params: wearParams({ flags: withFlags(OCLSEL) }),
    expected: { kind: 'rejected', code: 'class' },
  },
  {
    label: 'OSIZE 대형 + 인간',
    params: wearParams({ flags: withFlags(OSIZE1, OSIZE2) }),
    expected: { kind: 'rejected', code: 'size' },
  },
]

const WEAR_OUTCOME_ROWS: readonly GateRow<WearParams>[] = [
  {
    label: 'shotsmax 1002',
    params: wearParams({ shotsmax: 1002 }),
    expected: { kind: 'burned', code: 'shots' },
  },
  {
    label: 'shotscur 1002',
    params: wearParams({ shotscur: 1002 }),
    expected: { kind: 'burned', code: 'shots' },
  },
  {
    label: 'OGOODO + 성향 −51',
    params: wearParams({ flags: withFlags(OGOODO), actor: actor({ alignment: -51 }) }),
    expected: { kind: 'bounced', code: 'alignment' },
  },
  {
    label: 'OEVILO + 성향 51',
    params: wearParams({ flags: withFlags(OEVILO), actor: actor({ alignment: 51 }) }),
    expected: { kind: 'bounced', code: 'alignment' },
  },
]

describe('wearGate 거부 코드', () => {
  it.each(WEAR_REJECT_ROWS)('$label', ({ params, expected }) => {
    expect(wearGate(params)).toEqual(expected)
  })

  it.each(WEAR_OUTCOME_ROWS)('$label', ({ params, expected }) => {
    expect(wearGate(params)).toEqual(expected)
  })

  it('WEAR_GATE_REJECT_CODES 집합은 거부 행 코드 집합과 같다', () => {
    const codes = WEAR_REJECT_ROWS.map((row) => (row.expected as { code: string }).code)
    expect(new Set(codes)).toEqual(new Set(WEAR_GATE_REJECT_CODES))
  })
})

describe('wearGate AC 경계(AC 경계 입력 절)', () => {
  it('BODY armor 76(check_ac 152)은 소각 ac', () => {
    expect(wearGate(wearParams({ armor: 76 }))).toEqual({ kind: 'burned', code: 'ac' })
  })

  it('BODY armor 75(check_ac 150) + ONEWEV는 소각되지 않고 착용한다', () => {
    const outcome = wearGate(wearParams({ armor: 75, flags: withFlags(ONEWEV) }))
    expect(outcome.kind).toBe('equipped')
    if (outcome.kind === 'equipped') expect(outcome.object.slot).toBe(BODY - 1)
  })

  it('HEAD armor 31(check_ac 155)은 소각 ac', () => {
    expect(wearGate(wearParams({ wearflag: HEAD, armor: 31 }))).toEqual({
      kind: 'burned',
      code: 'ac',
    })
  })

  it('HEAD armor 30(check_ac 150) + ONEWEV는 착용한다', () => {
    const outcome = wearGate(wearParams({ wearflag: HEAD, armor: 30, flags: withFlags(ONEWEV) }))
    expect(outcome.kind).toBe('equipped')
    if (outcome.kind === 'equipped') expect(outcome.object.slot).toBe(HEAD - 1)
  })
})

describe('isWearAcBurn — 단일 착용 AC 소각 술어(오라클 `> 151`)', () => {
  it.each([
    [150, false],
    [151, false],
    [152, true],
  ])('check_ac %i → %s', (checkAc, expected) => {
    expect(isWearAcBurn(checkAc)).toBe(expected)
  })
})

describe('wearGate 유효 슬롯 범위(유효 슬롯 범위 절)', () => {
  it.each([-1, 21, 1000])(
    '범위 밖 wearflag %i는 not-wearable이고 slot을 만들지 않는다',
    (wearflag) => {
      const outcome = wearGate(wearParams({ wearflag }))
      expect(outcome).toEqual({ kind: 'rejected', code: 'not-wearable' })
      expect(outcome.kind).not.toBe('equipped')
      expect(outcome).not.toHaveProperty('object')
    },
  )

  it.each([
    [NECK2, NECK2 - 1],
    [FINGER2, FINGER2 - 1],
    [FINGER3, FINGER3 - 1],
    [FINGER8, FINGER8 - 1],
  ])('wearflag %i 단일 착용은 slot %i에 들어간다(§3.7)', (wearflag, slot) => {
    const outcome = wearGate(wearParams({ wearflag }))
    expect(outcome.kind).toBe('equipped')
    if (outcome.kind === 'equipped') {
      expect(outcome.object.slot).toBe(slot)
      expect(outcome.object.slot).toBeGreaterThanOrEqual(0)
      expect(outcome.object.slot).toBeLessThan(MAXWEAR)
    }
  })
})

// ── readyGate ────────────────────────────────────────────────────────────────

const READY_REJECT_ROWS: readonly GateRow<ReadyParams>[] = [
  {
    label: 'WIELD 아님',
    params: readyParams({ wearflag: BODY }),
    expected: { kind: 'rejected', code: 'not-wieldable' },
  },
  {
    label: 'SHARP + dice합 15 + MAGE',
    params: readyParams({ ndice: 3, sdice: 5, actor: actor({ class: MAGE }) }),
    expected: { kind: 'rejected', code: 'mage-weapon' },
  },
  {
    label: 'SHARP + ONOFEM + 여성',
    params: readyParams({ flags: withFlags(ONOFEM), actor: actor({ gender: FEMALE }) }),
    expected: { kind: 'rejected', code: 'male-only' },
  },
  {
    label: 'SHARP + ONOFEM + 성별 미설정(0)',
    params: readyParams({ flags: withFlags(ONOFEM), actor: actor({ gender: 0 }) }),
    expected: { kind: 'rejected', code: 'male-only' },
  },
  {
    label: 'SHARP + ONOMAL + 남성',
    params: readyParams({ flags: withFlags(ONOMAL), actor: actor({ gender: MALE }) }),
    expected: { kind: 'rejected', code: 'female-only' },
  },
  {
    label: 'WIELD 점유',
    params: readyParams({ occupiedSlots: new Set([WIELD - 1]) }),
    expected: { kind: 'rejected', code: 'occupied', slot: WIELD - 1 },
  },
  {
    label: 'OCLSEL + 직업 비트 없음',
    params: readyParams({ flags: withFlags(OCLSEL) }),
    expected: { kind: 'rejected', code: 'class' },
  },
  {
    label: 'OSIZE 대형 + 인간',
    params: readyParams({ flags: withFlags(OSIZE1, OSIZE2) }),
    expected: { kind: 'rejected', code: 'size' },
  },
  {
    // 3d10 = 30, FIGHTER 감산 7 → check_dmg 23 > 15, 레벨 1 < 69. dice합 30은 소각 임계(39) 아래
    label: '레벨 < check_dmg×3',
    params: readyParams({ ndice: 3, sdice: 10 }),
    expected: { kind: 'rejected', code: 'level' },
  },
  {
    label: 'ONEWEV + 소유자 불일치',
    params: readyParams({ flags: withFlags(ONEWEV), isBoundOwner: false }),
    expected: { kind: 'rejected', code: 'bound-other' },
  },
]

const READY_OUTCOME_ROWS: readonly GateRow<ReadyParams>[] = [
  {
    label: 'OGOODO + 성향 −51',
    params: readyParams({ flags: withFlags(OGOODO), actor: actor({ alignment: -51 }) }),
    expected: { kind: 'bounced', code: 'alignment' },
  },
  {
    label: 'dice합 40',
    params: readyParams({ ndice: 4, sdice: 10 }),
    expected: { kind: 'burned', code: 'dice' },
  },
  {
    label: 'shotsmax 601',
    params: readyParams({ shotsmax: 601 }),
    expected: { kind: 'burned', code: 'shots' },
  },
  {
    label: 'ONSHAT + OALCRT',
    params: readyParams({ flags: withFlags(ONSHAT, OALCRT) }),
    expected: { kind: 'burned', code: 'shatter' },
  },
]

describe('readyGate 거부 코드', () => {
  it.each(READY_REJECT_ROWS)('$label', ({ params, expected }) => {
    expect(readyGate(params)).toEqual(expected)
  })

  it.each(READY_OUTCOME_ROWS)('$label', ({ params, expected }) => {
    expect(readyGate(params)).toEqual(expected)
  })

  it('READY_GATE_REJECT_CODES 집합은 거부 행 코드 집합과 같다', () => {
    const codes = READY_REJECT_ROWS.map((row) => (row.expected as { code: string }).code)
    expect(new Set(codes)).toEqual(new Set(READY_GATE_REJECT_CODES))
  })
})

// ── holdGate ─────────────────────────────────────────────────────────────────

const HOLD_REJECT_ROWS: readonly GateRow<HoldParams>[] = [
  {
    label: 'HELD·WIELD 아님',
    params: holdParams({ wearflag: BODY }),
    expected: { kind: 'rejected', code: 'not-holdable' },
  },
  {
    label: 'OEVENT',
    params: holdParams({ flags: withFlags(OEVENT) }),
    expected: { kind: 'rejected', code: 'not-holdable' },
  },
  {
    label: 'questnum 1',
    params: holdParams({ questnum: 1 }),
    expected: { kind: 'rejected', code: 'not-holdable' },
  },
  {
    label: 'ONEWEV',
    params: holdParams({ flags: withFlags(ONEWEV) }),
    expected: { kind: 'rejected', code: 'not-holdable' },
  },
  {
    label: 'dice합 101',
    params: holdParams({ ndice: 1, sdice: 1, pdice: 100 }),
    expected: { kind: 'rejected', code: 'not-holdable' },
  },
  {
    label: 'HELD 점유',
    params: holdParams({ occupiedSlots: new Set([HELD - 1]) }),
    expected: { kind: 'rejected', code: 'held-occupied' },
  },
  {
    label: 'OCLSEL + 직업 비트 없음',
    params: holdParams({ flags: withFlags(OCLSEL) }),
    expected: { kind: 'rejected', code: 'class' },
  },
]

describe('holdGate 거부 코드', () => {
  it.each(HOLD_REJECT_ROWS)('$label', ({ params, expected }) => {
    expect(holdGate(params)).toEqual(expected)
  })

  it('OEVILO + 성향 51은 튕김 alignment', () => {
    const params = holdParams({ flags: withFlags(OEVILO), actor: actor({ alignment: 51 }) })
    expect(holdGate(params)).toEqual({ kind: 'bounced', code: 'alignment' })
  })

  // 거부의 차례(command3.c:891-917) — 두 게이트에 함께 걸리는 입력으로 앞선 게이트의 코드가 나오는지 본다.
  // 이벤트·임무·귀속은 쥔 칸보다 먼저, 주사위 합은 쥔 칸보다 나중에 본다.
  it('쥔 칸이 차 있고 dice합 101이면 held-occupied다', () => {
    const params = holdParams({
      ndice: 1,
      sdice: 1,
      pdice: 100,
      occupiedSlots: new Set([HELD - 1]),
    })
    expect(holdGate(params)).toEqual({ kind: 'rejected', code: 'held-occupied' })
  })

  it.each([
    ['OEVENT', { flags: withFlags(OEVENT) }],
    ['questnum 1', { questnum: 1 }],
    ['ONEWEV', { flags: withFlags(ONEWEV) }],
  ] as const)('쥔 칸이 차 있고 %s이면 not-holdable이다', (_label, overrides) => {
    const params = holdParams({ ...overrides, occupiedSlots: new Set([HELD - 1]) })
    expect(holdGate(params)).toEqual({ kind: 'rejected', code: 'not-holdable' })
  })

  it('dice합 101이고 OCLSEL 직업도 맞지 않으면 not-holdable이다', () => {
    const params = holdParams({ ndice: 1, sdice: 1, pdice: 100, flags: withFlags(OCLSEL) })
    expect(holdGate(params)).toEqual({ kind: 'rejected', code: 'not-holdable' })
  })

  it('dice합 100은 쥔다', () => {
    expect(holdGate(holdParams({ ndice: 1, sdice: 1, pdice: 99 })).kind).toBe('equipped')
  })

  it('HOLD_GATE_REJECT_CODES 집합은 거부 행 코드 집합과 같다', () => {
    const codes = HOLD_REJECT_ROWS.map((row) => (row.expected as { code: string }).code)
    expect(new Set(codes)).toEqual(new Set(HOLD_GATE_REJECT_CODES))
  })
})
