// WsClient 이벤트 로그·명령 기록·전송 오류 상한과 seq 수명 회귀 테스트.
import { PROTOCOL_VERSION, type ServerEvent } from 'shared'
import { describe, it, expect, vi } from 'vitest'
import { EVENT_LOG_LIMIT, TRANSPORT_ERROR_LIMIT } from './wsClient.js'
import { makeRoom, roomEvent } from '../test/roomFixtures.testutil.js'
import { connectedHarness, makeHarness } from '../test/wsHarness.testutil.js'

describe('WsClient event log bound', () => {
  // connect→fireOpen 뒤 world:room을 count건 흘려보낸다.
  function emitRooms(h: ReturnType<typeof makeHarness>, count: number): void {
    for (let i = 0; i < count; i++) h.last().emit(roomEvent(makeRoom()))
  }

  function openHarness(): ReturnType<typeof makeHarness> {
    const h = makeHarness()
    h.client.connect()
    h.last().fireOpen()
    return h
  }

  it('exports the log and error limits', () => {
    expect(EVENT_LOG_LIMIT).toBe(200)
    expect(TRANSPORT_ERROR_LIMIT).toBe(50)
  })

  it('keeps only the latest EVENT_LOG_LIMIT events with contiguous seq after 1000 events', () => {
    const h = openHarness()
    emitRooms(h, 1000)
    const events = h.client.getSnapshot().events
    // 길이 200, 첫 seq 800, 마지막 seq 999, 인접 차이 1을 한 번에 단정한다.
    expect(events.map((e) => e.seq)).toEqual(Array.from({ length: 200 }, (_, i) => 800 + i))
    expect(events.every((e) => e.event.type === 'world:room')).toBe(true)
  })

  it('preserves seq and reference of retained entries when the oldest one is dropped', () => {
    const h = openHarness()
    emitRooms(h, 200)
    const second = h.client.getSnapshot().events[1]
    expect(second?.seq).toBe(1)
    emitRooms(h, 1)
    const after = h.client.getSnapshot().events
    expect(after).toHaveLength(200)
    expect(after[0]).toBe(second)
    expect(after[0]?.seq).toBe(1)
  })

  it('world:room에 받기 직전의 방을 적고 첫 방과 다른 이벤트에는 적지 않는다', () => {
    const h = openHarness()
    h.last().emit(roomEvent(makeRoom({ roomId: 1 })))
    h.last().emit({ type: 'mail:waiting' })
    h.last().emit(roomEvent(makeRoom({ roomId: 2, obscured: 'dark' })))
    h.last().emit(roomEvent(makeRoom({ roomId: 2 })))
    expect(h.client.getSnapshot().events.map((e) => e.previousRoom)).toEqual([
      undefined,
      undefined,
      { roomId: 1 },
      { roomId: 2, obscured: 'dark' },
    ])
  })

  it('continues seq across reconnect without clearing the log', () => {
    const h = openHarness()
    emitRooms(h, 3)
    const beforeReconnect = h.client.getSnapshot().events
    h.client.reconnect()
    h.last().fireOpen()
    emitRooms(h, 3)
    const events = h.client.getSnapshot().events
    expect(events.map((e) => e.seq)).toEqual([0, 1, 2, 3, 4, 5])
    beforeReconnect.forEach((entry, i) => expect(events[i]).toBe(entry))
  })

  it('keeps the events reference when only connection state changes', () => {
    const h = openHarness()
    emitRooms(h, 3)
    const before = h.client.getSnapshot().events
    h.client.disconnect()
    expect(h.client.getSnapshot().events).toBe(before)
    h.client.connect()
    h.last().close()
    expect(h.client.getSnapshot().events).toBe(before)
  })

  it('keeps only the latest TRANSPORT_ERROR_LIMIT errors in arrival order', () => {
    const h = openHarness()
    const validCommand = { type: 'debug:echo', text: 'x' }
    h.last().fireError()
    for (let i = 0; i < 25; i++) h.last().emitRaw('}{')
    h.client.disconnect()
    for (let i = 0; i < 24; i++) h.client.send(validCommand)

    const atLimit = h.client.getSnapshot().errors
    expect(atLimit).toHaveLength(50)
    expect(atLimit[0]?.kind).toBe('socket')

    h.client.send(validCommand)
    const errors = h.client.getSnapshot().errors
    expect(errors).toHaveLength(50)
    expect(errors.map((e) => e.kind)).toEqual([
      ...Array<string>(25).fill('parse'),
      ...Array<string>(25).fill('not-connected'),
    ])
    for (let i = 0; i < 49; i++) expect(errors[i]).toBe(atLimit[i + 1])
    // 51번째 오류는 클라이언트 안에서 만들어져 미리 잡을 참조가 없으므로, 새 객체임만 단정한다.
    expect(atLimit).not.toContain(errors[49])
  })
})

