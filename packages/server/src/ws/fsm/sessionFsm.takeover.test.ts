import { describe, it, expect } from 'vitest'
import type { Character, ServerEvent } from 'shared'
import { CHARACTERS_COLLECTION } from '../../world/markCharacterDirty.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { ConnectionState, CREATE_CONFIRM_VALUE, CREATE_PROMPT_IDS } from './sessionFsm.js'
import {
  CHAR,
  createTakeoverHarness,
  DROPPED,
  KEPT,
  ROOM_NEW,
  ROOM_OLD,
  type Client,
  type HeldRead,
  type TakeoverHarness,
} from './takeoverHarness.testutil.js'

/**
 * 재로그인이 옛 세션의 마지막 상태를 이어받는지 본다(#421). A가 먼저 들어온 세션, B가 나중 세션이다.
 */
const itemIds = (live: LiveCharacter): string[] => live.inventory.map((item) => item._id)

function eventOf<T extends ServerEvent['type']>(
  client: Client,
  type: T,
): Extract<ServerEvent, { type: T }> | undefined {
  return client.events.find((e): e is Extract<ServerEvent, { type: T }> => e.type === type)
}

const typesOf = (client: Client): string[] => client.events.map((event) => event.type)

interface Overlap {
  readonly h: TakeoverHarness
  readonly a: Client
  readonly b: Client
  readonly readOfB: HeldRead
  /** B의 진입 처리 — 읽기를 열어야 끝난다. */
  readonly enteringB: Promise<void>
}

/** A와 B가 함께 읽기 시작하고 A만 들어온 상태를 만든다. B는 첫 저장소 읽기에서 멈춰 있다. */
async function overlap(): Promise<Overlap> {
  const h = createTakeoverHarness()
  const a = h.connect()
  const b = h.connect()
  const readOfA = h.holdRead()
  const readOfB = h.holdRead()
  const enteringA = a.select()
  await readOfA.reached
  const enteringB = b.select()
  await readOfB.reached
  readOfA.open()
  await enteringA
  return { h, a, b, readOfB, enteringB }
}

/** A가 금화·소지품·방을 바꾼다. */
function progress(h: TakeoverHarness): void {
  h.patch({ gold: 999 })
  h.dropItem(DROPPED)
  h.move(ROOM_NEW)
}

/** A의 마지막 상태로 시작했는지 — 라이브 문서·진입 뷰·점유를 함께 본다. */
function expectProgressKept(h: TakeoverHarness, b: Client): void {
  expect({
    gold: h.live().character.gold,
    room: h.live().character.currentRoom,
    items: itemIds(h.live()),
    occupied: h.occupiedRooms(),
    shownRoom: eventOf(b, 'world:room')?.roomId,
    shownItems: eventOf(b, 'inventory:snapshot')?.items.map((item) => item.id),
    shownGold: eventOf(b, 'character:stats')?.gold,
  }).toEqual({
    gold: 999,
    room: ROOM_NEW,
    items: [KEPT],
    occupied: [ROOM_NEW],
    shownRoom: ROOM_NEW,
    shownItems: [KEPT],
    shownGold: 999,
  })
}

const ENTRY_VIEW = ['world:room', 'inventory:snapshot', 'character:spells', 'character:stats']

