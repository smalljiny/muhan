import { describe, it, expect } from 'vitest'
import { buildHarness, ARENA, player } from './creatureTickLiveWorld.testutil.js'
import { createPvpAttackDeps } from './pvpWiring.js'

/**
 * PvP 공격 사망 통지 의존 조립(스펙 §3.7, D14) — `createPvpAttackDeps`는 새 인스턴스를 만들지 않고 공격 의존과
 * 기본 이동 묶음의 참조를 그대로 싣는다. `createMoveDeps`의 낙상 revival 조립과 같은 출처다(불변식 #3).
 */

function setup() {
  const h = buildHarness({ seeds: [player('char-a', '공격자', ARENA)] })
  const { moveDeps: base, attackDeps } = h.wiring
  return { base, attackDeps, deps: createPvpAttackDeps(attackDeps, base) }
}

describe('createPvpAttackDeps', () => {
  it('레지스트리·송신기가 공격 의존과 같은 참조다', () => {
    const { attackDeps, deps } = setup()

    expect(deps.liveRegistry).toBe(attackDeps.liveRegistry)
    expect(deps.sendToCharacter).toBe(attackDeps.sendToCharacter)
    expect(deps.sendToRoom).toBe(attackDeps.sendToRoom)
  })

  it('부활 방 해석·리졸버·presence가 기본 이동 묶음의 같은 참조다', () => {
    const { base, deps } = setup()

    expect(deps.resolveRoomById).toBe(base.tryMoveDeps.resolveRoom)
    expect(deps.revival.resolveCharacterName).toBe(base.resolveCharacterName)
    expect(deps.revival.resolveActorFlags).toBe(base.resolveActorFlags)
    expect(deps.revival.presence.broadcastLeave).toBe(base.tryMoveDeps.broadcastLeave)
    expect(deps.revival.presence.broadcastJoin).toBe(base.tryMoveDeps.broadcastJoin)
  })

  it('사망 seam을 싣지 않는다 — 핸들러가 firePvpDeath를 감싸 넘긴다', () => {
    const { deps } = setup()

    expect('firePlayerDeath' in deps).toBe(false)
  })

  it('라이브 조립의 attackDeps.pvp가 같은 출처로 조립돼 있다', () => {
    const { base, attackDeps } = setup()

    expect(attackDeps.pvp.liveRegistry).toBe(attackDeps.liveRegistry)
    expect(attackDeps.pvp.sendToCharacter).toBe(attackDeps.sendToCharacter)
    expect(attackDeps.pvp.sendToRoom).toBe(attackDeps.sendToRoom)
    expect(attackDeps.pvp.resolveRoomById).toBe(base.tryMoveDeps.resolveRoom)
    expect(attackDeps.pvp.revival.resolveCharacterName).toBe(base.resolveCharacterName)
    expect(attackDeps.pvp.revival.resolveActorFlags).toBe(base.resolveActorFlags)
    expect(attackDeps.pvp.revival.presence.broadcastLeave).toBe(base.tryMoveDeps.broadcastLeave)
    expect(attackDeps.pvp.revival.presence.broadcastJoin).toBe(base.tryMoveDeps.broadcastJoin)
  })
})