describe('WsClient 진입 전에 받은 거절의 표시', () => {
  const HELLO: ServerEvent = { type: 'system:hello', protocolVersion: PROTOCOL_VERSION }
  const LIST: ServerEvent = { type: 'session:characterList', characters: [] }
  const ENTERED: ServerEvent = { type: 'session:entered', characterId: 'c1' }
  const RESUMED: ServerEvent = { type: 'session:resumed', characterId: 'c1' }
  const REJECTED: ServerEvent = { type: 'error', code: 'rule_rejected', message: '안 됩니다.' }
  const FAILED: ServerEvent = { type: 'error', code: 'internal', message: '잠시 뒤 다시 하세요.' }

  type Harness = ReturnType<typeof makeHarness>

  /** 이벤트를 차례로 받고 마지막에 적은 항목을 돌려준다. */
  function receive(h: Harness, ...events: readonly ServerEvent[]) {
    for (const event of events) h.last().emit(event)
    return h.client.getSnapshot().events.at(-1)
  }

  it.each<[string, readonly ServerEvent[]]>([
    ['negotiating', [HELLO]],
    ['selecting', [HELLO, LIST]],
  ])('%s에서 받은 거절에 붙는다', (phase, before) => {
    const h = connectedHarness()
    receive(h, ...before)
    expect(h.client.getSnapshot().session.phase).toBe(phase)

    expect(receive(h, REJECTED)).toStrictEqual({
      seq: before.length,
      event: REJECTED,
      beforeEntry: true,
    })
  })

  it.each<[string, readonly ServerEvent[]]>([
    ['entered', [HELLO, LIST, ENTERED]],
    ['resumed', [HELLO, RESUMED]],
  ])('%s 뒤에 받은 거절에는 없다', (phase, before) => {
    const h = connectedHarness()
    receive(h, ...before)
    expect(h.client.getSnapshot().session.phase).toBe(phase)

    expect(receive(h, REJECTED)).toStrictEqual({ seq: before.length, event: REJECTED })
  })

  it('거절이 아닌 오류와 다른 이벤트에는 진입 전에 받아도 없다', () => {
    const h = connectedHarness()
    receive(h, HELLO, FAILED, LIST, FAILED, { type: 'mail:waiting' })

    const { events } = h.client.getSnapshot()
    expect(events).toHaveLength(5)
    for (const logged of events) expect(logged).not.toHaveProperty('beforeEntry')
  })

  it.each<[string, readonly ServerEvent[], ServerEvent]>([
    ['negotiating', [HELLO], RESUMED],
    ['selecting', [HELLO, LIST], ENTERED],
  ])('재연결한 뒤 %s에서 받은 거절에 붙고 앞서 적은 항목은 그대로다', (phase, before, enter) => {
    const h = connectedHarness()
    const inGame = receive(h, HELLO, LIST, ENTERED, REJECTED)
    h.client.reconnect()
    h.last().fireOpen()
    receive(h, ...before)
    expect(h.client.getSnapshot().session.phase).toBe(phase)

    expect(receive(h, REJECTED)).toHaveProperty('beforeEntry', true)

    const logged = h.client.getSnapshot().events
    receive(h, enter)
    const { events } = h.client.getSnapshot()
    expect(events).toHaveLength(logged.length + 1)
    logged.forEach((entry, index) => expect(events[index]).toBe(entry))
    expect(events[3]).toBe(inGame)
    expect(inGame).not.toHaveProperty('beforeEntry')
  })
})

