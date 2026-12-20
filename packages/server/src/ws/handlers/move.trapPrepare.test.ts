import { describe, it, expect, vi } from 'vitest'
import type { Character, RoomNode } from 'shared'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { createMarkCharacterDirty } from '../../world/markCharacterDirty.js'
import { makeExitTo } from '../../world/roomFixtures.testutil.js'
import { actor, makeHandler, makeLive, makeRoom, ROOM_200_ARRIVAL_EVENT } from './move.testutil.js'

// ── 도착 방 함정 번호에 따른 경계 해제 (D8) ─────────────────────────────────────

describe('createMoveHandler — 도착 방 경계 해제(D8)', () => {
  const PREPARING = { active: true, readyAt: 15 } as const

  // Map 레지스트리 — register가 엔트리를 교체하는 경로를 그대로 탄다. get·register는 spy다.
  function setupPrepare(options: {
    readonly dest?: Partial<RoomNode>
    readonly trapPrepare?: Character['trapPrepare']
  }) {
    const dest = makeRoom(200, [makeExitTo('서', 100)], [], options.dest)
    const source = makeRoom(100, [makeExitTo('동', 200)], ['me'])
    const base = makeLive(100)
    const start: LiveCharacter =
      options.trapPrepare === undefined
        ? base
        : { ...base, character: { ...base.character, trapPrepare: options.trapPrepare } }
    const entries = new Map<string, LiveCharacter>([['me', start]])
    const liveRegistry = {
      get: vi.fn((id: string) => entries.get(id)),
      register: vi.fn((entry: LiveCharacter) => {
        entries.set(entry.character._id, entry)
      }),
    }
    const markDirty = vi.fn()
    const markCharacterDirty = vi.fn(createMarkCharacterDirty(markDirty))
    const { handler } = makeHandler([source, dest], { liveRegistry, markCharacterDirty })
    const doc = (): Character => {
      const entry = entries.get('me')
      if (entry === undefined) throw new Error('라이브 엔트리 없음')
      return entry.character
    }
    const snapshot = () => markDirty.mock.calls.at(-1)?.[2] as Character | undefined
    return { handler, liveRegistry, markCharacterDirty, doc, snapshot }
  }

  it('경계 중 trap 0 방에 도착하면 active만 꺼지고 readyAt은 그대로다(라이브·스냅샷 모두)', () => {
    const h = setupPrepare({ dest: { trap: 0 }, trapPrepare: PREPARING })

    expect(h.handler({ type: 'world:move', direction: '동' }, actor)).toEqual(
      ROOM_200_ARRIVAL_EVENT,
    )

    expect(h.doc()).toMatchObject({ currentRoom: 200, trapPrepare: { active: false, readyAt: 15 } })
    expect(h.liveRegistry.register).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty.mock.calls[0]?.[1]).toBe(h.doc())
    expect(h.snapshot()).toMatchObject({
      currentRoom: 200,
      trapPrepare: { active: false, readyAt: 15 },
    })
  })

  it('trap 1~7 방(예: 7)과 trap 필드 없는 리터럴 방도 해제한다', () => {
    const seven = setupPrepare({ dest: { trap: 7 }, trapPrepare: PREPARING })
    seven.handler({ type: 'world:move', direction: '동' }, actor)
    expect(seven.doc().trapPrepare).toEqual({ active: false, readyAt: 15 })

    const literal = setupPrepare({ trapPrepare: PREPARING })
    literal.handler({ type: 'world:move', direction: '동' }, actor)
    expect(literal.doc().trapPrepare).toEqual({ active: false, readyAt: 15 })
  })

  it('trap 49(정의 없는 값) 방에 도착하면 경계를 유지하고 register 없이 1회 마킹한다', () => {
    const h = setupPrepare({ dest: { trap: 49 }, trapPrepare: PREPARING })

    h.handler({ type: 'world:move', direction: '동' }, actor)

    expect(h.doc()).toMatchObject({ currentRoom: 200, trapPrepare: PREPARING })
    expect(h.liveRegistry.register).not.toHaveBeenCalled()
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(h.snapshot()?.trapPrepare).toEqual(PREPARING)
  })

  it('경계 없는 캐릭터는 trap 0 방에 도착해도 register를 부르지 않고 1회 마킹한다', () => {
    const off = setupPrepare({ dest: { trap: 0 } })
    off.handler({ type: 'world:move', direction: '동' }, actor)
    expect(off.liveRegistry.register).not.toHaveBeenCalled()
    expect(off.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(off.doc().trapPrepare).toBeUndefined()

    const inactive = setupPrepare({
      dest: { trap: 0 },
      trapPrepare: { active: false, readyAt: 15 },
    })
    inactive.handler({ type: 'world:move', direction: '동' }, actor)
    expect(inactive.liveRegistry.register).not.toHaveBeenCalled()
    expect(inactive.markCharacterDirty).toHaveBeenCalledTimes(1)
  })

  it('거부(목적지 레벨)면 경계를 유지하고 register·마킹이 없다', () => {
    const h = setupPrepare({ dest: { trap: 0, lolevel: 50 }, trapPrepare: PREPARING })

    const event = h.handler({ type: 'world:move', direction: '동', id: 'p1' }, actor)

    expect(event).toMatchObject({ type: 'error', code: 'rule_rejected', correlationId: 'p1' })
    expect(h.doc()).toMatchObject({ currentRoom: 100, trapPrepare: PREPARING })
    expect(h.liveRegistry.register).not.toHaveBeenCalled()
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
  })
})