describe('접속 중인 옛 세션의 인계', () => {
  it('함께 읽기 시작한 B는 먼저 들어온 A의 마지막 금화·소지품·방으로 시작한다', async () => {
    const { h, b, readOfB, enteringB } = await overlap()
    progress(h)

    readOfB.open()
    await enteringB

    expectProgressKept(h, b)
    expect(typesOf(b)).toEqual(['session:entered', ...ENTRY_VIEW])
    expect(h.findById).toHaveBeenCalledTimes(2)
  })

  it('접속 중 재로그인은 종결이 정산한 체력·도력·접속 시간을 새 문서와 전투상태로 잇는다', async () => {
    const h = createTakeoverHarness()
    await h.connect().select()
    h.tickPlayTime()
    h.setWallMs(15_000)
    progress(h)
    const combat = h.combatRegistry.get(CHAR)
    if (combat === undefined) throw new Error('전투상태가 없다')
    combat.hpCurrent = 3
    combat.mpCurrent = 4

    const b = h.connect()
    await b.select()

    const vitals = { hpCurrent: 3, mpCurrent: 4 }
    const settled = { ...vitals, playedSeconds: 115, gold: 999, currentRoom: ROOM_NEW }
    expect(h.live().character).toMatchObject(settled)
    expect(h.combatRegistry.get(CHAR)).not.toBe(combat)
    expect(h.combatRegistry.get(CHAR)).toMatchObject(vitals)
    // 저장 대기열과 라이브가 갈리면 다음 저장이 정산 값을 덮는다.
    const saved = h.saves.get(`${CHARACTERS_COLLECTION}:${CHAR}`) as Character
    expect(saved).toMatchObject(settled)
    // `status`는 스냅샷에 싣지 않는 필드다(markCharacterDirty). 나머지는 문서 전체가 같다.
    expect(h.live().character).toEqual({ ...saved, status: 'active' })
    expectProgressKept(h, b)
    expect(h.findById).toHaveBeenCalledTimes(1)
  })

  it('종결이 release 전에 던지면 등록돼 있던 엔트리로 들어가고 점유는 그 방 하나다', async () => {
    const { h, b, readOfB, enteringB } = await overlap()
    progress(h)
    h.failCharacterSave()
    h.broadcastJoin.mockClear()
    h.onRoomEntered.mockClear()

    readOfB.open()
    await enteringB

    expectProgressKept(h, b)
    expect(typesOf(b)).toEqual(['session:entered', ...ENTRY_VIEW])
    // 점유가 남아 있었으므로 다시 들어온 것으로 알리지 않는다.
    expect(h.broadcastJoin).not.toHaveBeenCalled()
    expect(h.onRoomEntered).not.toHaveBeenCalled()
  })
})

describe('읽는 사이 다녀간 세션', () => {
  it('B가 읽는 사이 A가 나갔으면 다시 읽어 A의 저장 표시를 겹친 상태로 시작한다', async () => {
    const { h, a, b, readOfB, enteringB } = await overlap()
    progress(h)
    a.quit()
    const reread = h.holdRead()

    readOfB.open()
    await reread.reached
    // 다시 읽기 전에는 등록도 종결도 하지 않는다.
    expect(b.enterWorld).not.toHaveBeenCalled()
    expect(h.occupiedRooms()).toEqual([])
    reread.open()
    await enteringB

    expect(b.enterWorld).toHaveBeenCalledTimes(1)
    expect(h.findById).toHaveBeenCalledTimes(3)
    expectProgressKept(h, b)
  })

  it('다시 읽는 사이 소켓이 닫히면 등록 없이 그만둔다', async () => {
    const { h, a, b, readOfB, enteringB } = await overlap()
    a.quit()
    const reread = h.holdRead()
    readOfB.open()
    await reread.reached

    b.drop()
    reread.open()
    await enteringB

    expect(b.ctx.state).toBe(ConnectionState.characterSelect)
    expect(b.enterWorld).not.toHaveBeenCalled()
    expect(b.events).toEqual([])
    expect(h.liveRegistry.has(CHAR)).toBe(false)
  })

  it('읽을 때마다 종결이 끼면 5번에서 멈추고 던진다', async () => {
    const h = createTakeoverHarness()
    const visitor = await h.entry.hydrate(CHAR)
    h.findById.mockClear()
    h.hydrateInventory.mockImplementation(() => {
      h.entry.place(visitor)
      h.entry.release(CHAR)
      return Promise.resolve([])
    })
    const b = h.connect()

    await expect(b.select()).rejects.toThrow()

    expect(h.findById).toHaveBeenCalledTimes(5)
    expect(b.enterWorld).not.toHaveBeenCalled()
    // 오류 이벤트는 셸의 방어 catch가 보낸다.
    expect(b.events).toEqual([])
    expect(b.ctx.state).toBe(ConnectionState.characterSelect)
    expect(h.liveRegistry.has(CHAR)).toBe(false)
    expect(h.occupiedRooms()).toEqual([])
  })
})

