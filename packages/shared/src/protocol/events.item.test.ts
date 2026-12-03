import { describe, it, expect } from 'vitest'
import { serverEventSchema } from './events.js'

/**
 * 아이템 이벤트(`item:gotGold`·`item:observed`) 계약 테스트.
 *
 * events.test.ts가 이미 프로젝트 상한(800줄)을 넘겨 있어 events.combat.test.ts 선례대로 "아이템"
 * 축으로 따로 둔다. 대상 스키마는 같은 `serverEventSchema`다.
 */
describe('serverEventSchema (아이템 이벤트)', () => {
  describe('item:gotGold', () => {
    /** 최소 유효 payload — 케이스마다 다른 필드만 덮어쓴다. */
    const validGotGold = { type: 'item:gotGold', name: '37냥', amount: 37, gold: 537 }

    it('name·amount·gold를 그대로 싣고 통과한다', () => {
      expect(serverEventSchema.parse(validGotGold)).toEqual(validGotGold)
    })

    it('amount·gold 0은 통과한다 (하한 경계)', () => {
      expect(serverEventSchema.safeParse({ ...validGotGold, amount: 0, gold: 0 }).success).toBe(
        true,
      )
    })

    it.each([
      ['amount 음수', { amount: -1 }],
      ['amount 소수', { amount: 1.5 }],
      ['gold 음수', { gold: -1 }],
      ['gold 소수', { gold: 2.5 }],
      ['name 문자열 아님', { name: 37 }],
    ])('%s를 거부한다', (_label, patch) => {
      expect(serverEventSchema.safeParse({ ...validGotGold, ...patch }).success).toBe(false)
    })

    it('필드 누락을 거부한다', () => {
      const { gold: _gold, ...withoutGold } = validGotGold
      expect(serverEventSchema.safeParse(withoutGold).success).toBe(false)
    })

    // 상태 이벤트라 상관 키를 싣지 않는다(spec §3.4) — strict가 그 계약을 강제한다.
    it('correlationId 필드를 거부한다 (strict)', () => {
      expect(serverEventSchema.safeParse({ ...validGotGold, correlationId: 'g1' }).success).toBe(
        false,
      )
    })
  })

  describe('item:observed', () => {
    const validObserved = {
      type: 'item:observed',
      actor: { characterId: 'char-1', name: '무한도사' },
      itemName: '37냥',
    }

    it('actor·itemName을 그대로 싣고 통과한다', () => {
      expect(serverEventSchema.parse(validObserved)).toEqual(validObserved)
    })

    it.each([
      ['actor.characterId 빈 문자열', { actor: { characterId: '', name: '무한도사' } }],
      ['actor.name 빈 문자열', { actor: { characterId: 'char-1', name: '' } }],
      ['actor 미지 필드', { actor: { characterId: 'char-1', name: '무한도사', kind: 'player' } }],
      ['itemName 문자열 아님', { itemName: 37 }],
      ['미지 필드', { correlationId: 'g1' }],
    ])('%s를 거부한다', (_label, patch) => {
      expect(serverEventSchema.safeParse({ ...validObserved, ...patch }).success).toBe(false)
    })

    it('itemName 누락을 거부한다', () => {
      const { itemName: _itemName, ...withoutItemName } = validObserved
      expect(serverEventSchema.safeParse(withoutItemName).success).toBe(false)
    })
  })
})
