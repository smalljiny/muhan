import { describe, it, expect, vi } from 'vitest'
import type { Character } from 'shared'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import {
  createLiveCharacterRegistry,
  type LiveCharacter,
  type LiveCharacterRegistry,
} from '../world/liveCharacterRegistry.js'
import { commitLiveCharacter } from './commitLiveCharacter.js'

/** 문서만 바뀐 캐릭터 확정 — 라이브 register → 마킹. 레지스트리는 실물을 감싸 호출 순서를 기록한다. */

const ID = 'char-commit-live'

function setup() {
  const calls: string[] = []
  const realLive = createLiveCharacterRegistry()
  const liveRegistry: Pick<LiveCharacterRegistry, 'register'> = {
    register: vi.fn((live: LiveCharacter) => {
      calls.push('live.register')
      realLive.register(live)
    }),
  }
  const markCharacterDirty = vi.fn((_id: string, _character: Character) => {
    calls.push('mark')
  })
  return { deps: { liveRegistry, markCharacterDirty }, calls, realLive, markCharacterDirty }
}

describe('commitLiveCharacter', () => {
  it('register → 마킹 순서로 한 번씩만 부르고 둘 다 결과 문서를 받는다', () => {
    const t = setup()
    const before = makeCharacter({ _id: ID })
    const result = { ...before, gold: 77 }

    commitLiveCharacter(t.deps, { character: before, inventory: [] }, result)

    expect(t.calls).toEqual(['live.register', 'mark'])
    expect(t.realLive.get(ID)?.character).toBe(result)
    expect(t.markCharacterDirty.mock.calls).toEqual([[ID, result]])
    expect(t.markCharacterDirty.mock.calls[0]?.[1]).toBe(result)
  })

  it('라이브 엔트리의 나머지 필드를 그대로 옮기고 원래 엔트리는 바꾸지 않는다', () => {
    const t = setup()
    const before = makeCharacter({ _id: ID })
    const inventory: LiveCharacter['inventory'] = []
    // 타입에 아직 없는 필드도 옮기는지 본다 — 필드를 골라 담으면 여기서 드러난다.
    const entry = { character: before, inventory, extra: 'kept' }

    commitLiveCharacter(t.deps, entry, { ...before, gold: 1 })

    const registered = t.realLive.get(ID)
    expect(registered).not.toBe(entry)
    expect(registered?.inventory).toBe(inventory)
    expect(registered).toMatchObject({ extra: 'kept' })
    expect(entry.character).toBe(before)
  })
})
