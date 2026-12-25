import { isDeepStrictEqual } from 'node:util'
import { describe, it, expect } from 'vitest'
import { OSPELL_GRID, SPELL_NO } from 'shared'
import {
  RESIST_SPELLS,
  TIMED_BUFF_SPELLS,
  registerResistBuffs,
  registerTimedBuffs,
  type BuffEffectHandler,
} from './buffEffects.js'
import {
  BUFF_CAST_RULES,
  BUFF_GATE_ORDER,
  BUFF_MANA_MESSAGE,
  buffNoticeAnnouncesToRoom,
  type BuffCastRule,
} from './buffSpells.js'
import { DEBUFF_CAST_RULES } from './debuffSpells.js'
import { SpellDispatch } from './dispatch.js'
import { SUPPORT_SPELLS } from './supportSpells.js'

/**
 * BUFF_CAST_RULES 표 — 버프 14종의 시전 규칙을 오라클 원문 값에 고정한다(스펙 §3.1·§3.3, 계획 PD3).
 * 문구는 오라클 print 인자에서 앞뒤 `\n`만 뺀 것이다("존재하지 않습니다 ." 띄어쓰기 보존, #228 D6 선례).
 */

const KNOW_THAT_SPELL = '당신은 아직 그 주술을 터득하지 못했습니다.'
const KNOW_SUCH_SPELL = '당신은 아직 그런 주술을 터득하지 못했습니다.'
const KNOW_SUCH_INCANTATION = '당신은 아직 그런 주문을 터득하지 못했습니다.'
const NOT_FOUND_EUN = '그런 사람은 존재하지 않습니다.'
const NOT_FOUND_I = '그런 사람이 존재하지 않습니다.'
const NOT_FOUND_SPACED = '그런 사람이 존재하지 않습니다 .'

/**
 * 아이템 경로 통지 규칙 기대값(T5.3) — 표 상수와 독립으로 리터럴을 적는다.
 * - A군(수호진·성현진·은둔법·은둔감지술·주문감지술): 자기는 CAST·SCROLL·WAND 시전 문구+방, POTION 물약 문구만.
 *   타인은 CAST·SCROLL·WAND 같음(물약 타인은 도달하지 않아 `cast`로 채운다).
 * - B군(부양술 외 7종): 방·대상 통지는 경로 무관, 시전자 문구만 CAST/비CAST로 갈린다.
 * - 발광: 경로 무관 시전 문구+방(자기 전용).
 */
const GROUP_A_NOTICE = {
  self: { scroll: 'cast', potion: 'item', wand: 'cast' },
  other: { scroll: 'cast', potion: 'cast', wand: 'cast' },
}
const GROUP_B_NOTICE = {
  self: { scroll: 'itemAnnounced', potion: 'itemAnnounced', wand: 'itemAnnounced' },
  other: { scroll: 'itemAnnounced', potion: 'itemAnnounced', wand: 'itemAnnounced' },
}
const LIGHT_NOTICE = {
  self: { scroll: 'cast', potion: 'cast', wand: 'cast' },
  other: { scroll: 'cast', potion: 'cast', wand: 'cast' },
}

function ruleOf(spellNo: number): BuffCastRule {
  const rule = BUFF_CAST_RULES.get(spellNo)
  if (rule === undefined) throw new Error(`BUFF_CAST_RULES에 ${spellNo}가 없다`)
  return rule
}

describe('BUFF_CAST_RULES 키 집합', () => {
  it('버프 효과 등록 14종(RESIST_SPELLS ∪ TIMED_BUFF_SPELLS)과 정확히 같다', () => {
    const expected = new Set([...RESIST_SPELLS, ...TIMED_BUFF_SPELLS])
    expect(expected.size).toBe(14)
    expect(new Set(BUFF_CAST_RULES.keys())).toEqual(expected)
  })

  it('행의 spellNo가 맵 키와 같다', () => {
    for (const [key, rule] of BUFF_CAST_RULES) expect(rule.spellNo).toBe(key)
  })

  it('공격 주문 격자(OSPELL_GRID)와 겹치지 않는다', () => {
    const offensive = new Set(OSPELL_GRID.map((osp) => osp.spellNo))
    expect([...BUFF_CAST_RULES.keys()].filter((no) => offensive.has(no))).toEqual([])
  })

  it('지원 주문 표(SUPPORT_SPELLS)와 겹치지 않는다', () => {
    expect([...BUFF_CAST_RULES.keys()].filter((no) => SUPPORT_SPELLS.has(no))).toEqual([])
  })

  it('디버프 시전 표(DEBUFF_CAST_RULES)와 겹치지 않는다', () => {
    expect([...BUFF_CAST_RULES.keys()].filter((no) => DEBUFF_CAST_RULES.has(no))).toEqual([])
  })

  it('버프 dispatch(registerResistBuffs + registerTimedBuffs)가 14개 키를 모두 해석한다', () => {
    const dispatch = new SpellDispatch<BuffEffectHandler>()
    registerResistBuffs(dispatch)
    registerTimedBuffs(dispatch)
    for (const spellNo of BUFF_CAST_RULES.keys()) {
      expect(dispatch.resolve(spellNo)).toBeTypeOf('function')
    }
  })
})

