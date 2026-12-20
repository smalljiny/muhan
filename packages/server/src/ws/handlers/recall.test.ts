import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  SPELL_NO,
  type Character,
  type ClientCommand,
  type RoomNode,
  type ServerEvent,
} from 'shared'
import { makeCreature, makeRoom, makeRoomViewSources } from '../../world/roomFixtures.testutil.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import {
  createLiveCharacterRegistry,
  type LiveCharacterRegistry,
} from '../../world/liveCharacterRegistry.js'
import { projectRoomView } from '../../world/roomView.js'
import { noopReleaseStealth, type TryMoveBaseDeps } from '../../world/tryMove.js'
import { F_SET, PDINVI } from '../../world/hexFlags.js'
import { RECALL_MESSAGES, RECALL_ROOM_ID } from '../../world/recall.js'
import { createCombatRegistry, type CombatRegistry } from '../../combat/combatRegistry.js'
import { assemblePlayerCombatState } from '../../combat/assemblePlayerCombatState.js'
import { INVINCIBLE } from '../../combat/constants.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { normalizeHandlerEvents } from '../router.js'
import type { ActorContext } from '../actorContext.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { createRoomBroadcast } from '../roomBroadcast.js'
import { createPresenceBroadcaster } from '../presenceBroadcaster.js'
import type { RecallHandlerDeps } from '../movementCommandDeps.js'
import { createRecallHandler } from './recall.js'

/**
 * world:recall 핸들러 — 스펙 §3.3 1~9단계 순서(판정 → 목적지 해석 → 박탈 → 사라짐 → 재배치 → 나타남 → 재조회
 * 반영 → 응답)와 관찰자 가시성(D5)·영속화(§3.7)를 고정한다. 순수 판정은 `world/recall.test.ts`가 따로 고정한다.
 *
 * 방 송신기·presence 방송기는 실제 구현을 쓰고 수신자별 전송을 하나의 로그에 모아, 관찰 이벤트와 presence 사이의
 * 순서를 수신자 기준으로 본다.
 */

const ME = 'char-me'
/** 출발 방의 평범한 관찰자. */
const B = 'char-b'
/** 출발 방의 투명 감지(PDINVI) 관찰자. */
const SEER = 'char-seer'
/** 광장의 평범한 관찰자. */
const C = 'char-c'
const SOURCE = 500
const NOW = 1000
const NAMES: Record<string, string> = { [ME]: '귀환자', [B]: '비', [SEER]: '혜안', [C]: '씨' }

const actor: ActorContext = { accountId: 'acct-me', characterId: ME }
const recall = (id?: string): ClientCommand =>
  id === undefined ? { type: 'world:recall' } : { type: 'world:recall', id }

interface Fixture {
  readonly character?: Partial<Character>
  /** 출발 방 덮어쓰기(전투 몬스터 등). */
  readonly source?: Partial<RoomNode>
  /** 광장(1001)을 그래프에 두지 않는다. */
  readonly noPlaza?: boolean
  /** 출발 방 번호(기본 500, 1001이면 이미 광장). */
  readonly sourceId?: number
  /** 전투상태를 등록하고 hp·mp를 문서 값과 다르게 덮어쓴다. */
  readonly combat?: { readonly hpCurrent: number; readonly mpCurrent: number }
  /** 그래프에 더할 빈 방 번호(패거리 방 등). */
  readonly extraRooms?: readonly number[]
}

