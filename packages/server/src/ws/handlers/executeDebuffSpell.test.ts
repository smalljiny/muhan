import { describe, it, expect, vi, beforeEach } from 'vitest'
import { SPELL_NO, type Character, type CreatureInstance, type ServerEvent } from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { assemblePlayerCombatState, toCarry } from '../../combat/assemblePlayerCombatState.js'
import { MAGE } from '../../combat/constants.js'
import { spyRng } from '../../combat/dice.testutil.js'
import { ITEM_DELIVERIES, type ItemDelivery, type SpellDelivery } from '../../magic/castContext.js'
import {
  DEBUFF_CAST_RULES,
  type DebuffCastRule,
  type DebuffNotice,
} from '../../magic/debuffSpells.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { F_ISSET, MBEFUD, MCHARM } from '../../world/hexFlags.js'
import { makeCreature } from '../../world/roomFixtures.testutil.js'
import { SPELL_NOT_WIRED_MESSAGE } from '../castGates.js'
import { knownSpells, nameOf } from '../castFixtures.testutil.js'
import { resolveDebuffTarget } from '../debuffCastGates.js'
import { NOW, actor, callsOfType } from './attack.testutil.js'
import { castSetupFor, type CastHarness } from './cast.testutil.js'
import { castUnveil } from './castUnveil.js'
import {
  debuffNoticeOf,
  executeDebuffSpell,
  type DebuffExecutionInput,
} from './executeDebuffSpell.js'

/**
 * executeDebuffSpell — ws 디버프 시전 경로의 "게이트 뒤 실행부"(투명 해제 → 등록 → 실행 → 몬스터 반영·적대 →
 * 관찰자 통지 → 시전자 되쓰기 → 응답)를 delivery를 받아 실행한다. 대기시간(`nextCastAt`)은 실행기 밖 CAST 래퍼
 * 몫이다. `succeeded`는 원본 반환 n(applied)이다 — 반탄·면역·spell_fail은 0이라 소비하지 않는다(magic8.c:748-756).
 *
 * 굴림 전제: 시전자 MAGE level 7, 지능 10 → bonus 0. MAGE spell_fail chance 85 — 1이면 성공, 100이면 실패.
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
const OBSERVER_ID = 'char-2'
const VICTIM_ID = 'crt-1'
const CASTER_MP = 50

function ruleOf(spellNo: number): DebuffCastRule {
  const rule = DEBUFF_CAST_RULES.get(spellNo)
  if (rule === undefined) throw new Error(`디버프 주문 아님: ${spellNo}`)
  return rule
}

function caster(overrides: Partial<Character> = {}): Character {
  return makeCharacter({
    _id: CASTER_ID,
    name: '시전자',
    class: MAGE,
    level: 7,
    stats: [16, 18, 12, 10, 10],
    mpCurrent: CASTER_MP,
    spells: knownSpells(SPELL_NO.SBEFUD),
    ...overrides,
  })
}

const observer = (): Character =>
  makeCharacter({ _id: OBSERVER_ID, name: '구경꾼', accountId: 'acc-2' })

function victim(overrides: Partial<CreatureInstance> = {}): CreatureInstance {
  return makeCreature(VICTIM_ID, '고블린', { level: 3, experience: 1000, ...overrides })
}

function setupWith(
  rolls: readonly number[],
  options: Parameters<typeof castSetupFor>[1] = {},
): { h: CastHarness; calls: [number, number][] } {
  const { rng, calls } = spyRng(rolls)
  const h = castSetupFor(caster, { others: [observer()], creatures: [victim()], rng, ...options })
  return { h, calls }
}

function creatureOf(h: CastHarness): CreatureInstance {
  const creature = h.room.creatures.find((c) => c.instanceId === VICTIM_ID)
  if (creature === undefined) throw new Error('몬스터 없음')
  return creature
}

/** 하네스 시전자를 순수 조립한 투명 해제 입력 — 두 경로가 같은 조각을 쓴다. */
function unveilInputOf(h: CastHarness) {
  const live = h.liveRegistry.get(CASTER_ID)
  if (live === undefined) throw new Error('시전자 라이브 엔트리가 없다')
  const flags = composeCharacterFlags(live.character, h.now)
  const state = assemblePlayerCombatState(live, flags, undefined)
  return { casterId: CASTER_ID, live, flags, state, registered: undefined, now: h.now }
}

