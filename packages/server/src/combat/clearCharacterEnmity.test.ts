import { describe, it, expect } from 'vitest'
import { clearCharacterEnmity } from './clearCharacterEnmity.js'
import { createCreatureLedgers } from './creatureLedgers.js'
import { accumulateDamage, registerEnemy } from './enmity.js'
import { makeCreature, makeRoom } from '../world/roomFixtures.testutil.js'

/**
 * clearCharacterEnmity — 세션 종결 시 전 방 몬스터에서 캐릭터의 적 항목·원장 항목을 짝으로 지운다(스펙 G2c·D6·D6b).
 *
 * 조립 계층(`ws/liveWorldWiring.ts`의 `release` 래퍼)과 무관하게 순회·짝 제거 규칙만 고정한다. 프로덕션 조립
 * 경로는 `ws/creatureTickLiveWorld.sessionEnd.integration.test.ts`가 검증한다.
 */

const P = 'char-p'
const Q = 'char-q'

function setup() {
  const x = makeCreature('100:c0', '오크')
  const y = makeCreature('200:c0', '들쥐')
  const bystander = makeCreature('200:c1', '박쥐')
  const roomA = makeRoom({ roomId: 100, creatures: [x] })
  const roomB = makeRoom({ roomId: 200, creatures: [y, bystander] })
  const ledgers = createCreatureLedgers()
  for (const creature of [x, y]) {
    registerEnemy(creature, P)
    registerEnemy(creature, Q)
    accumulateDamage(ledgers.for(creature.instanceId), P, 10)
    accumulateDamage(ledgers.for(creature.instanceId), Q, 4)
  }
  return { x, y, bystander, rooms: [roomA, roomB], ledgers }
}

describe('clearCharacterEnmity', () => {
  it('서로 다른 두 방의 몬스터에서 대상 캐릭터를 적 목록과 원장에서 함께 지운다', () => {
    const { x, y, rooms, ledgers } = setup()

    clearCharacterEnmity(rooms, ledgers, P)

    expect(x.enemies).not.toContain(P)
    expect(y.enemies).not.toContain(P)
    expect(ledgers.for(x.instanceId).has(P)).toBe(false)
    expect(ledgers.for(y.instanceId).has(P)).toBe(false)
  })

  it('다른 캐릭터의 적 항목과 원장 항목은 그대로 둔다', () => {
    const { x, y, rooms, ledgers } = setup()
    const xLedger = ledgers.for(x.instanceId)

    clearCharacterEnmity(rooms, ledgers, P)

    expect(x.enemies).toEqual([Q])
    expect(y.enemies).toEqual([Q])
    // Q 항목이 남아 원장이 비지 않으므로 라우터에서 지워지지 않는다(같은 참조 유지).
    expect(ledgers.for(x.instanceId)).toBe(xLedger)
    expect(ledgers.for(x.instanceId).get(Q)).toBe(4)
    expect(ledgers.for(y.instanceId).get(Q)).toBe(4)
  })

  it('대상만 기여한 원장은 라우터에서 지워지고, 적이 아니던 몬스터의 원장은 새로 생기지 않는다', () => {
    const { x, bystander, rooms, ledgers } = setup()

    clearCharacterEnmity(rooms, ledgers, Q)
    clearCharacterEnmity(rooms, ledgers, P)

    expect(ledgers.has(x.instanceId)).toBe(false)
    expect(ledgers.has(bystander.instanceId)).toBe(false)
  })

  it('몬스터가 없는 방과 빈 순회는 아무것도 하지 않는다', () => {
    const ledgers = createCreatureLedgers()

    expect(() => clearCharacterEnmity([], ledgers, P)).not.toThrow()
    expect(() => clearCharacterEnmity([makeRoom()], ledgers, P)).not.toThrow()
  })
})
