import { describe, it, expect, vi } from 'vitest'
import type { Character, RoomNode, ServerEvent } from 'shared'
import { makeItem, makeCreature } from '../world/roomFixtures.testutil.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { createConnectionContext, type ConnectionContext } from './connection.js'
import { createSessionRegistry } from './sessionRegistry.js'
import { createCommandRegistry, dispatch } from './router.js'
import { createMoveHandler } from './handlers/move.js'
import { createMoveDeps } from './moveWiring.js'
import { buildSessionLiveWorld } from './liveWorldBinding.js'
import { createNoopChannelAdapter } from './noopChannelAdapter.js'
import type { ChannelDeliveryContext, ChannelPort } from './channelPort.js'
import type { ActorContext } from './actorContext.js'
import {
  createLiveWorldWiring,
  assembleRoomChannelPort,
  createSendToCharacter,
} from './liveWorldWiring.js'
import type { UpDmgExpiryWiringDeps } from './upDmgExpiryWiring.js'
import { makeCharacter, makeRoom, NOW_TICK, makeBundle } from './liveWorldWiring.testutil.js'
import { assembleTeachDeps } from './teachDeps.js'

/**
 * liveWorldWiring — 라이브 월드 의존 묶음을 진입 코어·이동·수명 어댑터·방 리졸버로 파생하는 순수 팩토리
 * (Story 7). 팩토리는 transport 없이 단위 테스트 가능해야 하며(#5), transport 결합은 assembleRoomChannelPort
 * 하나에 격리한다. 채팅 전파는 wiring 레벨(2세션 하네스 아님)로 검증한다(#6).
 */

// 만료 슬롯 처리기 생성 pass-through spy — `.harness/rules/testing.md` "비즈니스 로직 mock 금지"의 문서화된
// 예외다(combatWiring.test.ts 관례). 처리기는 루틴을 클로저에 가둬 슬롯 쪽 참조를 관찰할 창구가 없으므로,
// 생성 인자만 잡아 두고 실제 구현에 위임한다(동작 불변). 잠력격발 명령 deps와의 참조 동일성(D21)에 쓴다.
const expiryHandlerSpy = vi.hoisted(() => ({ deps: [] as UpDmgExpiryWiringDeps[] }))
vi.mock('./upDmgExpiryWiring.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./upDmgExpiryWiring.js')>()
  return {
    ...actual,
    createUpDmgExpiryHandler: (deps: UpDmgExpiryWiringDeps) => {
      expiryHandlerSpy.deps.push(deps)
      return actual.createUpDmgExpiryHandler(deps)
    },
  }
})

describe('createLiveWorldWiring — 잠력격발 명령 deps(#249)', () => {
  it('upDmgDeps.upDmgExpiry는 만료 슬롯 처리기가 받은 루틴·노출 루틴과 같은 참조다(D21)', () => {
    const h = makeBundle(new Map([[5, makeRoom(5)]]))
    expiryHandlerSpy.deps.length = 0

    const wiring = createLiveWorldWiring(h.bundle, { sendToCharacter: vi.fn() })

    expect(expiryHandlerSpy.deps).toHaveLength(1)
    expect(expiryHandlerSpy.deps[0]?.expire).toBe(wiring.upDmgExpiry)
    expect(wiring.upDmgDeps.upDmgExpiry).toBe(wiring.upDmgExpiry)
  })

  it('upDmgDeps는 다른 명령 deps와 같은 레지스트리·마킹·방 리졸버·이름 리졸버·방 송신기·시계를 싣는다(#3)', () => {
    const h = makeBundle(new Map([[5, makeRoom(5)]]))

    const wiring = createLiveWorldWiring(h.bundle, { sendToCharacter: vi.fn() })

    expect(wiring.upDmgDeps.liveRegistry).toBe(h.liveRegistry)
    expect(wiring.upDmgDeps.combatRegistry).toBe(wiring.combatRegistry)
    expect(wiring.upDmgDeps.markCharacterDirty).toBe(wiring.markCharacterDirty)
    expect(wiring.upDmgDeps.resolveRoom).toBe(wiring.resolveRoom)
    expect(wiring.upDmgDeps.resolveCharacterName).toBe(wiring.getDeps.resolveCharacterName)
    expect(wiring.upDmgDeps.sendToRoom).toBe(wiring.getDeps.sendToRoom)
    expect(wiring.upDmgDeps.sendToRoom).toBe(wiring.hideDeps.sendToRoom)
    expect(wiring.upDmgDeps.now).toBe(h.bundle.now)
  })
})

