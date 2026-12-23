// WsClient 방 상태 — world:room 교체와 world:presence의 점유자 갱신.
import { describe, it, expect } from 'vitest'
import type { ServerEvent } from 'shared'
import type { WsClientSnapshot } from './wsClient.js'
import { makeRoom, makeEmptyRoom, roomEvent } from '../test/roomFixtures.testutil.js'
import { makeHarness } from '../test/wsHarness.testutil.js'

// world:room 픽스처 — 확장 7필드를 모두 채운 방(roomA)과, 덮어쓰기를 증명하기 위해
// 목록 필드를 전부 비운 두 번째 방(roomB). 기대값도 이 두 상수를 그대로 재사용한다.
const roomA = makeRoom()
const roomB = makeEmptyRoom()

describe('WsClient room state', () => {
  it('starts with a null room before any world:room arrives', () => {
    const { client } = makeHarness()
    expect(client.getSnapshot().room).toBeNull()
  })

  it('stores every world:room field except type on the room snapshot', () => {
    const { client, last } = makeHarness()
    client.connect()
    last().fireOpen()
    last().emit(roomEvent(roomA))
    // toEqual은 잉여 속성에서 실패한다 — type이 새어 들어오면 여기서 잡힌다.
    expect(client.getSnapshot().room).toEqual(roomA)
  })

  it('replaces the previous room on a later world:room instead of accumulating', () => {
    const { client, last } = makeHarness()
    client.connect()
    last().fireOpen()
    last().emit(roomEvent(roomA))
    last().emit(roomEvent(roomB))
    // 두 번째 방은 목록이 전부 비어 있다 — 배열 누적(concat) 버그면 이전 방 항목이 남는다.
    // (얕은 병합은 7필드가 전부 required라 교체와 결과가 같아 이 테스트로 구분되지 않는다.)
    expect(client.getSnapshot().room).toEqual(roomB)
  })

  it('does not mutate the snapshot object handed to subscribers when a room arrives', () => {
    const { client, last } = makeHarness()
    client.connect()
    last().fireOpen()
    const before = client.getSnapshot()
    // handleMessage는 recordEvent(새 스냅샷 + notify) → dispatch → setRoom 순서다. 따라서
    // `before`는 setRoom이 만지는 객체가 아니라, 그것만 붙들면 in-place 변형을 놓친다.
    // setRoom이 겨냥하는 객체는 recordEvent 알림 시점의 스냅샷이므로 구독으로 그것을 포착한다.
    const seen: WsClientSnapshot[] = []
    client.subscribe(() => seen.push(client.getSnapshot()))
    last().emit(roomEvent(roomA))

    expect(seen[0]?.room).toBeNull()
    expect(seen[seen.length - 1]?.room).not.toBeNull()
    // room 갱신은 session 서브객체를 복제하지 않는다 — 구조 공유 유지.
    expect(client.getSnapshot().session).toBe(before.session)
  })

  // 방 상태의 단일 출처는 world:room 스냅샷이다(D12) — 몬스터가 죽은 라운드라도 combat:round로
  // 몬스터 목록을 고치지 않고 이벤트 기록에만 남긴다.
  it('keeps the room reference unchanged on combat:round but still records the event', () => {
    const { client, last } = makeHarness()
    client.connect()
    last().fireOpen()
    last().emit(roomEvent(roomA))
    const before = client.getSnapshot().room
    const event: Extract<ServerEvent, { type: 'combat:round' }> = {
      type: 'combat:round',
      creatureInstanceId: 'm1',
      creatureName: '고블린',
      received: {
        kind: 'melee',
        hit: true,
        damage: 12,
        critical: false,
        fumble: false,
        expDrained: null,
      },
      counter: { hit: true, damage: 5, critical: false, fumble: false },
      monsterDied: true,
      youDied: false,
    }
    last().emit(event)
    expect(client.getSnapshot().room).toBe(before)
    expect(client.getSnapshot().events.map((e) => e.event)).toContainEqual(event)
  })
})