const common = (h: CastHarness, spellNo: number) => ({
  casterId: CASTER_ID,
  room: h.room,
  now: h.now,
  correlationId: 'd1',
  spell: { rule: ruleOf(spellNo), spellName: nameOf(spellNo) },
  target: { kind: 'creature', creature: creatureOf(h) } as const,
})

/** 아이템 주사위 기본값 — 백치술이 아닌 주문은 읽지 않는다. */
const DEFAULT_ITEM_DICE = { ndice: 1, sdice: 4, pdice: 0 }

/** 아이템 경로 입력 — 투명 해제는 실행기가 실행 직전에 한다. 아이템 주사위는 필수다. */
function itemInput(
  h: CastHarness,
  delivery: ItemDelivery,
  spellNo: number,
  itemDice: { ndice: number; sdice: number; pdice: number } = DEFAULT_ITEM_DICE,
): DebuffExecutionInput {
  return {
    ...common(h, spellNo),
    delivery,
    unveil: { kind: 'release-before-execute', input: unveilInputOf(h) },
    itemDice,
  }
}

/** CAST 경로 입력 — 호출자(CAST 래퍼)가 이미 투명을 푼 결과를 넘긴다. */
function castInput(h: CastHarness, spellNo: number): DebuffExecutionInput {
  const result = castUnveil(h.deps, { ...unveilInputOf(h), cause: 'befuddle' })
  return { ...common(h, spellNo), delivery: 'cast', unveil: { kind: 'released', result } }
}

const typesOf = (events: readonly ServerEvent[]) => events.map((e) => e.type)
const nextCastAtOf = (h: CastHarness) => h.combatRegistry.get(CASTER_ID)?.nextCastAt
const mpOf = (h: CastHarness) => h.liveRegistry.get(CASTER_ID)?.character.mpCurrent
const observedOf = (h: CastHarness) => callsOfType(h.sendToCharacter, 'magic:debuffObserved')

// ── 입력 타입 ─────────────────────────────────────────────────────────────────

describe('executeDebuffSpell — 입력 타입', () => {
  it('delivery와 투명 해제 단계가 어긋난 조합은 컴파일 오류다', () => {
    const { h } = setupWith([])
    const item = itemInput(h, 'scroll', SPELL_NO.SBEFUD)
    const cast = castInput(h, SPELL_NO.SBEFUD)
    if (item.delivery === 'cast' || cast.delivery !== 'cast') throw new Error('입력 형태')

    // @ts-expect-error — CAST는 이미 해제한 결과만 받는다.
    const castWithLateUnveil: DebuffExecutionInput = { ...cast, unveil: item.unveil }
    // @ts-expect-error — 아이템 경로는 실행 직전 해제만 받는다.
    const itemWithReleased: DebuffExecutionInput = { ...item, unveil: cast.unveil }

    const { itemDice: _dropped, ...withoutDice } = item
    // @ts-expect-error — 아이템 경로는 아이템 주사위가 필수다(부수효과 뒤 효과층 예외를 타입으로 막는다).
    const itemWithoutDice: DebuffExecutionInput = withoutDice

    expect([castWithLateUnveil, itemWithReleased, itemWithoutDice]).toHaveLength(3)
  })
})

// ── 아이템 경로 ───────────────────────────────────────────────────────────────

