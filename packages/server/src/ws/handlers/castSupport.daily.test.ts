import { describe, it, expect, vi, beforeEach } from 'vitest'
import { SPELL_NO, type Character, type ClientCommand, type ServerEvent } from 'shared'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { CARETAKER, CLERIC, INVINCIBLE } from '../../combat/constants.js'
import { fullHealDailyMax, type DailyCounter } from '../../magic/dailyLimit.js'
import { spellCooldownSeconds } from '../../magic/castCooldown.js'
import { NOW, actor, run } from './attack.testutil.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { castCommand, knownSpells, nameOf } from '../castFixtures.testutil.js'
import { WALL_NOW, castSetupFor, type CastHarness, type CastSetupOptions } from './cast.testutil.js'

/**
 * 지원 시전 — 완치 일일 제한(#232, 스펙 §3.3·§3.4, D5·D6·D8).
 *
 * 판정 위치는 대상 해석 뒤·마나 차감 전이다(D5). 거부는 `error{rule_rejected}`이고 마나·대기시간·카운터·
 * 마킹을 바꾸지 않는다. 통과하면 차감된 카운터를 3단계 마나 반영과 같은 `register`로 문서에 쓴다.
 * CARETAKER↑는 판정도 차감도 하지 않는다(D6). 벽시계는 `wallClockSec` seam(epoch 초)으로 주입한다(D8).
 *
 * `castSupport.test.ts`가 800줄 상한에 가까워 일일 제한 케이스는 이 파일로 분리했다. 하네스는 같다.
 */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

beforeEach(() => {
  vi.clearAllMocks()
})

// ── 픽스처 ────────────────────────────────────────────────────────────────────

const CASTER_ID = actor.characterId
const ALLY_ID = 'char-2'
const DAILY_REJECT = '당신의 몸이 너무 피곤해 이 주술을 더 이상 펼칠 수 없습니다.'
const FULL_HEAL_NO_TARGET = '그런 사람이 존재하지 습니다.'
const MANA_SHORT = '당신의 도력이 부족합니다.'
const CASTER_LEVEL = 7

/** 같은 KST 날(WALL_NOW = KST 12:00의 1시간 전). */
const SAME_DAY = WALL_NOW - 3600
/** 전날 KST(정확히 24시간 전). */
const PREV_DAY = WALL_NOW - 86_400

function counter(cur: number, lastReset: number): Character['dailyUses'] {
  return { fullHeal: { cur, lastReset } }
}

/** 시전자 — CLERIC·완치 습득·MP 충분. HP를 낮춰 완치 효과가 실제로 보이게 한다. */
function caster(overrides: Partial<Character> = {}): Character {
  return makeCharacter({
    _id: CASTER_ID,
    name: '시전자',
    class: CLERIC,
    level: CASTER_LEVEL,
    hpCurrent: 10,
    mpCurrent: 50,
    spells: knownSpells(SPELL_NO.SFHEAL, SPELL_NO.SVIGOR),
    dailyUses: counter(3, SAME_DAY),
    ...overrides,
  })
}

function ally(overrides: Partial<Character> = {}): Character {
  return makeCharacter({
    _id: ALLY_ID,
    name: '조력자',
    accountId: 'acc-2',
    hpCurrent: 5,
    dailyUses: counter(4, SAME_DAY),
    ...overrides,
  })
}

function castSetup(casterDoc: Character, options: CastSetupOptions = {}): CastHarness {
  return castSetupFor(() => casterDoc, options)
}

function liveOf(h: CastHarness, characterId: string): LiveCharacter {
  const live = h.liveRegistry.get(characterId)
  if (live === undefined) throw new Error(`라이브 엔트리 없음: ${characterId}`)
  return live
}

function docOf(h: CastHarness, characterId: string): Character {
  return liveOf(h, characterId).character
}

function fullHealOf(h: CastHarness, characterId: string): DailyCounter {
  return docOf(h, characterId).dailyUses.fullHeal
}

const fullHeal = (extra: Parameters<typeof castCommand>[1] = {}): ClientCommand =>
  castCommand(nameOf(SPELL_NO.SFHEAL), extra)

function rejectedWith(message: string): ServerEvent[] {
  return [{ type: 'error', code: 'rule_rejected', message, correlationId: 'req-1' }]
}