describe('WsClient world:presence', () => {
  type PresenceFrame = Extract<ServerEvent, { type: 'world:presence' }>
  type Change = PresenceFrame['change']

  // 기본 대상은 roomA 점유자(c1)에 없는 c2다.
  function presenceEvent(change: Change, roomId = roomA.roomId): PresenceFrame {
    return {
      type: 'world:presence',
      roomId,
      subject: { kind: 'player', characterId: 'c2', name: '개발전사' },
      change,
    }
  }

  // 연결 후 roomA에 들어간 상태의 하네스.
  function enteredHarness() {
    const h = makeHarness()
    h.client.connect()
    h.last().fireOpen()
    h.last().emit(roomEvent(roomA))
    return h
  }

  const C2 = { characterId: 'c2', name: '개발전사' }
  const ARRIVED = '개발전사님이 도착하였습니다.'

  it('ignores presence while there is no room state but still records the event', () => {
    const { client, last } = makeHarness()
    client.connect()
    last().fireOpen()
    const event = presenceEvent({ change: 'moved-in', announce: true })
    last().emit(event)
    expect(client.getSnapshot().room).toBeNull()
    expect(client.getSnapshot().events.map((e) => e.event)).toContainEqual(event)
  })

  it('ignores a late presence for another roomId but still records the event', () => {
    const { client, last } = enteredHarness()
    const before = client.getSnapshot().room
    const event = presenceEvent({ change: 'moved-in', announce: true }, roomA.roomId + 1)
    last().emit(event)
    expect(client.getSnapshot().room).toBe(before)
    expect(client.getSnapshot().events.map((e) => e.event)).toContainEqual(event)
  })

  it('adds an announced arrival to occupants and notices for the current room', () => {
    const { client, last } = enteredHarness()
    last().emit(presenceEvent({ change: 'moved-in', announce: true }))
    const room = client.getSnapshot().room
    // 개발전사는 EUC-KR 이름 순으로 타이(roomA 점유자)보다 앞자리에 들어간다(D8).
    expect(room?.occupants).toEqual([C2, ...roomA.occupants])
    expect(room?.notices).toEqual([ARRIVED])
  })

  it('clears notices when a world:room for a different room arrives', () => {
    const { client, last } = enteredHarness()
    last().emit(presenceEvent({ change: 'moved-in', announce: true }))
    last().emit(roomEvent(roomB))
    expect(client.getSnapshot().room?.notices).toEqual([])
  })

  it('keeps notices when a world:room for the same room arrives', () => {
    const { client, last } = enteredHarness()
    last().emit(presenceEvent({ change: 'moved-in', announce: true }))
    last().emit(roomEvent(makeRoom({ creatures: [] })))
    const room = client.getSnapshot().room
    expect(room?.notices).toEqual([ARRIVED])
    // 스냅샷 자체는 교체된다 — 점유자는 서버 스냅샷 값으로 수렴한다.
    expect(room?.creatures).toEqual([])
    expect(room?.occupants).toEqual(roomA.occupants)
  })

  // 가려진 방(obscured)에서도 presence는 occupants를 고치고, 다음 world:room이 목록을 통째로 바꾼다(스펙 §3.5).
  it('updates occupants on presence while the room is obscured, then the next world:room replaces them', () => {
    const { client, last } = makeHarness()
    client.connect()
    last().fireOpen()
    const obscured = makeRoom({
      name: '',
      longDesc: '',
      exits: [],
      occupants: [],
      items: [],
      creatures: [],
      obscured: 'dark',
    })
    last().emit(roomEvent(obscured))
    last().emit(presenceEvent({ change: 'moved-in', announce: true }))
    expect(client.getSnapshot().room?.occupants).toEqual([C2])
    expect(client.getSnapshot().room?.notices).toEqual([ARRIVED])

    last().emit(roomEvent(roomA))
    const room = client.getSnapshot().room
    expect(room?.occupants).toEqual(roomA.occupants)
    expect(room?.obscured).toBeUndefined()
    expect(room?.notices).toEqual([ARRIVED])
  })

  it.each([
    [
      'moved-out without direction',
      { change: { change: 'moved-out', announce: true, fled: false } },
    ],
    [
      'moved-out without fled',
      { change: { change: 'moved-out', direction: '북', announce: true } },
    ],
    ['exited with announce true', { change: { change: 'exited', announce: true } }],
  ])('rejects a %s frame as receive-validation without touching state', (_label, patch) => {
    const { client, last } = enteredHarness()
    const before = client.getSnapshot()
    last().emitRaw(
      JSON.stringify({ ...presenceEvent({ change: 'moved-in', announce: true }), ...patch }),
    )
    const after = client.getSnapshot()
    expect(after.errors.map((e) => e.kind)).toEqual(['receive-validation'])
    expect(after.events).toBe(before.events)
    expect(after.room).toBe(before.room)
  })

  // G3 재현 1 — 은신 도착: 목록에는 들어오지만 문장은 없다.
  it('adds a silent moved-in to occupants without a notice', () => {
    const { client, last } = enteredHarness()
    last().emit(presenceEvent({ change: 'moved-in', announce: false }))
    const room = client.getSnapshot().room
    // 개발전사는 EUC-KR 이름 순으로 타이(roomA 점유자)보다 앞자리에 들어간다(D8).
    expect(room?.occupants).toEqual([C2, ...roomA.occupants])
    expect(room?.notices).toEqual([])
  })

  // G3 재현 2 — DM 투명 퇴장: 목록에서는 빠지지만 문장은 없다.
  it('removes a silent moved-out from occupants without a notice', () => {
    const { client, last } = makeHarness()
    client.connect()
    last().fireOpen()
    last().emit(roomEvent(makeRoom({ occupants: [...roomA.occupants, C2] })))
    last().emit(
      presenceEvent({ change: 'moved-out', direction: '북', announce: false, fled: false }),
    )
    const room = client.getSnapshot().room
    expect(room?.occupants).toEqual(roomA.occupants)
    expect(room?.notices).toEqual([])
  })
})
