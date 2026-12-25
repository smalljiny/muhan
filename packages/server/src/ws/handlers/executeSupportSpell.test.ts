import { describe, it, expect, vi } from 'vitest'
import { SPELL_NO, spellByNo, type Character, type ServerEvent } from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { assemblePlayerCombatState, toCarry } from '../../combat/assemblePlayerCombatState.js'
import { CARETAKER } from '../../combat/constants.js'
import { maxRollRng } from '../../combat/dice.testutil.js'
import { INDEFINITE_UNTIL, grantPoison, isPoisonActive } from '../../combat/statusEffects.js'
import { ITEM_DELIVERIES, type SpellDelivery } from '../../magic/castContext.js'
import { SUPPORT_SPELLS, type SupportSpell } from '../../magic/supportSpells.js'
import type { ResolvedSupportTarget } from './castEvents.js'
import {
  ALLY_ID,
  CASTER_ID,
  THIRD_ID,
  ally,
  caster,
  castSetup,
  docOf,
  sentOf,
  third,
} from './castSupport.testutil.js'
import { WALL_NOW, type CastHarness } from './cast.testutil.js'
import {
  executeSupportSpell,
  supportNoticeOf,
  type SupportExecutionInput,
  type SupportNotice,
} from './executeSupportSpell.js'
import { makeSpellWorld } from './spellWorld.testutil.js'

/**
 * executeSupportSpell — ws 지원 시전 경로의 "게이트 뒤 실행부"(등록 → 실행 → 시전자 반영 → 대상 반영 → 통지)를
 * delivery를 받아 실행한다. 대기시간(`nextCastAt`)·일일 판정은 실행기 밖 CAST 래퍼 몫이다. `succeeded`는 효과
 * 성공(원본 반환 `n`, restored)이다. `notice`는 경로별 통지 문구 선택 키다(T4.4 표).
 *
 * 타인 대상 물약("자신에게만" 거부)은 물약 명령에 대상 필드가 없어 도달하지 않는다 — 표에 물약·타인 행이 없다.
 */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

// ── 통지 정책 표(T4.4) ──────────────────────────────────────────────────────────

type TargetKind = ResolvedSupportTarget['kind']
type NoticeRow = readonly [string, number, SpellDelivery, TargetKind, boolean, SupportNotice]

