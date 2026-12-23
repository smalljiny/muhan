import { describe, it, expect } from 'vitest'
import type { ObjectInstance } from 'shared'
import { DOOR_CLASS, KEY, XCLOSD, XCLOSS, XINVIS, XLOCKD, XLOCKS } from '../world/door.js'
import { OINVIS, PBLIND, PDINVI } from '../world/hexFlags.js'
import {
  exitFlags,
  flagsHex,
  makeExit,
  makeRoom,
  NO_FLAGS,
} from '../world/roomFixtures.testutil.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { checkDoorGates, DOOR_MESSAGES, type DoorGateInput } from './doorGates.js'

/**
 * 문 명령 거부 문구 표 — 오라클 command6.c:365-713 print 인자 원문(앞뒤 `\n`만 뺀다).
 * 아이템 이름이 들어가는 문구는 이름의 받침으로 조사를 고른다.
 */
describe('DOOR_MESSAGES — command6.c 원문', () => {
  it.each([
    // 열어 openexit
    ['openNoArg', '무엇을 열고 싶으세요?'],
    ['openNoExit', '그런 출구는 없습니다.'],
    ['openLocked', '그것은 잠겨져 있습니다.'],
    ['openAlreadyOpen', '벌써 열려져 있습니다.'],
    // 닫아 closeexit
    ['closeNoArg', '무엇을 닫고 싶으세요?'],
    ['closeNoExit', '그런 출구는 없습니다.'],
    ['closeAlreadyClosed', '벌써 닫혀져 있습니다.'],
    ['closeNotClosable', '당신은 그 출구를 닫을 수 없습니다.'],
    // 풀어 unlock
    ['unlockWhat', '무엇을 풀고 싶으세요?'],
    ['unlockNotLocked', '그것은 잠궈져 있지 않습니다.'],
    ['unlockNoKeyArg', '뭘 가지고 열려구요?'],
    ['unlockKeyNotCarried', '당신은 그런것을 갖고 있지 않습니다.'],
    ['unlockNotKey', '그것은 열쇠가 아닙니다.'],
    ['unlockKeyMismatch', '열쇠가 맞지 않습니다.'],
    // 잠궈 lock
    ['lockWhat', '무엇을 잠굴려구요?'],
    ['lockAlreadyLocked', '그것은 이미 잠궈져 있습니다.'],
    ['lockNoKeyArg', '뭘 가지고 잠구려구요?'],
    ['lockKeyNotCarried', '당신은 그런것을 가지고 있지 않습니다.'],
    ['lockNotLockable', '당신은 그것을 잠굴수 없습니다.'],
    ['lockNotClosed', '먼저 문을 닫아야 될것 같군요.'],
    ['lockKeyMismatch', '열쇠가 맞지 않습니다.'],
    // 따 picklock
    ['pickNotThief', '도둑만 자물쇠를 딸 수 있습니다.'],
    ['pickNoArg', '무엇을 따시려구요?'],
    ['pickNoExit', '그런건 여기 없습니다.'],
    ['pickBlind', '당신은 눈이 멀어 있어 딸 수 없습니다.'],
    ['pickNotLocked', '그것은 잠궈져 있지 않습니다.'],
  ] as const)('%s는 원문 "%s"이다', (key, expected) => {
    expect(DOOR_MESSAGES[key]).toBe(expected)
  })

  it('아이템 이름 문구는 원문 조사 코드의 쌍에서 받침으로 고른다(:521 "1"·:597 "0"·:612 "1")', () => {
    expect(DOOR_MESSAGES.unlockKeyBroken('녹슨열쇠')).toBe('녹슨열쇠가 부숴져 버렸습니다.')
    expect(DOOR_MESSAGES.lockNotKey('사과')).toBe('사과는 열쇠가 아닙니다.')
    expect(DOOR_MESSAGES.lockKeyBroken('녹슨열쇠')).toBe('녹슨열쇠가 부서져 버렸습니다.')
    expect(DOOR_MESSAGES.unlockKeyBroken('단검')).toBe('단검이 부숴져 버렸습니다.')
    expect(DOOR_MESSAGES.lockNotKey('단검')).toBe('단검은 열쇠가 아닙니다.')
    expect(DOOR_MESSAGES.lockKeyBroken('단검')).toBe('단검이 부서져 버렸습니다.')
  })
})

// ── 판정 표 ──────────────────────────────────────────────────────────────────

/** 출구 '문'의 열쇠 번호. 기본 열쇠의 ndice와 같다. */
const DOOR_KEY_ID = 7

