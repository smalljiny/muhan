// WsClient stats 상태 — character:stats 스냅샷이 snapshot.stats를 통째로 교체하고,
// 다른 이벤트·재연결로는 바뀌지 않으며, 다른 캐릭터의 값이 남지 않음을 검증한다.
// 끊긴 때부터 새 값을 받을 때까지 statsStale이 참인지도 본다.
import { describe, it, expect } from 'vitest'
import type { ServerEvent } from 'shared'
import { makeRoom, roomEvent } from '../test/roomFixtures.testutil.js'
import { makeStats, statsEvent } from '../test/statsFixtures.testutil.js'
import { connectedHarness, makeHarness } from '../test/wsHarness.testutil.js'
import type { WsClientSnapshot } from './wsClient.js'

const STATS_A = makeStats()

// 모든 필드가 STATS_A와 다르다 — 얕은 병합·누적 버그가 남긴 값이 드러나게 한다.
const STATS_B = makeStats({
  hpCurrent: 7,
  hpMax: 40,
  mpCurrent: 0,
  mpMax: 12,
  experience: 250,
  level: 3,
  stats: [16, 18, 12, 10, 9],
  gold: 537,
  class: 2,
  name: '가람',
  title: '{빨}용사',
})

const PROGRESS_TRAINED: ServerEvent = {
  type: 'progress:trained',
  level: 3,
  levelsGained: 1,
  experience: 0,
  gold: 10,
  hpCurrent: 30,
  mpCurrent: 8,
  stats: [11, 11, 12, 13, 14],
  prestige: 'none',
}

const ITEM_GOT_GOLD: ServerEvent = {
  type: 'item:gotGold',
  name: '금화',
  amount: 87,
  gold: 137,
}

describe('WsClient stats state', () => {
  it('starts with stats null', () => {
    const { client } = makeHarness()
    expect(client.getSnapshot().stats).toBeNull()
  })

  it('replaces stats with the character:stats payload without type', () => {
    const { client, last } = connectedHarness()
    last().emit(statsEvent(STATS_A))
    // toEqual은 잉여 속성에서 실패한다 — type이 새어 들어오면 여기서 잡힌다.
    expect(client.getSnapshot().stats).toEqual(STATS_A)
    last().emit(statsEvent(STATS_B))
    expect(client.getSnapshot().stats).toEqual(STATS_B)
  })

  it('keeps the stats reference on non-stats events', () => {
    const { client, last } = connectedHarness()
    last().emit(statsEvent(STATS_A))
    const before = client.getSnapshot().stats
    last().emit(roomEvent(makeRoom()))
    last().emit(PROGRESS_TRAINED)
    last().emit(ITEM_GOT_GOLD)
    // 패널 상태의 출처는 character:stats 하나다 — 다른 이벤트의 금화·능력치로 고치지 않는다.
    expect(client.getSnapshot().stats).toBe(before)
    // 이벤트 기록은 그대로 된다.
    expect(client.getSnapshot().events.map((e) => e.event.type)).toEqual([
      'character:stats',
      'world:room',
      'progress:trained',
      'item:gotGold',
    ])
  })

  it('keeps stats across disconnect and reconnect until the next character:stats', () => {
    const { client, last } = connectedHarness()
    last().emit(statsEvent(STATS_A))
    const before = client.getSnapshot().stats
    client.disconnect()
    expect(client.getSnapshot().stats).toBe(before)
    client.reconnect()
    last().fireOpen()
    expect(client.getSnapshot().stats).toBe(before)
    last().emit(statsEvent(STATS_B))
    expect(client.getSnapshot().stats).toEqual(STATS_B)
  })

  it('session:entered에서 비운다', () => {
    const { client, last } = connectedHarness()
    last().emit({ type: 'session:entered', characterId: 'c1' })
    last().emit(statsEvent(STATS_A))
    last().emit({ type: 'session:entered', characterId: 'c1' })
    expect(client.getSnapshot().stats).toBeNull()
  })

  it('session:resumed는 같은 캐릭터면 두고 다른 캐릭터면 비운다', () => {
    const { client, last } = connectedHarness()
    last().emit({ type: 'session:entered', characterId: 'c1' })
    last().emit(statsEvent(STATS_A))
    const before = client.getSnapshot().stats
    last().emit({ type: 'session:resumed', characterId: 'c1' })
    expect(client.getSnapshot().stats).toBe(before)
    last().emit({ type: 'session:resumed', characterId: 'c2' })
    expect(client.getSnapshot().stats).toBeNull()
  })
})

describe('WsClient statsStale', () => {
  function enteredHarness() {
    const harness = connectedHarness()
    harness.last().emit({ type: 'session:entered', characterId: 'c1' })
    harness.last().emit(statsEvent(STATS_A))
    return harness
  }

  it('처음과 연결된 동안에는 거짓이다', () => {
    const { client } = makeHarness()
    expect(client.getSnapshot().statsStale).toBe(false)
    expect(enteredHarness().client.getSnapshot().statsStale).toBe(false)
  })

  it.each([
    ['스스로 끊으면', ({ client }: ReturnType<typeof enteredHarness>) => client.disconnect()],
    ['서버가 닫으면', ({ last }: ReturnType<typeof enteredHarness>) => last().close()],
  ])('%s 참이 되고 값은 그대로다', (_name, cut) => {
    const harness = enteredHarness()
    const before = harness.client.getSnapshot().stats
    cut(harness)
    expect(harness.client.getSnapshot().statsStale).toBe(true)
    expect(harness.client.getSnapshot().stats).toBe(before)
  })

  it('같은 캐릭터로 재개해도 새 character:stats를 받을 때까지 참이다', () => {
    const { client, last } = enteredHarness()
    const before = client.getSnapshot().stats
    client.disconnect()
    client.reconnect()
    last().fireOpen()
    last().emit({ type: 'session:resumed', characterId: 'c1' })
    last().emit(roomEvent(makeRoom()))
    last().emit(PROGRESS_TRAINED)
    last().emit(ITEM_GOT_GOLD)
    expect(client.getSnapshot().statsStale).toBe(true)
    expect(client.getSnapshot().stats).toBe(before)

    last().emit(statsEvent(STATS_B))
    expect(client.getSnapshot().statsStale).toBe(false)
    last().emit(PROGRESS_TRAINED)
    expect(client.getSnapshot().statsStale).toBe(false)
  })

  it('구독자가 끊긴 상태와 새 값을 처음 본 스냅샷에서 이미 바뀌어 있다', () => {
    const { client, last } = enteredHarness()
    const seen: WsClientSnapshot[] = []
    client.subscribe(() => seen.push(client.getSnapshot()))

    last().close()
    expect(seen.find(({ status }) => status === 'disconnected')?.statsStale).toBe(true)

    client.reconnect()
    last().fireOpen()
    last().emit({ type: 'session:resumed', characterId: 'c1' })
    last().emit(statsEvent(STATS_B))
    expect(seen.find(({ stats }) => stats?.hpCurrent === STATS_B.hpCurrent)?.statsStale).toBe(false)
  })
})