/** [이름, 주문, 경로, 대상, 상태 걸림, 기대 notice] — 원본 줄은 각 블록 주석. */
const NOTICE_TABLE: readonly NoticeRow[] = [
  // 회복 magic2.c:88-98(자기) · :152-161(타인)
  ['회복', SPELL_NO.SVIGOR, 'cast', 'self', false, 'cast'],
  ['회복', SPELL_NO.SVIGOR, 'scroll', 'self', false, 'cast'],
  ['회복', SPELL_NO.SVIGOR, 'potion', 'self', false, 'item'],
  ['회복', SPELL_NO.SVIGOR, 'wand', 'self', false, 'item'],
  ['회복', SPELL_NO.SVIGOR, 'cast', 'player', false, 'cast'],
  ['회복', SPELL_NO.SVIGOR, 'scroll', 'player', false, 'cast'],
  ['회복', SPELL_NO.SVIGOR, 'wand', 'player', false, 'cast'],
  // 원기회복 magic2.c:530-540 · :595-602
  ['원기회복', SPELL_NO.SMENDW, 'cast', 'self', false, 'cast'],
  ['원기회복', SPELL_NO.SMENDW, 'scroll', 'self', false, 'cast'],
  ['원기회복', SPELL_NO.SMENDW, 'potion', 'self', false, 'item'],
  ['원기회복', SPELL_NO.SMENDW, 'wand', 'self', false, 'item'],
  ['원기회복', SPELL_NO.SMENDW, 'scroll', 'player', false, 'cast'],
  ['원기회복', SPELL_NO.SMENDW, 'wand', 'player', false, 'cast'],
  // 완치 magic5.c:294-304 · :340-348
  ['완치', SPELL_NO.SFHEAL, 'cast', 'self', false, 'cast'],
  ['완치', SPELL_NO.SFHEAL, 'scroll', 'self', false, 'cast'],
  ['완치', SPELL_NO.SFHEAL, 'potion', 'self', false, 'item'],
  ['완치', SPELL_NO.SFHEAL, 'wand', 'self', false, 'item'],
  ['완치', SPELL_NO.SFHEAL, 'scroll', 'player', false, 'cast'],
  ['완치', SPELL_NO.SFHEAL, 'wand', 'player', false, 'cast'],
  // 해독 magic2.c:216-226 · :260-269 — 물약은 중독(PPOISN, `&&`)이면 정화 문구, 아니면 실패 문구
  ['해독', SPELL_NO.SCUREP, 'cast', 'self', true, 'cast'],
  ['해독', SPELL_NO.SCUREP, 'scroll', 'self', true, 'cast'],
  ['해독', SPELL_NO.SCUREP, 'wand', 'self', false, 'cast'],
  ['해독', SPELL_NO.SCUREP, 'potion', 'self', true, 'itemAfflicted'],
  ['해독', SPELL_NO.SCUREP, 'potion', 'self', false, 'item'],
  ['해독', SPELL_NO.SCUREP, 'wand', 'player', false, 'cast'],
  // 치료 magic7.c:571-580 · :613- — 원본 조건 `how == POTION & F_ISSET(PDISEA)`는 비트 AND라
  // (1 & 0x02) = 0으로 상태 갈래가 절대 참이 되지 않는다. 물약은 상태와 무관하게 기본 문구다.
  ['치료', SPELL_NO.SRMDIS, 'scroll', 'self', true, 'cast'],
  ['치료', SPELL_NO.SRMDIS, 'wand', 'self', true, 'cast'],
  ['치료', SPELL_NO.SRMDIS, 'potion', 'self', true, 'item'],
  ['치료', SPELL_NO.SRMDIS, 'potion', 'self', false, 'item'],
  ['치료', SPELL_NO.SRMDIS, 'scroll', 'player', false, 'cast'],
  // 개안술 magic8.c:118-127 · :160- — 치료와 같은 비트 AND(1 & 0x04 = 0)
  ['개안술', SPELL_NO.SRMBLD, 'scroll', 'self', true, 'cast'],
  ['개안술', SPELL_NO.SRMBLD, 'wand', 'self', true, 'cast'],
  ['개안술', SPELL_NO.SRMBLD, 'potion', 'self', true, 'item'],
  ['개안술', SPELL_NO.SRMBLD, 'potion', 'self', false, 'item'],
  ['개안술', SPELL_NO.SRMBLD, 'wand', 'player', false, 'cast'],
  // 도력반 magic3.c:580-602 · :632-655 — CAST·WAND 시전 문구, POTION 아이템 문구, SCROLL 문구 없음
  ['도력반', SPELL_NO.SRESTO, 'cast', 'self', false, 'cast'],
  ['도력반', SPELL_NO.SRESTO, 'wand', 'self', false, 'cast'],
  ['도력반', SPELL_NO.SRESTO, 'potion', 'self', false, 'item'],
  ['도력반', SPELL_NO.SRESTO, 'scroll', 'self', false, 'silent'],
  ['도력반', SPELL_NO.SRESTO, 'cast', 'player', false, 'cast'],
  ['도력반', SPELL_NO.SRESTO, 'wand', 'player', false, 'cast'],
  ['도력반', SPELL_NO.SRESTO, 'scroll', 'player', false, 'silent'],
  // 전회복 magic8.c:51-66 — 경로 무관 시전 문구 + 방 + 대상
  ['전회복', SPELL_NO.SRVIGO, 'cast', 'room', false, 'cast'],
  ['전회복', SPELL_NO.SRVIGO, 'scroll', 'room', false, 'cast'],
  ['전회복', SPELL_NO.SRVIGO, 'wand', 'room', false, 'cast'],
]

describe('supportNoticeOf — 주문 × 경로 통지 정책(T4.4)', () => {
  it.each(NOTICE_TABLE)(
    '%s(%i) %s · %s 대상 · 상태 %s → %s',
    (_name, spellNo, delivery, target, afflicted, expected) => {
      expect(supportNoticeOf(spellNo, delivery, target, afflicted)).toBe(expected)
    },
  )
})

// ── 실행기 ──────────────────────────────────────────────────────────────────────

function spellOf(spellNo: number): SupportSpell {
  const spell = SUPPORT_SPELLS.get(spellNo)
  if (spell === undefined) throw new Error(`지원 주문 아님: ${spellNo}`)
  return spell
}

function nameOf(spellNo: number): string {
  const name = spellByNo(spellNo)?.koreanName
  if (name === undefined) throw new Error(`주문 이름 없음: ${spellNo}`)
  return name
}

