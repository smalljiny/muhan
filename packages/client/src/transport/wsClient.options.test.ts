// WsClient 설정 상태 — 스냅샷의 지금 설정과, 설정 목록을 받을 때 로그에 적어 두는 그리는 방법.
import type { ServerEvent } from 'shared'
import { describe, expect, it } from 'vitest'

import { makeHarness } from '../test/wsHarness.testutil.js'
import type { OptionsState } from './optionsState.js'
import { EVENT_LOG_LIMIT, type WsClientSnapshot } from './wsClient.js'

const OPTIONS: OptionsState = {
  tells: true,
  broadcast: true,
  cheer: true,
  wimpy: null,
  familyRecall: false,
}
const listed = (patch: Partial<OptionsState> = {}): ServerEvent => ({
  type: 'character:options',
  ...OPTIONS,
  ...patch,
})
const RECALL_SET: ServerEvent = {
  type: 'character:optionSet',
  option: 'familyRecall',
  outcome: 'set',
}
const ECHO: ServerEvent = { type: 'debug:echo:result', text: '퐁' }

function openClient() {
  const { client, last } = makeHarness()
  client.connect()
  last().fireOpen()
  const receive = (...events: readonly ServerEvent[]) => {
    for (const event of events) last().emit(event)
  }
  const options = () => client.getSnapshot().options
  const displays = () =>
    client
      .getSnapshot()
      .events.flatMap(({ event, optionsDisplay }) =>
        event.type === 'character:options' ? [optionsDisplay] : [],
      )
  return { client, receive, options, displays }
}

describe('WsClient 지금 설정', () => {
  it('처음에는 null이고, 받은 목록에서 type을 뺀 것으로 바뀐다', () => {
    const { receive, options } = openClient()
    expect(options()).toBeNull()

    receive(listed({ wimpy: 50 }))

    expect(options()).toEqual({ ...OPTIONS, wimpy: 50 })
  })

  it('해제는 아는 값만 바꾼다', () => {
    const { receive, options } = openClient()
    receive({ type: 'character:optionCleared', option: 'wimpy' })
    expect(options()).toBeNull()

    receive(listed({ wimpy: 50 }), { type: 'character:optionCleared', option: 'wimpy' })
    expect(options()).toEqual(OPTIONS)
  })

  it('캐릭터로 들어가면 null이고, 연결이 끊겨 재개하면 남는다', () => {
    const { client, receive, options } = openClient()
    receive({ type: 'session:entered', characterId: 'c1' }, listed())
    const before = options()

    client.reconnect()
    receive({ type: 'session:resumed', characterId: 'c1' })
    expect(options()).toBe(before)
    expect(before).not.toBeNull()

    receive({ type: 'session:entered', characterId: 'c2' })
    expect(options()).toBeNull()
  })

  it('다시 이은 뒤 끊겨 있던 다른 캐릭터로 재개하면 null이다', () => {
    const { client, receive, options } = openClient()
    receive({ type: 'session:entered', characterId: 'c1' }, listed())

    client.reconnect()
    receive({ type: 'session:resumed', characterId: 'c2' })

    expect(options()).toBeNull()
  })

  it('이벤트를 기록한 스냅샷에 바뀐 값이 함께 있다', () => {
    const { client, receive } = openClient()
    receive(listed())
    const seen: WsClientSnapshot[] = []
    client.subscribe(() => seen.push(client.getSnapshot()))

    receive(listed({ tells: false }))

    expect(seen.length).toBeGreaterThan(0)
    for (const { events, options } of seen) {
      expect(events.at(-1)?.event).toEqual(listed({ tells: false }))
      expect(options?.tells).toBe(false)
    }
  })
})

describe('WsClient 설정 목록을 그리는 방법', () => {
  it('받을 때의 앞의 값으로 정해 이벤트에 적는다', () => {
    const { receive, displays } = openClient()

    receive(listed(), listed({ wimpy: 50 }), listed({ wimpy: 50 }))

    expect(displays()).toEqual([
      { kind: 'table' },
      { kind: 'changed', keys: ['wimpy'] },
      { kind: 'table' },
    ])
  })

  it('설정 결과 바로 뒤의 목록은 숨기되 값은 바꾼다', () => {
    const { receive, options, displays } = openClient()

    receive(listed(), RECALL_SET, listed({ familyRecall: true }))
    expect(displays()).toEqual([{ kind: 'table' }, { kind: 'hidden' }])
    expect(options()?.familyRecall).toBe(true)

    receive(listed({ familyRecall: true }))
    expect(displays().at(-1)).toEqual({ kind: 'table' })
  })

  it('해제로 바뀐 값과 같은 목록은 표다', () => {
    const { receive, displays } = openClient()

    receive(listed({ wimpy: 50 }), { type: 'character:optionCleared', option: 'wimpy' }, listed())

    expect(displays()).toEqual([{ kind: 'table' }, { kind: 'table' }])
  })

  it('다른 캐릭터로 들어온 뒤의 첫 목록은 값이 달라도 표다', () => {
    const { receive, displays } = openClient()

    receive(listed(), { type: 'session:entered', characterId: 'c2' }, listed({ tells: false }))

    expect(displays()).toEqual([{ kind: 'table' }, { kind: 'table' }])
  })

  it('앞의 이벤트가 상한으로 빠져도 적어 둔 것이 남는다', () => {
    const { client, receive, displays } = openClient()
    receive(listed(), listed({ tells: false }))

    receive(...Array.from({ length: EVENT_LOG_LIMIT - 1 }, () => ECHO))

    expect(client.getSnapshot().events).toHaveLength(EVENT_LOG_LIMIT)
    expect(displays()).toEqual([{ kind: 'changed', keys: ['tells'] }])
  })

  it('다른 이벤트에는 적지 않는다', () => {
    const { client, receive } = openClient()
    receive(ECHO, RECALL_SET)
    for (const logged of client.getSnapshot().events) {
      expect(logged).not.toHaveProperty('optionsDisplay')
    }
  })
})
