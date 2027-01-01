import { describe, it, expect, vi } from 'vitest'
import type { Character, ClientCommand, ServerEvent } from 'shared'
import { DirtyTracker } from '../../save/dirtyTracker.js'
import {
  createLiveCharacterRegistry,
  type LiveCharacterRegistry,
} from '../../world/liveCharacterRegistry.js'
import {
  createMarkCharacterDirty,
  type MarkCharacterDirty,
} from '../../world/markCharacterDirty.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { normalizeHandlerEvents } from '../router.js'
import { createTitleDescriptionHandler } from './titleDescription.js'

/**
 * 칭호·묘사의 영속 순서(스펙 §3.5) — 실제 `DirtyTracker`로 본다. 라이브 교체(register) 다음 캐릭터
 * 문서를 한 번 마킹하고, 물건 문서는 마킹하지 않는다.
 */

const ACTOR_ID = 'char-title'

function tracked(command: ClientCommand, stored: Partial<Character>) {
  const registry = createLiveCharacterRegistry()
  registry.register({ character: makeCharacter({ _id: ACTOR_ID, ...stored }), inventory: [] })
  const tracker = new DirtyTracker()
  const characterDirty = createMarkCharacterDirty((c, i, s) => tracker.markDirty(c, i, s))
  const markCharacterDirty = vi.fn<MarkCharacterDirty>((id, doc) => characterDirty(id, doc))
  const register = vi.fn<LiveCharacterRegistry['register']>((live) => registry.register(live))
  const handler = createTitleDescriptionHandler({
    liveRegistry: { get: (id) => registry.get(id), register },
    markCharacterDirty,
    now: () => 1000,
    combatRegistry: { get: () => undefined },
  })
  const events: readonly ServerEvent[] = normalizeHandlerEvents(
    handler(command, { accountId: 'a-1', characterId: ACTOR_ID }),
  )
  return { tracker, register, markCharacterDirty, events }
}

describe.each<[string, ClientCommand, Partial<Character>, Partial<Character>]>([
  ['칭호', { type: 'character:setTitle', title: '검객' }, {}, { title: '검객' }],
  ['칭호삭제', { type: 'character:clearTitle' }, { title: '검객' }, { title: '' }],
  [
    '묘사',
    { type: 'character:setDescription', description: '웃으며' },
    {},
    { description: '웃으며 ' },
  ],
])('%s 마킹 순서 — register 다음 캐릭터 문서 1회', (_label, command, stored, saved) => {
  it('register 다음에 같은 문서를 1회 마킹한다', () => {
    const { register, markCharacterDirty } = tracked(command, stored)

    expect(register).toHaveBeenCalledTimes(1)
    expect(markCharacterDirty).toHaveBeenCalledTimes(1)
    const registerOrder = register.mock.invocationCallOrder[0] ?? Infinity
    const markOrder = markCharacterDirty.mock.invocationCallOrder[0] ?? -Infinity
    expect(registerOrder).toBeLessThan(markOrder)
    expect(markCharacterDirty.mock.calls[0]?.[1]).toBe(register.mock.calls[0]?.[0].character)
  })

  it('실 DirtyTracker에는 캐릭터 키 하나뿐이고 스냅샷이 새 값을 담는다', () => {
    const { tracker } = tracked(command, stored)

    const entries = tracker.checkout()
    expect(entries.map((entry) => `${entry.collection}:${entry.id}`)).toEqual([
      `characters:${ACTOR_ID}`,
    ])
    expect(entries[0]?.snapshot).toMatchObject(saved)
  })
})

describe('상태를 바꾸지 않는 갈래', () => {
  it.each<[string, ClientCommand, string]>([
    ['칭호 보기', { type: 'character:showTitle' }, 'character:title'],
    ['칭호 없는 칭호삭제', { type: 'character:clearTitle' }, 'error'],
  ])('%s는 아무 키도 마킹하지 않는다', (_label, command, eventType) => {
    const { tracker, register, events } = tracked(command, {})

    expect(events.map((event) => event.type)).toEqual([eventType])
    expect(register).not.toHaveBeenCalled()
    expect(tracker.checkout()).toEqual([])
  })
})