/** 기본 열쇠 — 소지품(미착용), KEY 타입, 사용 횟수 1, 문에 맞는 ndice. 모든 열쇠 게이트를 통과한다. */
function makeKey(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({
    _id: 'key-1',
    name: '열쇠',
    type: KEY,
    shotscur: 1,
    shotsmax: 1,
    ndice: DOOR_KEY_ID,
    ...overrides,
  })
}

interface Scenario {
  /** 출구 '문'의 flags 비트. */
  readonly exitBits?: readonly number[]
  readonly exit?: string
  readonly key?: string | undefined
  readonly keyItem?: Partial<ObjectInstance>
  readonly actorClass?: number
  readonly actorFlags?: string
}

/** 명령별로 모든 게이트를 통과하는 출구 flags. 거부 케이스는 이 기본에서 한 곳만 바꾼다. */
const PASSING_EXIT_BITS = {
  open: [XCLOSD],
  close: [XCLOSS],
  unlock: [XLOCKD, XCLOSD, XLOCKS, XCLOSS],
  lock: [XCLOSD, XLOCKS, XCLOSS],
  pick: [XLOCKD, XCLOSD],
} as const

function inputFor(action: DoorGateInput['action'], scenario: Scenario = {}): DoorGateInput {
  const exitBits = scenario.exitBits ?? PASSING_EXIT_BITS[action]
  const door = { ...makeExit('문', exitFlags(...exitBits), 2), key: DOOR_KEY_ID }
  const usesKey = action === 'lock' || action === 'unlock'
  return {
    action,
    room: makeRoom({ exits: [makeExit('남', exitFlags(), 3), door] }),
    exit: scenario.exit ?? '문',
    ...(usesKey ? { key: 'key' in scenario ? scenario.key : '열쇠' } : {}),
    actorClass: scenario.actorClass ?? DOOR_CLASS.THIEF,
    actorFlags: scenario.actorFlags ?? NO_FLAGS,
    inventory: [makeObjectInstance({ _id: 'apple', name: '사과' }), makeKey(scenario.keyItem)],
  }
}

function rejectionOf(input: DoorGateInput): string | undefined {
  const result = checkDoorGates(input)
  return result.ok ? undefined : result.message
}

