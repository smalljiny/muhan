import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  SPELL_NO,
  clampVital,
  resolveHpMax,
  type Character,
  type ClientCommand,
  type ServerEvent,
  type SupportEffect,
} from 'shared'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { makeCreature } from '../../world/roomFixtures.testutil.js'
import { CLERIC, INVINCIBLE, PALADIN } from '../../combat/constants.js'
import { maxRollRng } from '../../combat/dice.testutil.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { assemblePlayerCombatState } from '../../combat/assemblePlayerCombatState.js'
import {
  INDEFINITE_UNTIL,
  grantBlind,
  grantPoison,
  isPoisonActive,
} from '../../combat/statusEffects.js'
import { spellCooldownSeconds } from '../../magic/castCooldown.js'
import { spellFailChance } from '../../magic/spellFail.js'
import { NOW, actor, callsOfType, receivedBy, run, type SetupOptions } from './attack.testutil.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { castCommand, expectWireValid, knownSpells, nameOf } from '../castFixtures.testutil.js'
import { castSetupFor, type CastHarness } from './cast.testutil.js'

/**
 * 지원 주문 시전 경로 — `cast.ts`가 게이트 ⑥의 `kind: 'support'`로 `castSupport.ts`에 보낸 뒤의
 * 게이트 ⑧·대상 해석·실행·대상 반영·대기시간·응답(스펙 §3.4 1~5단계, D11·D15·D17).
 *
 * 하네스는 `cast.test.ts`와 같다 — attack `setup`(실 레지스트리·리졸버)을 조립하고 핸들러만 바꿔 끼운다.
 * `setup`이 `composeCharacterFlags` 호출 계수를 비우므로 같은 부분 mock을 둔다.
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

/** 지원 주문 8종을 모두 아는 주문 저장소. */
const ALL_SUPPORT = knownSpells(
  SPELL_NO.SVIGOR,
  SPELL_NO.SMENDW,
  SPELL_NO.SFHEAL,
  SPELL_NO.SCUREP,
  SPELL_NO.SRMDIS,
  SPELL_NO.SRMBLD,
  SPELL_NO.SRVIGO,
  SPELL_NO.SRESTO,
)

/**
 * 능력치 — 지능·신앙 10이라 bonus가 0이다. 회복식의 `MAX(bonus[int], bonus[piety])` 항이 0이 되어
 * 기대 회복량을 레벨·굴림만으로 적을 수 있다.
 */
const NEUTRAL_STATS: Character['stats'] = [16, 18, 12, 10, 10]

/** 시전자 — CLERIC·레벨 7(L4=2)·HP는 상한보다 충분히 낮게, MP 충분. */
function caster(overrides: Partial<Character> = {}): Character {
  return makeCharacter({
    _id: CASTER_ID,
    name: '시전자',
    class: CLERIC,
    level: 7,
    stats: NEUTRAL_STATS,
    hpCurrent: 10,
    mpCurrent: 50,
    spells: ALL_SUPPORT,
    ...overrides,
  })
}

function ally(overrides: Partial<Character> = {}): Character {
  return makeCharacter({
    _id: ALLY_ID,
    name: '조력자',
    accountId: 'acc-2',
    hpCurrent: 5,
    mpCurrent: 3,
    ...overrides,
  })
}

function third(overrides: Partial<Character> = {}): Character {
  return makeCharacter({
    _id: THIRD_ID,
    name: '구경꾼',
    accountId: 'acc-3',
    hpCurrent: 6,
    mpCurrent: 4,
    ...overrides,
  })
}

/** 기본 rng는 최소 굴림 — spell_fail은 n=1이라 통과, 회복량은 주사위 최소. */
function castSetup(options: SetupOptions = {}): CastHarness {
  return castSetupFor(caster, options)
}

/** 라이브 엔트리 — 없으면 시드 조립 오류이므로 던진다. */
function liveOf(h: CastHarness, characterId: string): LiveCharacter {
  const live = h.liveRegistry.get(characterId)
  if (live === undefined) throw new Error(`라이브 엔트리 없음: ${characterId}`)
  return live
}

/** 다른 플레이어의 전투상태를 등록한다(전투 중 대상 — D14). */
function registerCombat(h: CastHarness, characterId: string, hpCurrent: number): void {
  const live = liveOf(h, characterId)
  h.combatRegistry.register(
    assemblePlayerCombatState(live, composeCharacterFlags(live.character, NOW), {
      hpCurrent,
      mpCurrent: live.character.mpCurrent,
      nextAttackAt: 0,
      nextCastAt: 0,
    }),
  )
}

function docOf(h: CastHarness, characterId: string): Character {
  return liveOf(h, characterId).character
}

type MagicCast = Extract<ServerEvent, { type: 'magic:cast' }>
type Stats = Extract<ServerEvent, { type: 'character:stats' }>

/** 응답이 정확히 `[magic:cast, character:stats]`인지 확인하고 둘을 돌려준다. */
function castAndStats(events: readonly ServerEvent[]): { cast: MagicCast; stats: Stats } {
  expect(events.map((e) => e.type)).toEqual(['magic:cast', 'character:stats'])
  expectWireValid(events)
  const [cast, stats] = events
  if (cast?.type !== 'magic:cast' || stats?.type !== 'character:stats') {
    throw new Error('응답 형태 불일치')
  }
  return { cast, stats }
}

function healAmount(cast: MagicCast): number {
  if (cast.outcome !== 'restored' || cast.effect.kind !== 'heal') {
    throw new Error(`heal 효과가 아니다: ${JSON.stringify(cast)}`)
  }
  return cast.effect.amount
}

