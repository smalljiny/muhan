import { describe, it, expect, vi, beforeEach } from 'vitest'
import { SPELL_NO, clampVital, resolveHpMax, type Character, type ClientCommand } from 'shared'
import { CLERIC, INVINCIBLE, PALADIN } from '../../combat/constants.js'
import { maxRollRng } from '../../combat/dice.testutil.js'
import {
  INDEFINITE_UNTIL,
  grantBlind,
  grantPoison,
  isPoisonActive,
} from '../../combat/statusEffects.js'
import { spellCooldownSeconds } from '../../magic/castCooldown.js'
import { spellFailChance } from '../../magic/spellFail.js'
import { NOW, run, type SetupOptions } from './attack.testutil.js'
import { castCommand, nameOf } from '../castFixtures.testutil.js'
import { type CastHarness } from './cast.testutil.js'

import {
  resolveCharacterName,
  CASTER_ID,
  ALLY_ID,
  THIRD_ID,
  caster,
  ally,
  third,
  castSetup,
  registerCombat,
  docOf,
  castAndStats,
  healAmount,
  CLERIC_COOLDOWN,
  markCountFor,
  sentOf,
} from './castSupport.testutil.js'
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

describe('지원 시전 — 게이트 ⑧·대상 거부는 부작용이 없다', () => {
  function expectRejectedWithoutEffects(
    options: SetupOptions,
    command: ClientCommand,
    message: string,
  ): void {
    const h = castSetup({
      others: [ally()],
      carry: {
        hpCurrent: 10,
        mpCurrent: 50,
        nextAttackAt: 0,
        nextCastAt: NOW - 1,
        charmList: [],
        charmedPlayers: [],
        charmedUntil: 0,
      },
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
      {
        carry: {
          hpCurrent: 10,
          mpCurrent: 1,
          nextAttackAt: 0,
          nextCastAt: 0,
          charmList: [],
          charmedPlayers: [],
          charmedUntil: 0,
        },
      },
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
      carry: {
        hpCurrent: 7,
        mpCurrent: 30,
        nextAttackAt: 0,
        nextCastAt: 0,
        charmList: [],
        charmedPlayers: [],
        charmedUntil: 0,
      },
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
      carry: {
        hpCurrent: 10,
        mpCurrent: 50,
        nextAttackAt: 0,
        nextCastAt: 0,
        charmList: [],
        charmedPlayers: [],
        charmedUntil: 0,
      },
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
