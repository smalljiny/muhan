import { describe, it, expect } from 'vitest'
import { createCreatureLedgers, forgetEnemy } from './creatureLedgers.js'
import { accumulateDamage } from './enmity.js'
import { makeCreature } from '../world/roomFixtures.testutil.js'

/**
 * creatureLedgers 라우팅 계약 — 몬스터(defender) instanceId별 데미지 원장 분리.
 *
 * `DamageLedger`는 `Map<attackerId, number>`라 defender를 키에 담지 않는다. 그래서 몬스터마다
 * 별도 원장을 쥐어 주는 라우팅이 없으면 몬스터 B에 준 데미지가 몬스터 A 사망 보상에 섞인다.
 * 아래 테스트가 그 분리를 고정한다.
 */
describe('createCreatureLedgers', () => {
  it('instanceId가 다르면 서로 다른 원장 참조를 돌려준다', () => {
    const ledgers = createCreatureLedgers()
    expect(ledgers.for('a')).not.toBe(ledgers.for('b'))
  })

  it('같은 instanceId에는 항상 같은 참조를 돌려준다(누적 유지)', () => {
    const ledgers = createCreatureLedgers()
    const first = ledgers.for('a')
    accumulateDamage(first, 'player-1', 7)
    const second = ledgers.for('a')

    expect(second).toBe(first)
    expect(second.get('player-1')).toBe(7)
  })

  it('몬스터 A에 누적한 데미지가 몬스터 B 원장에 나타나지 않는다', () => {
    const ledgers = createCreatureLedgers()
    accumulateDamage(ledgers.for('a'), 'player-1', 10)
    accumulateDamage(ledgers.for('b'), 'player-1', 3)

    expect(ledgers.for('a').get('player-1')).toBe(10)
    expect(ledgers.for('b').get('player-1')).toBe(3)
  })

  it('처음 조회한 원장은 비어 있다', () => {
    const ledgers = createCreatureLedgers()
    expect(ledgers.for('a').size).toBe(0)
  })

  it('discard 후 같은 id로 조회하면 비어 있는 새 원장이다', () => {
    const ledgers = createCreatureLedgers()
    const before = ledgers.for('a')
    accumulateDamage(before, 'player-1', 10)

    ledgers.discard('a')
    const after = ledgers.for('a')

    expect(after).not.toBe(before)
    expect(after.size).toBe(0)
  })

  it('discard는 다른 몬스터의 원장을 건드리지 않는다', () => {
    const ledgers = createCreatureLedgers()
    accumulateDamage(ledgers.for('a'), 'player-1', 10)
    accumulateDamage(ledgers.for('b'), 'player-1', 3)

    ledgers.discard('a')

    expect(ledgers.for('b').get('player-1')).toBe(3)
  })

  it('없는 id를 discard해도 오류가 없다', () => {
    const ledgers = createCreatureLedgers()
    expect(() => ledgers.discard('missing')).not.toThrow()
  })

  describe('has — 조회 전용(수명 검증용)', () => {
    it('한 번도 만들지 않은 id는 false다', () => {
      const ledgers = createCreatureLedgers()
      expect(ledgers.has('a')).toBe(false)
    })

    it('for()로 원장을 만든 뒤에는 true다', () => {
      const ledgers = createCreatureLedgers()
      ledgers.for('a')
      expect(ledgers.has('a')).toBe(true)
    })

    it('discard() 뒤에는 false다', () => {
      const ledgers = createCreatureLedgers()
      accumulateDamage(ledgers.for('a'), 'player-1', 10)

      ledgers.discard('a')

      expect(ledgers.has('a')).toBe(false)
    })

    it('has() 호출이 원장을 만들지 않는다 — 연달아 불러도 false다', () => {
      const ledgers = createCreatureLedgers()
      ledgers.has('a')
      expect(ledgers.has('a')).toBe(false)
    })
  })

  describe('count — 조회 전용(상태 기록용)', () => {
    it('만든 원장을 한 번씩만 세고, 버리거나 비워진 원장은 빠진다', () => {
      const ledgers = createCreatureLedgers()
      expect(ledgers.count()).toBe(0)

      ledgers.for('a')
      accumulateDamage(ledgers.for('b'), 'player-1', 3)
      expect(ledgers.count()).toBe(2)

      ledgers.for('a')
      expect(ledgers.count()).toBe(2)

      ledgers.discard('a')
      expect(ledgers.count()).toBe(1)

      ledgers.forget('b', 'player-1')
      expect(ledgers.count()).toBe(0)
    })

    it('has()와 count()를 불러도 수가 늘지 않는다', () => {
      const ledgers = createCreatureLedgers()
      ledgers.has('a')
      ledgers.count()
      expect(ledgers.count()).toBe(0)
    })
  })

  describe('forget — 항목 단위 제거(D8)', () => {
    it('원장이 없는 id에 forget해도 원장을 만들지 않는다', () => {
      const ledgers = createCreatureLedgers()

      ledgers.forget('a', 'player-1')

      expect(ledgers.has('a')).toBe(false)
    })

    it('항목 2개 중 1개를 지우면 다른 항목은 같은 원장 참조에 그대로 남는다', () => {
      const ledgers = createCreatureLedgers()
      const ledger = ledgers.for('a')
      accumulateDamage(ledger, 'player-1', 10)
      accumulateDamage(ledger, 'player-2', 4)

      ledgers.forget('a', 'player-1')

      expect(ledgers.has('a')).toBe(true)
      expect(ledgers.for('a')).toBe(ledger)
      expect(ledger.has('player-1')).toBe(false)
      expect(ledger.get('player-2')).toBe(4)
    })

    it('마지막 항목을 지우면 원장을 라우터에서 지우고, 이후 for()는 새 빈 원장이다', () => {
      const ledgers = createCreatureLedgers()
      const before = ledgers.for('a')
      accumulateDamage(before, 'player-1', 10)

      ledgers.forget('a', 'player-1')

      expect(ledgers.has('a')).toBe(false)
      const after = ledgers.for('a')
      expect(after).not.toBe(before)
      expect(after.size).toBe(0)
    })

    it('원장에 없는 공격자를 forget하면 다른 항목과 원장이 그대로다', () => {
      const ledgers = createCreatureLedgers()
      accumulateDamage(ledgers.for('a'), 'player-2', 4)

      ledgers.forget('a', 'player-1')

      expect(ledgers.has('a')).toBe(true)
      expect(ledgers.for('a').get('player-2')).toBe(4)
    })

    it('다른 몬스터의 원장은 건드리지 않는다', () => {
      const ledgers = createCreatureLedgers()
      accumulateDamage(ledgers.for('a'), 'player-1', 10)
      accumulateDamage(ledgers.for('b'), 'player-1', 3)

      ledgers.forget('a', 'player-1')

      expect(ledgers.has('a')).toBe(false)
      expect(ledgers.for('b').get('player-1')).toBe(3)
    })
  })

  it('팩토리 인스턴스끼리 상태를 공유하지 않는다(전역 싱글턴 미조회)', () => {
    const first = createCreatureLedgers()
    const second = createCreatureLedgers()
    accumulateDamage(first.for('a'), 'player-1', 10)

    expect(second.for('a').size).toBe(0)
  })
})

describe('forgetEnemy — 적 항목과 원장 항목을 짝으로 지운다', () => {
  it('대상 캐릭터만 enemies와 원장에서 함께 빠지고 다른 적은 남는다', () => {
    const ledgers = createCreatureLedgers()
    const creature = makeCreature('50:c0', '고정몹', { enemies: ['p1', 'p2'] })
    accumulateDamage(ledgers.for('50:c0'), 'p1', 7)
    accumulateDamage(ledgers.for('50:c0'), 'p2', 3)

    forgetEnemy(ledgers, creature, 'p1')

    expect(creature.enemies).toEqual(['p2'])
    expect(ledgers.for('50:c0').has('p1')).toBe(false)
    expect(ledgers.for('50:c0').get('p2')).toBe(3)
  })

  it('적이 아니던 몬스터에 불러도 enemies는 그대로이고 원장을 만들지 않는다', () => {
    const ledgers = createCreatureLedgers()
    const creature = makeCreature('50:c1', '고정몹', { enemies: ['p2'] })

    forgetEnemy(ledgers, creature, 'p1')

    expect(creature.enemies).toEqual(['p2'])
    expect(ledgers.has('50:c1')).toBe(false)
  })
})