const CLERIC_COOLDOWN = spellCooldownSeconds(CLERIC)
const markCountFor = (h: CastHarness, id: string): number =>
  h.markCharacterDirty.mock.calls.filter(([characterId]) => characterId === id).length

/** 한 하네스에서 한 이벤트 종류의 `sendToCharacter` 호출만. */
const sentOf = (h: CastHarness, type: ServerEvent['type']): Array<[string, ServerEvent]> =>
  callsOfType(h.sendToCharacter, type)

// ── 거부 ──────────────────────────────────────────────────────────────────────

describe('지원 시전 — 게이트 ⑧·대상 거부는 부작용이 없다', () => {
  function expectRejectedWithoutEffects(
    options: SetupOptions,
    command: ClientCommand,
    message: string,
  ): void {
    const h = castSetup({
      others: [ally()],
      carry: { hpCurrent: 10, mpCurrent: 50, nextAttackAt: 0, nextCastAt: NOW - 1 },
      ...options,
    })
    const register = vi.spyOn(h.combatRegistry, 'register')
    const registeredBefore = h.combatRegistry.get(CASTER_ID)
    const nextCastAtBefore = registeredBefore?.nextCastAt
    const mpBefore = registeredBefore?.mpCurrent
    const docBefore = docOf(h, CASTER_ID)
    const allyBefore = docOf(h, ALLY_ID)

    const events = run(h.handler, command)

    expect(events).toEqual([
      { type: 'error', code: 'rule_rejected', message, correlationId: 'req-1' },
    ])
    expect(register).not.toHaveBeenCalled()
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
    expect(h.sendToCharacter).not.toHaveBeenCalled()
    expect(h.combatRegistry.get(CASTER_ID)).toBe(registeredBefore)
    expect(h.combatRegistry.get(CASTER_ID)?.nextCastAt).toBe(nextCastAtBefore)
    expect(h.combatRegistry.get(CASTER_ID)?.mpCurrent).toBe(mpBefore)
    expect(docOf(h, CASTER_ID)).toBe(docBefore)
    expect(docOf(h, ALLY_ID)).toBe(allyBefore)
  }

  it('⑧ 마나 — 등록 상태 MP가 비용 미만이면 주문별 문구로 거부한다', () => {
    expectRejectedWithoutEffects(
      { carry: { hpCurrent: 10, mpCurrent: 1, nextAttackAt: 0, nextCastAt: 0 } },
      castCommand(nameOf(SPELL_NO.SVIGOR), { id: 'req-1' }),
      '당신의 도력이 부족합니다.',
    )
  })

  it('⑧ 클래스 — 치료는 불제자 전용이다', () => {
    expectRejectedWithoutEffects(
      { character: caster({ class: PALADIN }) },
      castCommand(nameOf(SPELL_NO.SRMDIS), { id: 'req-1' }),
      '이 주술은 불제자만이 사용할 수 있습니다.',
    )
  })

  it('대상 없음 — 몬스터·부재 이름은 주문별 noTarget 문구로 거부한다', () => {
    expectRejectedWithoutEffects(
      {},
      castCommand(nameOf(SPELL_NO.SVIGOR), { target: '드래곤', id: 'req-1' }),
      '그런 사람은 존재하지 않습니다.',
    )
  })

  it('대상 없음 — 방에 남았지만 라이브 미등록인 플레이어는 noTarget으로 거부하고 마나를 쓰지 않는다', () => {
    const h = castSetup({ others: [ally()], resolveCharacterName })
    h.liveRegistry.remove(ALLY_ID)
    const mpBefore = docOf(h, CASTER_ID).mpCurrent

    const events = run(
      h.handler,
      castCommand(nameOf(SPELL_NO.SVIGOR), { target: '조력자', id: 'req-1' }),
    )

    expect(events).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: '그런 사람은 존재하지 않습니다.',
        correlationId: 'req-1',
      },
    ])
    expect(docOf(h, CASTER_ID).mpCurrent).toBe(mpBefore)
    expect(h.sendToCharacter).not.toHaveBeenCalled()
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
  })

  it('도력반 자기 시전 — INVINCIBLE은 "자신에게 외울수 없습니다."로 거부한다', () => {
    expectRejectedWithoutEffects(
      { character: caster({ class: INVINCIBLE }) },
      castCommand(nameOf(SPELL_NO.SRESTO), { id: 'req-1' }),
      '자신에게 외울수 없습니다.',
    )
  })

  it('실명 시전자는 지원 주문도 ①에서 거부된다(D15)', () => {
    expectRejectedWithoutEffects(
      { character: grantBlind(caster(), INDEFINITE_UNTIL) },
      castCommand(nameOf(SPELL_NO.SRMBLD), { id: 'req-1' }),
      '아무것도 보이지 않습니다!',
    )
  })
})

// ── 자기 시전 ────────────────────────────────────────────────────────────────