describe('WsClient 명령 기록', () => {
  const NOTICE = { type: 'mail:waiting' } as const

  function emitNotices(h: ReturnType<typeof makeHarness>, count: number): void {
    for (let i = 0; i < count; i++) h.last().emit(NOTICE)
  }

  const commandsOf = (h: ReturnType<typeof makeHarness>) => h.client.getSnapshot().commands

  it('처음에는 비어 있고 이벤트와 이어지는 번호로 친 글을 그대로 적는다', () => {
    const h = connectedHarness()
    expect(commandsOf(h)).toEqual([])
    h.client.logCommand('  동  ')
    emitNotices(h, 1)
    h.client.logCommand('쥐 공격')
    emitNotices(h, 1)

    expect(commandsOf(h)).toEqual([
      { seq: 0, text: '  동  ' },
      { seq: 2, text: '쥐 공격' },
    ])
    expect(h.client.getSnapshot().events.map(({ seq }) => seq)).toEqual([1, 3])
  })

  it('events의 참조와 보낸 프레임을 바꾸지 않고 한 번 알린다', () => {
    const h = connectedHarness()
    emitNotices(h, 2)
    const { events, commands } = h.client.getSnapshot()
    const sent = [...h.last().sent]
    const listener = vi.fn()
    h.client.subscribe(listener)

    h.client.logCommand('동')

    expect(h.client.getSnapshot().events).toBe(events)
    expect(commandsOf(h)).not.toBe(commands)
    expect(commands).toEqual([])
    expect(h.last().sent).toEqual(sent)
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('최근 EVENT_LOG_LIMIT건만 둔다', () => {
    const h = connectedHarness()
    for (let i = 0; i <= EVENT_LOG_LIMIT; i++) h.client.logCommand(`명령 ${i}`)

    expect(commandsOf(h)).toHaveLength(EVENT_LOG_LIMIT)
    expect(commandsOf(h)[0]).toEqual({ seq: 1, text: '명령 1' })
  })

  it('이벤트가 상한에 차기 전에는 첫 이벤트보다 앞선 명령도 남긴다', () => {
    const h = connectedHarness()
    h.client.logCommand('동')
    const before = commandsOf(h)
    emitNotices(h, EVENT_LOG_LIMIT)

    expect(commandsOf(h)).toBe(before)
  })

  it('이벤트가 상한에 차서 앞이 빠지면 남은 첫 이벤트보다 앞선 명령을 뺀다', () => {
    const h = connectedHarness()
    h.client.logCommand('하나') // 0
    emitNotices(h, 1) // 1
    h.client.logCommand('둘') // 2
    emitNotices(h, 1) // 3
    h.client.logCommand('셋') // 4
    emitNotices(h, EVENT_LOG_LIMIT - 2)
    expect(commandsOf(h).map(({ text }) => text)).toEqual(['하나', '둘', '셋'])

    emitNotices(h, 1)
    expect(h.client.getSnapshot().events[0]?.seq).toBe(3)
    expect(commandsOf(h)).toEqual([{ seq: 4, text: '셋' }])
  })

  it('앞의 이벤트가 빠져도 뺄 명령이 없으면 commands의 참조를 유지한다', () => {
    const h = connectedHarness()
    emitNotices(h, EVENT_LOG_LIMIT)
    h.client.logCommand('동')
    const before = commandsOf(h)
    emitNotices(h, 1)

    expect(h.client.getSnapshot().events[0]?.seq).toBe(1)
    expect(commandsOf(h)).toBe(before)
  })

  it('클라이언트의 알림은 표지를 달아 명령과 같은 순서와 상한으로 적고 보내지 않는다', () => {
    const h = connectedHarness()
    const sent = [...h.last().sent]
    h.client.logCommand('동')
    emitNotices(h, 1)
    h.client.logNotice('편지 쓰기를 그만두었습니다.')
    expect(commandsOf(h)).toEqual([
      { seq: 0, text: '동' },
      { seq: 2, text: '편지 쓰기를 그만두었습니다.', notice: true },
    ])
    expect(h.last().sent).toEqual(sent)
    expect(h.client.getSnapshot().session.lastError).toBeNull()

    for (let i = 0; i < EVENT_LOG_LIMIT; i++) h.client.logNotice(`알림 ${i}`)
    expect(commandsOf(h)).toHaveLength(EVENT_LOG_LIMIT)
    expect(commandsOf(h)[0]?.text).toBe('알림 0')
  })

  it('처음 생긴 일의 안내는 종류를 달아 명령과 같은 순서와 상한으로 적고 보내지 않는다', () => {
    const h = connectedHarness()
    const sent = [...h.last().sent]
    emitNotices(h, 1)
    h.client.logTip('mail', '편지 안내')
    h.client.logCommand('동')
    expect(commandsOf(h)).toEqual([
      { seq: 1, text: '편지 안내', tip: 'mail' },
      { seq: 2, text: '동' },
    ])
    expect(h.last().sent).toEqual(sent)
    expect(h.client.getSnapshot().session.lastError).toBeNull()

    for (let i = 0; i < EVENT_LOG_LIMIT; i++) h.client.logTip('item', `안내 ${i}`)
    expect(commandsOf(h)).toHaveLength(EVENT_LOG_LIMIT)
    expect(commandsOf(h)[0]?.text).toBe('안내 0')
  })

  it('재연결 뒤에도 남고 번호를 이어 간다', () => {
    const h = connectedHarness()
    h.client.logCommand('동')
    const before = commandsOf(h)
    h.client.reconnect()
    h.last().fireOpen()
    expect(commandsOf(h)).toBe(before)

    emitNotices(h, 1)
    h.client.logCommand('서')
    expect(commandsOf(h).map(({ seq }) => seq)).toEqual([0, 2])
  })
})