describe('BUFF_CAST_RULES 공통 상수', () => {
  it('게이트 순서는 14종 모두 마나 → 습득이다(클래스 게이트 없음, D3)', () => {
    expect(BUFF_GATE_ORDER).toEqual(['mana', 'knowledge'])
  })

  it('마나 문구는 14종 공통 원문이다', () => {
    expect(BUFF_MANA_MESSAGE).toBe('당신의 도력이 부족합니다.')
  })
})

describe('BUFF_CAST_RULES 행별 오라클 값', () => {
  // 발광 light — magic2.c:284-326. 마나 5(:293), 습득 "그 주술"(:298-301), spell_fail(:302-306).
  // 대상 인자를 읽지 않는다. notFound는 HP 0 시전자 self 거부용 포트 신규 문구다(D21).
  it('발광 SLIGHT', () => {
    expect(ruleOf(SPELL_NO.SLIGHT)).toEqual({
      spellNo: SPELL_NO.SLIGHT,
      manaCost: 5,
      failRoll: true,
      targeting: 'selfOnly',
      effect: 'light',
      itemNotice: LIGHT_NOTICE,
      messages: { knowledge: KNOW_THAT_SPELL, notFound: '지금은 주문을 외울 수 없습니다.' },
    })
  })

  // 수호진 protection — magic2.c:336-452. 마나 10(:350), "그 주술"(:355-358), 없음 "은"(:412-415).
  it('수호진 SPROTE', () => {
    expect(ruleOf(SPELL_NO.SPROTE)).toEqual({
      spellNo: SPELL_NO.SPROTE,
      manaCost: 10,
      failRoll: true,
      targeting: 'selfOrPlayer',
      effect: 'protection',
      itemNotice: GROUP_A_NOTICE,
      messages: { knowledge: KNOW_THAT_SPELL, notFound: NOT_FOUND_EUN },
    })
  })

  // 성현진 bless — magic3.c:20-145. 마나 10(:34), "그런 주술"(:40-44), 없음 "이"(:102-105).
  it('성현진 SBLESS', () => {
    expect(ruleOf(SPELL_NO.SBLESS)).toEqual({
      spellNo: SPELL_NO.SBLESS,
      manaCost: 10,
      failRoll: true,
      targeting: 'selfOrPlayer',
      effect: 'bless',
      itemNotice: GROUP_A_NOTICE,
      messages: { knowledge: KNOW_SUCH_SPELL, notFound: NOT_FOUND_I },
    })
  })

  // 은둔법 invisibility — magic3.c:407-538. 마나 15(:422), "그 주술"(:428-432), 전투 중 거부(:439-447),
  // 없음 "은"(:498-501).
  it('은둔법 SINVIS', () => {
    expect(ruleOf(SPELL_NO.SINVIS)).toEqual({
      spellNo: SPELL_NO.SINVIS,
      manaCost: 15,
      failRoll: true,
      targeting: 'selfOrPlayer',
      inCombatReject: '지금 싸우고 있잖아요..!!.',
      effect: 'invisibility',
      itemNotice: GROUP_A_NOTICE,
      messages: { knowledge: KNOW_THAT_SPELL, notFound: NOT_FOUND_EUN },
    })
  })

  // 은둔감지술 detectinvis — magic4.c:20-133. 마나 10(:34), "그런 주술"(:40-43), 없음 "이"(:96-99).
  it('은둔감지술 SDINVI', () => {
    expect(ruleOf(SPELL_NO.SDINVI)).toEqual({
      spellNo: SPELL_NO.SDINVI,
      manaCost: 10,
      failRoll: true,
      targeting: 'selfOrPlayer',
      effect: 'detectInvisible',
      itemNotice: GROUP_A_NOTICE,
      messages: { knowledge: KNOW_SUCH_SPELL, notFound: NOT_FOUND_I },
    })
  })

  // 주문감지술 detectmagic — magic4.c:142-253. 마나 10(:156), "그런 주술"(:161-164), 없음 "이"(:216-219).
  it('주문감지술 SDMAGI', () => {
    expect(ruleOf(SPELL_NO.SDMAGI)).toEqual({
      spellNo: SPELL_NO.SDMAGI,
      manaCost: 10,
      failRoll: true,
      targeting: 'selfOrPlayer',
      effect: 'detectMagic',
      itemNotice: GROUP_A_NOTICE,
      messages: { knowledge: KNOW_SUCH_SPELL, notFound: NOT_FOUND_I },
    })
  })

  // 부양술 levitate — magic5.c:480-568. 마나 10(:492), "그런 주술"(:497-500), 없음 "은"(:538-541).
  it('부양술 SLEVIT', () => {
    expect(ruleOf(SPELL_NO.SLEVIT)).toEqual({
      spellNo: SPELL_NO.SLEVIT,
      manaCost: 10,
      failRoll: true,
      targeting: 'selfOrPlayer',
      effect: 'levitate',
      itemNotice: GROUP_B_NOTICE,
      messages: { knowledge: KNOW_SUCH_SPELL, notFound: NOT_FOUND_EUN },
    })
  })

  // 방열진 resist_fire — magic5.c:578-668. 마나 12(:590), "그런 주술"(:595-598), 없음 "이"(:636-639).
  it('방열진 SRFIRE', () => {
    expect(ruleOf(SPELL_NO.SRFIRE)).toEqual({
      spellNo: SPELL_NO.SRFIRE,
      manaCost: 12,
      failRoll: true,
      targeting: 'selfOrPlayer',
      effect: 'resistFire',
      itemNotice: GROUP_B_NOTICE,
      messages: { knowledge: KNOW_SUCH_SPELL, notFound: NOT_FOUND_I },
    })
  })

  // 비상술 fly — magic5.c:679-769. 마나 15(:691), "그런 주술"(:696-699), 없음 "이"(:737-740).
  it('비상술 SFLYSP', () => {
    expect(ruleOf(SPELL_NO.SFLYSP)).toEqual({
      spellNo: SPELL_NO.SFLYSP,
      manaCost: 15,
      failRoll: true,
      targeting: 'selfOrPlayer',
      effect: 'fly',
      itemNotice: GROUP_B_NOTICE,
      messages: { knowledge: KNOW_SUCH_SPELL, notFound: NOT_FOUND_I },
    })
  })

  // 보마진 resist_magic — magic6.c:20-111. 마나 12(:32), "그런 주문"(:37-40), 없음 "은"(:78-81).
  it('보마진 SRMAGI', () => {
    expect(ruleOf(SPELL_NO.SRMAGI)).toEqual({
      spellNo: SPELL_NO.SRMAGI,
      manaCost: 12,
      failRoll: true,
      targeting: 'selfOrPlayer',
      effect: 'resistMagic',
      itemNotice: GROUP_B_NOTICE,
      messages: { knowledge: KNOW_SUCH_INCANTATION, notFound: NOT_FOUND_EUN },
    })
  })

  // 선악감지 know_alignment — magic6.c:120-207. 마나 6(:132), "그런 주문"(:137-140), spell_fail 없음,
  // 없음 "이"(:173-176).
  it('선악감지 SKNOWA', () => {
    expect(ruleOf(SPELL_NO.SKNOWA)).toEqual({
      spellNo: SPELL_NO.SKNOWA,
      manaCost: 6,
      failRoll: false,
      targeting: 'selfOrPlayer',
      effect: 'knowAlignment',
      itemNotice: GROUP_B_NOTICE,
      messages: { knowledge: KNOW_SUCH_INCANTATION, notFound: NOT_FOUND_I },
    })
  })

  // 방한진 resist_cold — magic7.c:18-110. 마나 12(:30), "그런 주문"(:35-38), 없음 공백 원문(:78-81).
  it('방한진 SRCOLD', () => {
    expect(ruleOf(SPELL_NO.SRCOLD)).toEqual({
      spellNo: SPELL_NO.SRCOLD,
      manaCost: 12,
      failRoll: true,
      targeting: 'selfOrPlayer',
      effect: 'resistCold',
      itemNotice: GROUP_B_NOTICE,
      messages: { knowledge: KNOW_SUCH_INCANTATION, notFound: NOT_FOUND_SPACED },
    })
  })

  // 수생술 breathe_water — magic7.c:121-212. 마나 12(:133), "그런 주문"(:138-141), 없음 공백 원문(:180-183).
  it('수생술 SBRWAT', () => {
    expect(ruleOf(SPELL_NO.SBRWAT)).toEqual({
      spellNo: SPELL_NO.SBRWAT,
      manaCost: 12,
      failRoll: true,
      targeting: 'selfOrPlayer',
      effect: 'breatheWater',
      itemNotice: GROUP_B_NOTICE,
      messages: { knowledge: KNOW_SUCH_INCANTATION, notFound: NOT_FOUND_SPACED },
    })
  })

  // 지방호 earth_shield — magic7.c:223-313. 마나 12(:235), "그런 주문"(:240-243), 없음 "이"(:281-284).
  it('지방호 SSSHLD', () => {
    expect(ruleOf(SPELL_NO.SSSHLD)).toEqual({
      spellNo: SPELL_NO.SSSHLD,
      manaCost: 12,
      failRoll: true,
      targeting: 'selfOrPlayer',
      effect: 'earthShield',
      itemNotice: GROUP_B_NOTICE,
      messages: { knowledge: KNOW_SUCH_INCANTATION, notFound: NOT_FOUND_I },
    })
  })
})