describe('지원 시전 — 자기 시전(restored)', () => {
  it('응답은 [magic:cast{restored, self}, character:stats]이고 stats에 회복과 마나 차감이 함께 실린다', () => {
    const h = castSetup()
    const before = docOf(h, CASTER_ID)

    const { cast, stats } = castAndStats(run(h.handler, castCommand(nameOf(SPELL_NO.SVIGOR))))

    expect(cast).toMatchObject({
      type: 'magic:cast',
      outcome: 'restored',
      spellName: nameOf(SPELL_NO.SVIGOR),
      target: { kind: 'self' },
    })
    // CLERIC L4=2, 최소 굴림: 0 + (2 + 1) + 1 = 4.
    expect(healAmount(cast)).toBe(4)
    const hp = clampVital(before.hpCurrent + 4, resolveHpMax(before))
    expect(stats).toMatchObject({ hpCurrent: hp, mpCurrent: before.mpCurrent - 2 })
    expect(docOf(h, CASTER_ID)).toMatchObject({ hpCurrent: hp, mpCurrent: before.mpCurrent - 2 })
    expect(h.combatRegistry.get(CASTER_ID)).toMatchObject({
      hpCurrent: hp,
      mpCurrent: before.mpCurrent - 2,
    })
  })

  it('재조회한 등록 상태에 nextCastAt = now + 대기시간을 쓰고 시전자 마킹은 1회다', () => {
    const h = castSetup()
    run(h.handler, castCommand(nameOf(SPELL_NO.SVIGOR)))

    expect(h.combatRegistry.get(CASTER_ID)?.nextCastAt).toBe(NOW + CLERIC_COOLDOWN)
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty).toHaveBeenCalledWith(CASTER_ID, docOf(h, CASTER_ID))
    expect(h.sendToCharacter).not.toHaveBeenCalled()
  })

  it('자기 이름 지목도 자기 시전이다(D3)', () => {
    const h = castSetup()
    const { cast } = castAndStats(
      run(h.handler, castCommand(nameOf(SPELL_NO.SVIGOR), { target: '시전자' })),
    )
    expect(cast).toMatchObject({ outcome: 'restored', target: { kind: 'self' } })
  })

  it('class 0 시전자의 해독 자기 시전이 성공한다 — ⑦은 공격 경로 전용(D17)', () => {
    const poisoned = grantPoison(caster({ class: 0 }), INDEFINITE_UNTIL, 5)
    const h = castSetup({ character: poisoned })

    const { cast, stats } = castAndStats(run(h.handler, castCommand(nameOf(SPELL_NO.SCUREP))))

    expect(cast).toMatchObject({
      outcome: 'restored',
      target: { kind: 'self' },
      effect: { kind: 'cure', status: 'poison' },
    })
    expect(isPoisonActive(docOf(h, CASTER_ID), NOW)).toBe(false)
    expect(stats.mpCurrent).toBe(poisoned.mpCurrent - 6)
  })

  it('전투 중 자기 시전 — 등록 상태의 HP·MP를 기준으로 회복과 차감이 겹쳐 반영된다', () => {
    const h = castSetup({
      carry: { hpCurrent: 7, mpCurrent: 30, nextAttackAt: 0, nextCastAt: 0 },
    })
    const { stats } = castAndStats(run(h.handler, castCommand(nameOf(SPELL_NO.SVIGOR))))
    expect(stats).toMatchObject({ hpCurrent: 7 + 4, mpCurrent: 28 })
    expect(h.combatRegistry.get(CASTER_ID)).toMatchObject({
      hpCurrent: 11,
      mpCurrent: 28,
      nextCastAt: NOW + CLERIC_COOLDOWN,
    })
  })
})

// ── 타인 시전 ────────────────────────────────────────────────────────────────

describe('지원 시전 — 타인 시전(restored)', () => {
  it('대상 문서·전투상태에 반영하고 대상에게 character:stats를 1회 보낸다', () => {
    const h = castSetup({ others: [ally()] })
    registerCombat(h, ALLY_ID, 8)
    const allyBefore = docOf(h, ALLY_ID)
    const casterBefore = docOf(h, CASTER_ID)

    const { cast, stats } = castAndStats(
      run(h.handler, castCommand(nameOf(SPELL_NO.SVIGOR), { target: '조력자', id: 'r1' })),
    )

    expect(cast).toMatchObject({ outcome: 'restored', target: { kind: 'player', name: '조력자' } })
    const hp = clampVital(8 + healAmount(cast), resolveHpMax(allyBefore))
    expect(docOf(h, ALLY_ID).hpCurrent).toBe(hp)
    expect(h.combatRegistry.get(ALLY_ID)?.hpCurrent).toBe(hp)
    expect(sentOf(h, 'character:stats')).toEqual([
      [ALLY_ID, expect.objectContaining({ type: 'character:stats', hpCurrent: hp })],
    ])
    expect(markCountFor(h, ALLY_ID)).toBe(1)
    expect(markCountFor(h, CASTER_ID)).toBe(1)
    // 시전자는 마나만 줄고 HP는 그대로다.
    expect(stats).toMatchObject({
      hpCurrent: casterBefore.hpCurrent,
      mpCurrent: casterBefore.mpCurrent - 2,
    })
    expect(h.combatRegistry.get(CASTER_ID)?.nextCastAt).toBe(NOW + CLERIC_COOLDOWN)
  })

  it('원기회복 타인 시전은 selfCast:false — INVINCIBLE 보너스가 붙지 않는다(D12)', () => {
    const h = castSetup({ character: caster({ class: INVINCIBLE }), others: [ally()] })
    const { cast } = castAndStats(
      run(h.handler, castCommand(nameOf(SPELL_NO.SMENDW), { target: '조력자' })),
    )
    // INVINCIBLE 타인 시전, 최소 굴림: 0 + dice(2,6)=2. 자기 시전이면 2*L4 + 1이 더해진다.
    expect(healAmount(cast)).toBe(2)
  })

  it('원기회복 자기 시전은 INVINCIBLE 보너스를 받는다(대조군)', () => {
    const h = castSetup({ character: caster({ class: INVINCIBLE }) })
    const { cast } = castAndStats(run(h.handler, castCommand(nameOf(SPELL_NO.SMENDW))))
    // 0 + (2*2 + 1) + 2 = 7.
    expect(healAmount(cast)).toBe(7)
  })

  it('도력반 manaRestored:false(아무 반응 없음)도 restored라 대기시간을 건다(D11)', () => {
    // 최대 굴림: dice(2,10)=20, mrand(1,100)=100 → 60 미만이 아니어서 마나 미회복.
    const h = castSetup({
      character: caster({ class: INVINCIBLE }),
      others: [ally()],
      rng: maxRollRng,
    })
    const allyBefore = docOf(h, ALLY_ID)

    const { cast } = castAndStats(
      run(h.handler, castCommand(nameOf(SPELL_NO.SRESTO), { target: '조력자' })),
    )

    expect(cast).toMatchObject({
      outcome: 'restored',
      target: { kind: 'player', name: '조력자' },
      effect: { kind: 'restore', amount: 20, manaRestored: false },
    })
    expect(docOf(h, ALLY_ID).mpCurrent).toBe(allyBefore.mpCurrent)
    expect(h.combatRegistry.get(CASTER_ID)?.nextCastAt).toBe(NOW + spellCooldownSeconds(INVINCIBLE))
  })
})