describe('createSendToCharacter (characterId → 소켓 전송)', () => {
  type FakeSocket = { readonly id: string }
  const event: ServerEvent = {
    type: 'world:presence',
    roomId: 1,
    subject: { kind: 'player', characterId: 'char-x', name: '테스토스' },
    change: { change: 'entered', announce: true },
  }

  function makeLookup(): {
    sessionRegistry: ReturnType<typeof createSessionRegistry>
    socketByCtx: Map<ConnectionContext, FakeSocket>
    safeSend: ReturnType<typeof vi.fn<(socket: FakeSocket, event: ServerEvent) => boolean>>
  } {
    return {
      sessionRegistry: createSessionRegistry(),
      socketByCtx: new Map<ConnectionContext, FakeSocket>(),
      safeSend: vi.fn<(socket: FakeSocket, event: ServerEvent) => boolean>(() => true),
    }
  }

  it('바인딩이 없는 characterId에는 safeSend를 부르지 않는다', () => {
    const { sessionRegistry, socketByCtx, safeSend } = makeLookup()
    const send = createSendToCharacter<FakeSocket>({
      registry: sessionRegistry,
      resolveSocket: (c) => socketByCtx.get(c),
      safeSend,
    })

    send('char-none', event)

    expect(safeSend).not.toHaveBeenCalled()
  })

  it('소켓 역참조가 undefined인 바인딩에는 safeSend를 부르지 않는다', () => {
    const { sessionRegistry, socketByCtx, safeSend } = makeLookup()
    sessionRegistry.register('char-dropped', 'acct-1', createConnectionContext(), () => {})
    const send = createSendToCharacter<FakeSocket>({
      registry: sessionRegistry,
      resolveSocket: (c) => socketByCtx.get(c),
      safeSend,
    })

    send('char-dropped', event)

    expect(safeSend).not.toHaveBeenCalled()
  })

  it('바인딩과 소켓이 모두 있으면 받은 이벤트를 그대로 1회 safeSend한다', () => {
    const { sessionRegistry, socketByCtx, safeSend } = makeLookup()
    const ctx = createConnectionContext()
    sessionRegistry.register('char-live', 'acct-1', ctx, () => {})
    const socket: FakeSocket = { id: 'sock-char-live' }
    socketByCtx.set(ctx, socket)
    const send = createSendToCharacter<FakeSocket>({
      registry: sessionRegistry,
      resolveSocket: (c) => socketByCtx.get(c),
      safeSend,
    })

    send('char-live', event)

    expect(safeSend).toHaveBeenCalledTimes(1)
    expect(safeSend).toHaveBeenCalledWith(socket, event)
  })
})