describe('checkDoorGates — 명령별 판정 순서(command6.c)', () => {
  it.each([
    ['인자 없음', { exit: '' }, DOOR_MESSAGES.openNoArg],
    ['미해석', { exit: '서' }, DOOR_MESSAGES.openNoExit],
    ['XLOCKD', { exitBits: [XLOCKD, XCLOSD] }, DOOR_MESSAGES.openLocked],
    ['XCLOSD 아님', { exitBits: [] }, DOOR_MESSAGES.openAlreadyOpen],
  ] as const)('열어 — %s', (_label, scenario, expected) => {
    expect(rejectionOf(inputFor('open', scenario))).toBe(expected)
  })

  it.each([
    ['인자 없음', { exit: '' }, DOOR_MESSAGES.closeNoArg],
    ['미해석', { exit: '서' }, DOOR_MESSAGES.closeNoExit],
    ['XCLOSD', { exitBits: [XCLOSD] }, DOOR_MESSAGES.closeAlreadyClosed],
    ['XCLOSS 아님', { exitBits: [] }, DOOR_MESSAGES.closeNotClosable],
  ] as const)('닫아 — %s', (_label, scenario, expected) => {
    expect(rejectionOf(inputFor('close', scenario))).toBe(expected)
  })

  it.each([
    ['인자 없음', { exit: '' }, DOOR_MESSAGES.unlockWhat],
    ['미해석', { exit: '서' }, DOOR_MESSAGES.unlockWhat],
    ['XLOCKD 아님', { exitBits: [XCLOSD, XLOCKS] }, DOOR_MESSAGES.unlockNotLocked],
    ['열쇠 인자 없음', { key: undefined }, DOOR_MESSAGES.unlockNoKeyArg],
    ['소지품 미해석', { key: '칼' }, DOOR_MESSAGES.unlockKeyNotCarried],
    ['열쇠 아님', { keyItem: { type: 5 } }, DOOR_MESSAGES.unlockNotKey],
    ['shotscur < 1', { keyItem: { shotscur: 0 } }, DOOR_MESSAGES.unlockKeyBroken('열쇠')],
    ['ndice ≠ key', { keyItem: { ndice: DOOR_KEY_ID + 1 } }, DOOR_MESSAGES.unlockKeyMismatch],
  ] as const)('풀어 — %s', (_label, scenario, expected) => {
    expect(rejectionOf(inputFor('unlock', scenario))).toBe(expected)
  })

  it.each([
    ['인자 없음', { exit: '' }, DOOR_MESSAGES.lockWhat],
    ['미해석', { exit: '서' }, DOOR_MESSAGES.lockWhat],
    ['XLOCKD', { exitBits: [XLOCKD, XCLOSD, XLOCKS] }, DOOR_MESSAGES.lockAlreadyLocked],
    ['열쇠 인자 없음', { key: undefined }, DOOR_MESSAGES.lockNoKeyArg],
    ['소지품 미해석', { key: '칼' }, DOOR_MESSAGES.lockKeyNotCarried],
    ['열쇠 아님', { keyItem: { type: 5 } }, DOOR_MESSAGES.lockNotKey('열쇠')],
    ['XLOCKS 아님', { exitBits: [XCLOSD] }, DOOR_MESSAGES.lockNotLockable],
    ['XCLOSD 아님', { exitBits: [XLOCKS] }, DOOR_MESSAGES.lockNotClosed],
    ['shotscur < 1', { keyItem: { shotscur: 0 } }, DOOR_MESSAGES.lockKeyBroken('열쇠')],
    ['ndice ≠ key', { keyItem: { ndice: DOOR_KEY_ID + 1 } }, DOOR_MESSAGES.lockKeyMismatch],
  ] as const)('잠궈 — %s', (_label, scenario, expected) => {
    expect(rejectionOf(inputFor('lock', scenario))).toBe(expected)
  })

  it.each([
    ['클래스', { actorClass: 1 }, DOOR_MESSAGES.pickNotThief],
    ['인자 없음', { exit: '' }, DOOR_MESSAGES.pickNoArg],
    ['미해석', { exit: '서' }, DOOR_MESSAGES.pickNoExit],
    ['실명(PBLIND)', { actorFlags: flagsHex(PBLIND) }, DOOR_MESSAGES.pickBlind],
    ['XLOCKD 아님', { exitBits: [XCLOSD] }, DOOR_MESSAGES.pickNotLocked],
  ] as const)('따 — %s', (_label, scenario, expected) => {
    expect(rejectionOf(inputFor('pick', scenario))).toBe(expected)
  })

  it('잠궈는 열쇠가 아닌 물건을 XLOCKS 검사보다 먼저 거부한다', () => {
    // XLOCKS 없는 출구 + 열쇠 아닌 물건 → 오라클 :596-606 순서대로 "열쇠 아님"이 먼저다.
    expect(rejectionOf(inputFor('lock', { exitBits: [XCLOSD], keyItem: { type: 5 } }))).toBe(
      DOOR_MESSAGES.lockNotKey('열쇠'),
    )
  })

  it('깨진 열쇠(shotscur 0)는 거부되고 맞는 열쇠라도 통과하지 않는다', () => {
    const broken = { keyItem: { shotscur: 0, ndice: DOOR_KEY_ID } }
    expect(rejectionOf(inputFor('unlock', broken))).toBe(DOOR_MESSAGES.unlockKeyBroken('열쇠'))
    expect(rejectionOf(inputFor('lock', broken))).toBe(DOOR_MESSAGES.lockKeyBroken('열쇠'))
  })

  it('착용 중인 열쇠는 찾지 못한다', () => {
    const worn = { keyItem: { equipped: true, slot: 0 } }
    expect(rejectionOf(inputFor('unlock', worn))).toBe(DOOR_MESSAGES.unlockKeyNotCarried)
    expect(rejectionOf(inputFor('lock', worn))).toBe(DOOR_MESSAGES.lockKeyNotCarried)
  })

  it('빈 출구 인자는 미해석이 아니라 인자 없음 문구다', () => {
    // 빈 문자열은 find_ext에서 모든 출구에 접두 일치하므로 해석 전에 걸러야 한다.
    expect(rejectionOf(inputFor('open', { exit: '' }))).toBe(DOOR_MESSAGES.openNoArg)
    expect(rejectionOf(inputFor('close', { exit: '' }))).toBe(DOOR_MESSAGES.closeNoArg)
    expect(rejectionOf(inputFor('pick', { exit: '' }))).toBe(DOOR_MESSAGES.pickNoArg)
    expect(DOOR_MESSAGES.openNoArg).not.toBe(DOOR_MESSAGES.openNoExit)
    expect(DOOR_MESSAGES.pickNoArg).not.toBe(DOOR_MESSAGES.pickNoExit)
    // 풀어·잠궈는 원문(:485·:493, :566·:574)에서 두 문구가 같다.
    expect(rejectionOf(inputFor('unlock', { exit: '' }))).toBe(
      rejectionOf(inputFor('unlock', { exit: '서' })),
    )
    expect(rejectionOf(inputFor('lock', { exit: '' }))).toBe(
      rejectionOf(inputFor('lock', { exit: '서' })),
    )
  })

  it('빈 열쇠 인자는 열쇠 인자 없음 문구다', () => {
    expect(rejectionOf(inputFor('unlock', { key: '' }))).toBe(DOOR_MESSAGES.unlockNoKeyArg)
    expect(rejectionOf(inputFor('lock', { key: '' }))).toBe(DOOR_MESSAGES.lockNoKeyArg)
  })

  it('INVINCIBLE 이상 클래스는 따기 클래스 게이트를 통과한다', () => {
    expect(checkDoorGates(inputFor('pick', { actorClass: DOOR_CLASS.INVINCIBLE })).ok).toBe(true)
    expect(checkDoorGates(inputFor('pick', { actorClass: DOOR_CLASS.INVINCIBLE + 1 })).ok).toBe(
      true,
    )
  })

  it('열쇠 해석은 행위자 flags로 OINVIS를 거른다(PDINVI면 고른다, find_obj)', () => {
    const hiddenKey = { keyItem: { flags: flagsHex(OINVIS) } }
    expect(rejectionOf(inputFor('unlock', hiddenKey))).toBe(DOOR_MESSAGES.unlockKeyNotCarried)
    expect(
      checkDoorGates(inputFor('unlock', { ...hiddenKey, actorFlags: flagsHex(PDINVI) })).ok,
    ).toBe(true)
  })

  it('출구 해석은 행위자 flags로 XINVIS를 거른다(PDINVI면 고른다)', () => {
    const hiddenDoor = { exitBits: [XCLOSD, XINVIS] }
    expect(rejectionOf(inputFor('open', hiddenDoor))).toBe(DOOR_MESSAGES.openNoExit)
    expect(
      checkDoorGates(inputFor('open', { ...hiddenDoor, actorFlags: flagsHex(PDINVI) })).ok,
    ).toBe(true)
  })
})