// ── 전회복 ───────────────────────────────────────────────────────────────────

describe('지원 시전 — 전회복(room)', () => {
  it('시전자를 포함한 방 안 라이브 플레이어 전원에게 같은 회복량을 반영한다', () => {
    const h = castSetup({ others: [ally(), third()] })
    const before = [CASTER_ID, ALLY_ID, THIRD_ID].map((id) => docOf(h, id))

    const { cast, stats } = castAndStats(
      run(h.handler, castCommand(nameOf(SPELL_NO.SRVIGO), { target: '무시됨' })),
    )

    expect(cast).toMatchObject({ outcome: 'restored', target: { kind: 'room' } })
    const amount = healAmount(cast)
    expect(amount).toBeGreaterThan(0)
    for (const doc of before) {
      expect(docOf(h, doc._id).hpCurrent).toBe(
        clampVital(doc.hpCurrent + amount, resolveHpMax(doc)),
      )
    }
    expect(stats.mpCurrent).toBe(caster().mpCurrent - 12)
    expect(sentOf(h, 'character:stats').map(([id]) => id)).toEqual([ALLY_ID, THIRD_ID])
    expect(markCountFor(h, CASTER_ID)).toBe(1)
    expect(markCountFor(h, ALLY_ID)).toBe(1)
    expect(markCountFor(h, THIRD_ID)).toBe(1)
  })
})

// ── failed ───────────────────────────────────────────────────────────────────

describe('지원 시전 — failed(D11)', () => {
  it('MP만 줄고 nextCastAt·대상은 그대로이며 응답은 [magic:cast{failed}, character:stats]다', () => {
    // 전제: CLERIC 레벨 7의 spell_fail chance가 100 미만이라 최대 굴림(100)이 실패한다.
    expect(spellFailChance(CLERIC, 7, 0)).toBeLessThan(100)
    const h = castSetup({
      others: [ally()],
      rng: maxRollRng,
      carry: { hpCurrent: 10, mpCurrent: 50, nextAttackAt: 0, nextCastAt: 0 },
    })
    const poisonedAlly = grantPoison(ally(), INDEFINITE_UNTIL, 5)
    h.liveRegistry.register({ character: poisonedAlly, inventory: [] })

    const { cast, stats } = castAndStats(
      run(h.handler, castCommand(nameOf(SPELL_NO.SCUREP), { target: '조력자' })),
    )

    expect(cast).toEqual({
      type: 'magic:cast',
      outcome: 'failed',
      spellName: nameOf(SPELL_NO.SCUREP),
    })
    expect(stats.mpCurrent).toBe(44)
    expect(h.combatRegistry.get(CASTER_ID)).toMatchObject({ mpCurrent: 44, nextCastAt: 0 })
    expect(docOf(h, ALLY_ID)).toBe(poisonedAlly)
    expect(h.sendToCharacter).not.toHaveBeenCalled()
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty).toHaveBeenCalledWith(CASTER_ID, expect.anything())
  })
})

// ── stats 송신 실패 격리 ─────────────────────────────────────────────────────

