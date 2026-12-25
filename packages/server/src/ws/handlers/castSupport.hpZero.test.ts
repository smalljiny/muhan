import { describe, it, expect, vi, beforeEach } from 'vitest'
import { SPELL_NO, clampVital, resolveHpMax, type Character, type ServerEvent } from 'shared'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { CLERIC } from '../../combat/constants.js'
import { maxRollRng } from '../../combat/dice.testutil.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { assemblePlayerCombatState } from '../../combat/assemblePlayerCombatState.js'
import { spellCooldownSeconds } from '../../magic/castCooldown.js'
import { NOW, actor, callsOfType, run } from './attack.testutil.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { castCommand, knownSpells, nameOf } from '../castFixtures.testutil.js'
import { WALL_NOW, castSetupFor, type CastHarness, type CastSetupOptions } from './cast.testutil.js'

/**
 * 지원 시전 — HP 0 대상(#234, 스펙 §3.5, D9·D10·D12·D13).
 *
 * 실효 HP 출처는 등록 전투상태가 있으면 그 `hpCurrent`, 없으면 라이브 문서 `hpCurrent`다(D10). 단일 대상 주문은
 * HP 0 대상을 주문별 noTarget으로 거부하고(마나·대기시간·일일 카운터·마킹 불변), 전회복은 HP 0 점유자를 목록에서
 * 뺀다(대상 0명이어도 거부하지 않는다 — D13). 분기표 자체는 `supportGates.hpZero.test.ts`가 순수 함수로 고정한다.
 *
 * `castSupport.test.ts`가 800줄 상한을 넘어 이 파일로 분리했다. 하네스는 같다.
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
const THIRD_ID = 'char-3'
const VIGOR_NO_TARGET = '그런 사람은 존재하지 않습니다.'
const FULL_HEAL_NO_TARGET = '그런 사람이 존재하지 습니다.'
const ROOM_VIGOR_COST = 12
/** 명령 id — 거부 응답이 이 값을 반향한다. */
const REQ = 'req-1'
const CLERIC_COOLDOWN = spellCooldownSeconds(CLERIC)
/** 같은 KST 날 — 완치 카운터가 판정 대상이면 차감될 값이다. */
const SAME_DAY = WALL_NOW - 3600

function caster(overrides: Partial<Character> = {}): Character {
  return makeCharacter({
    _id: CASTER_ID,
    name: '시전자',
    class: CLERIC,
    level: 7,
    hpCurrent: 10,
    mpCurrent: 50,
    spells: knownSpells(SPELL_NO.SVIGOR, SPELL_NO.SFHEAL, SPELL_NO.SRVIGO),
    dailyUses: { fullHeal: { cur: 3, lastReset: SAME_DAY } },
    ...overrides,
  })
}

function ally(overrides: Partial<Character> = {}): Character {
  return makeCharacter({
    _id: ALLY_ID,
    name: '조력자',
    accountId: 'acc-2',
    hpCurrent: 5,
    ...overrides,
  })
}

