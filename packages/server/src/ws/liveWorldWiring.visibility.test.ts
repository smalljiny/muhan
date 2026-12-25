import { describe, it, expect, vi } from 'vitest'
import type { Character, RoomNode, ServerEvent } from 'shared'
import { makeCreature, flagsHex, NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { F_ISSET, MINVIS, PDINVI, PHIDDN } from '../world/hexFlags.js'
import { resolveRoomCreature } from '../world/roomTargetResolvers.js'
import { createMoveHandler } from './handlers/move.js'
import { createMoveDeps } from './moveWiring.js'
import { createHideHandler } from './handlers/hide.js'
import { buildSessionLiveWorld } from './liveWorldBinding.js'
import { createLiveWorldWiring } from './liveWorldWiring.js'
import {
  makeCharacter,
  makeRoom,
  NOW_TICK,
  type BundleHarness,
  makeBundle,
} from './liveWorldWiring.testutil.js'

/**
 * presence 방송기 연결 — 팩토리가 방송기를 **한 번** 만들어 이동(tryMoveDeps)·진입(entry.place)·
 * 종료(entry.release) 세 경로에 같은 인스턴스를 넣는지를, 전송 인자로 준 하나의 `sendToCharacter`
 * 스파이에 세 종류 통지가 모두 도달하는 것으로 확인한다.
 */
describe('createLiveWorldWiring — presence 방송기 연결', () => {
  type SendSpy = ReturnType<typeof vi.fn<(characterId: string, event: ServerEvent) => void>>

  /** 수신자별 presence 이벤트만 골라 낸다. */
  function presenceTo(spy: SendSpy, characterId: string): ServerEvent[] {
    return spy.mock.calls
      .filter(([to, event]) => to === characterId && event.type === 'world:presence')
      .map(([, event]) => event)
  }

  /** 출발 방 100(char-1 이동자·char-2 관찰자) —'동'→ 도착 방 200(char-3 관찰자). */
  function makePresenceWorld(): {
    h: BundleHarness
    roomFrom: RoomNode
    roomTo: RoomNode
  } {
    const roomFrom = makeRoom(100, ['char-1', 'char-2'], [{ name: '동', targetRoomId: 200 }])
    const roomTo = makeRoom(200, ['char-3'], [{ name: '서', targetRoomId: 100 }])
    const h = makeBundle(
      new Map<number, RoomNode>([
        [100, roomFrom],
        [200, roomTo],
      ]),
    )
    h.liveRegistry.register({ character: makeCharacter('char-1', 100), inventory: [] })
    h.liveRegistry.register({ character: makeCharacter('char-2', 100), inventory: [] })
    h.liveRegistry.register({ character: makeCharacter('char-3', 200), inventory: [] })
    return { h, roomFrom, roomTo }
  }

  it('전송 인자를 주면 이동 시 출발 방 점유자에게 moved-out, 도착 방 점유자에게 moved-in을 보낸다', () => {
    const { h } = makePresenceWorld()
    const sendToCharacter: SendSpy = vi.fn()

    const wiring = createLiveWorldWiring(h.bundle, { sendToCharacter })
    createMoveHandler(createMoveDeps(wiring.moveDeps, wiring.attackDeps))(
      { type: 'world:move', direction: '동' },
      { accountId: 'acct-1', characterId: 'char-1' },
    )

    expect(presenceTo(sendToCharacter, 'char-2')).toEqual([
      {
        type: 'world:presence',
        roomId: 100,
        subject: { kind: 'player', characterId: 'char-1', name: '테스토스' },
        change: { change: 'moved-out', direction: '동', announce: true, fled: false },
      },
    ])
    expect(presenceTo(sendToCharacter, 'char-3')).toEqual([
      {
        type: 'world:presence',
        roomId: 200,
        subject: { kind: 'player', characterId: 'char-1', name: '테스토스' },
        change: { change: 'moved-in', announce: true },
      },
    ])
    // 이동자 자신은 자기 통지를 받지 않는다.
    expect(presenceTo(sendToCharacter, 'char-1')).toEqual([])
  })

  it('같은 sendToCharacter로 진입(entry.place)은 entered, 종료(lifecyclePort)는 exited를 보낸다', () => {
    const { h } = makePresenceWorld()
    const sendToCharacter: SendSpy = vi.fn()
    const newcomer = makeCharacter('char-9', 100)

    const wiring = createLiveWorldWiring(h.bundle, { sendToCharacter })
    wiring.liveWorldBinding.entry.place({ character: newcomer, inventory: [] })

    const subject = { kind: 'player', characterId: 'char-9', name: '테스토스' }
    expect(presenceTo(sendToCharacter, 'char-2')).toEqual([
      {
        type: 'world:presence',
        roomId: 100,
        subject,
        change: { change: 'entered', announce: true },
      },
    ])

    sendToCharacter.mockClear()
    wiring.lifecyclePort.onSessionEnd({
      accountId: 'acct-1',
      characterId: 'char-9',
      reason: 'shutdown',
    })

    expect(presenceTo(sendToCharacter, 'char-2')).toEqual([
      {
        type: 'world:presence',
        roomId: 100,
        subject,
        change: { change: 'exited', announce: false },
      },
    ])
    // 다른 방(200) 점유자에게는 가지 않는다.
    expect(presenceTo(sendToCharacter, 'char-3')).toEqual([])
  })

  it('releaseStealth는 같은 레지스트리·마킹·presence 방송기로 활성 은신을 풀고 관찰자에게 revealed를 보낸다(#247)', () => {
    const { h } = makePresenceWorld()
    h.liveRegistry.register({
      character: { ...makeCharacter('char-1', 100), hidden: { until: NOW_TICK } },
      inventory: [],
    })
    const sendToCharacter: SendSpy = vi.fn()

    const wiring = createLiveWorldWiring(h.bundle, { sendToCharacter })
    const released = wiring.releaseStealth('char-1')

    expect(released?.character.hidden).toBeNull()
    expect(h.liveRegistry.get('char-1')).toBe(released)
    expect(h.markDirty).toHaveBeenCalledTimes(1)
    expect(h.markDirty).toHaveBeenCalledWith(
      'characters',
      'char-1',
      expect.objectContaining({ hidden: null }),
    )
    expect(presenceTo(sendToCharacter, 'char-2')).toEqual([
      {
        type: 'world:presence',
        roomId: 100,
        subject: { kind: 'player', characterId: 'char-1', name: '테스토스' },
        change: { change: 'revealed', announce: false },
      },
    ])
    expect(presenceTo(sendToCharacter, 'char-1')).toEqual([])
    expect(presenceTo(sendToCharacter, 'char-3')).toEqual([])
  })

  it('tryMoveDeps는 숨어와 같은 stealthRng를 싣고 releaseStealth가 같은 해제 헬퍼로 은신을 푼다(#247)', () => {
    const { h } = makePresenceWorld()
    h.liveRegistry.register({
      character: { ...makeCharacter('char-1', 100), hidden: { until: NOW_TICK } },
      inventory: [],
    })
    const sendToCharacter: SendSpy = vi.fn()

    const wiring = createLiveWorldWiring(h.bundle, { sendToCharacter })
    wiring.moveDeps.tryMoveDeps.releaseStealth({ characterId: 'char-1', currentRoomId: 100 })

    expect(wiring.moveDeps.tryMoveDeps.stealthRng).toBe(wiring.hideDeps.stealthRng)
    expect(h.liveRegistry.get('char-1')?.character.hidden).toBeNull()
    expect(presenceTo(sendToCharacter, 'char-2')).toEqual([
      expect.objectContaining({ change: { change: 'revealed', announce: false } }),
    ])
  })

  it('getDeps·studyDeps는 묶음의 releaseStealth와 같은 해제 헬퍼 참조를 싣는다(#247 #3)', () => {
    const { h } = makePresenceWorld()

    const wiring = createLiveWorldWiring(h.bundle, { sendToCharacter: vi.fn() })

    expect(wiring.getDeps.releaseStealth).toBe(wiring.releaseStealth)
    expect(wiring.studyDeps.releaseStealth).toBe(wiring.releaseStealth)
  })

  it('attackDeps·castDeps·fleeDeps는 묶음의 releaseStealth와 같은 해제 헬퍼 참조를 싣는다(#247 #3)', () => {
    const { h } = makePresenceWorld()

    const wiring = createLiveWorldWiring(h.bundle, { sendToCharacter: vi.fn() })

    expect(wiring.attackDeps.releaseStealth).toBe(wiring.releaseStealth)
    expect(wiring.castDeps.releaseStealth).toBe(wiring.releaseStealth)
    expect(wiring.fleeDeps.releaseStealth).toBe(wiring.releaseStealth)
  })

  it('hideDeps는 다른 명령 deps와 같은 레지스트리·마킹·방 리졸버·이름 리졸버·방 송신기를 싣는다(#247 #3)', () => {
    const { h } = makePresenceWorld()

    const wiring = createLiveWorldWiring(h.bundle, { sendToCharacter: vi.fn() })

    expect(wiring.hideDeps.liveRegistry).toBe(h.liveRegistry)
    expect(wiring.hideDeps.markCharacterDirty).toBe(wiring.markCharacterDirty)
    expect(wiring.hideDeps.resolveRoom).toBe(wiring.resolveRoom)
    expect(wiring.hideDeps.resolveCharacterName).toBe(wiring.getDeps.resolveCharacterName)
    expect(wiring.hideDeps.sendToRoom).toBe(wiring.getDeps.sendToRoom)
    expect(wiring.hideDeps.now).toBe(h.bundle.now)
  })

  it('hideItemDeps는 줍기와 같은 방 뷰 입력·방 송신기를, 숨어와 같은 대기·굴림을 싣는다', () => {
    const { h } = makePresenceWorld()

    const wiring = createLiveWorldWiring(h.bundle, { sendToCharacter: vi.fn() })

    expect(wiring.hideItemDeps.cooldowns).toBe(wiring.hideDeps.cooldowns)
    expect(wiring.hideItemDeps.stealthRng).toBe(wiring.hideDeps.stealthRng)
    expect(wiring.hideItemDeps.liveRegistry).toBe(h.liveRegistry)
    expect(wiring.hideItemDeps.resolveCharacterName).toBe(wiring.getDeps.resolveCharacterName)
    expect(wiring.hideItemDeps.resolveActorFlags).toBe(wiring.getDeps.resolveActorFlags)
    expect(wiring.hideItemDeps.resolveSightTraits).toBe(wiring.getDeps.resolveSightTraits)
    expect(wiring.hideItemDeps.currentHour).toBe(wiring.getDeps.currentHour)
    expect(wiring.hideItemDeps.sendToRoom).toBe(wiring.getDeps.sendToRoom)
  })

  it('숨어 성공은 같은 presence 방송기·전송 함수로 관찰자에게 hideObserved와 concealed를 보낸다(#247)', () => {
    const { h } = makePresenceWorld()
    const sendToCharacter: SendSpy = vi.fn()
    const wiring = createLiveWorldWiring(h.bundle, { sendToCharacter })

    const result = createHideHandler({ ...wiring.hideDeps, stealthRng: () => 1 })(
      { type: 'world:hide' },
      { accountId: 'acct-1', characterId: 'char-1' },
    )

    expect(result).toEqual([{ type: 'world:hid', succeeded: true }])
    expect(h.liveRegistry.get('char-1')?.character.hidden).toEqual({ until: NOW_TICK + 300 })
    const toObserver = sendToCharacter.mock.calls
      .filter(([to]) => to === 'char-2')
      .map(([, event]) => event)
    expect(toObserver).toEqual([
      {
        type: 'world:hideObserved',
        actor: { characterId: 'char-1', name: '테스토스' },
        succeeded: true,
      },
      {
        type: 'world:presence',
        roomId: 100,
        subject: { kind: 'player', characterId: 'char-1', name: '테스토스' },
        change: { change: 'concealed', announce: false },
      },
    ])
    expect(sendToCharacter.mock.calls.filter(([to]) => to === 'char-1')).toEqual([])
  })

  it('세션 종결(entry.release) 뒤 다시 들어와도 숨어 대기가 만료 시각까지 이어진다(#426)', async () => {
    const { h } = makePresenceWorld()
    h.findById.mockResolvedValue(makeCharacter('char-1', 100))
    const wiring = createLiveWorldWiring(h.bundle, { sendToCharacter: vi.fn() })
    createHideHandler({ ...wiring.hideDeps, stealthRng: () => 100 })(
      { type: 'world:hide' },
      { accountId: 'acct-1', characterId: 'char-1' },
    )
    expect(wiring.hideDeps.cooldowns.remaining('char-1', NOW_TICK)).toBe(15)

    const { entry } = wiring.liveWorldBinding
    entry.release('char-1')
    expect(wiring.hideDeps.cooldowns.remaining('char-1', NOW_TICK)).toBe(15)

    entry.place(await entry.hydrate('char-1'))
    expect(wiring.hideDeps.cooldowns.remaining('char-1', NOW_TICK)).toBe(15)
    expect(wiring.hideDeps.cooldowns.remaining('char-1', NOW_TICK + 14)).toBe(1)
    expect(wiring.hideDeps.cooldowns.remaining('char-1', NOW_TICK + 15)).toBe(0)
    expect(wiring.hideDeps.cooldowns.remaining('char-2', NOW_TICK)).toBe(0)
  })

  it('전송 인자가 없으면 이동·진입·종료가 예외 없이 끝나고 점유 상태가 갱신된다', () => {
    const { h, roomFrom, roomTo } = makePresenceWorld()

    const wiring = createLiveWorldWiring(h.bundle)

    expect(() =>
      createMoveHandler(createMoveDeps(wiring.moveDeps, wiring.attackDeps))(
        { type: 'world:move', direction: '동' },
        { accountId: 'acct-1', characterId: 'char-1' },
      ),
    ).not.toThrow()
    expect(roomTo.occupants.has('char-1')).toBe(true)
    expect(roomFrom.occupants.has('char-1')).toBe(false)

    expect(() =>
      wiring.liveWorldBinding.entry.place({
        character: makeCharacter('char-9', 100),
        inventory: [],
      }),
    ).not.toThrow()
    expect(roomFrom.occupants.has('char-9')).toBe(true)

    expect(() =>
      wiring.lifecyclePort.onSessionEnd({
        accountId: 'acct-1',
        characterId: 'char-9',
        reason: 'shutdown',
      }),
    ).not.toThrow()
    expect(roomFrom.occupants.has('char-9')).toBe(false)
  })
})

/**
 * 방 스코프 대상 리졸버 2종 노출 — 규칙 본체(가시성 게이트·매칭)는 `world/roomTargetResolvers.ts`가
 * 담당하고 여기서는 **노출·공유**만 검증한다.
 *
 * 클로저가 포획한 바인딩의 참조 동일성은 밖에서 관측할 수 없다(플레이어 리졸버가 어떤 이름 리졸버를
 * 품었는지 `toBe`로 볼 방법이 없다). 그래서 세 갈래로 나눠 증명한다 — (1) 팩토리 단위 테스트가 주입
 * 리졸버에만 위임함을 spy로 고정하고(roomTargetResolvers.test.ts), (2) 두 world:room 생산자의 참조
 * 동일성은 위 '#3' 케이스가 고정하며, (3) 여기서는 플레이어 리졸버가 **같은 레지스트리 인스턴스**를
 * 배후에 둔다는 것(백킹 스토어 미분기)을 spy로 고정한다.
 */
describe('방 스코프 대상 리졸버 노출 (몬스터·플레이어)', () => {
  // 플레이어 리졸버 관찰자 — 방 밖 id, 은둔감지(PDINVI) 보유라 투명 게이트가 점유자 flags를 읽지 않는다
  // (레지스트리 조회 증분 단언이 이름 경로만 센다). 투명 게이트 연결은 liveWorldWiring.occupantHidden.test.ts가 본다.
  const VIEWER = { characterId: 'char-viewer', flags: flagsHex(PDINVI) }
  it('resolveRoomCreature은 모듈 순수 함수를 그대로 노출한다(재생성 없음)', () => {
    const h = makeBundle(new Map<number, RoomNode>([[3, makeRoom(3)]]))

    const wiring = createLiveWorldWiring(h.bundle)

    expect(wiring.resolveRoomCreature).toBe(resolveRoomCreature)
  })

  it('노출된 크리처 리졸버가 방 몬스터를 가시성 게이트와 함께 해석한다', () => {
    const room = makeRoom(3, [], [], {
      creatures: [
        makeCreature('c-invis', '유령', { flags: flagsHex(MINVIS) }),
        makeCreature('c-plain', '유령'),
      ],
    })
    const h = makeBundle(new Map<number, RoomNode>([[3, room]]))

    const wiring = createLiveWorldWiring(h.bundle)

    expect(wiring.resolveRoomCreature(room, '유령', NO_FLAGS)?.instanceId).toBe('c-plain')
    expect(wiring.resolveRoomCreature(room, '유령', flagsHex(PDINVI))?.instanceId).toBe('c-invis')
  })

  it('노출된 플레이어 리졸버가 점유자 이름 접두·서수로 characterId를 해석한다', () => {
    const room = makeRoom(3, ['char-1', 'char-2'])
    const h = makeBundle(new Map<number, RoomNode>([[3, room]]))
    h.liveRegistry.register({ character: makeCharacter('char-1', 3), inventory: [] })
    h.liveRegistry.register({
      character: { ...makeCharacter('char-2', 3), name: '테이' },
      inventory: [],
    })

    const wiring = createLiveWorldWiring(h.bundle)

    expect(wiring.resolveRoomPlayer(room, '테스', VIEWER)).toBe('char-1')
    expect(wiring.resolveRoomPlayer(room, '테', VIEWER, 2)).toBe('char-2')
    expect(wiring.resolveRoomPlayer(room, '없는이름', VIEWER)).toBeUndefined()
  })

  it('플레이어 리졸버는 world:room 생산자와 같은 레지스트리 인스턴스를 배후에 둔다(#3)', () => {
    const room = makeRoom(3, ['char-1'])
    const h = makeBundle(new Map<number, RoomNode>([[3, room]]))
    h.liveRegistry.register({ character: makeCharacter('char-1', 3), inventory: [] })
    const getSpy = vi.spyOn(h.liveRegistry, 'get')

    const wiring = createLiveWorldWiring(h.bundle)

    // 두 경로 각각이 같은 spy에 도달한다 — 리졸버가 자체 레지스트리/캐시를 갖지 않는다. 전역 호출
    // 시퀀스를 통째로 단정하지 않는다(다른 소비자가 조회를 추가하면 무관한 이유로 깨진다) — 각 호출
    // 전후의 증분만 본다.
    const beforeName = getSpy.mock.calls.length
    wiring.liveWorldBinding.resolveCharacterName('char-1')
    expect(getSpy.mock.calls.length).toBe(beforeName + 1)

    const beforePlayer = getSpy.mock.calls.length
    expect(wiring.resolveRoomPlayer(room, '테', VIEWER)).toBe('char-1')
    expect(getSpy.mock.calls.length).toBe(beforePlayer + 1)
    expect(getSpy).toHaveBeenCalledWith('char-1')
    getSpy.mockRestore()
  })

  it('노출된 플레이어 id 리졸버가 이름이 해석되는 점유자 id만 돌려주고 attackDeps와 같은 인스턴스다(#3)', () => {
    const room = makeRoom(3, ['char-1', 'char-ghost'])
    const h = makeBundle(new Map<number, RoomNode>([[3, room]]))
    h.liveRegistry.register({ character: makeCharacter('char-1', 3), inventory: [] })

    const wiring = createLiveWorldWiring(h.bundle)

    expect(wiring.resolveRoomPlayerById(room, 'char-1', VIEWER)).toBe('char-1')
    // 점유자지만 라이브 이름이 없으면 후보가 아니다 — 이름 리졸버와 같은 후보 자격.
    expect(wiring.resolveRoomPlayerById(room, 'char-ghost', VIEWER)).toBeUndefined()
    expect(wiring.resolveRoomPlayerById(room, 'char-absent', VIEWER)).toBeUndefined()
    expect(wiring.attackDeps.resolveRoomPlayerById).toBe(wiring.resolveRoomPlayerById)
  })

  it('플레이어 id 리졸버는 world:room 생산자와 같은 레지스트리 인스턴스를 배후에 둔다(#3)', () => {
    const room = makeRoom(3, ['char-1'])
    const h = makeBundle(new Map<number, RoomNode>([[3, room]]))
    h.liveRegistry.register({ character: makeCharacter('char-1', 3), inventory: [] })
    const getSpy = vi.spyOn(h.liveRegistry, 'get')

    const wiring = createLiveWorldWiring(h.bundle)

    const before = getSpy.mock.calls.length
    expect(wiring.resolveRoomPlayerById(room, 'char-1', VIEWER)).toBe('char-1')
    expect(getSpy.mock.calls.length).toBe(before + 1)
    expect(getSpy).toHaveBeenCalledWith('char-1')
    getSpy.mockRestore()
  })
})

/**
 * 점유자 은신 판정(#247) — wiring이 **1회** 만든 flags 리졸버 `resolveActorFlags`(PHIDDN·PINVIS·PDINVI를
 * 합성한다)를 모든 world:room 생산자 deps에 같은 참조로 싣는다(#3). 노출되지 않는 통지기 deps(방 변화·라운드·health-pulse)는 동작으로 확인한다
 * (`liveWorldWiring.roomChanged.test.ts`).
 */
describe('createLiveWorldWiring — 점유자 은신 판정(resolveActorFlags)', () => {
  function hiddenCharacter(id: string, room: number, until: number | null): Character {
    return { ...makeCharacter(id, room), hidden: until === null ? null : { until } }
  }

  it('노출된 모든 world:room 생산자 deps가 같은 resolveActorFlags 참조를 싣는다(#3)', () => {
    const h = makeBundle(new Map<number, RoomNode>([[3, makeRoom(3)]]))

    const wiring = createLiveWorldWiring(h.bundle)

    const shared = wiring.liveWorldBinding.resolveActorFlags
    expect(typeof shared).toBe('function')
    expect(wiring.moveDeps.resolveActorFlags).toBe(shared)
    expect(wiring.fleeDeps.resolveActorFlags).toBe(shared)
    expect(wiring.attackDeps.resolveActorFlags).toBe(shared)
    expect(wiring.castDeps.resolveActorFlags).toBe(shared)
    expect(wiring.getDeps.resolveActorFlags).toBe(shared)
  })

  it('라이브 문서의 활성 은신(until >= now)만 true다 — 만료·null·미등록은 false', () => {
    const h = makeBundle(new Map<number, RoomNode>([[3, makeRoom(3)]]))
    h.liveRegistry.register({ character: hiddenCharacter('active', 3, NOW_TICK), inventory: [] })
    h.liveRegistry.register({
      character: hiddenCharacter('expired', 3, NOW_TICK - 1),
      inventory: [],
    })
    h.liveRegistry.register({ character: hiddenCharacter('plain', 3, null), inventory: [] })

    const flagsOf = createLiveWorldWiring(h.bundle).liveWorldBinding.resolveActorFlags
    const isHidden = (id: string): boolean => F_ISSET(flagsOf(id), PHIDDN)

    expect(isHidden('active')).toBe(true)
    expect(isHidden('expired')).toBe(false)
    expect(isHidden('plain')).toBe(false)
    expect(isHidden('unknown')).toBe(false)
  })

  it('진입·이동 world:room이 숨은 다른 점유자를 빼고 숨은 본인은 남긴다', () => {
    const roomA = makeRoom(100, ['mover'], [{ name: '동', targetRoomId: 200 }])
    const roomB = makeRoom(200, ['hider'], [{ name: '서', targetRoomId: 100 }])
    const h = makeBundle(
      new Map<number, RoomNode>([
        [100, roomA],
        [200, roomB],
      ]),
    )
    h.liveRegistry.register({ character: makeCharacter('mover', 100), inventory: [] })
    h.liveRegistry.register({
      character: hiddenCharacter('hider', 200, NOW_TICK + 10),
      inventory: [],
    })

    const wiring = createLiveWorldWiring(h.bundle)
    const moveEvent = createMoveHandler(createMoveDeps(wiring.moveDeps, wiring.attackDeps))(
      { type: 'world:move', direction: '동' },
      { accountId: 'acct-1', characterId: 'mover' },
    )
    const liveWorld = buildSessionLiveWorld(wiring.liveWorldBinding)

    expect(moveEvent).toMatchObject({
      type: 'world:room',
      occupants: [{ characterId: 'mover', name: '테스토스' }],
    })
    expect(liveWorld.roomSummary(200, 'hider')?.occupants.map((o) => o.characterId)).toEqual([
      'hider',
      'mover',
    ])
    expect(liveWorld.roomSummary(200, 'mover')?.occupants.map((o) => o.characterId)).toEqual([
      'mover',
    ])
  })
})