describe('지원 시전 — sendToCharacter가 모든 호출에서 던져도 진행한다(P5)', () => {
  function throwingSetup(others: readonly Character[]): CastHarness {
    const h = castSetup({ others })
    h.sendToCharacter.mockImplementation(() => {
      throw new Error('송신 실패')
    })
    return h
  }

  it('타인 시전 — 대상 반영·시전자 마킹·nextCastAt·응답이 완료된다', () => {
    const h = throwingSetup([ally()])
    registerCombat(h, ALLY_ID, 8)

    const { cast } = castAndStats(
      run(h.handler, castCommand(nameOf(SPELL_NO.SVIGOR), { target: '조력자' })),
    )

    expect(cast.outcome).toBe('restored')
    const hp = clampVital(8 + healAmount(cast), resolveHpMax(ally()))
    expect(docOf(h, ALLY_ID).hpCurrent).toBe(hp)
    expect(h.combatRegistry.get(ALLY_ID)?.hpCurrent).toBe(hp)
    expect(markCountFor(h, CASTER_ID)).toBe(1)
    expect(h.combatRegistry.get(CASTER_ID)?.nextCastAt).toBe(NOW + CLERIC_COOLDOWN)
    expect(sentOf(h, 'character:stats').map(([id]) => id)).toEqual([ALLY_ID])
    expect(sentOf(h, 'magic:received').map(([id]) => id)).toEqual([ALLY_ID])
  })

  it('전회복(대상 2명 이상) — 모든 대상 반영·시전자 마킹·nextCastAt·응답이 완료된다', () => {
    const h = throwingSetup([ally(), third()])
    registerCombat(h, ALLY_ID, 8)
    registerCombat(h, THIRD_ID, 9)

    const { cast } = castAndStats(run(h.handler, castCommand(nameOf(SPELL_NO.SRVIGO))))

    const amount = healAmount(cast)
    for (const [id, base] of [
      [ALLY_ID, 8],
      [THIRD_ID, 9],
    ] as const) {
      const hp = clampVital(base + amount, resolveHpMax(docOf(h, id)))
      expect(docOf(h, id).hpCurrent).toBe(hp)
      expect(h.combatRegistry.get(id)?.hpCurrent).toBe(hp)
    }
    expect(markCountFor(h, CASTER_ID)).toBe(1)
    expect(h.combatRegistry.get(CASTER_ID)?.nextCastAt).toBe(NOW + CLERIC_COOLDOWN)
    // 대상마다 stats 1건 + received 1건을 시도한다(관찰자 송신은 없다).
    expect(sentOf(h, 'character:stats').map(([id]) => id)).toEqual([ALLY_ID, THIRD_ID])
    expect(sentOf(h, 'magic:received').map(([id]) => id)).toEqual([ALLY_ID, THIRD_ID])
  })
})

// ── 재조회 실패 ──────────────────────────────────────────────────────────────

describe('지원 시전 — 시전자 라이브 재조회 실패는 error{internal}이다', () => {
  /** 회복·해독 표 마나(`SUPPORT_SPELLS` manaCost). */
  const VIGOR_COST = 2
  const SCUREP_COST = 6

  it('실행 직후(3단계) 재조회에 실패하면 internal을 낸다', () => {
    const h = castSetup()
    const original = h.liveRegistry.get(CASTER_ID)
    h.liveGet.mockClear()
    // 1회: cast 핸들러 진입 조회, 2회: 대상 해석의 시전자 HP 판정(미등록이라 라이브 문서 폴백 — #234 D10),
    // 3회: 3단계 재조회. HP 판정은 통과시키고 3단계에서 실패시킨다.
    h.liveGet
      .mockReturnValueOnce(original)
      .mockReturnValueOnce(original)
      .mockReturnValueOnce(undefined)

    const events = run(h.handler, castCommand(nameOf(SPELL_NO.SVIGOR), { id: 'z' }))

    expect(events).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'z' }),
    ])
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
    // 발동 단계 고정 — 2단계 실행(등록 상태 마나 차감)은 지났고 3단계 문서 반영은 일어나지 않았다.
    expect(h.combatRegistry.get(CASTER_ID)?.mpCurrent).toBe(50 - VIGOR_COST)
    expect(docOf(h, CASTER_ID).mpCurrent).toBe(50)
  })

  it('응답 직전(5단계) 재조회에 실패하면 internal을 낸다', () => {
    // failed 갈래 — 대상 반영 조회가 없어 조회 순서가 진입·HP 판정(#234 D10 라이브 문서 폴백)·3단계·5단계로
    // 고정된다. 앞의 세 조회는 통과시키고 5단계에서 실패시킨다.
    const h = castSetup({ rng: maxRollRng })
    const original = h.liveRegistry.get(CASTER_ID)
    h.liveGet.mockClear()
    h.liveGet
      .mockReturnValueOnce(original)
      .mockReturnValueOnce(original)
      .mockReturnValueOnce(original)
      .mockReturnValueOnce(undefined)

    const events = run(h.handler, castCommand(nameOf(SPELL_NO.SCUREP), { id: 'z' }))

    expect(events).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'z' }),
    ])
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
    // 발동 단계 고정 — 3단계 문서 반영(마나 차감)은 지났다.
    expect(docOf(h, CASTER_ID).mpCurrent).toBe(50 - SCUREP_COST)
  })
})

// ── 대상·관찰자 송신(6단계) ──────────────────────────────────────────────────

const CASTER_REF = { characterId: CASTER_ID, name: '시전자' }

/** 기대 `magic:received` — 시전자 참조·주문명·효과. correlationId 키가 없다. */
function receivedOf(spellNo: number, effect: SupportEffect): ServerEvent {
  return { type: 'magic:received', actor: CASTER_REF, spellName: nameOf(spellNo), effect }
}

/** 응답 첫 이벤트가 restored `magic:cast`이면 그 효과를 돌려준다. */
function restoredEffect(events: readonly ServerEvent[]): SupportEffect {
  const [cast] = events
  if (cast?.type !== 'magic:cast' || cast.outcome !== 'restored') throw new Error('restored 아님')
  return cast.effect
}

/** 송신된 `magic:received`마다 correlationId 키가 없음을 단언한다(상태 통지, 명령 id를 주어도 싣지 않는다). */
function expectNoCorrelationId(received: ReadonlyArray<[string, ServerEvent]>): void {
  expect(received.length).toBeGreaterThan(0)
  for (const [, event] of received) expect('correlationId' in event).toBe(false)
}

