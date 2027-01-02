import { describe, it, expect, expectTypeOf } from 'vitest'
import { serverEventSchema } from './events.js'
import {
  isWellFormedMagicObserved,
  type MagicObservedEvent,
  type ServerEvent,
  type SupportEffect,
  type SupportTarget,
} from '../index.js'

/**
 * 주문 시전 결과 이벤트(`magic:cast`·`magic:received`·`magic:observed`) 계약 테스트.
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
      targetHealth: { cells: 8, tier: 'yellow' },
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

    describe('outcome restored (지원 주문)', () => {
      const TARGETS = [
        ['self', { kind: 'self' }],
        ['player', { kind: 'player', name: '무한도사' }],
        ['room', { kind: 'room' }],
      ] as const
      const EFFECTS = [
        ['heal', { kind: 'heal', amount: 12 }],
        ['fullHeal', { kind: 'fullHeal' }],
        ['restore', { kind: 'restore', amount: 30, manaRestored: true }],
        ['cure poison', { kind: 'cure', status: 'poison' }],
        ['cure disease', { kind: 'cure', status: 'disease' }],
        ['cure blind', { kind: 'cure', status: 'blind' }],
      ] as const
      const CASES = TARGETS.flatMap(([targetLabel, target]) =>
        EFFECTS.map(([effectLabel, effect]) => [targetLabel, effectLabel, target, effect] as const),
      )
      const restored = (effect: unknown, target: unknown = { kind: 'self' }) => ({
        type: 'magic:cast',
        outcome: 'restored',
        spellName: '회복',
        target,
        effect,
      })

      it.each(CASES)('target %s × effect %s를 그대로 싣고 통과한다', (_t, _e, target, effect) => {
        const payload = restored(effect, target)
        expect(serverEventSchema.parse(payload)).toEqual(payload)
      })

      it('heal·restore의 amount 0은 통과하고 manaRestored false도 통과한다', () => {
        expect(serverEventSchema.safeParse(restored({ kind: 'heal', amount: 0 })).success).toBe(
          true,
        )
        expect(
          serverEventSchema.safeParse(restored({ kind: 'restore', amount: 0, manaRestored: false }))
            .success,
        ).toBe(true)
      })

      it.each([
        ['heal 음수', { kind: 'heal', amount: -1 }],
        ['heal 비정수', { kind: 'heal', amount: 1.5 }],
        ['restore 음수', { kind: 'restore', amount: -1, manaRestored: false }],
        ['restore 비정수', { kind: 'restore', amount: 2.5, manaRestored: false }],
      ])('amount가 %s이면 거부한다', (_label, effect) => {
        expect(serverEventSchema.safeParse(restored(effect)).success).toBe(false)
      })

      it('cure.status가 미지 값이면 거부한다', () => {
        expect(
          serverEventSchema.safeParse(restored({ kind: 'cure', status: 'curse' })).success,
        ).toBe(false)
      })

      it('effect 필수 필드가 빠지면 거부한다', () => {
        expect(serverEventSchema.safeParse(restored({ kind: 'heal' })).success).toBe(false)
        expect(serverEventSchema.safeParse(restored({ kind: 'restore', amount: 3 })).success).toBe(
          false,
        )
        expect(serverEventSchema.safeParse(restored({ kind: 'cure' })).success).toBe(false)
        expect(serverEventSchema.safeParse(restored({ kind: 'revive' })).success).toBe(false)
      })

      it('바깥·effect·target에 속하지 않는 필드를 실으면 거부한다 (strict)', () => {
        expect(
          serverEventSchema.safeParse({ ...restored({ kind: 'fullHeal' }), damage: 3 }).success,
        ).toBe(false)
        expect(serverEventSchema.safeParse(restored({ kind: 'fullHeal', amount: 3 })).success).toBe(
          false,
        )
        expect(
          serverEventSchema.safeParse(restored({ kind: 'heal', amount: 3, manaRestored: true }))
            .success,
        ).toBe(false)
        expect(
          serverEventSchema.safeParse(restored({ kind: 'fullHeal' }, { kind: 'self', name: '나' }))
            .success,
        ).toBe(false)
        expect(
          serverEventSchema.safeParse({ ...restored({ kind: 'fullHeal' }), correlationId: 'k1' })
            .success,
        ).toBe(false)
      })

      it('player target에 name이 없거나 비면 거부한다', () => {
        expect(
          serverEventSchema.safeParse(restored({ kind: 'fullHeal' }, { kind: 'player' })).success,
        ).toBe(false)
        expect(
          serverEventSchema.safeParse(restored({ kind: 'fullHeal' }, { kind: 'player', name: '' }))
            .success,
        ).toBe(false)
      })

      it('알 수 없는 target.kind(creature 포함)를 거부한다', () => {
        expect(
          serverEventSchema.safeParse(
            restored({ kind: 'fullHeal' }, { kind: 'creature', name: '고블린' }),
          ).success,
        ).toBe(false)
      })

      it('spellName·target·effect가 빠지거나 spellName이 비면 거부한다', () => {
        const full = restored({ kind: 'fullHeal' }) as Record<string, unknown>
        for (const field of ['spellName', 'target', 'effect']) {
          const { [field]: _omitted, ...rest } = full
          expect(serverEventSchema.safeParse(rest).success).toBe(false)
        }
        expect(serverEventSchema.safeParse({ ...full, spellName: '' }).success).toBe(false)
      })

      const PLAYER = { kind: 'player', name: '테스토스' }

      it.each([
        ['uncurse × self', { kind: 'uncurse' }, { kind: 'self' }],
        ['uncurse × player', { kind: 'uncurse' }, PLAYER],
        ['teleport 성공 × self', { kind: 'teleport', resisted: false }, { kind: 'self' }],
        ['teleport 성공 × player', { kind: 'teleport', resisted: false }, PLAYER],
        ['teleport 저항 × player', { kind: 'teleport', resisted: true }, PLAYER],
      ])('%s를 그대로 싣고 통과한다', (_label, effect, target) => {
        const payload = restored(effect, target)
        expect(serverEventSchema.parse(payload)).toEqual(payload)
      })

      // 허용하지 않는 조합은 issue 경로까지 확인한다 — 미지 kind 거부와 구분한다.
      it.each([
        ['uncurse × room', { kind: 'uncurse' }, { kind: 'room' }],
        ['teleport 성공 × room', { kind: 'teleport', resisted: false }, { kind: 'room' }],
        ['teleport 저항 × room', { kind: 'teleport', resisted: true }, { kind: 'room' }],
        ['teleport 저항 × self', { kind: 'teleport', resisted: true }, { kind: 'self' }],
      ])('%s 조합을 거부한다', (_label, effect, target) => {
        const result = serverEventSchema.safeParse(restored(effect, target))
        expect(result.error?.issues.map((issue) => issue.path)).toEqual([['target']])
      })

      it.each([
        ['resisted 누락', { kind: 'teleport' }, 'invalid_type'],
        ['uncurse에 남는 필드', { kind: 'uncurse', resisted: false }, 'unrecognized_keys'],
      ])('%s — 거부한다', (_label, effect, code) => {
        const result = serverEventSchema.safeParse(restored(effect, PLAYER))
        expect(result.error?.issues.map((issue) => issue.code)).toEqual([code])
      })
    })
  })

  describe('magic:received', () => {
    const actor = { characterId: 'c2', name: '무한도사' }
    const validReceived = {
      type: 'magic:received',
      actor,
      spellName: '해독',
      effect: { kind: 'cure', status: 'poison' },
    }

    it.each([
      ['heal', { kind: 'heal', amount: 5 }],
      ['fullHeal', { kind: 'fullHeal' }],
      ['restore', { kind: 'restore', amount: 9, manaRestored: false }],
      ['cure', { kind: 'cure', status: 'blind' }],
      ['uncurse', { kind: 'uncurse' }],
      ['teleport 성공', { kind: 'teleport', resisted: false }],
      ['teleport 저항', { kind: 'teleport', resisted: true }],
    ])('effect %s를 그대로 싣고 통과한다', (_label, effect) => {
      const payload = { ...validReceived, effect }
      expect(serverEventSchema.parse(payload)).toEqual(payload)
    })

    it('correlationId를 실으면 거부한다 (상태 이벤트)', () => {
      expect(serverEventSchema.safeParse({ ...validReceived, correlationId: 'k1' }).success).toBe(
        false,
      )
    })

    it('미지 필드·필수 필드 누락·빈 spellName을 거부한다', () => {
      expect(
        serverEventSchema.safeParse({ ...validReceived, target: { kind: 'self' } }).success,
      ).toBe(false)
      for (const field of ['actor', 'spellName', 'effect']) {
        const { [field]: _omitted, ...rest } = validReceived as Record<string, unknown>
        expect(serverEventSchema.safeParse(rest).success).toBe(false)
      }
      expect(serverEventSchema.safeParse({ ...validReceived, spellName: '' }).success).toBe(false)
    })

    it('actor는 {characterId, name} 형태여야 한다', () => {
      expect(
        serverEventSchema.safeParse({ ...validReceived, actor: { name: '무한도사' } }).success,
      ).toBe(false)
      expect(
        serverEventSchema.safeParse({ ...validReceived, actor: { ...actor, level: 3 } }).success,
      ).toBe(false)
    })

    it('effect의 계약 위반(음수 amount·미지 status)을 거부한다', () => {
      expect(
        serverEventSchema.safeParse({ ...validReceived, effect: { kind: 'heal', amount: -2 } })
          .success,
      ).toBe(false)
      expect(
        serverEventSchema.safeParse({ ...validReceived, effect: { kind: 'cure', status: 'x' } })
          .success,
      ).toBe(false)
    })
  })

  describe('talk:replied 지원 주문 결과', () => {
    it.each([
      ['uncurse', { kind: 'uncurse' }],
      ['teleport 성공', { kind: 'teleport', resisted: false }],
      ['teleport 저항', { kind: 'teleport', resisted: true }],
    ])('effect %s를 그대로 싣고 통과한다', (_label, effect) => {
      const payload = {
        type: 'talk:replied',
        creatureName: '포졸',
        reply: { kind: 'said', text: '안녕' },
        action: { kind: 'cast', spellName: '축지법', result: { kind: 'support', effect } },
      }
      expect(serverEventSchema.parse(payload)).toEqual(payload)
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

    describe('player 대상 (지원 주문 타인 시전)', () => {
      const validPlayer = {
        type: 'magic:observed',
        actor,
        spellName: '회복',
        target: { kind: 'player', name: '테스토스' },
      }

      it('player 분기는 killed 없이 통과한다', () => {
        expect(serverEventSchema.parse(validPlayer)).toEqual(validPlayer)
      })

      it('player 분기에 killed가 있으면 거부한다 (hasConsistentKilled)', () => {
        expect(serverEventSchema.safeParse({ ...validPlayer, killed: false }).success).toBe(false)
        expect(serverEventSchema.safeParse({ ...validPlayer, killed: true }).success).toBe(false)
      })

      it('player 분기의 name이 비거나 미지 필드가 있으면 거부한다', () => {
        expect(
          serverEventSchema.safeParse({ ...validPlayer, target: { kind: 'player', name: '' } })
            .success,
        ).toBe(false)
        expect(
          serverEventSchema.safeParse({
            ...validPlayer,
            target: { kind: 'player', name: '테스토스', characterId: 'c9' },
          }).success,
        ).toBe(false)
      })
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

    it('player 분기는 killed 없이 좁혀지고 killed가 있으면 좁히지 않는다', () => {
      const player: WireMagicObserved = {
        type: 'magic:observed',
        actor,
        spellName: '회복',
        target: { kind: 'player', name: '테스토스' },
      }
      expect(isWellFormedMagicObserved(player)).toBe(true)
      expect(isWellFormedMagicObserved({ ...player, killed: false })).toBe(false)
      type PlayerBranch = Extract<MagicObservedEvent, { target: { kind: 'player' } }>
      expectTypeOf<PlayerBranch['killed']>().toEqualTypeOf<undefined>()
      expectTypeOf<PlayerBranch['target']>().toEqualTypeOf<{ kind: 'player'; name: string }>()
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

  describe('SupportEffect·SupportTarget (지원 주문 공용 타입)', () => {
    it('효과는 kind 판별 유니언 6종, 대상은 self·player·room 3종이다', () => {
      expectTypeOf<SupportEffect['kind']>().toEqualTypeOf<
        'heal' | 'fullHeal' | 'restore' | 'cure' | 'uncurse' | 'teleport'
      >()
      expectTypeOf<Extract<SupportEffect, { kind: 'cure' }>['status']>().toEqualTypeOf<
        'poison' | 'disease' | 'blind'
      >()
      expectTypeOf<SupportTarget['kind']>().toEqualTypeOf<'self' | 'player' | 'room'>()
      expectTypeOf<Extract<SupportTarget, { kind: 'player' }>['name']>().toEqualTypeOf<string>()
    })
  })
})