/** 하네스 시전자를 순수 조립한 실행 입력 공통부. */
function commonOf(h: CastHarness, spellNo: number, target: ResolvedSupportTarget) {
  const live = h.liveRegistry.get(CASTER_ID)
  if (live === undefined) throw new Error('시전자 라이브 엔트리가 없다')
  // 핸들러와 같이 등록 상태가 있으면 carry로 이어받는다(대기시간·전투 HP·MP 보존).
  const registered = h.combatRegistry.get(CASTER_ID)
  const carry = registered === undefined ? undefined : toCarry(registered)
  const state = assemblePlayerCombatState(live, composeCharacterFlags(live.character, h.now), carry)
  return {
    casterId: CASTER_ID,
    live,
    room: h.room,
    now: h.now,
    correlationId: 'x1',
    spell: { spell: spellOf(spellNo), spellName: nameOf(spellNo) },
    state,
    target,
  }
}

function itemInput(
  h: CastHarness,
  spellNo: number,
  delivery: (typeof ITEM_DELIVERIES)[number],
  target: ResolvedSupportTarget = { kind: 'self' },
): SupportExecutionInput {
  return { ...commonOf(h, spellNo, target), delivery }
}

/** 실행기 deps — 하네스 deps에 벽시계(아이템 경로 일일 카운터 차감용)를 얹는다. */
const depsOf = (h: CastHarness) => ({
  ...h.deps,
  wallClockSec: (): number => WALL_NOW,
  spellWorld: makeSpellWorld(),
})

const SELF: ResolvedSupportTarget = { kind: 'self' }
const typesOf = (events: readonly ServerEvent[]) => events.map((e) => e.type)
const nextCastAtOf = (h: CastHarness): number | undefined =>
  h.combatRegistry.get(CASTER_ID)?.nextCastAt

