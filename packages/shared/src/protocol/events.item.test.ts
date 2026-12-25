import { describe, it, expect } from 'vitest'
import { serverEventSchema } from './events.js'

/**
 * 아이템 이벤트(`item:gotGold`·`item:observed`·`item:dropped`·`item:droppedGold`·`item:put`·`item:taken`·`item:gotAll`) 계약 테스트.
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
      action: 'get',
      itemNames: ['37냥'],
      containerName: null,
      amount: null,
      wearflag: null,
    }

    it('actor·action·itemNames·containerName·amount를 그대로 싣고 통과한다', () => {
      expect(serverEventSchema.parse(validObserved)).toEqual(validObserved)
    })

    it.each(['get', 'drop', 'put', 'take'])('action %s를 허용한다', (action) => {
      expect(serverEventSchema.safeParse({ ...validObserved, action }).success).toBe(true)
    })

    it('containerName 문자열을 허용한다 (넣기·꺼내기)', () => {
      expect(
        serverEventSchema.safeParse({ ...validObserved, action: 'put', containerName: '자루' })
          .success,
      ).toBe(true)
    })

    it('itemNames가 비어도 amount가 있으면 통과한다 (냥 버리기)', () => {
      expect(
        serverEventSchema.safeParse({ ...validObserved, action: 'drop', itemNames: [], amount: 10 })
          .success,
      ).toBe(true)
    })

    it.each([
      ['actor.characterId 빈 문자열', { actor: { characterId: '', name: '무한도사' } }],
      ['actor.name 빈 문자열', { actor: { characterId: 'char-1', name: '' } }],
      ['actor 미지 필드', { actor: { characterId: 'char-1', name: '무한도사', kind: 'player' } }],
      ['itemNames 원소 문자열 아님', { itemNames: [37] }],
      ['미지 필드', { correlationId: 'g1' }],
      ['action 열거 밖', { action: 'eat' }],
      ['itemNames 빈 배열이면서 amount null', { itemNames: [] }],
      ['amount 0', { amount: 0 }],
      ['amount 소수', { amount: 1.5 }],
      ['containerName 숫자', { containerName: 1 }],
      ['옛 itemName 필드', { itemName: '단검' }],
    ])('%s를 거부한다', (_label, patch) => {
      expect(serverEventSchema.safeParse({ ...validObserved, ...patch }).success).toBe(false)
    })

    it('itemNames 누락을 거부한다', () => {
      const { itemNames: _itemNames, ...withoutItemNames } = validObserved
      expect(serverEventSchema.safeParse(withoutItemNames).success).toBe(false)
    })
  })

  describe('item:dropped', () => {
    const valid = { type: 'item:dropped', items: ['검'], sacrificed: false, all: false }

    it('items·sacrificed·all을 그대로 싣고 통과한다', () => {
      expect(serverEventSchema.parse(valid)).toEqual(valid)
    })

    it('제물 방 sacrificed true를 허용한다', () => {
      expect(serverEventSchema.safeParse({ ...valid, sacrificed: true }).success).toBe(true)
    })

    it('`모두` 버리기 all true를 허용한다', () => {
      expect(serverEventSchema.safeParse({ ...valid, all: true }).success).toBe(true)
    })

    it.each([
      ['빈 items', { items: [] }],
      ['sacrificed 불리언 아님', { sacrificed: 'no' }],
      ['sacrificed 누락', { sacrificed: undefined }],
      ['all 불리언 아님', { all: 'yes' }],
      ['all 누락', { all: undefined }],
      ['미지 필드', { correlationId: 'd1' }],
    ])('%s를 거부한다', (_label, patch) => {
      expect(serverEventSchema.safeParse({ ...valid, ...patch }).success).toBe(false)
    })
  })

  describe('item:droppedGold', () => {
    const valid = { type: 'item:droppedGold', amount: 10, gold: 0 }

    it('amount·gold를 그대로 싣고 통과한다 (gold 0 하한)', () => {
      expect(serverEventSchema.parse(valid)).toEqual(valid)
    })

    it.each([
      ['amount 0', { amount: 0 }],
      ['amount 소수', { amount: 1.5 }],
      ['gold 음수', { gold: -1 }],
      ['미지 필드', { correlationId: 'd1' }],
    ])('%s를 거부한다', (_label, patch) => {
      expect(serverEventSchema.safeParse({ ...valid, ...patch }).success).toBe(false)
    })
  })

  describe('item:put', () => {
    const valid = { type: 'item:put', items: ['검'], containerName: '자루', destroyed: [] }

    it('items·containerName·destroyed를 그대로 싣고 통과한다', () => {
      expect(serverEventSchema.parse(valid)).toEqual(valid)
    })

    it('items가 비어도 destroyed가 있으면 통과한다 (OCNDES 소멸)', () => {
      expect(serverEventSchema.safeParse({ ...valid, items: [], destroyed: ['x'] }).success).toBe(
        true,
      )
    })

    it.each([
      ['items·destroyed 둘 다 빈 배열', { items: [], destroyed: [] }],
      ['containerName 누락', { containerName: undefined }],
      ['containerName null', { containerName: null }],
      ['destroyed 누락', { destroyed: undefined }],
      ['미지 필드', { correlationId: 'p1' }],
    ])('%s를 거부한다', (_label, patch) => {
      expect(serverEventSchema.safeParse({ ...valid, ...patch }).success).toBe(false)
    })
  })

  describe('item:taken', () => {
    const valid = { type: 'item:taken', items: ['검'], containerName: '자루', gold: null }

    it('items·containerName·gold를 그대로 싣고 통과한다', () => {
      expect(serverEventSchema.parse(valid)).toEqual(valid)
    })

    it('items가 비어도 gold가 있으면 통과한다 (모두 꺼내기 금화만)', () => {
      expect(serverEventSchema.safeParse({ ...valid, items: [], gold: 10 }).success).toBe(true)
    })

    it.each([
      ['items 빈 배열이면서 gold null', { items: [] }],
      ['gold 음수', { gold: -1 }],
      ['gold 소수', { gold: 1.5 }],
      ['containerName null', { containerName: null }],
      ['미지 필드', { correlationId: 't1' }],
    ])('%s를 거부한다', (_label, patch) => {
      expect(serverEventSchema.safeParse({ ...valid, ...patch }).success).toBe(false)
    })
  })

  describe('item:gotAll', () => {
    const valid = { type: 'item:gotAll', items: ['검', '37냥'], gold: 537 }

    it('items·gold를 그대로 싣고 통과한다', () => {
      expect(serverEventSchema.parse(valid)).toEqual(valid)
    })

    it('gold null을 허용한다 (금화 없음)', () => {
      expect(serverEventSchema.safeParse({ ...valid, gold: null }).success).toBe(true)
    })

    it.each([
      ['빈 items', { items: [] }],
      ['gold 음수', { gold: -1 }],
      ['gold 누락', { gold: undefined }],
      ['미지 필드', { correlationId: 'a1' }],
    ])('%s를 거부한다', (_label, patch) => {
      expect(serverEventSchema.safeParse({ ...valid, ...patch }).success).toBe(false)
    })
  })
})
