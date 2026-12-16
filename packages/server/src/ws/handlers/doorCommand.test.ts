import { describe, it, expect, vi } from 'vitest'
import {
  serverEventSchema,
  type ClientCommand,
  type ExitEdge,
  type ObjectInstance,
  type ServerEvent,
} from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { hasFlag, KEY, XCLOSD, XCLOSS, XLOCKD, XLOCKS } from '../../world/door.js'
import { F_SET, PDINVI, PINVIS } from '../../world/hexFlags.js'
import { exitFlags, makeExit } from '../../world/roomFixtures.testutil.js'
import { DOOR_MESSAGES } from '../doorGates.js'
import type { DoorHandlerDeps } from '../doorDeps.js'
import { toInventoryItemView } from '../inventoryView.js'
import { NOW } from './attack.testutil.js'
import { actor, eventsOf, setupItemUse, type ItemUseHarness } from './itemUse.testutil.js'
import { createDoorHandler } from './doorCommand.js'

/**
 * world:door 핸들러(열어·닫아·풀어·잠궈) — 오라클 command6.c:365-640의 판정 → 은신 해제 → 전이 → 열쇠 소모 → 본인
 * 결과·관찰자 통지 순서(스펙 §3.1·§3.2·§3.4, D9·D10). 판정 순서·문구 자체는 `doorGates.test.ts`가 고정하고, 여기서는
 * 핸들러가 그 표를 부수효과 앞에 두는지와 성공 경로의 부수효과를 본다.
 *
 * 하네스는 실 라이브 레지스트리·은신 해제 헬퍼·방 송신기(아이템 사용 하네스)다. mock은 시계·마킹·전송 seam뿐이다.
 */

// 아이템 사용 하네스가 시드 조립 뒤 `composeCharacterFlags` 계수를 비우므로 부분 mock이 필요하다 — 명령당 1회 합성을
// 단정하는 데 쓴다.
vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

const OBSERVER = 'char-2'
const SEER = 'char-3'
const ACTOR_NAME = '무한도사'
const EXIT_NAME = '문'
const KEY_ID = 'key-1'
const KEY_NO = 7
const OPENED_AT = 5
const HIDDEN_UNTIL = 10_000
const DRAGON_OUTPUT = '용의 울음소리가 들립니다.'

/** 출구 '문' — 기본은 닫고 잠글 수 있고(XCLOSS·XLOCKS) 열쇠 번호 7, 마지막 전이 시각 5. */
function door(...state: number[]): ExitEdge {
  return {
    ...makeExit(EXIT_NAME, exitFlags(XCLOSS, XLOCKS, ...state)),
    key: KEY_NO,
    ltime: OPENED_AT,
  }
}

function makeKey(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({
    _id: KEY_ID,
    name: '용의 열쇠',
    type: KEY,
    ndice: KEY_NO,
    shotsmax: 3,
    shotscur: 2,
    use_output: DRAGON_OUTPUT,
    ...overrides,
  })
}

interface DoorSetupOptions {
  readonly exit: ExitEdge
  readonly inventory?: readonly ObjectInstance[]
  readonly hidden?: boolean
  /** 캐릭터별 합성 flags(관찰자 통지의 투명 판정). 미지정이면 모두 빈 flags다. */
  readonly flags?: Readonly<Record<string, string>>
}

interface DoorHarness extends ItemUseHarness {
  readonly exit: ExitEdge
  readonly run: (command: Partial<Extract<ClientCommand, { type: 'world:door' }>>) => ServerEvent[]
}

function setupDoor(options: DoorSetupOptions): DoorHarness {
  const h = setupItemUse({
    character: options.hidden === true ? { hidden: { until: HIDDEN_UNTIL } } : {},
    inventory: options.inventory ?? [],
    others: [
      makeCharacter({ _id: OBSERVER, name: '구경꾼' }),
      makeCharacter({ _id: SEER, name: '감지자' }),
    ],
  })
  h.room.exits.push(options.exit)
  const flags = options.flags ?? {}
  const deps: DoorHandlerDeps = {
    ...h.itemDeps,
    resolveActorFlags: (id) => flags[id] ?? '',
  }
  const handler = createDoorHandler(deps)
  return {
    ...h,
    exit: options.exit,
    run: (command) => {
      const result = handler(
        { type: 'world:door', action: 'open', exit: EXIT_NAME, id: 'c1', ...command },
        actor,
      )
      if (result === undefined) throw new Error('world:door 핸들러가 undefined를 돌려줬다')
      const events = [...eventsOf(result)]
      for (const event of events) expect(serverEventSchema.safeParse(event).success).toBe(true)
      return events
    },
  }
}

function liveCharacter(h: ItemUseHarness) {
  const live = h.liveRegistry.get(actor.characterId)
  if (live === undefined) throw new Error('라이브 엔트리 없음')
  return live
}