describe('지원 시전 — 수신자 표(스펙 §3.1)', () => {
  it('자기 시전 — 시전자 외 전원이 observed self를 받고 received는 없다', () => {
    const h = castSetup({ others: [ally(), third()] })
    run(h.handler, castCommand(nameOf(SPELL_NO.SVIGOR)))

    const observed = sentOf(h, 'magic:observed')
    expect(observed.map(([id]) => id)).toEqual([ALLY_ID, THIRD_ID])
    for (const [, event] of observed) {
      expect(event).toEqual({
        type: 'magic:observed',
        actor: CASTER_REF,
        spellName: nameOf(SPELL_NO.SVIGOR),
        target: { kind: 'self' },
      })
    }
    expectWireValid(observed.map(([, event]) => event))
    expect(sentOf(h, 'magic:received')).toEqual([])
  })

  it('타인 시전 — 시전자·대상 외 observed player, 대상은 stats 뒤에 received 1건을 받는다', () => {
    const h = castSetup({ others: [ally(), third()] })
    const effect = restoredEffect(
      run(h.handler, castCommand(nameOf(SPELL_NO.SVIGOR), { target: '조력자', id: 'r1' })),
    )

    expect(sentOf(h, 'magic:observed')).toEqual([
      [
        THIRD_ID,
        {
          type: 'magic:observed',
          actor: CASTER_REF,
          spellName: nameOf(SPELL_NO.SVIGOR),
          target: { kind: 'player', name: '조력자' },
        },
      ],
    ])
    const received = sentOf(h, 'magic:received')
    expect(received).toEqual([[ALLY_ID, receivedOf(SPELL_NO.SVIGOR, effect)]])
    expectNoCorrelationId(received)
    expectWireValid(received.map(([, event]) => event))
    // 스펙 §3.4 — 4단계(대상 stats)가 6단계(received)보다 먼저다.
    expect(receivedBy(h.sendToCharacter, ALLY_ID).map((e) => e.type)).toEqual([
      'character:stats',
      'magic:received',
    ])
  })

  it('전회복 — observed는 없고 시전자 외 라이브 플레이어 각자가 received 1건을 받는다', () => {
    const h = castSetup({ others: [ally(), third()] })
    const effect = restoredEffect(
      run(h.handler, castCommand(nameOf(SPELL_NO.SRVIGO), { id: 'r2' })),
    )

    expect(sentOf(h, 'magic:observed')).toEqual([])
    const received = sentOf(h, 'magic:received')
    expect(received).toEqual([
      [ALLY_ID, receivedOf(SPELL_NO.SRVIGO, effect)],
      [THIRD_ID, receivedOf(SPELL_NO.SRVIGO, effect)],
    ])
    expectNoCorrelationId(received)
  })

  it('failed — observed·received 모두 없다', () => {
    const h = castSetup({ others: [ally(), third()], rng: maxRollRng })
    const [cast] = run(h.handler, castCommand(nameOf(SPELL_NO.SCUREP), { target: '조력자' }))

    expect(cast).toMatchObject({ outcome: 'failed' })
    expect(sentOf(h, 'magic:observed')).toEqual([])
    expect(sentOf(h, 'magic:received')).toEqual([])
  })
})

/** 이름 리졸버를 레지스트리와 떼어 `liveRegistry.get` 호출 수에 이름 조회가 섞이지 않게 한다. */
const NAMES = new Map([
  [CASTER_ID, '시전자'],
  [ALLY_ID, '조력자'],
  [THIRD_ID, '구경꾼'],
])
const resolveCharacterName = (id: string): string | undefined => NAMES.get(id)

/**
 * `characterId`의 n번째 `liveRegistry.get`만 undefined를 돌려주고 나머지는 실 조회를 쓴다.
 * 돌려주는 함수는 주입한 실패가 실제로 발동했는지(n번째 조회가 일어났는지)를 알려 준다.
 */
function failNthLookup(h: CastHarness, characterId: string, n: number): () => boolean {
  h.liveGet.mockRestore()
  const original = h.liveRegistry.get
  let count = 0
  vi.spyOn(h.liveRegistry, 'get').mockImplementation((id) => {
    if (id === characterId && ++count === n) return undefined
    return original.call(h.liveRegistry, id)
  })
  return () => count >= n
}

describe('지원 시전 — received는 반영된 대상에게만 간다', () => {
  it('전회복 — 대상 해석 뒤 라이브에서 빠진 대상은 반영·received 모두 건너뛴다', () => {
    const h = castSetup({ others: [ally(), third()], resolveCharacterName })
    const thirdBefore = docOf(h, THIRD_ID)
    // THIRD 조회: 1회 대상 해석(isLive), 2회 대상 해석(hasPositiveHp — 미등록이라 라이브 문서 폴백, #234 D10),
    // 3회 대상 반영 — 양수 HP 판정을 통과한 뒤 반영 시점에 이탈한 것으로 만든다.
    const fired = failNthLookup(h, THIRD_ID, 3)

    const effect = restoredEffect(run(h.handler, castCommand(nameOf(SPELL_NO.SRVIGO))))

    expect(fired()).toBe(true)

    expect(sentOf(h, 'magic:received')).toEqual([[ALLY_ID, receivedOf(SPELL_NO.SRVIGO, effect)]])
    expect(sentOf(h, 'character:stats').map(([id]) => id)).toEqual([ALLY_ID])
    expect(docOf(h, THIRD_ID)).toBe(thirdBefore)
  })

  it('restored 뒤 5b 시전자 재조회에 실패해도 대상은 received를 받고 시전자는 error{internal}이다', () => {
    const h = castSetup({ others: [ally(), third()], resolveCharacterName })
    // 시전자 조회: 1회 핸들러 진입, 2회 3단계, 3회 5b 재조회.
    failNthLookup(h, CASTER_ID, 3)

    const events = run(
      h.handler,
      castCommand(nameOf(SPELL_NO.SVIGOR), { target: '조력자', id: 'z' }),
    )

    expect(events).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'z' }),
    ])
    // CLERIC L4=2, 최소 굴림 회복량 4(자기 시전 케이스와 같은 식).
    expect(sentOf(h, 'magic:received')).toEqual([
      [ALLY_ID, receivedOf(SPELL_NO.SVIGOR, { kind: 'heal', amount: 4 })],
    ])
  })
})