describe('executeDebuffSpell — 아이템 경로', () => {
  it.each(['scroll', 'wand'] as const)(
    '%s 혼동 applied: succeeded=true, 마나·nextCastAt 그대로, dice(2,5) dur, 적대 등록, 관찰자 통지',
    (delivery) => {
      // spell_fail 1(성공) → dice(2,5) 3·4 = 7 ≥ 5 (magic3.c:766-775).
      const { h, calls } = setupWith([1, 3, 4])

      const { succeeded, events, notice } = executeDebuffSpell(
        h.deps,
        itemInput(h, delivery, SPELL_NO.SBEFUD),
      )

      expect(succeeded).toBe(true)
      expect(notice).toBe('cast')
      expect(typesOf(events)).toEqual(['magic:cast', 'character:stats'])
      expect(events[0]).toMatchObject({ outcome: 'debuffed', effect: 'befuddle', resisted: false })
      expect(calls.slice(1)).toEqual([
        [1, 5],
        [1, 5],
      ])
      expect(F_ISSET(creatureOf(h).flags, MBEFUD)).toBe(true)
      expect(creatureOf(h).befuddledUntil).toBe(NOW + 7)
      expect(creatureOf(h).enemies).toEqual([CASTER_ID])
      expect(mpOf(h)).toBe(CASTER_MP)
      expect(nextCastAtOf(h)).toBe(0)
      expect(observedOf(h)).toHaveLength(1)
      expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    },
  )

  it.each(['scroll', 'wand'] as const)(
    '%s spell_fail 실패는 succeeded=false이고 몬스터·적대가 그대로다',
    (delivery) => {
      const { h } = setupWith([100])

      const { succeeded, events } = executeDebuffSpell(
        h.deps,
        itemInput(h, delivery, SPELL_NO.SBEFUD),
      )

      expect(succeeded).toBe(false)
      expect(events[0]).toMatchObject({ type: 'magic:cast', outcome: 'failed' })
      expect(creatureOf(h)).toEqual(victim())
      expect(observedOf(h)).toEqual([])
    },
  )

  it.each([
    ['혼동', SPELL_NO.SBEFUD, 'befuddle'],
    ['실명', SPELL_NO.SBLIND, 'blind'],
    ['공포', SPELL_NO.SFEARS, 'fear'],
    ['봉합구', SPELL_NO.SSILNC, 'silence'],
  ] as const)(
    '아이템 경로 %s는 실행 직전 castUnveil을 1회 부른다(magic3.c:691, magic8.c:209·321·459)',
    (_l, spellNo, cause) => {
      for (const delivery of ['scroll', 'wand'] as const) {
        const { h } = setupWith([1, 1, 1])
        executeDebuffSpell(h.deps, itemInput(h, delivery, spellNo))
        expect(h.releaseInvisibility).toHaveBeenCalledTimes(1)
        expect(h.releaseInvisibility).toHaveBeenCalledWith(CASTER_ID, cause)
      }
    },
  )

  it.each([
    ['이혼대법', SPELL_NO.SCHARM],
    ['백치술', SPELL_NO.SDREXP],
  ] as const)('아이템 경로 %s는 투명을 풀지 않는다(D9)', (_l, spellNo) => {
    const { h } = setupWith([1, 1, 1])
    executeDebuffSpell(h.deps, itemInput(h, 'wand', spellNo))
    expect(h.releaseInvisibility).not.toHaveBeenCalled()
  })

  it('투명을 푼 뒤 응답 맨 앞에 world:unveiled가 붙는다', () => {
    const { h } = setupWith([1, 3, 4], {
      character: caster({ buffs: { [String(SPELL_NO.SINVIS)]: { until: NOW + 1000 } } }),
      invisibilityRelease: true,
    })

    const { events } = executeDebuffSpell(h.deps, itemInput(h, 'scroll', SPELL_NO.SBEFUD))

    expect(typesOf(events)).toEqual(['world:unveiled', 'magic:cast', 'character:stats'])
  })

  it.each(['scroll', 'wand'] as const)(
    '아이템 경로 이혼대법(%s) 대상 분기에는 spell_fail이 없다 — dur 굴림 하나뿐(magic8.c:720-777)',
    (delivery) => {
      // 100이 spell_fail로 쓰였다면 실패했을 것이다. dur 굴림으로만 쓰인다 — mrand(1,15) → 100 + 100*10.
      const { h, calls } = setupWith([100])

      const { succeeded } = executeDebuffSpell(h.deps, itemInput(h, delivery, SPELL_NO.SCHARM))

      expect(succeeded).toBe(true)
      expect(calls).toEqual([[1, 15]])
      expect(F_ISSET(creatureOf(h).flags, MCHARM)).toBe(true)
    },
  )

  it('아이템 경로 이혼대법 반탄은 succeeded=false이고 관찰자에게는 통지한다(D11, magic8.c:748-756)', () => {
    const { h } = setupWith([1], { creatures: [victim({ level: 30 })] })

    const { succeeded, events } = executeDebuffSpell(h.deps, itemInput(h, 'wand', SPELL_NO.SCHARM))

    expect(succeeded).toBe(false)
    expect(events[0]).toMatchObject({ outcome: 'debuffed', effect: 'charm', resisted: true })
    expect(observedOf(h)).toHaveLength(1)
  })

  it('백치술 막대는 itemDice 손실량을 굴린다 — mdice(obj), MIN(loss, exp)(magic7.c:481-482·507)', () => {
    // dice(2,6,3) = 6 + 4 + 3 = 13. 클래스 < DM 게이트는 CAST만이라(:442) MAGE도 실행된다.
    const { h, calls } = setupWith([6, 4])

    const { succeeded, events } = executeDebuffSpell(
      h.deps,
      itemInput(h, 'wand', SPELL_NO.SDREXP, { ndice: 2, sdice: 6, pdice: 3 }),
    )

    expect(succeeded).toBe(true)
    expect(calls).toEqual([
      [1, 6],
      [1, 6],
    ])
    expect(events[0]).toMatchObject({ outcome: 'debuffed', effect: 'drainExp' })
    expect(creatureOf(h).experience).toBe(1000 - 13)
    expect(creatureOf(h).enemies).toEqual([])
  })

  it('투명을 푼 뒤 재조회에 실패하면 [world:unveiled, error{internal}]이고 succeeded=false다', () => {
    const { h } = setupWith([1, 3, 4], {
      character: caster({ buffs: { [String(SPELL_NO.SINVIS)]: { until: NOW + 1000 } } }),
      invisibilityRelease: true,
      resolveCharacterName: () => '시전자',
    })
    const input = itemInput(h, 'scroll', SPELL_NO.SBEFUD)
    // 투명 해제 헬퍼는 원본 get을 쓰므로 이 스텁은 되쓰기 재조회만 겨눈다.
    h.liveGet.mockReturnValueOnce(undefined)

    const { succeeded, events } = executeDebuffSpell(h.deps, input)

    expect(succeeded).toBe(false)
    expect(events).toEqual([
      expect.objectContaining({ type: 'world:unveiled' }),
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'd1' }),
    ])
  })
})