describe('createLiveWorldWiring (순수 팩토리)', () => {
  it('liveWorldBinding.resolveRoom은 roomId로 월드 그래프 방을 해석한다', () => {
    const worldGraph = new Map<number, RoomNode>([[5, makeRoom(5)]])
    const { bundle } = makeBundle(worldGraph)

    const wiring = createLiveWorldWiring(bundle)

    expect(wiring.liveWorldBinding.resolveRoom(5)).toBe(worldGraph.get(5))
    expect(wiring.liveWorldBinding.resolveRoom(9999)).toBeUndefined()
  })

  it('moveDeps는 묶음의 liveRegistry를 그대로 쓰고 tryMoveDeps를 파생한다', () => {
    const worldGraph = new Map<number, RoomNode>([[3, makeRoom(3)]])
    const h = makeBundle(worldGraph)

    const wiring = createLiveWorldWiring(h.bundle)

    expect(wiring.moveDeps.liveRegistry).toBe(h.liveRegistry)
    expect(wiring.moveDeps.tryMoveDeps.resolveRoom(3)).toBe(worldGraph.get(3))
    expect(wiring.moveDeps.tryMoveDeps.currentHour()).toBe(12)
    expect(wiring.moveDeps.now).toBe(h.bundle.now)
  })

  it('markCharacterDirty는 1회 생성돼 moveDeps와 같은 인스턴스이고 묶음 markDirty로 위임한다', () => {
    const worldGraph = new Map<number, RoomNode>([[3, makeRoom(3)]])
    const h = makeBundle(worldGraph)

    const wiring = createLiveWorldWiring(h.bundle)

    // 노출 필드와 moveDeps가 같은 인스턴스여야 한다(계약 단일화 — 호출처마다 재생성하지 않는다).
    expect(wiring.moveDeps.markCharacterDirty).toBe(wiring.markCharacterDirty)
    // 위임 확인: 헬퍼 호출이 원시 seam에 'characters' + 전체 문서 스냅샷으로 도달한다.
    wiring.markCharacterDirty('char-1', makeCharacter('char-1', 3))
    expect(h.markDirty).toHaveBeenCalledWith(
      'characters',
      'char-1',
      expect.objectContaining({ _id: 'char-1', currentRoom: 3, level: 7 }),
    )
  })

  it('markCharacterDirty는 묶음 now로 스냅샷에 lastSeenTick을 찍는다(단일 now — #3, D4)', () => {
    const worldGraph = new Map<number, RoomNode>([[3, makeRoom(3)]])
    const h = makeBundle(worldGraph)

    const wiring = createLiveWorldWiring(h.bundle)
    wiring.markCharacterDirty('char-1', makeCharacter('char-1', 3))

    expect(h.markDirty).toHaveBeenCalledWith(
      'characters',
      'char-1',
      expect.objectContaining({ lastSeenTick: NOW_TICK }),
    )
  })

  it('세션 종료(lifecyclePort.onSessionEnd) 스냅샷도 묶음 now로 lastSeenTick을 찍는다(D4)', () => {
    const worldGraph = new Map<number, RoomNode>([[3, makeRoom(3)]])
    const h = makeBundle(worldGraph)
    // 라이브 값은 다른 틱을 든다 — 스냅샷이 라이브 값이 아니라 now를 싣는지 구분한다.
    const character: Character = { ...makeCharacter('char-1', 3), lastSeenTick: 1 }

    const wiring = createLiveWorldWiring(h.bundle)
    wiring.liveWorldBinding.entry.place({ character, inventory: [] })
    wiring.lifecyclePort.onSessionEnd({
      accountId: 'acct-1',
      characterId: 'char-1',
      reason: 'shutdown',
    })

    expect(h.markDirty).toHaveBeenCalledWith(
      'characters',
      'char-1',
      expect.objectContaining({ lastSeenTick: NOW_TICK }),
    )
  })

  it("hydrate는 묶음 peekPending을 'characters'로 1회 좁혀 호출한다(#124 연결)", async () => {
    const character = makeCharacter('char-1', 3)
    const worldGraph = new Map<number, RoomNode>([[3, makeRoom(3)]])
    const h = makeBundle(worldGraph, character)

    const wiring = createLiveWorldWiring(h.bundle)
    await wiring.liveWorldBinding.entry.hydrate('char-1')

    expect(h.peekPending).toHaveBeenCalledTimes(1)
    expect(h.peekPending).toHaveBeenCalledWith('characters', 'char-1')
  })

  it('hydrate는 묶음 peekPendingObjects를 1회 호출해 pending 문서를 인벤에 겹친다(D15 연결)', async () => {
    const character = makeCharacter('char-1', 3)
    const worldGraph = new Map<number, RoomNode>([[3, makeRoom(3)]])
    const h = makeBundle(worldGraph, character)
    const picked = makeObjectInstance({
      _id: 'obj-picked',
      owner: { type: 'character', id: 'char-1' },
    })
    h.peekPendingObjects.mockReturnValue([picked])

    const wiring = createLiveWorldWiring(h.bundle)
    const live = await wiring.liveWorldBinding.entry.hydrate('char-1')

    expect(h.peekPendingObjects).toHaveBeenCalledTimes(1)
    expect(live.inventory).toEqual([picked])
  })

  it('lifecyclePort·entry는 같은 레지스트리/방을 배후에 둔다(#3 — place 후 onSessionEnd가 정리)', () => {
    const room = makeRoom(4)
    const worldGraph = new Map<number, RoomNode>([
      [4, makeRoom(4)],
      [4, room],
    ])
    const character = makeCharacter('char-1', 4)
    const h = makeBundle(worldGraph, character)

    const wiring = createLiveWorldWiring(h.bundle)

    // entry로 배치 → 방 점유·레지스트리 등록(liveWorldBinding·lifecyclePort가 공유하는 단일 entry).
    wiring.liveWorldBinding.entry.place({ character, inventory: [] })
    expect(room.occupants.has('char-1')).toBe(true)
    expect(h.liveRegistry.has('char-1')).toBe(true)

    // lifecyclePort.onSessionEnd → 같은 방에서 점유 해제 + 레지스트리 제거 + 최종 방 markDirty.
    wiring.lifecyclePort.onSessionEnd({
      accountId: 'acct-1',
      characterId: 'char-1',
      reason: 'shutdown',
    })
    expect(room.occupants.has('char-1')).toBe(false)
    expect(h.liveRegistry.has('char-1')).toBe(false)
    expect(h.markDirty).toHaveBeenCalledWith(
      'characters',
      'char-1',
      expect.objectContaining({ currentRoom: 4 }),
    )
  })

  it('trainDeps는 기존 원재료(liveRegistry·by-character resolveRoom·markCharacterDirty)만으로 파생된다', () => {
    const h = makeBundle(new Map<number, RoomNode>([[7, makeRoom(7)]]))

    const wiring = createLiveWorldWiring(h.bundle)

    // 묶음에 신규 원재료를 추가하지 않았음을 필드 동일성으로 고정한다 — 세 필드 모두 이미 존재하던
    // seam(레지스트리·발화자 방 리졸버·characters 스냅샷 헬퍼)의 재사용이다. resolveRoom은 by-roomId가
    // 아니라 by-character 리졸버와 **같은 인스턴스**여야 하며, 그 해석 동작 자체는 바로 아래
    // 'resolveRoom(by-character)…' 케이스가 담당한다(여기서 재단언하지 않는다).
    expect(wiring.trainDeps.liveRegistry).toBe(h.liveRegistry)
    expect(wiring.trainDeps.markCharacterDirty).toBe(wiring.markCharacterDirty)
    expect(wiring.trainDeps.resolveRoom).toBe(wiring.resolveRoom)
    // 재조립(#249 D13)은 다른 명령과 같은 전투 레지스트리 인스턴스를 쓴다.
    expect(wiring.trainDeps.combatRegistry).toBe(wiring.combatRegistry)
  })

  it('studyDeps는 묶음 원재료(liveRegistry·now)와 공유 markCharacterDirty로 파생된다', () => {
    const h = makeBundle(new Map<number, RoomNode>([[7, makeRoom(7)]]))

    const wiring = createLiveWorldWiring(h.bundle)

    expect(wiring.studyDeps.liveRegistry).toBe(h.liveRegistry)
    // 템플릿 인덱스 의존은 없다 — 학습 판정은 인벤 인스턴스 속성을 읽는다(의존 키 전수 고정).
    expect(Object.keys(wiring.studyDeps).sort()).toEqual([
      'liveRegistry',
      'markCharacterDirty',
      'markObjectDeleted',
      'now',
      'releaseStealth',
    ])
    // characters 스냅샷 헬퍼는 moveDeps·trainDeps와 **같은 인스턴스**다(계약 단일화).
    expect(wiring.studyDeps.markCharacterDirty).toBe(wiring.markCharacterDirty)
    // now는 묶음이 준 tick seam을 그대로 위임한다(별도 시계를 만들면 훅 now와 도메인이 갈린다).
    expect(wiring.studyDeps.now()).toBe(NOW_TICK)
    expect(h.now).toHaveBeenCalledTimes(1)
  })

  it('studyDeps.markObjectDeleted는 묶음 markDirtyRelocating에 objects 툼스톤으로 위임한다(markDirty 미사용)', () => {
    const h = makeBundle(new Map<number, RoomNode>([[7, makeRoom(7)]]))

    const wiring = createLiveWorldWiring(h.bundle)
    wiring.studyDeps.markObjectDeleted('obj-9')

    // 꼬리 이동 seam이어야 tracker 대기 중인 같은 키 upsert 뒤로 툼스톤이 옮겨진다(학습 저장 순서).
    expect(h.markDirtyRelocating).toHaveBeenCalledTimes(1)
    expect(h.markDirtyRelocating).toHaveBeenCalledWith('objects', 'obj-9', {
      _id: 'obj-9',
      deleted: true,
    })
    expect(h.markDirty).not.toHaveBeenCalled()
  })

  it('getDeps는 기존 인스턴스(liveRegistry·markCharacterDirty·resolveRoom·이름 리졸버·방 송신기·now·logger)를 재사용한다(#3)', () => {
    const h = makeBundle(new Map<number, RoomNode>([[7, makeRoom(7)]]))

    const wiring = createLiveWorldWiring(h.bundle)

    expect(wiring.getDeps.liveRegistry).toBe(h.liveRegistry)
    expect(wiring.getDeps.markCharacterDirty).toBe(wiring.markCharacterDirty)
    expect(wiring.getDeps.resolveRoom).toBe(wiring.resolveRoom)
    expect(wiring.getDeps.resolveCharacterName).toBe(wiring.liveWorldBinding.resolveCharacterName)
    expect(wiring.getDeps.sendToRoom).toBe(wiring.attackDeps.sendToRoom)
    expect(wiring.getDeps.now).toBe(h.bundle.now)
    expect(wiring.getDeps.logger).toBe(h.bundle.logger)
  })

  it('inventoryDeps는 묶음 원재료(liveRegistry·now)를 그대로 싣는다(의존 키 전수 고정)', () => {
    const h = makeBundle(new Map<number, RoomNode>([[7, makeRoom(7)]]))

    const wiring = createLiveWorldWiring(h.bundle)

    expect(Object.keys(wiring.inventoryDeps).sort()).toEqual(['liveRegistry', 'now'])
    expect(wiring.inventoryDeps.liveRegistry).toBe(h.liveRegistry)
    expect(wiring.inventoryDeps.now).toBe(h.bundle.now)
  })

  it('getDeps.markObjectDirty는 일반 markDirty seam으로 objects 문서 스냅샷을 1회 마킹한다(꼬리 이동 아님)', () => {
    const h = makeBundle(new Map<number, RoomNode>([[7, makeRoom(7)]]))
    const wiring = createLiveWorldWiring(h.bundle)
    const doc = makeObjectInstance({ _id: 'obj-picked' })

    wiring.getDeps.markObjectDirty(doc)

    expect(h.markDirty).toHaveBeenCalledTimes(1)
    expect(h.markDirty).toHaveBeenCalledWith('objects', 'obj-picked', doc)
    // 스냅샷은 라이브 참조가 아니라 검증 출력(새 객체)이다.
    expect(h.markDirty.mock.calls[0]?.[2]).not.toBe(doc)
    expect(h.markDirtyRelocating).not.toHaveBeenCalled()
  })

  it('getDeps.newObjectId는 호출마다 서로 다른 Mongo ObjectId 16진 문자열을 만든다', () => {
    const h = makeBundle(new Map<number, RoomNode>([[7, makeRoom(7)]]))
    const wiring = createLiveWorldWiring(h.bundle)

    const first = wiring.getDeps.newObjectId()
    const second = wiring.getDeps.newObjectId()

    expect(first).toMatch(/^[0-9a-f]{24}$/)
    expect(second).toMatch(/^[0-9a-f]{24}$/)
    expect(second).not.toBe(first)
  })

  it('resolveCharacterName은 1회 생성돼 liveWorldBinding·moveDeps가 같은 참조를 공유한다(#3)', () => {
    const h = makeBundle(new Map<number, RoomNode>([[3, makeRoom(3)]]))

    const wiring = createLiveWorldWiring(h.bundle)

    // 참조 동일성 — 클로저를 두 번 만들면 진입·이동 두 world:room 생산자가 서로 다른 리졸버를 쓰게 된다.
    expect(wiring.liveWorldBinding.resolveCharacterName).toBe(wiring.moveDeps.resolveCharacterName)
  })

  it('resolveCharacterName은 registry 등록 캐릭터 이름을 주고 미등록 id에는 undefined를 준다', () => {
    const h = makeBundle(new Map<number, RoomNode>([[3, makeRoom(3)]]))
    h.liveRegistry.register({ character: makeCharacter('char-1', 3), inventory: [] })

    const wiring = createLiveWorldWiring(h.bundle)

    expect(wiring.liveWorldBinding.resolveCharacterName('char-1')).toBe('테스토스')
    expect(wiring.liveWorldBinding.resolveCharacterName('unknown')).toBeUndefined()
  })

  it('resolveRoom(by-character)은 registry→currentRoom→worldGraph로 발화자 방을 해석한다', () => {
    const room = makeRoom(7, ['char-1'])
    const worldGraph = new Map<number, RoomNode>([[7, room]])
    const h = makeBundle(worldGraph)
    h.liveRegistry.register({ character: makeCharacter('char-1', 7), inventory: [] })

    const wiring = createLiveWorldWiring(h.bundle)

    expect(wiring.resolveRoom('char-1')).toBe(room)
    expect(wiring.resolveRoom('unknown')).toBeUndefined()
  })
})