function setup(fixture: Fixture = {}) {
  const sourceId = fixture.sourceId ?? SOURCE
  const source = makeRoom({
    roomId: sourceId,
    name: '출발방',
    occupants: new Set([ME, B, SEER]),
    ...fixture.source,
  })
  const plaza = makeRoom({ roomId: RECALL_ROOM_ID, name: '광장', occupants: new Set([C]) })
  const baseRooms =
    fixture.noPlaza === true || sourceId === RECALL_ROOM_ID ? [source] : [source, plaza]
  const extras = (fixture.extraRooms ?? []).map((roomId) =>
    makeRoom({ roomId, name: `방${roomId}`, occupants: new Set<string>() }),
  )
  const rooms = [...baseRooms, ...extras]
  const graph = new Map<number, RoomNode>(rooms.map((room) => [room.roomId, room]))

  const character = makeCharacter({
    _id: ME,
    name: NAMES[ME],
    currentRoom: sourceId,
    hpCurrent: 40,
    mpCurrent: 30,
    ...fixture.character,
  })
  const registry: LiveCharacterRegistry = createLiveCharacterRegistry()
  registry.register({ character, inventory: [] })
  const register = vi.spyOn(registry, 'register')
  const get = vi.spyOn(registry, 'get')

  const combatRegistry: CombatRegistry = createCombatRegistry()
  if (fixture.combat !== undefined) {
    const state = assemblePlayerCombatState(
      { character, inventory: [] },
      composeCharacterFlags(character, NOW),
    )
    combatRegistry.register({ ...state, ...fixture.combat })
  }

  /** 관찰자 flags는 고정 표, 행위자 flags는 라이브 문서에서 합성한다(presence 방송기와 같은 출처). */
  const observerFlags: Record<string, string> = { [SEER]: F_SET('', PDINVI) }
  const resolveActorFlags = (id: string): string => {
    const fixed = observerFlags[id]
    if (fixed !== undefined) return fixed
    const live = registry.get(id)
    return live === undefined ? '' : composeCharacterFlags(live.character, NOW)
  }
  const resolveCharacterName = (id: string): string | undefined => NAMES[id]

  const log: Array<readonly [string, ServerEvent]> = []
  const logger = { error: vi.fn(), warn: vi.fn() }
  const sendToRoom = createRoomBroadcast({
    sendToCharacter: (id, event) => log.push([id, event]),
    logger,
  })
  const presence = createPresenceBroadcaster({
    resolveCharacterName,
    resolveActorFlags,
    sendToRoom,
    logger,
  })
  const tryMoveDeps: TryMoveBaseDeps = {
    resolveRoom: vi.fn((roomId: number) => graph.get(roomId)),
    currentHour: () => 12,
    broadcastLeave: vi.fn(presence.broadcastLeave),
    broadcastJoin: vi.fn(presence.broadcastJoin),
    onRoomEntered: vi.fn(),
    onRoomLeft: vi.fn(),
    stealthRng: vi.fn(() => 1),
    releaseStealth: noopReleaseStealth,
  }
  const markCharacterDirty = vi.fn<(id: string, character: Character) => void>()
  const deps: RecallHandlerDeps = {
    ...makeRoomViewSources(),
    resolveCharacterName,
    resolveActorFlags,
    liveRegistry: registry,
    combatRegistry,
    tryMoveDeps,
    markCharacterDirty,
    sendToRoom,
    now: vi.fn(() => NOW),
    logger,
  }
  const handler = createRecallHandler(deps)
  const run = (command: ClientCommand = recall()): ServerEvent[] => [
    ...normalizeHandlerEvents(handler(command, actor)),
  ]
  /** 한 수신자가 받은 이벤트를 `종류[:단계]` 표지로 줄인다. */
  const timeline = (id: string): string[] =>
    log
      .filter(([to]) => to === id)
      .map(([, e]) => {
        if (e.type === 'world:recallObserved') return `recallObserved:${e.phase}`
        if (e.type === 'world:presence') return `presence:${e.change.change}`
        return e.type
      })
  return {
    run,
    deps,
    graph,
    source,
    plaza,
    registry,
    register,
    get,
    combatRegistry,
    tryMoveDeps,
    markCharacterDirty,
    log,
    timeline,
    logger,
  }
}

type Harness = ReturnType<typeof setup>

/** 점유·라이브 문서·마킹·방송이 모두 그대로임을 단언한다. */
function expectUntouched(h: Harness, before: Character): void {
  expect(h.source.occupants.has(ME)).toBe(true)
  expect(h.plaza.occupants.has(ME)).toBe(false)
  expect(h.registry.get(ME)?.character).toBe(before)
  expect(h.register).not.toHaveBeenCalled()
  expect(h.markCharacterDirty).not.toHaveBeenCalled()
  expect(h.tryMoveDeps.broadcastLeave).not.toHaveBeenCalled()
  expect(h.tryMoveDeps.broadcastJoin).not.toHaveBeenCalled()
  expect(h.log).toEqual([])
}

const invisibleBuff = { buffs: { [String(SPELL_NO.SINVIS)]: { until: NOW + 100 } } }

afterEach(() => {
  vi.restoreAllMocks()
})

