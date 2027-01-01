// WsClient 마지막 값(pawn-repair-buttons 스펙 §3.3) — 가치의 결과가 스냅샷의 appraisal을 바꾸고, 연결이 끊기거나
// 그 결과가 로그에서 밀려나도 남으며, 다른 캐릭터의 값은 남지 않는다.
import type { ServerEvent } from 'shared'
import { describe, expect, it } from 'vitest'

import { connectedHarness, makeHarness } from '../test/wsHarness.testutil.js'
import { EVENT_LOG_LIMIT, type WsClientSnapshot } from './wsClient.js'

const PAWN_VALUE: ServerEvent = {
  type: 'shop:result',
  action: 'value',
  item: '단검',
  amount: 50,
  valueKind: 'pawn',
  objectId: 'o1',
}
const REPAIR_VALUE: ServerEvent = {
  type: 'shop:result',
  action: 'value',
  item: '갑옷',
  amount: 70,
  valueKind: 'repair',
  objectId: 'o2',
}
const PAWN = { objectId: 'o1', kind: 'pawn', amount: 50 }
const REPAIR = { objectId: 'o2', kind: 'repair', amount: 70 }
const ECHO: ServerEvent = { type: 'debug:echo:result', text: '퐁' }

function enteredHarness() {
  const { client, last } = connectedHarness()
  const receive = (...events: readonly ServerEvent[]) => {
    for (const event of events) last().emit(event)
  }
  receive({ type: 'session:entered', characterId: 'c1' })
  return { client, last, receive, appraisal: () => client.getSnapshot().appraisal }
}

describe('WsClient 마지막 값', () => {
  it('처음에는 null이고, 가치의 결과마다 바뀐다', () => {
    expect(makeHarness().client.getSnapshot().appraisal).toBeNull()

    const { receive, appraisal } = enteredHarness()
    receive(PAWN_VALUE)
    expect(appraisal()).toEqual(PAWN)
    receive(REPAIR_VALUE)
    expect(appraisal()).toEqual(REPAIR)
  })

  it('사, 팔아, 수리의 결과와 다른 이벤트에는 참조가 그대로다', () => {
    const { receive, appraisal } = enteredHarness()
    receive(PAWN_VALUE)
    const before = appraisal()

    receive(
      { type: 'shop:result', action: 'buy', item: '단검', amount: 30 },
      { type: 'shop:result', action: 'sell', item: '단검', amount: 50 },
      { type: 'shop:result', action: 'repair', item: '단검', amount: 20 },
      ECHO,
    )

    expect(before).toEqual(PAWN)
    expect(appraisal()).toBe(before)
  })

  it('끊긴 동안과 같은 캐릭터로 재개한 뒤에도 남는다', () => {
    const { client, last, receive, appraisal } = enteredHarness()
    receive(PAWN_VALUE)
    const before = appraisal()
    expect(before).toEqual(PAWN)

    client.disconnect()
    expect(appraisal()).toBe(before)

    client.reconnect()
    last().fireOpen()
    expect(appraisal()).toBe(before)

    receive({ type: 'session:resumed', characterId: 'c1' })
    expect(appraisal()).toBe(before)
  })

  it.each<[string, ServerEvent]>([
    ['같은 캐릭터로 새로 들어오면', { type: 'session:entered', characterId: 'c1' }],
    ['다른 캐릭터로 재개하면', { type: 'session:resumed', characterId: 'c2' }],
  ])('%s 비운다', (_name, event) => {
    const { client, last, receive, appraisal } = enteredHarness()
    receive(PAWN_VALUE)
    expect(appraisal()).toEqual(PAWN)

    client.reconnect()
    last().fireOpen()
    receive(event)

    expect(appraisal()).toBeNull()
  })

  it('가치의 결과가 로그의 상한에 밀려나도 남는다', () => {
    const { client, receive, appraisal } = enteredHarness()
    receive(PAWN_VALUE, ...Array.from({ length: EVENT_LOG_LIMIT }, () => ECHO))

    expect(client.getSnapshot().events.every(({ event }) => event.type === ECHO.type)).toBe(true)
    expect(appraisal()).toEqual(PAWN)
  })

  it('이벤트를 기록한 스냅샷에 바뀐 값이 함께 있다', () => {
    const { client, receive } = enteredHarness()
    const seen: WsClientSnapshot[] = []
    client.subscribe(() => seen.push(client.getSnapshot()))

    receive(PAWN_VALUE)

    expect(seen.length).toBeGreaterThan(0)
    for (const { events, appraisal } of seen) {
      expect(events.at(-1)?.event).toEqual(PAWN_VALUE)
      expect(appraisal).toEqual(PAWN)
    }
  })
})