describe('지원 시전 — 송신 격리(스펙 §3.4 6단계)', () => {
  /** `sendToCharacter`가 `magic:received`일 때만 던지는 하네스. */
  function receivedThrows(others: readonly Character[]): CastHarness {
    const h = castSetup({ others })
    h.sendToCharacter.mockImplementation((_id, event) => {
      if (event.type === 'magic:received') throw new Error('received 송신 실패')
    })
    return h
  }

  it('(i) 타인 시전 received만 실패 — 대상 stats·observed·응답이 진행된다', () => {
    const h = receivedThrows([ally(), third()])

    const { cast } = castAndStats(
      run(h.handler, castCommand(nameOf(SPELL_NO.SVIGOR), { target: '조력자' })),
    )

    expect(cast.outcome).toBe('restored')
    expect(sentOf(h, 'magic:received').map(([id]) => id)).toEqual([ALLY_ID])
    expect(sentOf(h, 'character:stats').map(([id]) => id)).toEqual([ALLY_ID])
    expect(sentOf(h, 'magic:observed').map(([id]) => id)).toEqual([THIRD_ID])
    expect(markCountFor(h, CASTER_ID)).toBe(1)
    expect(h.combatRegistry.get(CASTER_ID)?.nextCastAt).toBe(NOW + CLERIC_COOLDOWN)
    expect(h.logger.error).toHaveBeenCalledTimes(1)
  })

  it('(i) 전회복 첫 대상 received 실패 뒤에도 나머지 대상의 received를 시도한다', () => {
    const h = receivedThrows([ally(), third()])

    const { cast } = castAndStats(run(h.handler, castCommand(nameOf(SPELL_NO.SRVIGO))))

    expect(cast.outcome).toBe('restored')
    expect(sentOf(h, 'magic:received').map(([id]) => id)).toEqual([ALLY_ID, THIRD_ID])
    expect(sentOf(h, 'character:stats').map(([id]) => id)).toEqual([ALLY_ID, THIRD_ID])
    expect(h.logger.error).toHaveBeenCalledTimes(2)
  })

  it('(ii) 관찰자 송신(sendToRoom)만 실패 — 대상 received·stats와 응답이 진행된다', () => {
    const sendToRoom = vi.fn(() => {
      throw new Error('방 송신 실패')
    })
    const h = castSetup({ others: [ally(), third()], sendToRoom: () => sendToRoom })

    const { cast } = castAndStats(
      run(h.handler, castCommand(nameOf(SPELL_NO.SVIGOR), { target: '조력자' })),
    )

    expect(cast.outcome).toBe('restored')
    expect(sendToRoom).toHaveBeenCalledTimes(1)
    expect(receivedBy(h.sendToCharacter, ALLY_ID).map((e) => e.type)).toEqual([
      'character:stats',
      'magic:received',
    ])
    expect(sentOf(h, 'magic:observed')).toEqual([])
    // 관찰자 송신 격리 로그에 타인 시전의 대상 id가 실린다.
    expect(h.logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ casterId: CASTER_ID, targetId: ALLY_ID, step: 'observed' }),
      expect.any(String),
    )
    expect(markCountFor(h, CASTER_ID)).toBe(1)
    expect(h.combatRegistry.get(CASTER_ID)?.nextCastAt).toBe(NOW + CLERIC_COOLDOWN)
  })
})

// ── id 지목(스펙 §3.2 지원 주문 표) ──────────────────────────────────────────────