describe('world:room 두 생산자 페이로드 동일성 (진입 vs 이동)', () => {
  it('같은 방에 대해 enterCommand 경로(roomSummary)와 이동 경로(move 핸들러)가 같은 페이로드를 낸다', () => {
    // A=100 →'동'→ B=200. char-1이 A에 있다가 B로 이동한 뒤, 같은 B에 대한 두 경로의 페이로드를 비교한다.
    const roomA = makeRoom(100, ['char-1'], [{ name: '동', targetRoomId: 200 }])
    // 아이템·몬스터까지 non-vacuous하게 비교하려면 도착 방에 실물이 있어야 한다(빈 배열끼리 비교는
    // 두 생산자의 변환이 갈려도 통과한다).
    const roomB = makeRoom(200, [], [{ name: '서', targetRoomId: 100 }], {
      items: [makeItem('obj-1', '녹슨 검')],
      creatures: [makeCreature('crt-1', '박쥐', { level: 2 })],
    })
    const worldGraph = new Map<number, RoomNode>([
      [100, roomA],
      [200, roomB],
    ])
    const h = makeBundle(worldGraph)
    h.liveRegistry.register({ character: makeCharacter('char-1', 100), inventory: [] })

    const wiring = createLiveWorldWiring(h.bundle)
    const handler = createMoveHandler(createMoveDeps(wiring.moveDeps, wiring.attackDeps))

    const moveEvent = handler(
      { type: 'world:move', direction: '동' },
      { accountId: 'acct-1', characterId: 'char-1' },
    )

    // 이동이 끝난 뒤(점유자가 B에 있는 상태)의 같은 방을 진입 경로가 요약한다.
    const entrySummary = buildSessionLiveWorld(wiring.liveWorldBinding).roomSummary(200, 'char-1')

    expect(entrySummary).toBeDefined()
    // non-vacuous: 두 페이로드 모두 실제 점유자·아이템·몬스터·출구를 담는다(빈 값 비교가 아니다).
    expect(entrySummary?.occupants).toEqual([{ characterId: 'char-1', name: '테스토스' }])
    expect(entrySummary?.items).toEqual([{ instanceId: 'obj-1', name: '녹슨 검' }])
    expect(entrySummary?.creatures).toEqual([
      { instanceId: 'crt-1', name: '박쥐', level: 2, unkillable: false },
    ])
    expect(entrySummary?.exits).toEqual(['서'])
    expect(moveEvent).toEqual({ type: 'world:room', ...entrySummary })
  })
})