/** 한 수신자가 받은 world:doorObserved. */
function doorObservedBy(h: ItemUseHarness, characterId: string): ServerEvent[] {
  return h.sendToCharacter.mock.calls
    .filter(([id, event]) => id === characterId && event.type === 'world:doorObserved')
    .map(([, event]) => event)
}

describe('createDoorHandler — 성공 전이', () => {
  it('열어는 XCLOSD를 풀고 ltime을 now로 둔다', () => {
    const h = setupDoor({ exit: door(XCLOSD) })

    const events = h.run({ action: 'open' })

    expect(events).toEqual([
      { type: 'world:doorResult', action: 'open', exit: EXIT_NAME, succeeded: true },
    ])
    expect(hasFlag(h.exit.flags, XCLOSD)).toBe(false)
    expect(h.exit.ltime).toBe(NOW)
  })

  it('출구 이름 접두로도 연다', () => {
    const h = setupDoor({ exit: { ...door(XCLOSD), name: '문짝' } })

    const events = h.run({ action: 'open', exit: '문' })

    expect(events).toEqual([
      { type: 'world:doorResult', action: 'open', exit: '문짝', succeeded: true },
    ])
  })

  it('닫아는 XCLOSD를 켜고 ltime을 바꾸지 않는다', () => {
    const h = setupDoor({ exit: door() })

    const events = h.run({ action: 'close' })

    expect(events).toEqual([
      { type: 'world:doorResult', action: 'close', exit: EXIT_NAME, succeeded: true },
    ])
    expect(hasFlag(h.exit.flags, XCLOSD)).toBe(true)
    expect(h.exit.ltime).toBe(OPENED_AT)
  })

  it('잠궈는 XLOCKD를 켜고 열쇠를 소모하지 않는다', () => {
    const key = makeKey()
    const h = setupDoor({ exit: door(XCLOSD), inventory: [key] })

    const events = h.run({ action: 'lock', key: '용의' })

    expect(events).toEqual([
      { type: 'world:doorResult', action: 'lock', exit: EXIT_NAME, succeeded: true },
    ])
    expect(hasFlag(h.exit.flags, XLOCKD)).toBe(true)
    expect(h.exit.ltime).toBe(OPENED_AT)
    expect(liveCharacter(h).inventory).toEqual([key])
    expect(h.markObjectDirty).not.toHaveBeenCalled()
  })

  it('풀어는 XLOCKD를 풀고 ltime을 now로 두며 열쇠 shotscur를 1 줄여 markObjectDirty와 inventory:updated를 낸다', () => {
    const h = setupDoor({ exit: door(XCLOSD, XLOCKD), inventory: [makeKey()] })

    const events = h.run({ action: 'unlock', key: '용의' })

    const spent = makeKey({ shotscur: 1 })
    expect(events).toEqual([
      {
        type: 'world:doorResult',
        action: 'unlock',
        exit: EXIT_NAME,
        succeeded: true,
        useOutput: DRAGON_OUTPUT,
      },
      { type: 'inventory:updated', items: [toInventoryItemView(spent)] },
    ])
    expect(hasFlag(h.exit.flags, XLOCKD)).toBe(false)
    expect(hasFlag(h.exit.flags, XCLOSD)).toBe(true)
    expect(h.exit.ltime).toBe(NOW)
    expect(liveCharacter(h).inventory).toEqual([spent])
    expect(h.markObjectDirty).toHaveBeenCalledTimes(1)
    expect(h.markObjectDirty).toHaveBeenCalledWith(spent)
  })

  it('풀어는 열쇠 마킹(shotscur--) 뒤에 관찰자에게 통지한다(오라클 :532 → :538)', () => {
    const h = setupDoor({ exit: door(XCLOSD, XLOCKD), inventory: [makeKey()] })

    h.run({ action: 'unlock', key: '용의' })

    const observedIndex = h.sendToCharacter.mock.calls.findIndex(
      ([, event]) => event.type === 'world:doorObserved',
    )
    const marked = h.markObjectDirty.mock.invocationCallOrder[0]
    const observed = h.sendToCharacter.mock.invocationCallOrder[observedIndex]
    expect(marked).toBeDefined()
    expect(observed).toBeDefined()
    expect(marked! < observed!).toBe(true)
  })

  it('판정 flags는 명령당 1회 합성한다', () => {
    const h = setupDoor({ exit: door(XCLOSD) })

    h.run({ action: 'open' })

    expect(composeCharacterFlags).toHaveBeenCalledTimes(1)
  })

  it('shotscur 1 → 0이 된 열쇠는 소지품에 남는다', () => {
    const h = setupDoor({ exit: door(XCLOSD, XLOCKD), inventory: [makeKey({ shotscur: 1 })] })

    h.run({ action: 'unlock', key: '용의' })

    expect(liveCharacter(h).inventory).toEqual([makeKey({ shotscur: 0 })])
    expect(h.markObjectDeleted).not.toHaveBeenCalled()
  })
})

