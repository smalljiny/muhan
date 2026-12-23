import { describe, expect, it } from 'vitest'
import { makeCreature } from '../../world/roomFixtures.testutil.js'
import { CHAR, createTakeoverHarness } from './takeoverHarness.testutil.js'

/** 접속 중에 다시 로그인해도 옛 세션의 대기가 새 전투상태로 이어지는지 본다(#426). 시계는 0에 멈춰 있다. */
describe('접속 중 재로그인의 대기', () => {
  it('공격·주문·공유 기술 대기와 매혹을 잇고 몬스터의 적 목록에서는 빠진다', async () => {
    const monster = makeCreature('m1', '고블린', { enemies: [CHAR, 'other'] })
    const h = createTakeoverHarness({ creatures: [monster] })
    await h.connect().select()
    const old = h.combatRegistry.get(CHAR)
    if (old === undefined) throw new Error('전투상태가 없다')
    const timers = { nextAttackAt: 3, nextCastAt: 5, nextTurnAt: 30, charmedUntil: 60 }
    Object.assign(old, timers)
    expect(monster.enemies).toContain(CHAR)

    await h.connect().select()

    expect(h.combatRegistry.get(CHAR)).not.toBe(old)
    expect(h.combatRegistry.get(CHAR)).toMatchObject(timers)
    expect(monster.enemies).toEqual(['other'])
  })
})
