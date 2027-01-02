// WsClient 싸움 상태 — 스냅샷의 combat이 마지막 값을 따르고, 끊기면 모르는 상태로 돌아간다.
import type { ServerEvent } from 'shared'
import { describe, expect, it } from 'vitest'

import { connectedHarness } from '../test/wsHarness.testutil.js'
import type { WsClientSnapshot } from './wsClient.js'

const entered = (characterId: string): ServerEvent => ({ type: 'session:entered', characterId })
const resumed = (characterId: string): ServerEvent => ({ type: 'session:resumed', characterId })
const FIGHTING: ServerEvent = { type: 'combat:state', fighting: true, opponentIds: ['m1'] }
const PEACE: ServerEvent = { type: 'combat:state', fighting: false, opponentIds: [] }

function openClient() {
  const { client, last } = connectedHarness()
  const receive = (...events: readonly ServerEvent[]) => {
    for (const event of events) last().emit(event)
  }
  const combat = () => client.getSnapshot().combat
  return { client, last, receive, combat }
}

describe('WsClient 싸움 상태', () => {
  it('받기 전에는 null이고, 받으면 마지막 값이다', () => {
    const { receive, combat } = openClient()
    expect(combat()).toBeNull()

    receive(entered('c1'), FIGHTING)
    expect(combat()).toEqual({ fighting: true, opponentIds: ['m1'] })

    receive(PEACE)
    expect(combat()).toEqual({ fighting: false, opponentIds: [] })
  })

  it('같은 값을 다시 받으면 앞의 객체다', () => {
    const { receive, combat } = openClient()
    receive(entered('c1'), FIGHTING)
    const before = combat()

    receive(FIGHTING)

    expect(before).not.toBeNull()
    expect(combat()).toBe(before)
  })

  it('연결이 끊기면 null이고, 끊김을 알린 스냅샷에 남은 값이 없다', () => {
    const { client, last, receive, combat } = openClient()
    receive(entered('c1'), FIGHTING)
    expect(combat()).not.toBeNull()
    const seen: WsClientSnapshot[] = []
    client.subscribe(() => seen.push(client.getSnapshot()))

    last().close()

    const disconnected = seen.filter(({ status }) => status === 'disconnected')
    expect(disconnected.length).toBeGreaterThan(0)
    for (const snapshot of disconnected) expect(snapshot.combat).toBeNull()
  })

  it('다시 이어지면 새 값을 받을 때까지 null이다', () => {
    const { client, receive, combat } = openClient()
    receive(entered('c1'), FIGHTING)
    expect(combat()).not.toBeNull()

    client.reconnect()
    receive(resumed('c1'))
    expect(combat()).toBeNull()

    receive(FIGHTING)
    expect(combat()).toEqual({ fighting: true, opponentIds: ['m1'] })
  })

  it('다른 캐릭터로 들어가면 null이다', () => {
    const { receive, combat } = openClient()
    receive(entered('c1'), FIGHTING)
    expect(combat()).not.toBeNull()

    receive(entered('c2'))
    expect(combat()).toBeNull()
  })

  it('이벤트를 기록한 스냅샷에 바뀐 값이 함께 있다', () => {
    const { client, receive } = openClient()
    const seen: WsClientSnapshot[] = []
    client.subscribe(() => seen.push(client.getSnapshot()))

    receive(FIGHTING)

    expect(seen.length).toBeGreaterThan(0)
    for (const { events, combat } of seen) {
      expect(events.at(-1)?.event).toEqual(FIGHTING)
      expect(combat).toEqual({ fighting: true, opponentIds: ['m1'] })
    }
  })
})