describe('지원 시전 — id 지목', () => {
  const GONE_ID = 'char-gone'
  const SINGLE_NO_TARGET = '그런 사람은 존재하지 않습니다.'

  /** 거부 응답과 무변화(시전자 MP·대기시간·마킹·전송)를 함께 단언한다. */
  function expectNoTargetWithoutEffects(h: CastHarness, command: ClientCommand): void {
    const mpBefore = docOf(h, CASTER_ID).mpCurrent
    const registeredBefore = h.combatRegistry.get(CASTER_ID)

    const events = run(h.handler, command)

    expect(events).toEqual([
      { type: 'error', code: 'rule_rejected', message: SINGLE_NO_TARGET, correlationId: 'req-1' },
    ])
    expect(docOf(h, CASTER_ID).mpCurrent).toBe(mpBefore)
    expect(h.combatRegistry.get(CASTER_ID)).toBe(registeredBefore)
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
    expect(h.sendToCharacter).not.toHaveBeenCalled()
  }

  describe('single', () => {
    it('characterId 다른 사람이면 그 사람에게 반영한다', () => {
      const h = castSetup({ others: [ally()] })
      const { cast } = castAndStats(
        run(h.handler, castCommand(nameOf(SPELL_NO.SVIGOR), { characterId: ALLY_ID })),
      )
      expect(cast).toMatchObject({
        outcome: 'restored',
        target: { kind: 'player', name: '조력자' },
      })
      expect(docOf(h, ALLY_ID).hpCurrent).toBeGreaterThan(ally().hpCurrent)
    })

    it('characterId 본인이면 자기 시전이다', () => {
      const h = castSetup({ others: [ally()] })
      const { cast } = castAndStats(
        run(h.handler, castCommand(nameOf(SPELL_NO.SVIGOR), { characterId: CASTER_ID })),
      )
      expect(cast).toMatchObject({ outcome: 'restored', target: { kind: 'self' } })
    })

    it('instanceId(몬스터)는 자기 시전으로 바뀌지 않고 noTarget이다', () => {
      const h = castSetup({ others: [ally()], creatures: [makeCreature('1:c0', '고블린')] })
      expectNoTargetWithoutEffects(
        h,
        castCommand(nameOf(SPELL_NO.SVIGOR), { instanceId: '1:c0', id: 'req-1' }),
      )
    })

    it('떠난 사람의 characterId는 noTarget이다', () => {
      const h = castSetup({ others: [ally()] })
      expectNoTargetWithoutEffects(
        h,
        castCommand(nameOf(SPELL_NO.SVIGOR), { characterId: GONE_ID, id: 'req-1' }),
      )
    })

    it('이름 미해석 점유자의 characterId는 noTarget이다(마나·클래스·습득 게이트 통과 시전자)', () => {
      // 시전자는 CLERIC·MP 50·지원 주문 8종 습득 — 게이트 ⑧을 모두 통과해 대상 해석에서 거부된다.
      const h = castSetup({
        others: [ally()],
        resolveCharacterName: (id) => (id === ALLY_ID ? undefined : NAMES.get(id)),
      })
      expectNoTargetWithoutEffects(
        h,
        castCommand(nameOf(SPELL_NO.SVIGOR), { characterId: ALLY_ID, id: 'req-1' }),
      )
    })

    it('방에 남았지만 라이브 미등록인 사람의 characterId는 noTarget이다', () => {
      const h = castSetup({ others: [ally()], resolveCharacterName })
      h.liveRegistry.remove(ALLY_ID)
      expectNoTargetWithoutEffects(
        h,
        castCommand(nameOf(SPELL_NO.SVIGOR), { characterId: ALLY_ID, id: 'req-1' }),
      )
    })

    it('가람별이 먼저, 가람이 나중에 입장한 방에서 characterId=가람이면 magic:cast.target이 가람이다', () => {
      const garambyeol = ally({ name: '가람별' })
      const garam = third({ name: '가람' })
      const h = castSetup({ others: [garambyeol, garam] })

      const byId = castAndStats(
        run(h.handler, castCommand(nameOf(SPELL_NO.SVIGOR), { characterId: THIRD_ID })),
      )
      expect(byId.cast).toMatchObject({ target: { kind: 'player', name: '가람' } })

      // 대조 — 같은 방에서 이름 '가람'은 먼저 입장한 '가람별'을 지목한다.
      const h2 = castSetup({ others: [garambyeol, garam] })
      const byName = castAndStats(
        run(h2.handler, castCommand(nameOf(SPELL_NO.SVIGOR), { target: '가람' })),
      )
      expect(byName.cast).toMatchObject({ target: { kind: 'player', name: '가람별' } })
    })
  })

  describe('restore(도력반)', () => {
    it('characterId 다른 사람이면 그 사람에게 반영한다', () => {
      const h = castSetup({ character: caster({ class: INVINCIBLE }), others: [ally()] })
      const { cast } = castAndStats(
        run(h.handler, castCommand(nameOf(SPELL_NO.SRESTO), { characterId: ALLY_ID })),
      )
      expect(cast).toMatchObject({
        outcome: 'restored',
        target: { kind: 'player', name: '조력자' },
      })
    })

    it('characterId 본인·instanceId·떠난 사람은 noTarget이다', () => {
      const commands = [
        { characterId: CASTER_ID },
        { instanceId: '1:c0' },
        { characterId: GONE_ID },
      ]
      for (const extra of commands) {
        const h = castSetup({
          character: caster({ class: INVINCIBLE }),
          others: [ally()],
          creatures: [makeCreature('1:c0', '고블린')],
        })
        expectNoTargetWithoutEffects(
          h,
          castCommand(nameOf(SPELL_NO.SRESTO), { ...extra, id: 'req-1' }),
        )
      }
    })
  })

  describe('room(전회복)', () => {
    it('떠난 사람의 characterId여도 대상 인자를 무시하고 방 전체에 반영한다', () => {
      const h = castSetup({ others: [ally()] })
      const { cast } = castAndStats(
        run(h.handler, castCommand(nameOf(SPELL_NO.SRVIGO), { characterId: GONE_ID })),
      )
      expect(cast).toMatchObject({ outcome: 'restored', target: { kind: 'room' } })
      expect(sentOf(h, 'character:stats').map(([id]) => id)).toEqual([ALLY_ID])
    })

    it('instanceId여도 방 전체에 반영한다', () => {
      const h = castSetup({ others: [ally()], creatures: [makeCreature('1:c0', '고블린')] })
      const { cast } = castAndStats(
        run(h.handler, castCommand(nameOf(SPELL_NO.SRVIGO), { instanceId: '1:c0' })),
      )
      expect(cast).toMatchObject({ outcome: 'restored', target: { kind: 'room' } })
    })
  })
})