describe('BUFF_CAST_RULES 표 불변식', () => {
  it('effect 값이 14종 모두 서로 다르다', () => {
    const effects = [...BUFF_CAST_RULES.values()].map((rule) => rule.effect)
    expect(new Set(effects).size).toBe(14)
  })

  it('selfOnly는 발광 하나뿐이다', () => {
    const selfOnly = [...BUFF_CAST_RULES.values()].filter((rule) => rule.targeting === 'selfOnly')
    expect(selfOnly.map((rule) => rule.spellNo)).toEqual([SPELL_NO.SLIGHT])
  })

  it('통지 규칙 군 — A군 5종·B군 8종·발광', () => {
    const byGroup = (notice: unknown) =>
      [...BUFF_CAST_RULES.values()]
        .filter((rule) => isDeepStrictEqual(rule.itemNotice, notice))
        .map((rule) => rule.spellNo)
    expect(byGroup(GROUP_A_NOTICE)).toEqual([
      SPELL_NO.SPROTE,
      SPELL_NO.SBLESS,
      SPELL_NO.SINVIS,
      SPELL_NO.SDINVI,
      SPELL_NO.SDMAGI,
    ])
    expect(byGroup(GROUP_B_NOTICE)).toEqual([
      SPELL_NO.SLEVIT,
      SPELL_NO.SRFIRE,
      SPELL_NO.SFLYSP,
      SPELL_NO.SRMAGI,
      SPELL_NO.SKNOWA,
      SPELL_NO.SRCOLD,
      SPELL_NO.SBRWAT,
      SPELL_NO.SSSHLD,
    ])
    expect(byGroup(LIGHT_NOTICE)).toEqual([SPELL_NO.SLIGHT])
  })

  it('전투 중 거부 문구는 은둔법 하나뿐이다', () => {
    const withReject = [...BUFF_CAST_RULES.values()].filter((rule) => 'inCombatReject' in rule)
    expect(withReject.map((rule) => rule.spellNo)).toEqual([SPELL_NO.SINVIS])
  })

  it('문구에 개행 문자가 없다', () => {
    for (const rule of BUFF_CAST_RULES.values()) {
      const texts = [...Object.values(rule.messages), rule.inCombatReject ?? '']
      for (const text of texts) expect(text).not.toContain('\n')
    }
  })
})

describe('buffNoticeAnnouncesToRoom — 방·대상 통지 여부(T5.3)', () => {
  it.each([
    ['cast', true],
    ['itemAnnounced', true],
    ['item', false],
  ] as const)('%s → %s', (notice, expected) => {
    expect(buffNoticeAnnouncesToRoom(notice)).toBe(expected)
  })
})