describe('createDoorHandler — 풀어 결과의 use_output', () => {
  function unlockResult(useOutput: string): ServerEvent | undefined {
    const h = setupDoor({
      exit: door(XCLOSD, XLOCKD),
      inventory: [makeKey({ use_output: useOutput })],
    })
    return h.run({ action: 'unlock', key: '용의' })[0]
  }

  it('풀어 결과는 use_output이 있으면 useOutput을 싣고, 비면 싣지 않는다', () => {
    expect(unlockResult(DRAGON_OUTPUT)).toMatchObject({ useOutput: DRAGON_OUTPUT })
    expect(unlockResult('')).toEqual({
      type: 'world:doorResult',
      action: 'unlock',
      exit: EXIT_NAME,
      succeeded: true,
    })
  })

  it('공백 한 칸 use_output도 싣는다', () => {
    expect(unlockResult(' ')).toMatchObject({ useOutput: ' ' })
  })
})

describe('createDoorHandler — 거부', () => {
  const cases: ReadonlyArray<{
    readonly label: string
    readonly exit: () => ExitEdge
    readonly command: Partial<Extract<ClientCommand, { type: 'world:door' }>>
    readonly message: string
  }> = [
    {
      label: '열어: 잠긴 출구',
      exit: () => door(XCLOSD, XLOCKD),
      command: { action: 'open' },
      message: DOOR_MESSAGES.openLocked,
    },
    {
      label: '열어: 없는 출구',
      exit: () => door(XCLOSD),
      command: { action: 'open', exit: '창' },
      message: DOOR_MESSAGES.openNoExit,
    },
    {
      label: '닫아: 이미 닫힘',
      exit: () => door(XCLOSD),
      command: { action: 'close' },
      message: DOOR_MESSAGES.closeAlreadyClosed,
    },
    {
      label: '풀어: 열쇠 번호 불일치',
      exit: () => ({ ...door(XCLOSD, XLOCKD), key: KEY_NO + 1 }),
      command: { action: 'unlock', key: '용의' },
      message: DOOR_MESSAGES.unlockKeyMismatch,
    },
    {
      label: '풀어: 깨진 열쇠',
      exit: () => door(XCLOSD, XLOCKD),
      command: { action: 'unlock', key: '용의', keyOrdinal: 2 },
      message: DOOR_MESSAGES.unlockKeyBroken('용의 부러진 열쇠'),
    },
    {
      label: '잠궈: 열린 문',
      exit: () => door(),
      command: { action: 'lock', key: '용의' },
      message: DOOR_MESSAGES.lockNotClosed,
    },
  ]

  it.each(cases)('거부는 상태·은신·소지품·마킹을 바꾸지 않는다 — $label', (c) => {
    const inventory = [makeKey(), makeKey({ _id: 'key-2', name: '용의 부러진 열쇠', shotscur: 0 })]
    const exit = c.exit()
    const h = setupDoor({ exit, inventory, hidden: true })
    const flagsBefore = [...exit.flags]

    const events = h.run(c.command)

    expect(events).toEqual([
      { type: 'error', code: 'rule_rejected', message: c.message, correlationId: 'c1' },
    ])
    expect(exit.flags).toEqual(flagsBefore)
    expect(exit.ltime).toBe(OPENED_AT)
    expect(h.releaseStealth).not.toHaveBeenCalled()
    expect(liveCharacter(h).character.hidden).toEqual({ until: HIDDEN_UNTIL })
    expect(liveCharacter(h).inventory).toEqual(inventory)
    expect(h.markObjectDirty).not.toHaveBeenCalled()
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
    expect(h.sendToCharacter).not.toHaveBeenCalled()
  })

  it('라이브 미등록이면 internal 오류이고 부수효과가 없다', () => {
    const exit = door(XCLOSD)
    const h = setupDoor({ exit })
    h.liveRegistry.remove(actor.characterId)

    const events = h.run({ action: 'open' })

    expect(events).toMatchObject([{ type: 'error', code: 'internal', correlationId: 'c1' }])
    expect(hasFlag(exit.flags, XCLOSD)).toBe(true)
  })
})