describe('executeSupportSpell — 아이템 경로', () => {
  it.each(ITEM_DELIVERIES)(
    '%s 회복 성공은 succeeded=true, 마나·nextCastAt을 건드리지 않는다',
    (delivery) => {
      const h = castSetup({
        carry: {
          hpCurrent: 10,
          mpCurrent: 50,
          nextAttackAt: 0,
          nextCastAt: 7,
          charmList: [],
          charmedPlayers: [],
          charmedUntil: 0,
        },
      })
      const result = executeSupportSpell(depsOf(h), itemInput(h, SPELL_NO.SVIGOR, delivery))

      expect(result.succeeded).toBe(true)
      expect(typesOf(result.events)).toEqual(['magic:cast', 'character:stats'])
      expect(docOf(h, CASTER_ID).mpCurrent).toBe(50)
      expect(nextCastAtOf(h)).toBe(7)
    },
  )

  it('spell_fail 실패는 succeeded=false다(두루마리 해독, 최대 굴림)', () => {
    const h = castSetup({ rng: maxRollRng })
    const result = executeSupportSpell(depsOf(h), itemInput(h, SPELL_NO.SCUREP, 'scroll'))

    expect(result.succeeded).toBe(false)
    expect(result.events[0]).toMatchObject({ type: 'magic:cast', outcome: 'failed' })
  })

  it('시전자 재조회 실패는 succeeded=false이고 error{internal}이다', () => {
    const h = castSetup()
    const input = itemInput(h, SPELL_NO.SVIGOR, 'potion')
    h.liveRegistry.remove(CASTER_ID)

    const result = executeSupportSpell(depsOf(h), input)
    expect(result.succeeded).toBe(false)
    expect(result.events).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'x1' }),
    ])
  })

  it('물약 자기 대상(item 통지)은 관찰자에게 보내지 않는다', () => {
    const h = castSetup({ others: [ally(), third()] })
    const result = executeSupportSpell(depsOf(h), itemInput(h, SPELL_NO.SVIGOR, 'potion'))

    expect(result.notice).toBe('item')
    expect(sentOf(h, 'magic:observed')).toEqual([])
  })

  it('두루마리 자기 대상(cast 통지)은 CAST와 같이 관찰자에게 보낸다', () => {
    const h = castSetup({ others: [ally(), third()] })
    const result = executeSupportSpell(depsOf(h), itemInput(h, SPELL_NO.SVIGOR, 'scroll'))

    expect(result.notice).toBe('cast')
    expect(sentOf(h, 'magic:observed').map(([id]) => id)).toEqual([ALLY_ID, THIRD_ID])
  })

  it('도력반 두루마리 타인 대상(silent)은 효과만 반영하고 received·observed가 없다', () => {
    const h = castSetup({ others: [ally({ hpCurrent: 5 }), third()] })
    const target: ResolvedSupportTarget = { kind: 'player', characterId: ALLY_ID, name: '조력자' }
    const result = executeSupportSpell(depsOf(h), itemInput(h, SPELL_NO.SRESTO, 'scroll', target))

    expect(result.succeeded).toBe(true)
    expect(result.notice).toBe('silent')
    expect(docOf(h, ALLY_ID).hpCurrent).toBeGreaterThan(5)
    expect(sentOf(h, 'magic:received')).toEqual([])
    expect(sentOf(h, 'magic:observed')).toEqual([])
  })

  it.each([
    [true, 'itemAfflicted'],
    [false, 'item'],
  ] as const)('해독 물약 — 중독 %s면 notice %s, 중독은 풀린다', (poisoned, notice) => {
    const base = caster()
    const character: Character = poisoned ? grantPoison(base, INDEFINITE_UNTIL, 5) : base
    const h = castSetup({ character })
    const result = executeSupportSpell(depsOf(h), itemInput(h, SPELL_NO.SCUREP, 'potion'))

    expect(result.notice).toBe(notice)
    expect(isPoisonActive(docOf(h, CASTER_ID), h.now)).toBe(false)
  })

  // 원본 heal()은 `!dec_daily(...) && how == CAST && ...` 순서라(magic5.c:283·330) dec_daily(misc.c:495-519)가
  // how와 무관하게 먼저 불린다 — 아이템 경로도 카운터를 1 줄이지만, 거부 조건에 how == CAST가 있어 거부는 없다.
  // CARETAKER↑ 미차감은 CAST의 기존 D6 관례를 그대로 따른다.
  const SAME_DAY = WALL_NOW - 3600
  const withCounter = (cur: number, over: Partial<Character> = {}): Character =>
    caster({ dailyUses: { fullHeal: { cur, lastReset: SAME_DAY } }, ...over })

  it.each(ITEM_DELIVERIES)('완치 %s는 일일 카운터가 1 줄고 거부는 없다', (delivery) => {
    const h = castSetup({ character: withCounter(5) })
    const result = executeSupportSpell(depsOf(h), itemInput(h, SPELL_NO.SFHEAL, delivery))
    expect(result.succeeded).toBe(true)
    expect(docOf(h, CASTER_ID).dailyUses.fullHeal).toEqual({ cur: 4, lastReset: SAME_DAY })
  })

  it('완치 물약은 카운터가 0이어도 거부 없이 회복한다(카운터는 0 그대로)', () => {
    const h = castSetup({ character: withCounter(0) })
    const result = executeSupportSpell(depsOf(h), itemInput(h, SPELL_NO.SFHEAL, 'potion'))
    expect(result.succeeded).toBe(true)
    expect(result.events[0]).toMatchObject({ type: 'magic:cast', outcome: 'restored' })
    expect(docOf(h, CASTER_ID).dailyUses.fullHeal).toEqual({ cur: 0, lastReset: SAME_DAY })
  })

  it('완치 물약 — CARETAKER↑는 카운터가 그대로다', () => {
    const h = castSetup({ character: withCounter(5, { class: CARETAKER }) })
    executeSupportSpell(depsOf(h), itemInput(h, SPELL_NO.SFHEAL, 'potion'))
    expect(docOf(h, CASTER_ID).dailyUses.fullHeal).toEqual({ cur: 5, lastReset: SAME_DAY })
  })

  it('완치가 아닌 주문은 아이템 경로에서도 카운터를 건드리지 않는다', () => {
    const h = castSetup({ character: withCounter(5) })
    executeSupportSpell(depsOf(h), itemInput(h, SPELL_NO.SVIGOR, 'potion'))
    expect(docOf(h, CASTER_ID).dailyUses.fullHeal).toEqual({ cur: 5, lastReset: SAME_DAY })
  })
})

describe('executeSupportSpell — CAST 경로', () => {
  it('dailyNext를 시전자 문서에 쓰고 nextCastAt은 건드리지 않는다', () => {
    const h = castSetup({
      carry: {
        hpCurrent: 10,
        mpCurrent: 50,
        nextAttackAt: 0,
        nextCastAt: 7,
        charmList: [],
        charmedPlayers: [],
        charmedUntil: 0,
      },
    })
    const dailyNext = { cur: 3, lastReset: 123 }
    const result = executeSupportSpell(depsOf(h), {
      ...commonOf(h, SPELL_NO.SFHEAL, SELF),
      delivery: 'cast',
      dailyNext,
    })

    expect(result.succeeded).toBe(true)
    expect(result.notice).toBe('cast')
    expect(docOf(h, CASTER_ID).dailyUses.fullHeal).toEqual(dailyNext)
    expect(docOf(h, CASTER_ID).mpCurrent).toBe(30)
    expect(nextCastAtOf(h)).toBe(7)
  })
})