describe('createRecallHandler — 거부', () => {
  it('world:recall이 아닌 명령은 undefined다(방어선)', () => {
    const h = setup()
    expect(h.run({ type: 'debug:echo', text: 'x' })).toEqual([])
  })

  it('라이브 미등록이면 error{internal}이고 id를 반향한다', () => {
    const h = setup()
    h.registry.remove(ME)
    h.register.mockClear()
    expect(h.run(recall('r0'))).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'r0' }),
    ])
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
  })

  it('출발 방을 해석하지 못하면 error{internal}이다', () => {
    const h = setup()
    h.graph.delete(SOURCE)
    const before = h.registry.get(ME)?.character
    expect(h.run(recall('r1'))).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'r1' }),
    ])
    expect(h.registry.get(ME)?.character).toBe(before)
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
  })

  it('몬스터와 전투 중이면 전투 문구로 거부하고 아무것도 바꾸지 않는다', () => {
    const h = setup({
      source: { creatures: [makeCreature(`${SOURCE}:c0`, '고블린', { enemies: [ME] })] },
    })
    const before = h.registry.get(ME)!.character
    expect(h.run(recall('r2'))).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: RECALL_MESSAGES.fighting,
        correlationId: 'r2',
      },
    ])
    expectUntouched(h, before)
  })

  it('이미 광장이면 광장 문구로 거부하고 아무것도 바꾸지 않는다', () => {
    const h = setup({ sourceId: RECALL_ROOM_ID })
    const before = h.registry.get(ME)!.character
    expect(h.run(recall('r3'))).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: RECALL_MESSAGES.atPlaza,
        correlationId: 'r3',
      },
    ])
    expect(h.source.occupants.has(ME)).toBe(true)
    expect(h.registry.get(ME)?.character).toBe(before)
    expect(h.register).not.toHaveBeenCalled()
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
    expect(h.log).toEqual([])
  })

  it('광장(1001)을 해석하지 못하면 상태 변화 전에 error{internal}이다(D15)', () => {
    const h = setup({
      noPlaza: true,
      character: { level: 25 },
      combat: { hpCurrent: 9, mpCurrent: 9 },
    })
    const before = h.registry.get(ME)!.character
    const stateBefore = h.combatRegistry.get(ME)
    expect(h.run(recall('r4'))).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'r4' }),
    ])
    expectUntouched(h, before)
    expect(h.combatRegistry.get(ME)).toBe(stateBefore)
    expect(h.combatRegistry.get(ME)?.mpCurrent).toBe(9)
  })
})