describe('createCommandRegistry with wiring.moveDeps (#4 world:move 등록)', () => {
  it('묶음 파생 moveDeps 주입 시 world:move가 등록된다', () => {
    const worldGraph = new Map<number, RoomNode>([[1, makeRoom(1)]])
    const { bundle } = makeBundle(worldGraph)
    const wiring = createLiveWorldWiring(bundle)
    const noop = createNoopChannelAdapter({ info: vi.fn() })

    const registry = createCommandRegistry(noop, {
      move: createMoveDeps(wiring.moveDeps, wiring.attackDeps),
    })

    expect(registry.has('world:move')).toBe(true)
  })

  it('moveDeps 미주입 시 world:move는 미등록이다(거울 케이스)', () => {
    const noop = createNoopChannelAdapter({ info: vi.fn() })

    const registry = createCommandRegistry(noop)

    expect(registry.has('world:move')).toBe(false)
  })

  it('묶음 파생 trainDeps 주입 시 progress:train이 등록된다', () => {
    const worldGraph = new Map<number, RoomNode>([[1, makeRoom(1)]])
    const { bundle } = makeBundle(worldGraph)
    const wiring = createLiveWorldWiring(bundle)
    const noop = createNoopChannelAdapter({ info: vi.fn() })

    const registry = createCommandRegistry(noop, { train: wiring.trainDeps })

    expect(registry.has('progress:train')).toBe(true)
  })

  it('trainDeps 미주입 시 progress:train은 미등록이다(거울 케이스)', () => {
    const noop = createNoopChannelAdapter({ info: vi.fn() })

    const registry = createCommandRegistry(noop)

    expect(registry.has('progress:train')).toBe(false)
  })

  it('묶음 파생 studyDeps 주입 시 progress:study가 등록된다', () => {
    const worldGraph = new Map<number, RoomNode>([[1, makeRoom(1)]])
    const { bundle } = makeBundle(worldGraph)
    const wiring = createLiveWorldWiring(bundle)
    const noop = createNoopChannelAdapter({ info: vi.fn() })

    const registry = createCommandRegistry(noop, { study: wiring.studyDeps })

    expect(registry.has('progress:study')).toBe(true)
  })

  it('studyDeps 미주입 시 progress:study는 미등록이다(거울 케이스)', () => {
    const noop = createNoopChannelAdapter({ info: vi.fn() })

    const registry = createCommandRegistry(noop)

    expect(registry.has('progress:study')).toBe(false)
  })

  it('묶음 파생 teach deps 주입 시 progress:teach가 등록된다', () => {
    const worldGraph = new Map<number, RoomNode>([[1, makeRoom(1)]])
    const { bundle } = makeBundle(worldGraph)
    const wiring = createLiveWorldWiring(bundle)
    const noop = createNoopChannelAdapter({ info: vi.fn() })

    const registry = createCommandRegistry(noop, { teach: assembleTeachDeps(wiring.castDeps) })

    expect(registry.has('progress:teach')).toBe(true)
  })

  it('teach deps 미주입 시 progress:teach는 미등록이다(거울 케이스)', () => {
    const noop = createNoopChannelAdapter({ info: vi.fn() })

    const registry = createCommandRegistry(noop)

    expect(registry.has('progress:teach')).toBe(false)
  })
})

