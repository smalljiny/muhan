import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { ObjectInstance } from 'shared'
import { loadObjectTemplates } from '../../items/objectTemplate.js'
import { expectWireValid } from '../castFixtures.testutil.js'
import { receivedBy } from './attack.testutil.js'
import {
  actor,
  liveOf,
  makePotion,
  makeScroll,
  makeWand,
  readCommand,
  runDrink,
  runRead,
  runZap,
  typesOf,
  zapCommand,
} from './itemUse.testutil.js'
import {
  ALLY_ID,
  DESTINATION_ID,
  makeAlly,
  makeWatcher,
  RESIDENT_ID,
  RESISTING,
  setupTeleport,
  TELEPORT,
  WATCHER_ID,
} from './teleport.testutil.js'

/**
 * 축지법 아이템 — 두루마리·막대·물약의 소비, 저항 때 미소비, 물약 관찰 통지가 가는 방을 본다
 * (magic1.c:476·646-659·802, 스펙 §1.1.4·§3.7).
 */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

beforeEach(() => {
  vi.clearAllMocks()
})

const SOURCE_ID = 1
/** 주문을 모르고 도력도 없는 사람 — 아이템 경로는 습득과 도력을 보지 않는다. */
const UNSKILLED = { mpCurrent: 0, spells: new Array<number>(16).fill(0) }

/** 실데이터 원형으로 만든 소지품. */
function fromTemplate(
  objnum: number,
  make: (overrides: Partial<ObjectInstance>) => ObjectInstance,
): ObjectInstance {
  const template = loadObjectTemplates().get(objnum)
  if (template === undefined) throw new Error(`원형 없음: ${String(objnum)}`)
  return make({ ...template, keys: [...template.keys] })
}

/** 축지혼서(143)·힘의 지팡이(145)·축지법 물약(602). */
const teleportScroll = () => fromTemplate(143, makeScroll)
const teleportWand = () => fromTemplate(145, makeWand)
const teleportPotion = () => fromTemplate(602, makePotion)

describe('축지법 두루마리', () => {
  it('축지혼서를 읽으면 옮겨지고 두루마리가 사라진다', () => {
    const h = setupTeleport({ inventory: [teleportScroll()], character: UNSKILLED })
    const events = runRead(h)

    expect(typesOf(events)).toEqual([
      'magic:cast',
      'character:stats',
      'world:room',
      'item:consumed',
      'inventory:removed',
    ])
    expect(events[0]).toEqual({
      type: 'magic:cast',
      outcome: 'restored',
      spellName: TELEPORT,
      effect: { kind: 'teleport', resisted: false },
      target: { kind: 'self' },
      delivery: 'scroll',
    })
    expectWireValid(events)
    // 소비가 옮긴 위치를 덮어쓰지 않는다.
    expect(liveOf(h).character.currentRoom).toBe(DESTINATION_ID)
    expect(liveOf(h).inventory).toEqual([])
  })

  it('대상이 저항하면 두루마리가 남는다', () => {
    const scroll = teleportScroll()
    const h = setupTeleport({
      inventory: [scroll],
      character: UNSKILLED,
      others: [makeAlly(RESISTING), makeWatcher()],
    })
    const events = runRead(h, readCommand({ objectId: 'scr-1', castTarget: '조력자' }))

    expect(typesOf(events)).toEqual(['magic:cast', 'character:stats'])
    expect(events[0]).toMatchObject({ effect: { resisted: true }, delivery: 'scroll' })
    expectWireValid(events)
    expect(liveOf(h).inventory).toEqual([scroll])
    expect(h.markObjectDeleted).not.toHaveBeenCalled()
    expect(h.liveRegistry.get(ALLY_ID)?.character.currentRoom).toBe(SOURCE_ID)
  })
})

describe('축지법 막대', () => {
  it('힘의 지팡이를 자신에게 쓰면 옮겨지고 충전이 준다', () => {
    const h = setupTeleport({ inventory: [teleportWand()], character: UNSKILLED })
    const events = runZap(h)

    expect(events[0]).toMatchObject({ target: { kind: 'self' }, delivery: 'wand' })
    expect(events[0]).not.toHaveProperty('notice')
    expect(typesOf(receivedBy(h.sendToCharacter, WATCHER_ID))).toContain('magic:observed')
    expect(liveOf(h).character.currentRoom).toBe(DESTINATION_ID)
    expect(liveOf(h).inventory).toMatchObject([{ _id: 'wand-1', shotscur: 0 }])
  })

  it('다른 사람에게 쓰면 그 사람만 옮겨지고 충전이 준다', () => {
    const h = setupTeleport({ inventory: [teleportWand()], character: UNSKILLED })
    const events = runZap(h, zapCommand({ objectId: 'wand-1', castTarget: '조력자' }))

    expect(events[0]).toMatchObject({
      target: { kind: 'player', name: '조력자' },
      effect: { kind: 'teleport', resisted: false },
      delivery: 'wand',
    })
    expectWireValid(events)
    expect(h.liveRegistry.get(ALLY_ID)?.character.currentRoom).toBe(DESTINATION_ID)
    expect(liveOf(h).character.currentRoom).toBe(SOURCE_ID)
    expect(liveOf(h).inventory).toMatchObject([{ _id: 'wand-1', shotscur: 0 }])
  })
})

describe('물약을 먹었다는 관찰 통지의 방', () => {
  it('축지법 물약이면 도착 방 사람만 받고, 출발 방 사람은 시전 통지만 받는다', () => {
    const h = setupTeleport({ inventory: [teleportPotion()], character: UNSKILLED })
    const events = runDrink(h)

    expect(events[0]).toMatchObject({ effect: { kind: 'teleport' }, delivery: 'potion' })
    expect(events[0]).not.toHaveProperty('notice')
    expect(typesOf(events)).toEqual([
      'magic:cast',
      'character:stats',
      'world:room',
      'item:consumed',
      'inventory:removed',
    ])
    expect(typesOf(receivedBy(h.sendToCharacter, RESIDENT_ID))).toEqual(['item:observed'])
    expect(receivedBy(h.sendToCharacter, RESIDENT_ID)[0]).toMatchObject({
      actor: { characterId: actor.characterId },
      action: 'drink',
    })
    expect(typesOf(receivedBy(h.sendToCharacter, WATCHER_ID))).toEqual(['magic:observed'])
    expect(liveOf(h).character.currentRoom).toBe(DESTINATION_ID)
    expect(liveOf(h).inventory).toEqual([])
  })

  it('회복 물약이면 지금처럼 같은 방 사람이 받는다', () => {
    const h = setupTeleport({ inventory: [makePotion()], character: UNSKILLED })
    runDrink(h)

    expect(typesOf(receivedBy(h.sendToCharacter, WATCHER_ID))).toEqual(['item:observed'])
    expect(receivedBy(h.sendToCharacter, RESIDENT_ID)).toEqual([])
  })

  it('효과 뒤에 방을 찾지 못하면 원래 방 사람이 받는다', () => {
    const h = setupTeleport({ inventory: [makePotion()], character: UNSKILLED })
    vi.mocked(h.itemDeps.resolveRoom).mockReturnValueOnce(h.room).mockReturnValue(undefined)
    runDrink(h)

    expect(typesOf(receivedBy(h.sendToCharacter, WATCHER_ID))).toEqual(['item:observed'])
  })
})