describe('createRecallHandler — 성공 응답과 영속화', () => {
  it('박탈 없으면 world:recalled{false} → world:room(1001) 순서이고 문서를 1001로 1회 마킹한다', () => {
    const h = setup()
    const events = h.run(recall('ok'))

    expect(events.map((e) => e.type)).toEqual(['world:recalled', 'world:room'])
    expect(events[0]).toEqual({ type: 'world:recalled', mpDrained: false })
    expect(events[1]).toEqual({ type: 'world:room', ...projectRoomView(h.plaza, h.deps, ME) })
    expect(events[1]).toMatchObject({ roomId: RECALL_ROOM_ID })

    expect(h.source.occupants.has(ME)).toBe(false)
    expect(h.plaza.occupants.has(ME)).toBe(true)
    expect(h.registry.get(ME)?.character.currentRoom).toBe(RECALL_ROOM_ID)
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    const [id, marked] = h.markCharacterDirty.mock.calls[0]!
    expect(id).toBe(ME)
    expect(marked.currentRoom).toBe(RECALL_ROOM_ID)
    expect(marked).toBe(h.registry.get(ME)?.character)
    expect(marked.mpCurrent).toBe(30)
    expect(h.tryMoveDeps.onRoomLeft).toHaveBeenCalledTimes(1)
    expect(h.tryMoveDeps.onRoomEntered).toHaveBeenCalledTimes(1)
  })

  it('레벨 21 비무적이면 world:recalled{true} → character:stats → world:room 순서다', () => {
    const h = setup({ character: { level: 21 } })
    const events = h.run()

    expect(events.map((e) => e.type)).toEqual(['world:recalled', 'character:stats', 'world:room'])
    expect(events[0]).toEqual({ type: 'world:recalled', mpDrained: true })
    const final = h.registry.get(ME)!.character
    expect(events[1]).toEqual(characterStatsEvent(final, NOW))
    expect(events[1]).toMatchObject({ mpCurrent: 0 })
    expect(events[2]).toMatchObject({ type: 'world:room', roomId: RECALL_ROOM_ID })
    expect(final.mpCurrent).toBe(0)
    expect(final.currentRoom).toBe(RECALL_ROOM_ID)
    // 박탈 확정 1회 + 위치 변경 1회.
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(2)
    expect(h.markCharacterDirty.mock.calls[0]?.[1].mpCurrent).toBe(0)
    expect(h.markCharacterDirty.mock.calls[1]?.[1]).toMatchObject({
      mpCurrent: 0,
      currentRoom: RECALL_ROOM_ID,
    })
  })

  it('INVINCIBLE 이상이면 레벨 21이어도 박탈하지 않는다', () => {
    const h = setup({ character: { level: 30, class: INVINCIBLE } })
    const events = h.run()
    expect(events.map((e) => e.type)).toEqual(['world:recalled', 'world:room'])
    expect(h.registry.get(ME)?.character.mpCurrent).toBe(30)
  })

  it('박탈하면 전투상태 hp를 문서에 얹고 전투상태·문서의 mpCurrent가 모두 0이다(D6)', () => {
    const h = setup({ character: { level: 22 }, combat: { hpCurrent: 17, mpCurrent: 12 } })
    const events = h.run()

    const state = h.combatRegistry.get(ME)
    const doc = h.registry.get(ME)!.character
    expect(state?.mpCurrent).toBe(0)
    expect(doc.mpCurrent).toBe(0)
    expect(doc.hpCurrent).toBe(17)
    expect(state?.hpCurrent).toBe(17)
    expect(events[1]).toMatchObject({ type: 'character:stats', mpCurrent: 0, hpCurrent: 17 })
  })

  it('박탈 확정은 사라짐 통지·재배치보다 먼저다', () => {
    const h = setup({ character: { level: 21 } })
    let mpAtLeave: number | undefined
    vi.mocked(h.tryMoveDeps.broadcastLeave).mockImplementation(() => {
      mpAtLeave = h.registry.get(ME)?.character.mpCurrent
    })
    h.run()
    expect(mpAtLeave).toBe(0)
  })

  it('은신·trapPrepare 값을 건드리지 않는다', () => {
    const hidden = { until: NOW + 50 }
    const trapPrepare = { active: true, readyAt: NOW + 5 }
    const h = setup({ character: { level: 21, hidden, trapPrepare } })
    h.run()
    const doc = h.registry.get(ME)!.character
    expect(doc.hidden).toEqual(hidden)
    expect(doc.trapPrepare).toEqual(trapPrepare)
    for (const [, marked] of h.markCharacterDirty.mock.calls) {
      expect(marked.hidden).toEqual(hidden)
      expect(marked.trapPrepare).toEqual(trapPrepare)
    }
  })

  it('재배치 뒤 라이브 재조회가 undefined면 error{internal}이다(점유 이동은 되돌리지 않는다)', () => {
    const h = setup()
    vi.mocked(h.tryMoveDeps.onRoomEntered).mockImplementation(() => {
      h.registry.remove(ME)
    })
    expect(h.run(recall('lost'))).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'lost' }),
    ])
    expect(h.plaza.occupants.has(ME)).toBe(true)
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
  })

  it('재배치 훅이 엔트리를 교체했으면 교체된 문서 위에 currentRoom을 반영한다', () => {
    const h = setup()
    vi.mocked(h.tryMoveDeps.onRoomEntered).mockImplementation(() => {
      const live = h.registry.get(ME)!
      h.registry.register({ ...live, character: { ...live.character, gold: 777 } })
    })
    h.run()
    const doc = h.registry.get(ME)!.character
    expect(doc.gold).toBe(777)
    expect(doc.currentRoom).toBe(RECALL_ROOM_ID)
  })
})