describe('checkDoorGates — 통과 결과와 순수성', () => {
  it.each(['open', 'close', 'pick'] as const)(
    '%s 통과는 해석된 출구를 돌려주고 열쇠를 싣지 않는다',
    (action) => {
      const input = inputFor(action)
      const result = checkDoorGates(input)
      expect(result).toEqual({ ok: true, exit: input.room.exits[1] })
      if (result.ok) expect(result.exit).toBe(input.room.exits[1])
    },
  )

  it.each(['unlock', 'lock'] as const)('%s 통과는 해석된 출구와 열쇠 문서를 돌려준다', (action) => {
    const input = inputFor(action)
    const result = checkDoorGates(input)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.exit).toBe(input.room.exits[1])
    expect(result.keyObject).toBe(input.inventory[1])
  })

  it('출구 서수와 열쇠 서수로 n번째를 고른다', () => {
    const base = inputFor('unlock')
    const secondDoor = { ...makeExit('문', exitFlags(XLOCKD, XCLOSD), 4), key: DOOR_KEY_ID }
    const secondKey = makeKey({ _id: 'key-2' })
    const input: DoorGateInput = {
      ...base,
      room: makeRoom({ exits: [...base.room.exits, secondDoor] }),
      exitOrdinal: 2,
      inventory: [...base.inventory, secondKey],
      keyOrdinal: 2,
    }
    const result = checkDoorGates(input)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.exit).toBe(secondDoor)
    expect(result.keyObject).toBe(secondKey)
  })

  it.each([
    ['open', {}],
    ['close', {}],
    ['unlock', {}],
    ['lock', {}],
    ['pick', {}],
    ['open', { exitBits: [XLOCKD, XCLOSD] }],
    ['unlock', { keyItem: { ndice: DOOR_KEY_ID + 1 } }],
    ['lock', { keyItem: { shotscur: 0 } }],
    ['pick', { actorFlags: flagsHex(PBLIND) }],
  ] as const)('%s 판정은 방 출구 flags·소지품을 변형하지 않는다 (%o)', (action, scenario) => {
    const input = inputFor(action, scenario)
    const exitsBefore = structuredClone(input.room.exits)
    const inventoryBefore = structuredClone(input.inventory)
    checkDoorGates(input)
    expect(input.room.exits).toEqual(exitsBefore)
    expect(input.inventory).toEqual(inventoryBefore)
  })
})
