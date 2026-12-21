import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import type { Character } from 'shared'
import { MMALES, MPURIT, MTRADE, MUNSTL } from '../../world/hexFlags.js'
import { canPeekOrSteal, peekChance } from '../../world/peekSteal.js'
import { flagsHex, makeCreature, makeItem } from '../../world/roomFixtures.testutil.js'
import { createPeekHandler } from './peek.js'
import {
  ACTOR_ID,
  CORRELATION_ID,
  CREATURE_ID,
  CREATURE_NAME,
  NOW,
  VICTIM_ID,
  VICTIM_NAME,
  blind,
  breathesWater,
  resistsCold,
  runHandler,
  setupPeekSteal,
} from './peekSteal.testutil.js'

/**
 * 엿봐 굴림 소비 property(스펙 D6) — 임의 클래스·레벨·대상·보호 비트·실명·대기·굴림 스크립트에서:
 *
 * - rng 호출 수는 굴림 전 거부(직업·실명·대상 없음·대기·보호) 0, 첫 굴림 실패 1, 그 밖 2다
 *   (command4.c:1004·1011 — 들킴 굴림은 CARETAKER 이상에서도 소비된다).
 * - 응답 이벤트가 모두 `serverEventSchema`를 통과한다(`runHandler`가 단언).
 * - 행위자·대상의 라이브 엔트리 참조가 그대로다(엿봐는 상태를 바꾸지 않는다).
 */

type TargetKind = 'player' | 'creature' | 'missing'
type Protection = 'none' | 'first' | 'second' | 'third'

const scenarioArb = fc.record({
  cls: fc.integer({ min: 0, max: 12 }),
  level: fc.integer({ min: 1, max: 64 }),
  targetLevel: fc.integer({ min: 1, max: 64 }),
  targetKind: fc.constantFrom<TargetKind>('player', 'creature', 'missing'),
  protection: fc.constantFrom<Protection>('none', 'none', 'first', 'second', 'third'),
  isBlind: fc.boolean(),
  pendingWait: fc.integer({ min: 0, max: 5 }),
  male: fc.boolean(),
  rolls: fc.tuple(fc.integer({ min: 1, max: 100 }), fc.integer({ min: 1, max: 100 })),
})

type Scenario = typeof scenarioArb extends fc.Arbitrary<infer T> ? T : never

/** 사람 대상 보호 상태 — 비트 15(PEAVES)는 생산자가 없어 냉기 저항·수생 둘만 켤 수 있다(D7). */
function playerProtection(protection: Protection): Partial<Character> {
  if (protection === 'first') return resistsCold
  if (protection === 'second') return breathesWater
  return {}
}

/** 몬스터 보호 비트 — MUNSTL·MTRADE·MPURIT(command4.c:996). */
function creatureProtection(protection: Protection): number[] {
  if (protection === 'first') return [MUNSTL]
  if (protection === 'second') return [MTRADE]
  if (protection === 'third') return [MPURIT]
  return []
}

/** 원본 순서대로 굴림 전 거부인지 — 직업(:959) → 실명(:964) → 대상(:974-981) → 대기(:988) → 보호(:996). */
function rejectedBeforeRoll(s: Scenario): boolean {
  if (!canPeekOrSteal(s.cls)) return true
  if (s.isBlind) return true
  if (s.targetKind === 'missing') return true
  if (s.pendingWait > 0) return true
  const guarded = s.targetKind === 'creature' ? s.protection !== 'none' : isPlayerGuarded(s)
  return guarded && s.cls < 12
}

function isPlayerGuarded(s: Scenario): boolean {
  return s.protection === 'first' || s.protection === 'second'
}

function expectedRngCalls(s: Scenario): number {
  if (rejectedBeforeRoll(s)) return 0
  const chance = peekChance({ level: s.level, targetLevel: s.targetLevel, class: s.cls })
  return s.rolls[0] > chance ? 1 : 2
}

function arrange(s: Scenario) {
  const creature = makeCreature(CREATURE_ID, CREATURE_NAME, {
    level: s.targetLevel,
    flags: flagsHex(...creatureProtection(s.protection), ...(s.male ? [MMALES] : [])),
    inventory: [makeItem('it-1', '소주')],
  })
  const h = setupPeekSteal({
    actor: { class: s.cls, level: s.level, ...(s.isBlind ? blind : {}) },
    victim: {
      level: s.targetLevel,
      gender: s.male ? 1 : 2,
      ...playerProtection(s.protection),
    },
    creatures: s.targetKind === 'creature' ? [creature] : [],
    rolls: s.rolls,
  })
  if (s.pendingWait > 0) h.deps.peekCooldowns.consume(ACTOR_ID, NOW, s.pendingWait)
  const target =
    s.targetKind === 'creature'
      ? CREATURE_NAME
      : s.targetKind === 'player'
        ? VICTIM_NAME
        : '없는이름'
  return { h, target }
}

describe('peek property — 굴림 소비·스키마·엔트리 불변', () => {
  it('rng 호출 수는 굴림 전 거부 0, 첫 굴림 실패 1, 그 밖 2다', () => {
    fc.assert(
      fc.property(scenarioArb, (s) => {
        const { h, target } = arrange(s)
        const actorBefore = h.liveOf(ACTOR_ID)
        const victimBefore = h.liveOf(VICTIM_ID)

        const events = runHandler(createPeekHandler(h.deps), {
          type: 'world:peek',
          target,
          id: CORRELATION_ID,
        })

        expect(h.rng).toHaveBeenCalledTimes(expectedRngCalls(s))
        for (const call of h.rng.mock.calls) expect(call).toEqual([1, 100])
        expect(events.length).toBeGreaterThan(0)
        expect(h.liveOf(ACTOR_ID)).toBe(actorBefore)
        expect(h.liveOf(VICTIM_ID)).toBe(victimBefore)
        expect(h.register).not.toHaveBeenCalled()
        expect(h.releaseStealth).not.toHaveBeenCalled()
        expect(h.releaseInvisibility).not.toHaveBeenCalled()
      }),
      { numRuns: 300 },
    )
  })

  it('굴림까지 가면 대기가 5초 기록되고, 굴림 전 거부 중 대기 이전 단계는 대기를 남기지 않는다', () => {
    fc.assert(
      fc.property(scenarioArb, (s) => {
        const { h, target } = arrange(s)

        runHandler(createPeekHandler(h.deps), { type: 'world:peek', target, id: CORRELATION_ID })

        const remaining = h.deps.peekCooldowns.remaining(ACTOR_ID, NOW)
        const beforeWait = !canPeekOrSteal(s.cls) || s.isBlind || s.targetKind === 'missing'
        expect(remaining).toBe(beforeWait || s.pendingWait > 0 ? s.pendingWait : 5)
      }),
      { numRuns: 200 },
    )
  })
})
