// WsClient 줄임말 표 상태 — 진입·재개 직후 alias:list{sync}를 한 번 보내고 표를 비우며,
// alias:table마다 snapshot.aliases를 entries로 통째로 교체함을 검증한다(command-aliases D3).
import { describe, it, expect } from 'vitest'
import type { ServerEvent } from 'shared'
import {
  connectedHarness,
  makeHarness,
  sentFrames,
  type FakeSocket,
} from '../test/wsHarness.testutil.js'

const SYNC = { type: 'alias:list', purpose: 'sync' }
const ENTRIES = [
  { name: 'ㄱ', body: '북' },
  { name: '공격', body: '$1 때려' },
]

function syncFrames(s: FakeSocket): unknown[] {
  return sentFrames(s).filter((frame) => (frame as { type?: unknown }).type === 'alias:list')
}

function table(reason: 'sync' | 'list' | 'set' | 'deleted', entries = ENTRIES): ServerEvent {
  return { type: 'alias:table', reason, entries }
}

describe('WsClient alias table state', () => {
  it('starts with an empty alias table', () => {
    const { client } = makeHarness()
    expect(client.getSnapshot().aliases).toEqual([])
  })

  it.each([
    ['session:entered', { type: 'session:entered', characterId: 'c1' }],
    ['session:resumed', { type: 'session:resumed', characterId: 'c1' }],
  ] as const)('sends exactly one alias:list sync after %s', (_label, event) => {
    const { client, last } = connectedHarness()
    last().emit(event)
    expect(syncFrames(last())).toEqual([SYNC])
    expect(client.getSnapshot().aliases).toEqual([])
  })

  it.each(['sync', 'list', 'set', 'deleted'] as const)(
    'replaces aliases with a new array on alias:table{%s}',
    (reason) => {
      const { client, last } = connectedHarness()
      last().emit({ type: 'session:entered', characterId: 'c1' })
      const event = table(reason)
      last().emit(event)
      const aliases = client.getSnapshot().aliases
      expect(aliases).toEqual(ENTRIES)
      expect(aliases).not.toBe((event as { entries: unknown }).entries)
    },
  )

  it('replaces a non-empty table with an empty one', () => {
    const { client, last } = connectedHarness()
    last().emit(table('list'))
    last().emit(table('deleted', []))
    expect(client.getSnapshot().aliases).toEqual([])
  })

  it.each([
    ['session:entered', { type: 'session:entered', characterId: 'c2' }],
    ['session:resumed', { type: 'session:resumed', characterId: 'c2' }],
  ] as const)('clears the previous table on %s before the sync reply', (_label, event) => {
    const { client, last } = connectedHarness()
    last().emit({ type: 'session:entered', characterId: 'c1' })
    last().emit(table('sync'))
    expect(client.getSnapshot().aliases).toEqual(ENTRIES)
    last().emit(event)
    expect(client.getSnapshot().aliases).toEqual([])
    expect(syncFrames(last())).toEqual([SYNC, SYNC])
  })

  it('does not send sync on session:characterList or session:prompt', () => {
    const { client, last } = connectedHarness()
    last().emit({ type: 'session:characterList', characters: [] })
    last().emit({ type: 'session:prompt', promptId: 'p1', kind: 'selectCharacter' })
    // 두 이벤트가 스키마 검증을 통과해 실제로 처리됐는지 먼저 확인한다(버려져서 헛통과하지 않게).
    expect(client.getSnapshot().events.map((e) => e.event.type)).toEqual(
      expect.arrayContaining(['session:characterList', 'session:prompt']),
    )
    expect(syncFrames(last())).toEqual([])
  })
})