function third(overrides: Partial<Character> = {}): Character {
  return makeCharacter({
    _id: THIRD_ID,
    name: '구경꾼',
    accountId: 'acc-3',
    hpCurrent: 6,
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

/** 다른 플레이어의 전투상태를 hp를 정해 등록한다(전투 중 대상). */
function registerCombat(h: CastHarness, characterId: string, hpCurrent: number): void {
  const live = liveOf(h, characterId)
  h.combatRegistry.register(
    assemblePlayerCombatState(live, composeCharacterFlags(live.character, NOW), {
      hpCurrent,
      mpCurrent: live.character.mpCurrent,
      nextAttackAt: 0,
      nextCastAt: 0,
      charmList: [],
      charmedPlayers: [],
      charmedUntil: 0,
    }),
  )
}

/** 시전자 등록 전투상태(carry) — hp만 정한다. 대기시간은 이미 지났다. */
const casterCarry = (hpCurrent: number): CastSetupOptions['carry'] => ({
  hpCurrent,
  mpCurrent: 50,
  nextAttackAt: 0,
  nextCastAt: NOW - 1,
  charmList: [],
  charmedPlayers: [],
  charmedUntil: 0,
})

const vigorAt = (target?: string) =>
  castCommand(nameOf(SPELL_NO.SVIGOR), target === undefined ? { id: REQ } : { target, id: REQ })

function rejectedWith(message: string): ServerEvent[] {
  return [{ type: 'error', code: 'rule_rejected', message, correlationId: REQ }]
}

const typesOf = (events: readonly ServerEvent[]) => events.map((e) => e.type)

function expectRestored(events: readonly ServerEvent[]): void {
  expect(typesOf(events)).toEqual(['magic:cast', 'character:stats'])
  expect(events[0]).toMatchObject({ type: 'magic:cast', outcome: 'restored' })
}

/** restored heal 응답의 회복량. */
function healAmount(events: readonly ServerEvent[]): number {
  const [cast] = events
  if (cast?.type !== 'magic:cast' || cast.outcome !== 'restored' || cast.effect.kind !== 'heal') {
    throw new Error(`heal 효과가 아니다: ${JSON.stringify(cast)}`)
  }
  return cast.effect.amount
}

// ── HP 출처(D10) ──────────────────────────────────────────────────────────────

describe('지원 시전 — HP 0 대상(#234)', () => {
  describe('실효 HP 출처 — 등록 전투상태 우선, 없으면 라이브 문서(D10)', () => {
    it('대상 등록 전투상태 hp 0 + 라이브 문서 hp 50이면 noTarget으로 거부한다', () => {
      const h = castSetup(caster(), { others: [ally({ hpCurrent: 50 })] })
      registerCombat(h, ALLY_ID, 0)

      expect(run(h.handler, vigorAt('조력자'))).toEqual(rejectedWith(VIGOR_NO_TARGET))
    })

    it('대상 등록 전투상태 hp 10 + 라이브 문서 hp 0이면 통과해 등록 hp 기준으로 회복한다', () => {
      const h = castSetup(caster(), { others: [ally({ hpCurrent: 0 })] })
      registerCombat(h, ALLY_ID, 10)

      const events = run(h.handler, vigorAt('조력자'))

      expectRestored(events)
      const hp = clampVital(10 + healAmount(events), resolveHpMax(docOf(h, ALLY_ID)))
      expect(h.combatRegistry.get(ALLY_ID)?.hpCurrent).toBe(hp)
      expect(docOf(h, ALLY_ID).hpCurrent).toBe(hp)
    })

    it('대상 미등록 + 라이브 문서 hp 0이면 noTarget으로 거부한다', () => {
      const h = castSetup(caster(), { others: [ally({ hpCurrent: 0 })] })

      expect(run(h.handler, vigorAt('조력자'))).toEqual(rejectedWith(VIGOR_NO_TARGET))
    })

    it('시전자 등록 전투상태 hp 0 + 라이브 문서 hp 50이면 자기 시전을 거부한다', () => {
      const h = castSetup(caster({ hpCurrent: 50 }), { carry: casterCarry(0) })

      expect(run(h.handler, vigorAt())).toEqual(rejectedWith(VIGOR_NO_TARGET))
    })

    it('시전자 등록 전투상태 hp 10 + 라이브 문서 hp 0이면 자기 시전이 통과한다', () => {
      const h = castSetup(caster({ hpCurrent: 0 }), { carry: casterCarry(10) })

      expectRestored(run(h.handler, vigorAt()))
    })
  })

  // ── 거부 부작용 없음(D9) ────────────────────────────────────────────────────

  describe('거부 분기는 마나·대기시간·일일 카운터·마킹을 바꾸지 않는다(D9)', () => {
    function expectRejectedWithoutEffects(
      h: CastHarness,
      command: ReturnType<typeof castCommand>,
      message: string,
    ): void {
      const register = vi.spyOn(h.combatRegistry, 'register')
      const registeredBefore = h.combatRegistry.get(CASTER_ID)
      const nextCastAtBefore = registeredBefore?.nextCastAt
      const mpBefore = registeredBefore?.mpCurrent
      const docBefore = docOf(h, CASTER_ID)

      expect(run(h.handler, command)).toEqual(rejectedWith(message))

      expect(register).not.toHaveBeenCalled()
      expect(h.markCharacterDirty).not.toHaveBeenCalled()
      expect(h.sendToCharacter).not.toHaveBeenCalled()
      expect(h.combatRegistry.get(CASTER_ID)).toBe(registeredBefore)
      expect(h.combatRegistry.get(CASTER_ID)?.nextCastAt).toBe(nextCastAtBefore)
      expect(h.combatRegistry.get(CASTER_ID)?.mpCurrent).toBe(mpBefore)
      expect(docOf(h, CASTER_ID)).toBe(docBefore)
      expect(docOf(h, CASTER_ID).mpCurrent).toBe(50)
      expect(docOf(h, CASTER_ID).dailyUses.fullHeal).toEqual({ cur: 3, lastReset: SAME_DAY })
    }

    it('시전자 HP 0 자기 시전(회복, 등록 상태 있음)', () => {
      const h = castSetup(caster(), { carry: casterCarry(0) })
      expectRejectedWithoutEffects(h, vigorAt(), VIGOR_NO_TARGET)
    })

    it('완치 HP 0 자기 시전 — noTarget이 일일 판정보다 앞이라 카운터가 그대로다', () => {
      const h = castSetup(caster({ hpCurrent: 0 }))
      expectRejectedWithoutEffects(
        h,
        castCommand(nameOf(SPELL_NO.SFHEAL), { id: REQ }),
        FULL_HEAL_NO_TARGET,
      )
    })

    it('완치 타인 지목, 대상 HP 0 — 카운터가 그대로다', () => {
      const h = castSetup(caster(), { others: [ally({ hpCurrent: 0 })] })
      const allyBefore = docOf(h, ALLY_ID)
      expectRejectedWithoutEffects(
        h,
        castCommand(nameOf(SPELL_NO.SFHEAL), { target: '조력자', id: REQ }),
        FULL_HEAL_NO_TARGET,
      )
      expect(docOf(h, ALLY_ID)).toBe(allyBefore)
    })
  })

  // ── 전회복(D13) ─────────────────────────────────────────────────────────────

  describe('전회복 — HP 0 점유자는 목록에서 빠진다(D13)', () => {
    const roomVigor = () => castCommand(nameOf(SPELL_NO.SRVIGO))
    const allZero = (options: CastSetupOptions = {}) =>
      castSetup(caster({ hpCurrent: 0 }), {
        others: [ally({ hpCurrent: 0 }), third({ hpCurrent: 0 })],
        ...options,
      })

    function expectNoTargetTouched(h: CastHarness): void {
      expect(h.sendToCharacter).not.toHaveBeenCalled()
      expect(callsOfType(h.sendToCharacter, 'magic:received')).toEqual([])
      expect(callsOfType(h.sendToCharacter, 'magic:observed')).toEqual([])
      expect(docOf(h, CASTER_ID).hpCurrent).toBe(0)
      expect(docOf(h, ALLY_ID).hpCurrent).toBe(0)
      expect(docOf(h, THIRD_ID).hpCurrent).toBe(0)
    }

    it('대상 0명 + 성공 — restored·stats, 마나 12 차감, 대기시간 적용, 반영·통지 없음', () => {
      const h = allZero()

      const events = run(h.handler, roomVigor())

      expectRestored(events)
      expect(docOf(h, CASTER_ID).mpCurrent).toBe(50 - ROOM_VIGOR_COST)
      expect(h.combatRegistry.get(CASTER_ID)?.nextCastAt).toBe(NOW + CLERIC_COOLDOWN)
      expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
      expectNoTargetTouched(h)
    })

    it('대상 0명 + spell_fail — failed·stats, 마나 12 차감, 대기시간 미적용, 반영·통지 없음', () => {
      const h = allZero({ rng: maxRollRng })

      const events = run(h.handler, roomVigor())

      expect(typesOf(events)).toEqual(['magic:cast', 'character:stats'])
      expect(events[0]).toMatchObject({ type: 'magic:cast', outcome: 'failed' })
      expect(docOf(h, CASTER_ID).mpCurrent).toBe(50 - ROOM_VIGOR_COST)
      expect(h.combatRegistry.get(CASTER_ID)?.nextCastAt).not.toBe(NOW + CLERIC_COOLDOWN)
      expect(h.combatRegistry.get(CASTER_ID)?.nextCastAt).toBeLessThanOrEqual(NOW)
      expectNoTargetTouched(h)
    })

    it('일부 HP 0 — HP 0 점유자는 received·회복이 없고 나머지는 회복된다', () => {
      const h = castSetup(caster(), { others: [ally({ hpCurrent: 0 }), third({ hpCurrent: 6 })] })
      const allyBefore = docOf(h, ALLY_ID)

      const events = run(h.handler, roomVigor())

      expectRestored(events)
      expect(callsOfType(h.sendToCharacter, 'magic:received').map(([id]) => id)).toEqual([THIRD_ID])
      expect(callsOfType(h.sendToCharacter, 'character:stats').map(([id]) => id)).toEqual([
        THIRD_ID,
      ])
      expect(docOf(h, ALLY_ID)).toBe(allyBefore)
      expect(docOf(h, ALLY_ID).hpCurrent).toBe(0)
      expect(docOf(h, THIRD_ID).hpCurrent).toBeGreaterThan(6)
      expect(docOf(h, CASTER_ID).hpCurrent).toBeGreaterThan(10)
    })
  })
})