describe('createCommandRegistry with wiring.getDeps (item:get 등록)', () => {
  it('묶음 파생 getDeps 주입 시 item:get 디스패치가 unknown_type이 아니다', () => {
    const { bundle } = makeBundle(new Map<number, RoomNode>([[1, makeRoom(1)]]))
    const wiring = createLiveWorldWiring(bundle)
    const noop = createNoopChannelAdapter({ info: vi.fn() })
    const registry = createCommandRegistry(noop, { get: wiring.getDeps })
    const actor: ActorContext = { accountId: 'acct-1', characterId: 'char-x' }

    const result = dispatch(registry, { type: 'item:get', target: '동전' }, actor, {
      check: () => true,
    })

    expect(registry.has('item:get')).toBe(true)
    expect(result.events[0]).not.toMatchObject({ code: 'unknown_type' })
  })
})

describe('assembleRoomChannelPort (#6 채팅 전파 — wiring 레벨)', () => {
  type FakeSocket = { readonly id: string }

  type ChatHarness = {
    channelPort: ChannelPort
    safeSend: ReturnType<typeof vi.fn<(socket: FakeSocket, event: ServerEvent) => boolean>>
  }

  function makeChatHarness(): ChatHarness {
    // 방 1: char-a1·char-a2 점유. 방 2: char-b1 점유.
    const roomA = makeRoom(1, ['char-a1', 'char-a2'])
    const roomB = makeRoom(2, ['char-b1'])
    const worldGraph = new Map<number, RoomNode>([
      [1, roomA],
      [2, roomB],
    ])
    const h = makeBundle(worldGraph)
    h.liveRegistry.register({ character: makeCharacter('char-a1', 1), inventory: [] })
    h.liveRegistry.register({ character: makeCharacter('char-a2', 1), inventory: [] })
    h.liveRegistry.register({ character: makeCharacter('char-b1', 2), inventory: [] })
    const wiring = createLiveWorldWiring(h.bundle)

    const sessionRegistry = createSessionRegistry()
    const socketByCtx = new Map<ConnectionContext, FakeSocket>()
    for (const id of ['char-a1', 'char-a2', 'char-b1']) {
      const ctx = createConnectionContext()
      sessionRegistry.register(id, 'acct-1', ctx, () => {})
      socketByCtx.set(ctx, { id: `sock-${id}` })
    }

    const safeSend = vi.fn<(socket: FakeSocket, event: ServerEvent) => boolean>(() => true)
    const channelPort = assembleRoomChannelPort<FakeSocket>({
      resolveRoom: wiring.resolveRoom,
      resolveRoomById: wiring.resolveRoomById,
      registry: sessionRegistry,
      resolveSocket: (connection) => socketByCtx.get(connection),
      safeSend,
      resolveActorFlags: wiring.getDeps.resolveActorFlags,
      logger: { error: vi.fn() },
    })
    return { channelPort, safeSend }
  }

  const speaker: ActorContext = { accountId: 'acct-1', characterId: 'char-a1' }

  it('같은 방 점유자 소켓에는 chat:said가 전달되고 다른 방 점유자에는 전달되지 않는다', () => {
    const { channelPort, safeSend } = makeChatHarness()

    const ctx: ChannelDeliveryContext = {
      speaker,
      speakerName: '가람',
      channel: 'say',
      text: '안녕',
    }
    channelPort.deliver(ctx)

    // 소켓 id로 fan-out 대상을 확인한다(sock-<characterId> 규약). 같은 방(char-a2) 포함, 다른 방(char-b1) 배제.
    const targetedIds = new Set(safeSend.mock.calls.map((call) => call[0].id))
    expect(targetedIds.has('sock-char-a2')).toBe(true)
    expect(targetedIds.has('sock-char-b1')).toBe(false)
  })

  it('발화자 자신도 자기 chat:said를 받는다(#7 전 멤버 전달)', () => {
    const { channelPort, safeSend } = makeChatHarness()

    channelPort.deliver({ speaker, speakerName: '가람', channel: 'say', text: '안녕' })

    const targetedIds = new Set(safeSend.mock.calls.map((call) => call[0].id))
    expect(targetedIds.has('sock-char-a1')).toBe(true)
  })

  it('전달 이벤트는 chat:said로 channel·speakerCharacterId·speakerName·text를 담는다(target 없으면 키 생략)', () => {
    const { channelPort, safeSend } = makeChatHarness()

    channelPort.deliver({ speaker, speakerName: '가람', channel: 'say', text: '안녕' })

    const firstCall = safeSend.mock.calls[0]
    expect(firstCall).toBeDefined()
    expect(firstCall?.[1]).toEqual({
      type: 'chat:said',
      channel: 'say',
      speakerCharacterId: 'char-a1',
      speakerName: '가람',
      text: '안녕',
    })
  })

  it('target이 있으면 chat:said에 target 키를 싣는다', () => {
    const { channelPort, safeSend } = makeChatHarness()

    channelPort.deliver({
      speaker,
      speakerName: '가람',
      channel: 'pose',
      text: '인사',
      target: 'char-a2',
    })

    const firstCall = safeSend.mock.calls[0]
    expect(firstCall).toBeDefined()
    expect(firstCall?.[1]).toEqual({
      type: 'chat:said',
      channel: 'pose',
      speakerCharacterId: 'char-a1',
      speakerName: '가람',
      text: '인사',
      target: 'char-a2',
    })
  })

  // 방어 no-op 경로(#4) — 방 occupants에는 있으나 소켓 대상을 해석할 수 없는 멤버는 조용히 스킵한다.
  // 세션 색인·소켓은 별도 조립 지점(assembleRoomChannelPort)에서만 캡처되므로, 두 단계 각각의 미해석을 고정한다.
  it('occupants에 있으나 세션 색인에 없는 멤버(binding 없음)는 조용히 스킵한다', () => {
    // 방 1: 발화자 char-a1 + 색인에 등록되지 않은 char-ghost가 점유. 발화자만 세션 등록·소켓 보유.
    const roomA = makeRoom(1, ['char-a1', 'char-ghost'])
    const worldGraph = new Map<number, RoomNode>([[1, roomA]])
    const h = makeBundle(worldGraph)
    h.liveRegistry.register({ character: makeCharacter('char-a1', 1), inventory: [] })
    const wiring = createLiveWorldWiring(h.bundle)

    const sessionRegistry = createSessionRegistry()
    const socketByCtx = new Map<ConnectionContext, FakeSocket>()
    const ctx = createConnectionContext()
    sessionRegistry.register('char-a1', 'acct-1', ctx, () => {})
    socketByCtx.set(ctx, { id: 'sock-char-a1' })
    // char-ghost는 세션 색인에 없다 → registry.get이 undefined → sendTo가 소켓 해석 전에 bail.

    const safeSend = vi.fn<(socket: FakeSocket, event: ServerEvent) => boolean>(() => true)
    const channelPort = assembleRoomChannelPort<FakeSocket>({
      resolveRoom: wiring.resolveRoom,
      resolveRoomById: wiring.resolveRoomById,
      registry: sessionRegistry,
      resolveSocket: (connection) => socketByCtx.get(connection),
      safeSend,
      resolveActorFlags: wiring.getDeps.resolveActorFlags,
      logger: { error: vi.fn() },
    })

    channelPort.deliver({ speaker, speakerName: '가람', channel: 'say', text: '안녕' })

    // 발화자에게만 전달되고, 미등록 멤버(char-ghost)에는 safeSend가 호출되지 않는다.
    const targetedIds = new Set(safeSend.mock.calls.map((call) => call[0].id))
    expect(targetedIds).toEqual(new Set(['sock-char-a1']))
  })

  it('occupants에 있고 세션 색인에도 있으나 소켓이 정리된 멤버는 조용히 스킵한다', () => {
    // 방 1: 발화자 char-a1 + 세션 등록됐으나 소켓이 drop된 char-dropped가 점유.
    const roomA = makeRoom(1, ['char-a1', 'char-dropped'])
    const worldGraph = new Map<number, RoomNode>([[1, roomA]])
    const h = makeBundle(worldGraph)
    h.liveRegistry.register({ character: makeCharacter('char-a1', 1), inventory: [] })
    const wiring = createLiveWorldWiring(h.bundle)

    const sessionRegistry = createSessionRegistry()
    const socketByCtx = new Map<ConnectionContext, FakeSocket>()
    const ctxA = createConnectionContext()
    sessionRegistry.register('char-a1', 'acct-1', ctxA, () => {})
    socketByCtx.set(ctxA, { id: 'sock-char-a1' })
    // char-dropped는 세션 등록되나 socketByCtx에 매핑이 없다 → resolveSocket undefined → sendTo가 safeSend 전에 bail.
    const ctxDropped = createConnectionContext()
    sessionRegistry.register('char-dropped', 'acct-1', ctxDropped, () => {})

    const safeSend = vi.fn<(socket: FakeSocket, event: ServerEvent) => boolean>(() => true)
    const channelPort = assembleRoomChannelPort<FakeSocket>({
      resolveRoom: wiring.resolveRoom,
      resolveRoomById: wiring.resolveRoomById,
      registry: sessionRegistry,
      resolveSocket: (connection) => socketByCtx.get(connection),
      safeSend,
      resolveActorFlags: wiring.getDeps.resolveActorFlags,
      logger: { error: vi.fn() },
    })

    channelPort.deliver({ speaker, speakerName: '가람', channel: 'say', text: '안녕' })

    // 발화자에게만 전달되고, 소켓이 정리된 멤버(char-dropped)에는 safeSend가 호출되지 않는다.
    const targetedIds = new Set(safeSend.mock.calls.map((call) => call[0].id))
    expect(targetedIds).toEqual(new Set(['sock-char-a1']))
  })
})
