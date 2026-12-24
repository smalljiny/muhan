// WsClient 배운 주문 상태 — 스냅샷의 knownSpells가 받은 목록을 따르고, 남의 목록을 남기지 않는다.
import type { ServerEvent } from 'shared'
import { describe, expect, it } from 'vitest'

import { BOLT, HEAL, spellsEvent } from '../test/spellFixtures.testutil.js'
import { connectedHarness } from '../test/wsHarness.testutil.js'
import type { WsClientSnapshot } from './wsClient.js'

const entered = (characterId: string): ServerEvent => ({ type: 'session:entered', characterId })
const resumed = (characterId: string): ServerEvent => ({ type: 'session:resumed', characterId })

function openClient() {
  const { client, last } = connectedHarness()
  const receive = (...events: readonly ServerEvent[]) => {
    for (const event of events) last().emit(event)
  }
  const knownSpells = () => client.getSnapshot().knownSpells
  return { client, receive, knownSpells }
}

describe('WsClient 배운 주문', () => {
  it('받기 전에는 null이고, 받으면 그 목록이다', () => {
    const { receive, knownSpells } = openClient()
    expect(knownSpells()).toBeNull()

    receive(entered('c1'))
    expect(knownSpells()).toBeNull()

    receive(spellsEvent(HEAL))
    expect(knownSpells()).toEqual([HEAL])
  })

  it('새 목록을 받으면 통째로 바뀐다', () => {
    const { receive, knownSpells } = openClient()
    receive(entered('c1'), spellsEvent(HEAL), spellsEvent(BOLT, HEAL))
    expect(knownSpells()).toEqual([BOLT, HEAL])

    receive(spellsEvent())
    expect(knownSpells()).toEqual([])
  })

  it('캐릭터로 들어가면 새 목록을 받을 때까지 null이다', () => {
    const { receive, knownSpells } = openClient()
    receive(entered('c1'), spellsEvent(HEAL))
    expect(knownSpells()).toEqual([HEAL])

    receive(entered('c2'))
    expect(knownSpells()).toBeNull()
  })

  it('끊겼다가 같은 캐릭터로 재개하면 남는다', () => {
    const { client, receive, knownSpells } = openClient()
    receive(entered('c1'), spellsEvent(HEAL))
    const before = knownSpells()

    client.reconnect()
    expect(knownSpells()).toBe(before)
    receive(resumed('c1'))

    expect(before).toEqual([HEAL])
    expect(knownSpells()).toBe(before)
  })

  it('끊겼다가 다른 캐릭터로 재개하면 null이다', () => {
    const { client, receive, knownSpells } = openClient()
    receive(entered('c1'), spellsEvent(HEAL))
    expect(knownSpells()).toEqual([HEAL])

    client.reconnect()
    receive(resumed('c2'))

    expect(knownSpells()).toBeNull()
  })

  it('이벤트를 기록한 스냅샷에 바뀐 목록이 함께 있다', () => {
    const { client, receive } = openClient()
    const seen: WsClientSnapshot[] = []
    client.subscribe(() => seen.push(client.getSnapshot()))

    receive(spellsEvent(HEAL))

    expect(seen.length).toBeGreaterThan(0)
    for (const { events, knownSpells } of seen) {
      expect(events.at(-1)?.event).toEqual(spellsEvent(HEAL))
      expect(knownSpells).toEqual([HEAL])
    }
  })
})
