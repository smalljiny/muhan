import { describe, it, expect } from 'vitest'
import { buildHarness, ARENA, player } from './creatureTickLiveWorld.testutil.js'
import { createFleeDeps } from './fleeWiring.js'
import { createMoveDeps } from './moveWiring.js'

/**
 * 이동 의존 조립(계획 P1·P2, 불변식 #3) — `createMoveDeps`는 라이브 조립의 기본 이동 묶음(base)에 낙상 의존을
 * 더한다. 사망 seam·굴림·레지스트리·송신기를 새로 만들면 낙상이 공격·도망과 다른 라이브 상태나 굴림 스트림을 본다.
 */

function setup() {
  const h = buildHarness({ seeds: [player('char-a', '등반자', ARENA)] })
  const { moveDeps: base, attackDeps } = h.wiring
  return { h, base, attackDeps, deps: createMoveDeps(base, attackDeps) }
}

describe('createMoveDeps', () => {
  it('base의 이동 핸들러 필드를 같은 참조로 싣는다', () => {
    const { base, deps } = setup()

    expect(deps.liveRegistry).toBe(base.liveRegistry)
    expect(deps.markCharacterDirty).toBe(base.markCharacterDirty)
    expect(deps.resolveCharacterName).toBe(base.resolveCharacterName)
    expect(deps.resolveActorFlags).toBe(base.resolveActorFlags)
    expect(deps.now).toBe(base.now)
  })

  it('fall의 레지스트리·사망 seam·송신기·logger가 attackDeps와 같은 참조다', () => {
    const { attackDeps, deps } = setup()

    expect(deps.fall.liveRegistry).toBe(attackDeps.liveRegistry)
    expect(deps.fall.combatRegistry).toBe(attackDeps.combatRegistry)
    expect(deps.fall.firePlayerDeath).toBe(attackDeps.firePlayerDeath)
    expect(deps.fall.sendToCharacter).toBe(attackDeps.sendToCharacter)
    expect(deps.fall.sendToRoom).toBe(attackDeps.sendToRoom)
    expect(deps.fall.logger).toBe(attackDeps.logger)
  })

  it('fall의 방 해석·부활 리졸버·presence가 base의 같은 참조다(P1)', () => {
    const { base, deps } = setup()

    expect(deps.fall.resolveRoomById).toBe(base.tryMoveDeps.resolveRoom)
    expect(deps.fall.revival.resolveCharacterName).toBe(base.resolveCharacterName)
    expect(deps.fall.revival.resolveActorFlags).toBe(base.resolveActorFlags)
    expect(deps.fall.revival.presence.broadcastLeave).toBe(base.tryMoveDeps.broadcastLeave)
    expect(deps.fall.revival.presence.broadcastJoin).toBe(base.tryMoveDeps.broadcastJoin)
  })

  it('tryMoveDeps는 base 필드를 같은 참조로 두고 climbRng에 attackDeps.rng를 싣는다(P2)', () => {
    const { base, attackDeps, deps } = setup()

    for (const [key, value] of Object.entries(base.tryMoveDeps)) {
      expect(deps.tryMoveDeps[key as keyof typeof deps.tryMoveDeps], key).toBe(value)
    }
    expect(deps.tryMoveDeps.climbRng).toBe(attackDeps.rng)
    expect(typeof deps.tryMoveDeps.applyFall).toBe('function')
  })

  it('applyFall이 공유 전투 레지스트리를 깎고 base 마킹으로 되쓴다', async () => {
    const { h, deps } = setup()
    await h.enter('char-a')
    const before = h.state('char-a').hpCurrent
    h.markDirty.mockClear()

    deps.tryMoveDeps.applyFall(
      { characterId: 'char-a', currentRoomId: ARENA, flags: '' },
      { kind: 'hurt', damage: 3, halts: true },
    )

    expect(h.state('char-a').hpCurrent).toBe(before - 3)
    expect(h.live('char-a').hpCurrent).toBe(before - 3)
    expect(h.markDirty).toHaveBeenCalledTimes(1)
    expect(h.lastSaved('char-a')?.hpCurrent).toBe(before - 3)
  })

  it('도망 조립은 base의 tryMoveDeps를 그대로 받는다(낙상 필드 없음)', () => {
    const { base, attackDeps } = setup()

    expect(createFleeDeps(base, attackDeps).tryMoveDeps).toBe(base.tryMoveDeps)
  })
})