describe('createRecallHandler — 관찰자 통지', () => {
  it('출발 방은 vanished → presence exited, 광장은 presence entered → appeared 순서로 받는다', () => {
    const h = setup()
    h.run()

    expect(h.timeline(B)).toEqual(['recallObserved:vanished', 'presence:exited'])
    expect(h.timeline(SEER)).toEqual(['recallObserved:vanished', 'presence:exited'])
    expect(h.timeline(C)).toEqual(['presence:entered', 'recallObserved:appeared'])
    expect(h.timeline(ME)).toEqual([])
    const appeared = h.log.find(([to, e]) => to === C && e.type === 'world:recallObserved')
    expect(appeared?.[1]).toEqual({
      type: 'world:recallObserved',
      actor: { characterId: ME, name: NAMES[ME] },
      phase: 'appeared',
    })
  })

  it('PDMINV 행위자면 두 관찰 이벤트가 없고 presence는 있다', () => {
    const h = setup({ character: { dmInvisible: true } })
    h.run()
    expect(h.timeline(B)).toEqual(['presence:exited'])
    expect(h.timeline(C)).toEqual(['presence:entered'])
  })

  it('투명 행위자는 비감지 관찰자에게 관찰 이벤트가 없고 PDINVI 관찰자에게는 있다', () => {
    const h = setup({ character: invisibleBuff })
    h.run()
    expect(h.timeline(B).filter((t) => t.startsWith('recallObserved'))).toEqual([])
    expect(h.timeline(C).filter((t) => t.startsWith('recallObserved'))).toEqual([])
    expect(h.timeline(SEER)).toContain('recallObserved:vanished')
  })

  it('은신 행위자도 관찰 이벤트를 받는다(D5)', () => {
    const h = setup({ character: { hidden: { until: NOW + 50 } } })
    h.run()
    expect(h.timeline(B)).toContain('recallObserved:vanished')
    expect(h.timeline(C)).toContain('recallObserved:appeared')
  })
})

describe('createRecallHandler — 패거리귀환 목적지(D8)', () => {
  const FAMILY_ROOM = 3303

  it('패거리 3 + 패거리귀환이면 3303으로 옮기고 문서를 3303으로 마킹한다', () => {
    const h = setup({
      character: { family: { id: 3 }, familyRecall: true },
      extraRooms: [FAMILY_ROOM],
    })
    const events = h.run(recall('fam'))

    expect(events.map((e) => e.type)).toEqual(['world:recalled', 'world:room'])
    const familyRoom = h.graph.get(FAMILY_ROOM)!
    expect(events[1]).toEqual({ type: 'world:room', ...projectRoomView(familyRoom, h.deps, ME) })
    expect(familyRoom.occupants.has(ME)).toBe(true)
    expect(h.source.occupants.has(ME)).toBe(false)
    expect(h.plaza.occupants.has(ME)).toBe(false)
    expect(h.registry.get(ME)?.character.currentRoom).toBe(FAMILY_ROOM)
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty.mock.calls[0]?.[1].currentRoom).toBe(FAMILY_ROOM)
  })

  it('목적지(패거리 16 → 3316)를 해석하지 못하면 상태 변화 전에 error{internal}이다(OQ5)', () => {
    const h = setup({
      character: { level: 21, family: { id: 16 }, familyRecall: true },
      combat: { hpCurrent: 9, mpCurrent: 9 },
    })
    const before = h.registry.get(ME)!.character
    const stateBefore = h.combatRegistry.get(ME)
    expect(h.run(recall('f16'))).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'f16' }),
    ])
    expectUntouched(h, before)
    expect(h.registry.get(ME)?.character.mpCurrent).toBe(30)
    expect(h.combatRegistry.get(ME)).toBe(stateBefore)
    expect(h.combatRegistry.get(ME)?.mpCurrent).toBe(9)
  })

  it('이미 자기 패거리 방이면 같은 방에 다시 들어간다 — 점유 유지, 통지 4종, 훅 각 1회(OQ2)', () => {
    const OWN_ROOM = 3301
    const h = setup({ sourceId: OWN_ROOM, character: { family: { id: 1 }, familyRecall: true } })
    const order: string[] = []
    vi.mocked(h.tryMoveDeps.onRoomLeft).mockImplementation(() => {
      order.push('left')
    })
    vi.mocked(h.tryMoveDeps.onRoomEntered).mockImplementation(() => {
      order.push('entered')
    })

    const events = h.run(recall('same'))

    expect(events.map((e) => e.type)).toEqual(['world:recalled', 'world:room'])
    expect(events[1]).toMatchObject({ type: 'world:room', roomId: OWN_ROOM })
    expect(h.source.occupants.has(ME)).toBe(true)
    expect(h.registry.get(ME)?.character.currentRoom).toBe(OWN_ROOM)
    expect(h.timeline(B)).toEqual([
      'recallObserved:vanished',
      'presence:exited',
      'presence:entered',
      'recallObserved:appeared',
    ])
    expect(h.tryMoveDeps.onRoomLeft).toHaveBeenCalledTimes(1)
    expect(h.tryMoveDeps.onRoomEntered).toHaveBeenCalledTimes(1)
    expect(order).toEqual(['left', 'entered'])
  })
})