// ── D12 — 대상 없는 디버프 ────────────────────────────────────────────────────

describe('executeDebuffSpell — 대상 해석(D12)', () => {
  /**
   * 아이템 경로도 대상 해석은 `resolveDebuffTarget`이다. 물약 명령에는 대상 필드가 없어 지목이 항상 `none`이고,
   * 원본의 자기 시전 분기(cmnd->num == 2)는 포트에 없으므로(D3) 미연결 문구로 거부된다 — 실행기에 닿지 않는다.
   * 백치술 물약도 `mdice` 전에 여기서 거부된다(D11 노트).
   */
  it.each([...DEBUFF_CAST_RULES.values()].map((rule) => [rule.effect, rule] as const))(
    '대상 없는 디버프는 거부 — %s',
    (_effect, rule) => {
      const { h } = setupWith([])
      const resolvers = {
        resolveRoomCreature: vi.fn(),
        resolveRoomCreatureById: vi.fn(),
        resolveRoomPlayer: vi.fn(),
        resolveRoomPlayerById: vi.fn(),
      }

      const target = resolveDebuffTarget(resolvers, h.room, CASTER_ID, '', rule, { kind: 'none' })

      expect(target).toEqual({ kind: 'rejected', message: SPELL_NOT_WIRED_MESSAGE })
      for (const resolver of Object.values(resolvers)) expect(resolver).not.toHaveBeenCalled()
    },
  )
})