function expectRestored(events: readonly ServerEvent[]): void {
  expect(events.map((e) => e.type)).toEqual(['magic:cast', 'character:stats'])
  expect(events[0]).toMatchObject({ type: 'magic:cast', outcome: 'restored' })
}

// ── 거부(G2 a) ────────────────────────────────────────────────────────────────

describe('지원 시전 — 완치 일일 제한(#232)', () => {
  describe('거부(G2 a)', () => {
    it('같은 날 잔여 0이면 오라클 문구로 거부하고 문서·마킹·전투 등록을 건드리지 않는다', () => {
      const h = castSetup(caster({ dailyUses: counter(0, SAME_DAY) }))
      const register = vi.spyOn(h.combatRegistry, 'register')
      const docBefore = docOf(h, CASTER_ID)

      const events = run(h.handler, fullHeal({ id: 'req-1' }))

      expect(events).toEqual(rejectedWith(DAILY_REJECT))
      expect(docOf(h, CASTER_ID)).toBe(docBefore)
      expect(docOf(h, CASTER_ID).mpCurrent).toBe(50)
      expect(fullHealOf(h, CASTER_ID)).toEqual({ cur: 0, lastReset: SAME_DAY })
      // 미등록이던 시전자는 계속 미등록이다(nextCastAt을 쓸 대상 자체가 없다).
      expect(register).not.toHaveBeenCalled()
      expect(h.combatRegistry.get(CASTER_ID)).toBeUndefined()
      expect(h.markCharacterDirty).not.toHaveBeenCalled()
      expect(h.sendToCharacter).not.toHaveBeenCalled()
    })

    it('전투 등록 중이면 등록 상태의 MP·nextCastAt이 그대로다', () => {
      const h = castSetup(caster({ dailyUses: counter(0, SAME_DAY) }), {
        carry: {
          hpCurrent: 10,
          mpCurrent: 40,
          nextAttackAt: 0,
          nextCastAt: NOW - 1,
          charmList: [],
          charmedPlayers: [],
          charmedUntil: 0,
        },
      })
      const registeredBefore = h.combatRegistry.get(CASTER_ID)

      const events = run(h.handler, fullHeal({ id: 'req-1' }))

      expect(events).toEqual(rejectedWith(DAILY_REJECT))
      expect(h.combatRegistry.get(CASTER_ID)).toBe(registeredBefore)
      expect(h.combatRegistry.get(CASTER_ID)).toMatchObject({ mpCurrent: 40, nextCastAt: NOW - 1 })
      expect(h.markCharacterDirty).not.toHaveBeenCalled()
    })
  })

  // ── 통과·리셋·레벨(G2 b·c) ─────────────────────────────────────────────────

  describe('통과', () => {
    it('같은 날 잔여 3이면 시전하고 문서 카운터가 2가 된다(lastReset 불변, 마킹 스냅샷에도 2)', () => {
      const h = castSetup(caster({ dailyUses: counter(3, SAME_DAY) }))

      expectRestored(run(h.handler, fullHeal()))

      expect(fullHealOf(h, CASTER_ID)).toEqual({ cur: 2, lastReset: SAME_DAY })
      expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
      const marked = h.markCharacterDirty.mock.calls[0]?.[1]
      expect(marked?.dailyUses.fullHeal).toEqual({ cur: 2, lastReset: SAME_DAY })
      expect(docOf(h, CASTER_ID).mpCurrent).toBe(30)
    })

    it('(G2 b) KST 전날 lastReset이면 리셋 시점 레벨 최대치로 채운 뒤 1 차감하고 lastReset = now다', () => {
      const h = castSetup(caster({ dailyUses: counter(0, PREV_DAY) }))

      expectRestored(run(h.handler, fullHeal()))

      expect(fullHealOf(h, CASTER_ID)).toEqual({
        cur: fullHealDailyMax(CASTER_LEVEL) - 1,
        lastReset: WALL_NOW,
      })
    })

    it('(G2 c) 같은 날 레벨이 바뀌어도 잔여 횟수는 최대치로 다시 채워지지 않는다', () => {
      const h = castSetup(caster({ dailyUses: counter(5, SAME_DAY) }))
      expectRestored(run(h.handler, fullHeal()))
      expect(fullHealOf(h, CASTER_ID).cur).toBe(4)

      const live = liveOf(h, CASTER_ID)
      h.liveRegistry.register({ ...live, character: { ...live.character, level: 100 } })
      // 대기시간을 넘긴 단조 틱 — 벽시계(같은 날)와 무관하다(D8).
      h.nowFn.mockReturnValue(NOW + spellCooldownSeconds(CLERIC) + 1)

      expectRestored(run(h.handler, fullHeal()))

      expect(fullHealOf(h, CASTER_ID)).toEqual({ cur: 3, lastReset: SAME_DAY })
    })
  })

  // ── CARETAKER↑(G2 d) ───────────────────────────────────────────────────────

  describe('CARETAKER↑ 면제(G2 d)', () => {
    it('CARETAKER는 잔여 0이어도 시전하고 카운터가 그대로다', () => {
      const h = castSetup(caster({ class: CARETAKER, dailyUses: counter(0, SAME_DAY) }))

      expectRestored(run(h.handler, fullHeal()))

      expect(fullHealOf(h, CASTER_ID)).toEqual({ cur: 0, lastReset: SAME_DAY })
    })

    it('CARETAKER는 날짜가 바뀐 lastReset이어도 리셋하지 않는다', () => {
      const h = castSetup(caster({ class: CARETAKER, dailyUses: counter(0, PREV_DAY) }))

      expectRestored(run(h.handler, fullHeal()))

      expect(fullHealOf(h, CASTER_ID)).toEqual({ cur: 0, lastReset: PREV_DAY })
    })

    it('INVINCIBLE(CARETAKER 미만)은 판정 대상이라 잔여 0이면 거부한다', () => {
      const h = castSetup(caster({ class: INVINCIBLE, dailyUses: counter(0, SAME_DAY) }))

      expect(run(h.handler, fullHeal({ id: 'req-1' }))).toEqual(rejectedWith(DAILY_REJECT))
      expect(fullHealOf(h, CASTER_ID)).toEqual({ cur: 0, lastReset: SAME_DAY })
    })
  })

  // ── 순서(G2 e·게이트 우선) ──────────────────────────────────────────────────

  describe('판정 순서', () => {
    it('(G2 e) 잔여 0이어도 방에 없는 이름 지목은 대상 없음 문구가 먼저다', () => {
      const h = castSetup(caster({ dailyUses: counter(0, SAME_DAY) }))

      const events = run(h.handler, fullHeal({ target: '유령', id: 'req-1' }))

      expect(events).toEqual(rejectedWith(FULL_HEAL_NO_TARGET))
    })

    it('잔여 0이어도 MP 19면 마나 문구가 먼저다', () => {
      const h = castSetup(caster({ mpCurrent: 19, dailyUses: counter(0, SAME_DAY) }))

      expect(run(h.handler, fullHeal({ id: 'req-1' }))).toEqual(rejectedWith(MANA_SHORT))
    })
  })

  // ── 범위 ──────────────────────────────────────────────────────────────────

  describe('차감 범위', () => {
    it('타인 지목 완치는 시전자 카운터만 차감하고 대상 카운터는 그대로다', () => {
      const h = castSetup(caster({ dailyUses: counter(3, SAME_DAY) }), { others: [ally()] })

      const allyHpBefore = docOf(h, ALLY_ID).hpCurrent

      const events = run(h.handler, fullHeal({ target: '조력자' }))

      expectRestored(events)
      expect(events[0]).toMatchObject({ target: { kind: 'player' } })
      // 완치 효과가 대상에게 실제로 반영됐다(타인 시전 경로를 탔다).
      expect(docOf(h, ALLY_ID).hpCurrent).toBeGreaterThan(allyHpBefore)
      expect(fullHealOf(h, CASTER_ID)).toEqual({ cur: 2, lastReset: SAME_DAY })
      expect(fullHealOf(h, ALLY_ID)).toEqual({ cur: 4, lastReset: SAME_DAY })
    })

    it('비대상 지원 주문(회복)은 잔여 0이어도 시전하고 카운터를 건드리지 않는다', () => {
      const h = castSetup(caster({ dailyUses: counter(0, SAME_DAY) }))

      expectRestored(run(h.handler, castCommand(nameOf(SPELL_NO.SVIGOR))))

      expect(fullHealOf(h, CASTER_ID)).toEqual({ cur: 0, lastReset: SAME_DAY })
    })
  })
})