describe('캐릭터 생성 완료', () => {
  /** 시드 어댑터가 처음 만드는 캐릭터의 id. */
  const CREATED = 'char-1'

  /** 첫 읽기가 낡도록 만들고 두 번째 읽기에서 멈춘다. */
  async function createWithStaleRead(): Promise<{
    h: TakeoverHarness
    client: Client
    reread: HeldRead
    entering: Promise<void>
  }> {
    const h = createTakeoverHarness()
    const visitor = await h.entry.hydrate(CREATED)
    h.findById.mockClear()
    const client = h.connect()
    client.ctx.state = ConnectionState.create
    client.ctx.createProgress = {
      step: 'confirm',
      collected: {
        name: '아무개',
        gender: 1,
        class: 2,
        stats: [10, 10, 10, 10, 10],
        weapon: 2,
        alignment: 1,
        race: 3,
      },
    }
    const first = h.holdRead()
    const reread = h.holdRead()
    const entering = client.frame({
      type: 'session:reply',
      promptId: CREATE_PROMPT_IDS.confirm,
      value: CREATE_CONFIRM_VALUE,
    })
    await first.reached
    h.entry.place(visitor)
    h.entry.release(CREATED)
    first.open()
    await reread.reached
    return { h, client, reread, entering }
  }

  it('낡은 읽기를 버리고 다시 읽어 들어간다', async () => {
    const { h, client, reread, entering } = await createWithStaleRead()
    expect(client.enterWorld).not.toHaveBeenCalled()

    reread.open()
    await entering

    expect(h.findById).toHaveBeenCalledTimes(2)
    expect(client.enterWorld).toHaveBeenCalledTimes(1)
    expect(client.ctx.state).toBe(ConnectionState.command)
    expect(typesOf(client)).toEqual(['session:entered', ...ENTRY_VIEW])
  })

  it('다시 읽는 사이 소켓이 닫히면 생성 단계에 머문다', async () => {
    const { h, client, reread, entering } = await createWithStaleRead()

    client.drop()
    reread.open()
    await entering

    expect(client.ctx.state).toBe(ConnectionState.create)
    expect(client.enterWorld).not.toHaveBeenCalled()
    expect(client.events).toEqual([])
    expect(h.liveRegistry.has(CREATED)).toBe(false)
  })
})

describe('그대로인 갈래', () => {
  it('첫 로그인은 저장소를 한 번씩만 읽는다', async () => {
    const h = createTakeoverHarness()
    const a = h.connect()
    await a.select()

    expect(h.findById).toHaveBeenCalledTimes(1)
    expect(h.hydrateInventory).toHaveBeenCalledTimes(1)
    expect(typesOf(a)).toEqual(['session:entered', ...ENTRY_VIEW])
    expect(h.occupiedRooms()).toEqual([ROOM_OLD])
  })

  it('끊긴 세션의 재연결은 읽지 않고 등록된 엔트리를 쓴다', async () => {
    const h = createTakeoverHarness()
    const a = h.connect()
    await a.select()
    progress(h)
    a.drop()
    const registered = h.live()

    const b = h.connect()
    await b.select()

    expect(typesOf(b)).toEqual(['session:resumed', ...ENTRY_VIEW])
    expect(h.live()).toBe(registered)
    expect(h.findById).toHaveBeenCalledTimes(1)
    expect(h.hydrateInventory).toHaveBeenCalledTimes(1)
  })

  it('B가 읽는 사이 A가 방을 옮기고 끊겼으면 B는 A의 엔트리와 전투상태를 그대로 잇는다', async () => {
    const { h, a, b, readOfB, enteringB } = await overlap()
    progress(h)
    const combat = h.combatRegistry.get(CHAR)
    if (combat === undefined) throw new Error('전투상태가 없다')
    combat.hpCurrent = 3
    combat.nextAttackAt = 77
    a.drop()
    const registered = h.live()
    h.broadcastJoin.mockClear()
    h.onRoomEntered.mockClear()

    readOfB.open()
    await enteringB

    expect(typesOf(b)).toEqual(['session:resumed', ...ENTRY_VIEW])
    expect(h.live()).toBe(registered)
    expectProgressKept(h, b)
    expect(h.broadcastJoin).not.toHaveBeenCalled()
    expect(h.onRoomEntered).not.toHaveBeenCalled()
    expect(h.combatRegistry.get(CHAR)).toMatchObject({ hpCurrent: 3, nextAttackAt: 77 })
  })
})