// ── 통지 정책(T6.6) ───────────────────────────────────────────────────────────

describe('debuffNoticeOf — 주문 × 경로 통지(타인 대상)', () => {
  type Row = readonly [string, number, SpellDelivery, DebuffNotice]
  const std = (label: string, spellNo: number): Row[] => [
    [label, spellNo, 'cast', 'cast'],
    [label, spellNo, 'scroll', 'cast'],
    [label, spellNo, 'wand', 'cast'],
  ]
  // 혼동 magic3.c:793, 실명 magic8.c:274, 공포 :406, 봉합구 :539, 이혼대법 :758 — how == CAST || SCROLL || WAND.
  // 백치술 magic7.c:508 — how == CAST || WAND(두루마리는 사전 게이트가 먼저 거부).
  const TABLE: readonly Row[] = [
    ...std('혼동', SPELL_NO.SBEFUD),
    ...std('실명', SPELL_NO.SBLIND),
    ...std('공포', SPELL_NO.SFEARS),
    ...std('봉합구', SPELL_NO.SSILNC),
    ...std('이혼대법', SPELL_NO.SCHARM),
    ['백치술', SPELL_NO.SDREXP, 'cast', 'cast'],
    ['백치술', SPELL_NO.SDREXP, 'scroll', 'silent'],
    ['백치술', SPELL_NO.SDREXP, 'wand', 'cast'],
  ]

  it.each(TABLE)('%s %s → %s', (_l, spellNo, delivery, expected) => {
    expect(debuffNoticeOf(spellNo, delivery)).toBe(expected)
  })

  it('물약 타인 대상은 도달하지 않아 cast로 채워 둔다', () => {
    for (const spellNo of DEBUFF_CAST_RULES.keys()) {
      expect(debuffNoticeOf(spellNo, 'potion')).toBe('cast')
    }
  })

  it('디버프 주문이 아니면 던진다', () => {
    expect(() => debuffNoticeOf(SPELL_NO.SVIGOR, 'scroll')).toThrow()
  })

  it.each(ITEM_DELIVERIES)('실행기 notice는 debuffNoticeOf와 같다 — %s 혼동', (delivery) => {
    const { h } = setupWith([1, 3, 4])
    const { notice } = executeDebuffSpell(h.deps, itemInput(h, delivery, SPELL_NO.SBEFUD))
    expect(notice).toBe(debuffNoticeOf(SPELL_NO.SBEFUD, delivery))
  })
})

// ── CAST 경로 ─────────────────────────────────────────────────────────────────

describe('executeDebuffSpell — CAST 경로', () => {
  it('applied여도 실행기는 nextCastAt을 쓰지 않는다(대기시간은 CAST 래퍼 몫), 마나는 차감한다', () => {
    // spell_fail 1 → dice(2,6) 3·4 = 7.
    const { h, calls } = setupWith([1, 3, 4])

    const { succeeded, events, notice } = executeDebuffSpell(h.deps, castInput(h, SPELL_NO.SBEFUD))

    expect(succeeded).toBe(true)
    expect(notice).toBe('cast')
    expect(calls.slice(1)).toEqual([
      [1, 6],
      [1, 6],
    ])
    expect(events[1]).toMatchObject({ type: 'character:stats', mpCurrent: CASTER_MP - 10 })
    expect(nextCastAtOf(h)).toBe(0)
  })

  it('이미 해제된 결과를 받으면 투명 해제를 다시 부르지 않는다', () => {
    const { h } = setupWith([1, 3, 4])
    const input = castInput(h, SPELL_NO.SBEFUD)
    h.releaseInvisibility.mockClear()

    executeDebuffSpell(h.deps, input)

    expect(h.releaseInvisibility).not.toHaveBeenCalled()
  })
})