describe('createDoorHandler — 은신 해제', () => {
  it('성공하면 판정 뒤·전이 전에 은신을 푼다', () => {
    const exit = door(XCLOSD)
    const h = setupDoor({ exit, hidden: true })
    const closedAtRelease: boolean[] = []
    const release = h.releaseStealth.getMockImplementation()
    if (release === undefined) throw new Error('은신 해제 헬퍼 구현 없음')
    h.releaseStealth.mockImplementation((id) => {
      closedAtRelease.push(hasFlag(exit.flags, XCLOSD))
      return release(id)
    })

    h.run({ action: 'open' })

    expect(h.releaseStealth).toHaveBeenCalledTimes(1)
    expect(h.releaseStealth).toHaveBeenCalledWith(actor.characterId)
    expect(closedAtRelease).toEqual([true])
    expect(liveCharacter(h).character.hidden).toBeNull()
  })

  it('은신 해제의 revealed 방송이 관찰 통지보다 먼저 나간다', () => {
    const h = setupDoor({ exit: door(XCLOSD), hidden: true })

    h.run({ action: 'open' })

    const revealed = h.broadcastVisibility.mock.invocationCallOrder[0]
    const observedIndex = h.sendToCharacter.mock.calls.findIndex(
      ([, event]) => event.type === 'world:doorObserved',
    )
    const observed = h.sendToCharacter.mock.invocationCallOrder[observedIndex]
    expect(revealed).toBeDefined()
    expect(observed).toBeDefined()
    expect(revealed! < observed!).toBe(true)
  })
})

describe('createDoorHandler — 관찰자 통지', () => {
  it('관찰자는 world:doorObserved를 받고 본인은 받지 않는다', () => {
    const h = setupDoor({ exit: door(XCLOSD) })

    h.run({ action: 'open' })

    const expected = {
      type: 'world:doorObserved',
      action: 'open',
      actor: { characterId: actor.characterId, name: ACTOR_NAME },
      exit: EXIT_NAME,
    }
    expect(doorObservedBy(h, OBSERVER)).toEqual([expected])
    expect(doorObservedBy(h, SEER)).toEqual([expected])
    expect(doorObservedBy(h, actor.characterId)).toEqual([])
  })

  it('action마다 같은 action으로 통지한다', () => {
    const h = setupDoor({ exit: door(XCLOSD, XLOCKD), inventory: [makeKey()] })

    h.run({ action: 'unlock', key: '용의' })

    expect(doorObservedBy(h, OBSERVER)).toMatchObject([{ action: 'unlock' }])
  })

  it('투명 행위자는 PDINVI 없는 관찰자에게 통지하지 않고 PDINVI 관찰자에게는 통지한다', () => {
    const h = setupDoor({
      exit: door(XCLOSD),
      flags: { [actor.characterId]: F_SET('', PINVIS), [SEER]: F_SET('', PDINVI) },
    })

    h.run({ action: 'open' })

    expect(doorObservedBy(h, OBSERVER)).toEqual([])
    expect(doorObservedBy(h, SEER)).toHaveLength(1)
  })

  it('행위자 이름이 해석되지 않으면 통지를 생략하고 본인 결과는 그대로다', () => {
    const exit = door(XCLOSD)
    const h = setupDoor({ exit })
    const handler = createDoorHandler({ ...h.itemDeps, resolveCharacterName: () => undefined })

    const result = handler({ type: 'world:door', action: 'open', exit: EXIT_NAME }, actor)

    expect(result).toEqual([
      { type: 'world:doorResult', action: 'open', exit: EXIT_NAME, succeeded: true },
    ])
    expect(doorObservedBy(h, OBSERVER)).toEqual([])
  })

  it('관찰자 전송이 던져도 본인 결과를 돌려주고 로그를 남긴다', () => {
    const exit = door(XCLOSD)
    const h = setupDoor({ exit })
    const handler = createDoorHandler({
      ...h.itemDeps,
      sendToRoom: () => {
        throw new Error('전송 실패')
      },
    })

    const result = handler({ type: 'world:door', action: 'open', exit: EXIT_NAME }, actor)

    expect(result).toEqual([
      { type: 'world:doorResult', action: 'open', exit: EXIT_NAME, succeeded: true },
    ])
    expect(hasFlag(exit.flags, XCLOSD)).toBe(false)
    expect(h.logger.error).toHaveBeenCalledTimes(1)
  })
})

describe('createDoorHandler — 따기 자리표시', () => {
  it('따기는 아직 연결되지 않았다는 internal 오류를 돌려준다', () => {
    const exit = door(XCLOSD, XLOCKD)
    const h = setupDoor({ exit, hidden: true })

    const events = h.run({ action: 'pick' })

    expect(events).toEqual([
      {
        type: 'error',
        code: 'internal',
        message: '따기 명령은 아직 연결되지 않았다',
        correlationId: 'c1',
      },
    ])
    expect(hasFlag(exit.flags, XLOCKD)).toBe(true)
    expect(h.releaseStealth).not.toHaveBeenCalled()
  })

  it('world:door가 아닌 명령은 처리하지 않는다', () => {
    const h = setupDoor({ exit: door(XCLOSD) })
    const handler = createDoorHandler(h.itemDeps)

    expect(handler({ type: 'world:hide' }, actor)).toBeUndefined()
  })
})
