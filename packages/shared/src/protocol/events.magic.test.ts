import { describe, it, expect, expectTypeOf } from 'vitest'
import { serverEventSchema } from './events.js'
import { isWellFormedMagicObserved, type MagicObservedEvent, type ServerEvent } from '../index.js'

/**
 * 주문 시전 결과 이벤트(`magic:cast`·`magic:observed`) 계약 테스트.
 *
 * events.test.ts가 이미 프로젝트 상한(800줄)을 넘겨 있어 events.item.test.ts 선례대로 "주문" 축으로
 * 따로 둔다. 대상 스키마는 같은 `serverEventSchema`다.
 */
describe('serverEventSchema (주문 시전 이벤트)', () => {
  describe('magic:cast', () => {
    /** outcome별 최소 유효 payload — 케이스마다 다른 필드만 덮어쓴다. */
    const validHit = {
      type: 'magic:cast',
      outcome: 'hit',
      spellName: '화염',
      targetName: '고블린',
      damage: 12,
      killed: false,
    }
    const validSelf = {
      type: 'magic:cast',
      outcome: 'self',
      spellName: '화염',
      damage: 7,
      clampedToOne: false,
    }
    const validFailed = { type: 'magic:cast', outcome: 'failed', spellName: '화염' }
    const validMageOnly = { type: 'magic:cast', outcome: 'mage-only', spellName: '지옥불' }
    const VALID_CASTS = [
      ['hit', validHit],
      ['self', validSelf],
      ['failed', validFailed],
      ['mage-only', validMageOnly],
    ] as const

    it.each(VALID_CASTS)('outcome %s의 유효 payload를 그대로 싣고 통과한다', (_label, payload) => {
      expect(serverEventSchema.parse(payload)).toEqual(payload)
    })

    it.each([
      ['hit — targetName', validHit, 'targetName'],
      ['hit — damage', validHit, 'damage'],
      ['hit — killed', validHit, 'killed'],
      ['hit — spellName', validHit, 'spellName'],
      ['self — damage', validSelf, 'damage'],
      ['self — clampedToOne', validSelf, 'clampedToOne'],
      ['self — spellName', validSelf, 'spellName'],
      ['failed — spellName', validFailed, 'spellName'],
      ['mage-only — spellName', validMageOnly, 'spellName'],
    ])('%s 필수 필드가 빠지면 거부한다', (_label, payload, field) => {
      const { [field]: _omitted, ...rest } = payload as Record<string, unknown>
      expect(serverEventSchema.safeParse(rest).success).toBe(false)
    })

    it('outcome에 속하지 않는 필드를 실으면 거부한다 (strict)', () => {
      expect(serverEventSchema.safeParse({ ...validFailed, damage: 3 }).success).toBe(false)
      expect(serverEventSchema.safeParse({ ...validSelf, killed: false }).success).toBe(false)
      expect(serverEventSchema.safeParse({ ...validHit, clampedToOne: false }).success).toBe(false)
    })

    it.each(VALID_CASTS)('outcome %s의 spellName이 빈 문자열이면 거부한다', (_label, payload) => {
      expect(serverEventSchema.safeParse({ ...payload, spellName: '' }).success).toBe(false)
    })

    it('hit의 targetName이 빈 문자열이면 거부한다', () => {
      expect(serverEventSchema.safeParse({ ...validHit, targetName: '' }).success).toBe(false)
    })

    it('알 수 없는 outcome을 거부한다', () => {
      expect(serverEventSchema.safeParse({ ...validFailed, outcome: 'missed' }).success).toBe(false)
    })

    it('damage가 정수가 아니면 거부한다', () => {
      expect(serverEventSchema.safeParse({ ...validHit, damage: 1.5 }).success).toBe(false)
      expect(serverEventSchema.safeParse({ ...validSelf, damage: 1.5 }).success).toBe(false)
    })

    // 상태 이벤트라 상관 키를 싣지 않는다 — strict가 그 계약을 강제한다.
    it.each(VALID_CASTS)('outcome %s에 correlationId를 실으면 거부한다', (_label, payload) => {
      expect(serverEventSchema.safeParse({ ...payload, correlationId: 'k1' }).success).toBe(false)
    })
  })

  describe('magic:observed', () => {
    const actor = { characterId: 'c2', name: '무한도사' }
    const validSelf = {
      type: 'magic:observed',
      actor,
      spellName: '화염',
      target: { kind: 'self' },
    }
    const validCreature = {
      type: 'magic:observed',
      actor,
      spellName: '화염',
      target: { kind: 'creature', name: '고블린' },
      killed: true,
    }

    it('self 분기는 killed 없이 통과한다', () => {
      expect(serverEventSchema.parse(validSelf)).toEqual(validSelf)
    })

    it('creature 분기는 killed와 함께 통과한다', () => {
      expect(serverEventSchema.parse(validCreature)).toEqual(validCreature)
      expect(serverEventSchema.safeParse({ ...validCreature, killed: false }).success).toBe(true)
    })

    it('self 분기에 killed가 있으면 거부한다 (자기대상은 사망이 없다)', () => {
      expect(serverEventSchema.safeParse({ ...validSelf, killed: false }).success).toBe(false)
      expect(serverEventSchema.safeParse({ ...validSelf, killed: true }).success).toBe(false)
    })

    it('creature 분기에 killed가 없으면 거부한다', () => {
      const { killed: _killed, ...withoutKilled } = validCreature
      expect(serverEventSchema.safeParse(withoutKilled).success).toBe(false)
    })

    it('creature 분기에 name이 없거나 비면 거부한다', () => {
      expect(
        serverEventSchema.safeParse({ ...validCreature, target: { kind: 'creature' } }).success,
      ).toBe(false)
      expect(
        serverEventSchema.safeParse({ ...validCreature, target: { kind: 'creature', name: '' } })
          .success,
      ).toBe(false)
    })

    it('알 수 없는 target.kind와 target의 미지 필드를 거부한다', () => {
      expect(
        serverEventSchema.safeParse({ ...validSelf, target: { kind: 'player' } }).success,
      ).toBe(false)
      expect(
        serverEventSchema.safeParse({ ...validSelf, target: { kind: 'self', name: '나' } }).success,
      ).toBe(false)
    })

    it('actor는 {characterId, name} 형태여야 한다', () => {
      expect(
        serverEventSchema.safeParse({ ...validSelf, actor: { name: '무한도사' } }).success,
      ).toBe(false)
      expect(
        serverEventSchema.safeParse({ ...validSelf, actor: { characterId: 'c2', name: '' } })
          .success,
      ).toBe(false)
      expect(
        serverEventSchema.safeParse({ ...validSelf, actor: { ...actor, level: 3 } }).success,
      ).toBe(false)
    })

    it.each([
      ['self', validSelf],
      ['creature', validCreature],
    ])('%s 분기의 spellName이 빈 문자열이면 거부한다', (_label, payload) => {
      expect(serverEventSchema.safeParse({ ...payload, spellName: '' }).success).toBe(false)
    })

    it('spellName이 없으면 거부한다', () => {
      const { spellName: _spellName, ...withoutSpell } = validCreature
      expect(serverEventSchema.safeParse(withoutSpell).success).toBe(false)
    })

    it('correlationId를 실으면 거부한다 (상태 이벤트)', () => {
      expect(serverEventSchema.safeParse({ ...validSelf, correlationId: 'k1' }).success).toBe(false)
      expect(serverEventSchema.safeParse({ ...validCreature, correlationId: 'k1' }).success).toBe(
        false,
      )
    })
  })

  describe('MagicObservedEvent·isWellFormedMagicObserved (정확한 판별 타입)', () => {
    type WireMagicObserved = Extract<ServerEvent, { type: 'magic:observed' }>
    const actor = { characterId: 'c2', name: '무한도사' }
    const self: WireMagicObserved = {
      type: 'magic:observed',
      actor,
      spellName: '화염',
      target: { kind: 'self' },
    }
    const creature: WireMagicObserved = {
      type: 'magic:observed',
      actor,
      spellName: '화염',
      target: { kind: 'creature', name: '고블린' },
      killed: false,
    }

    it('스키마를 통과하는 두 형태는 정확한 판별 타입으로 좁혀진다', () => {
      expect(isWellFormedMagicObserved(self)).toBe(true)
      expect(isWellFormedMagicObserved(creature)).toBe(true)
    })

    it('self에 killed가 있거나 creature에 killed가 없으면 좁히지 않는다 (스키마 refine과 같은 판정)', () => {
      expect(isWellFormedMagicObserved({ ...self, killed: true })).toBe(false)
      const { killed: _killed, ...creatureWithoutKilled } = creature
      expect(isWellFormedMagicObserved(creatureWithoutKilled)).toBe(false)
    })

    it('정확한 타입은 self 분기의 killed를 never로, creature 분기의 killed를 boolean으로 둔다', () => {
      type SelfBranch = Extract<MagicObservedEvent, { target: { kind: 'self' } }>
      type CreatureBranch = Extract<MagicObservedEvent, { target: { kind: 'creature' } }>
      expectTypeOf<SelfBranch['killed']>().toEqualTypeOf<undefined>()
      expectTypeOf<CreatureBranch['killed']>().toEqualTypeOf<boolean>()
      expectTypeOf<CreatureBranch['target']>().toEqualTypeOf<{ kind: 'creature'; name: string }>()
      expectTypeOf<MagicObservedEvent>().toMatchTypeOf<WireMagicObserved>()
    })
  })
})