// ── 매혹 목록(이혼대법 applied → 시전자 charmList) ──────────────────────────────

describe('executeDebuffSpell — 매혹 목록(magic8.c charm()의 add_charm_crt)', () => {
  const charmListOf = (h: CastHarness) => h.combatRegistry.get(CASTER_ID)?.charmList

  it('CAST 이혼대법 적용 뒤 시전자 등록 전투상태 charmList에 몬스터 이름이 1개 있다', () => {
    // 이혼대법은 spell_fail이 없다 — dur 굴림 하나뿐.
    const { h } = setupWith([1])

    const { succeeded } = executeDebuffSpell(h.deps, castInput(h, SPELL_NO.SCHARM))

    expect(succeeded).toBe(true)
    expect(charmListOf(h)).toEqual([creatureOf(h).name])
  })

  /** 등록 상태를 carry로 이어 조립한 CAST 입력 — CAST 래퍼가 재시전 때 하는 조립과 같다. */
  function castInputFromRegistered(h: CastHarness, spellNo: number): DebuffExecutionInput {
    const registered = h.combatRegistry.get(CASTER_ID)
    if (registered === undefined) throw new Error('등록 전투상태가 없다')
    const base = unveilInputOf(h)
    const state = assemblePlayerCombatState(base.live, base.flags, toCarry(registered))
    const result = castUnveil(h.deps, { ...base, state, registered, cause: 'befuddle' })
    return { ...common(h, spellNo), delivery: 'cast', unveil: { kind: 'released', result } }
  }

  it('같은 몬스터에게 다시 적용해도 목록에는 1개뿐이다', () => {
    const { h } = setupWith([1, 1])

    executeDebuffSpell(h.deps, castInput(h, SPELL_NO.SCHARM))
    const second = castInputFromRegistered(h, SPELL_NO.SCHARM)
    // 재시전 입력이 이미 목록을 이어받았음을 확인해 중복 무시를 실제로 검증한다.
    expect(second.unveil.kind === 'released' && second.unveil.result.state.charmList).toEqual([
      creatureOf(h).name,
    ])
    executeDebuffSpell(h.deps, second)

    expect(charmListOf(h)).toEqual([creatureOf(h).name])
  })

  it.each([
    { label: '반탄(resisted)', rolls: [1], level: 30, spellNo: SPELL_NO.SCHARM, applied: false },
    {
      label: 'spell_fail 실패',
      rolls: [100],
      level: undefined,
      spellNo: SPELL_NO.SBEFUD,
      applied: false,
    },
    {
      label: '혼동(befuddle) 적용',
      rolls: [1, 3, 4],
      level: undefined,
      spellNo: SPELL_NO.SBEFUD,
      applied: true,
    },
  ])('$label은 목록을 바꾸지 않는다', ({ rolls, level, spellNo, applied }) => {
    const { h } = setupWith(
      rolls,
      level === undefined ? undefined : { creatures: [victim({ level })] },
    )

    const { succeeded } = executeDebuffSpell(h.deps, castInput(h, spellNo))

    expect(succeeded).toBe(applied)
    expect(charmListOf(h)).toEqual([])
  })

  it.each(['scroll', 'wand'] as const)('%s 경로 이혼대법 적용도 목록에 넣는다', (delivery) => {
    const { h } = setupWith([1])

    const { succeeded } = executeDebuffSpell(h.deps, itemInput(h, delivery, SPELL_NO.SCHARM))

    expect(succeeded).toBe(true)
    expect(charmListOf(h)).toEqual([creatureOf(h).name])
  })
})
