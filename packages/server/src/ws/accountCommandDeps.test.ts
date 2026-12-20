import { describe, it, expect } from 'vitest'
import type { RoomNode } from 'shared'
import { makeBundle, makeCharacter, makeRoom } from './combatWiring.testutil.js'
import { createLiveWorldWiring } from './liveWorldWiring.js'
import { assembleQuitDeps, assembleSaveDeps } from './accountCommandDeps.js'

/**
 * 끝 의존 묶음 — 이동 deps·공격 deps의 인스턴스를 참조 그대로 싣는다(새 원재료 없음, D14).
 */

function makeWiring() {
  const world = new Map<number, RoomNode>([[7, makeRoom(7)]])
  const h = makeBundle(world, makeCharacter('char-1', 7))
  return { ...h, wiring: createLiveWorldWiring(h.bundle) }
}

describe('assembleQuitDeps', () => {
  it('이동 deps·공격 deps의 인스턴스를 참조 그대로 싣는다', () => {
    const { wiring, bundle } = makeWiring()
    const { moveDeps, attackDeps } = wiring

    const deps = assembleQuitDeps(moveDeps, attackDeps)

    expect(deps.liveRegistry).toBe(attackDeps.liveRegistry)
    expect(deps.combatRegistry).toBe(attackDeps.combatRegistry)
    expect(deps.tryMoveDeps).toBe(moveDeps.tryMoveDeps)
    expect(deps.now).toBe(moveDeps.now)
    expect(deps.now).toBe(bundle.now)
  })

  it('지정한 필드만 싣는다(마킹 등 다른 deps 필드가 새지 않는다)', () => {
    const { wiring } = makeWiring()
    const deps = assembleQuitDeps(wiring.moveDeps, wiring.attackDeps)
    expect(Object.keys(deps).sort()).toEqual(
      ['combatRegistry', 'liveRegistry', 'now', 'tryMoveDeps'].sort(),
    )
  })
})

describe('assembleSaveDeps', () => {
  it('공격 deps의 레지스트리와 이동 deps의 마킹 seam을 참조 그대로 싣는다', () => {
    const { wiring } = makeWiring()
    const { moveDeps, attackDeps } = wiring

    const deps = assembleSaveDeps(moveDeps, attackDeps)

    expect(deps.liveRegistry).toBe(attackDeps.liveRegistry)
    expect(deps.combatRegistry).toBe(attackDeps.combatRegistry)
    expect(deps.markCharacterDirty).toBe(moveDeps.markCharacterDirty)
    expect(deps.markCharacterDirty).toBe(attackDeps.markCharacterDirty)
  })

  it('지정한 필드만 싣는다(동기 저장 등 다른 seam이 새지 않는다)', () => {
    const { wiring } = makeWiring()
    const deps = assembleSaveDeps(wiring.moveDeps, wiring.attackDeps)
    expect(Object.keys(deps).sort()).toEqual(
      ['combatRegistry', 'liveRegistry', 'markCharacterDirty'].sort(),
    )
  })
})
