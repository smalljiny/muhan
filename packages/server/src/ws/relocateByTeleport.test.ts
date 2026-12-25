import { describe, expect, it, vi } from 'vitest'
import type { Character } from 'shared'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { makeRoom, makeRoomViewSources } from '../world/roomFixtures.testutil.js'
import { projectRoomView } from '../world/roomView.js'
import type { RelocateDeps } from '../world/tryMove.js'
import { relocateByTeleport } from './relocateByTeleport.js'

/**
 * 공간이동 재배치 — 귀환 핸들러와 같은 순서(점유 이동 → 라이브 재조회 → 위치 등록 → 저장 표시 → 방 화면)를
 * 고정한다. 순서는 seam 호출을 한 배열에 모아 본다.
 */

const ME = 'char-me'
const OTHER = 'char-other'

function setup() {
  const source = makeRoom({ roomId: 500, name: '출발방', occupants: new Set([ME]) })
  const destination = makeRoom({ roomId: 700, name: '도착방', occupants: new Set([OTHER]) })
  const character = makeCharacter({ _id: ME, currentRoom: 500, gold: 10 })
  const registry = createLiveCharacterRegistry()
  registry.register({ character, inventory: [] })

  const calls: string[] = []
  /** 이동자가 지금 있는 방 — 방송·훅 시점의 점유 상태를 함께 기록한다. */
  const where = (): string =>
    [source, destination]
      .filter((room) => room.occupants.has(ME))
      .map((room) => room.name)
      .join('+')
  const relocate = {
    broadcastLeave: vi.fn<RelocateDeps['broadcastLeave']>((room, _actor, ctx) => {
      calls.push(`leave:${room.name}:${ctx.change}@${where()}`)
    }),
    broadcastJoin: vi.fn<RelocateDeps['broadcastJoin']>((room, _actor, ctx) => {
      calls.push(`join:${room.name}:${ctx.change}@${where()}`)
    }),
    onRoomLeft: vi.fn<RelocateDeps['onRoomLeft']>((room) => {
      calls.push(`left:${room.name}`)
    }),
    onRoomEntered: vi.fn<RelocateDeps['onRoomEntered']>((room) => {
      calls.push(`entered:${room.name}`)
    }),
  }
  const register = vi.fn<typeof registry.register>((live) => {
    calls.push(`register:${String(live.character.currentRoom)}`)
    registry.register(live)
  })
  const markCharacterDirty = vi.fn<(id: string, character: Character) => void>((id) => {
    calls.push(`dirty:${id}`)
  })
  const deps = {
    ...makeRoomViewSources(),
    liveRegistry: { get: registry.get.bind(registry), register },
    markCharacterDirty,
    spellWorld: { relocate },
  }
  const documentOf = (): Character | undefined => registry.get(ME)?.character
  return { source, destination, character, registry, calls, relocate, deps, documentOf }
}

describe('relocateByTeleport', () => {
  it('점유를 옮기고 위치를 등록한 뒤 저장 표시 1회와 도착 방 화면을 돌려준다', () => {
    const h = setup()

    const event = relocateByTeleport(h.deps, ME, h.source, h.destination)

    expect(h.calls).toEqual([
      'leave:출발방:exited@출발방',
      'left:출발방',
      'join:도착방:entered@도착방',
      'entered:도착방',
      'register:700',
      `dirty:${ME}`,
    ])
    expect([...h.source.occupants]).toEqual([])
    expect([...h.destination.occupants]).toEqual([OTHER, ME])
    expect(event).toEqual({ type: 'world:room', ...projectRoomView(h.destination, h.deps, ME) })
  })

  it('이전 문서 객체는 두고 새 문서를 등록하며 같은 문서를 저장 표시한다', () => {
    const h = setup()

    relocateByTeleport(h.deps, ME, h.source, h.destination)

    expect(h.character.currentRoom).toBe(500)
    expect(h.documentOf()).toEqual({ ...h.character, currentRoom: 700 })
    expect(h.deps.markCharacterDirty).toHaveBeenCalledExactlyOnceWith(ME, h.documentOf())
  })

  it('재배치 훅이 라이브 엔트리를 바꾸면 바뀐 엔트리 위에 위치를 쓴다', () => {
    const h = setup()
    h.relocate.onRoomEntered.mockImplementation(() => {
      h.registry.register({ character: { ...h.character, gold: 99 }, inventory: [] })
    })

    relocateByTeleport(h.deps, ME, h.source, h.destination)

    expect(h.documentOf()).toMatchObject({ gold: 99, currentRoom: 700 })
  })

  it('재조회에 실패하면 등록·저장 표시 없이 undefined다', () => {
    const h = setup()
    h.relocate.onRoomEntered.mockImplementation(() => {
      h.registry.remove(ME)
    })

    expect(relocateByTeleport(h.deps, ME, h.source, h.destination)).toBeUndefined()
    // 점유 이동은 이미 끝났고 되돌리지 않는다(귀환과 같은 한계).
    expect(h.destination.occupants.has(ME)).toBe(true)
    expect(h.deps.liveRegistry.register).not.toHaveBeenCalled()
    expect(h.deps.markCharacterDirty).not.toHaveBeenCalled()
  })

  it('목적지가 출발 방이어도 같은 순서로 다시 들어간다', () => {
    const h = setup()

    const event = relocateByTeleport(h.deps, ME, h.source, h.source)

    expect(h.calls).toEqual([
      'leave:출발방:exited@출발방',
      'left:출발방',
      'join:출발방:entered@출발방',
      'entered:출발방',
      'register:500',
      `dirty:${ME}`,
    ])
    expect(event).toMatchObject({ type: 'world:room', name: '출발방' })
  })
})
