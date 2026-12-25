import { describe, it, expect } from 'vitest'
import { OSPELL_GRID, SPELL_NO } from 'shared'
import { ASSASSIN, BARBARIAN, CLERIC, FIGHTER, PALADIN } from '../combat/constants.js'
import { SUPPORT_SPELLS, supportNoticeAnnouncesToRoom, type SupportSpell } from './supportSpells.js'

/**
 * SUPPORT_SPELLS 표 — 회복·치유 8종과 저주해소·축지법을 오라클 원문 값에 고정한다(스펙 §3.2, 계획 P7·P8).
 * 문구는 오라클 print 인자에서 앞뒤 `\n`만 뺀 것이다(D6 — 마침표 누락·오타 보존).
 */

const ALL_SPELL_NOS = [
  SPELL_NO.SVIGOR,
  SPELL_NO.SMENDW,
  SPELL_NO.SFHEAL,
  SPELL_NO.SRVIGO,
  SPELL_NO.SRESTO,
  SPELL_NO.SCUREP,
  SPELL_NO.SRMDIS,
  SPELL_NO.SRMBLD,
  SPELL_NO.SREMOV,
  SPELL_NO.STELEP,
]

/** 아이템 경로 통지 — 세 경로 모두 시전 문구. */
const ALL_CAST = { scroll: 'cast', potion: 'cast', wand: 'cast' }

function spellOf(spellNo: number): SupportSpell {
  const spell = SUPPORT_SPELLS.get(spellNo)
  if (spell === undefined) throw new Error(`SUPPORT_SPELLS에 ${spellNo}가 없다`)
  return spell
}

describe('SUPPORT_SPELLS 키 집합', () => {
  it('회복·치유 8종과 저주해소·축지법, 모두 10종과 정확히 같다', () => {
    expect(new Set(SUPPORT_SPELLS.keys())).toEqual(new Set(ALL_SPELL_NOS))
  })

  it('공격 주문 격자(OSPELL_GRID)와 겹치지 않는다', () => {
    const offensive = new Set(OSPELL_GRID.map((osp) => osp.spellNo))
    const overlap = [...SUPPORT_SPELLS.keys()].filter((no) => offensive.has(no))
    expect(overlap).toEqual([])
  })
})

describe('SUPPORT_SPELLS 행별 오라클 값', () => {
  // 회복 vigor — magic2.c:22-166.
  // 마나 2(:35-38) → 클래스 CLERIC·PALADIN(:40-43) → S_ISSET(:45-48). 대상 없음 :118.
  // spell_fail은 BARBARIAN·FIGHTER만(:50-58)인데 클래스 게이트가 먼저 막아 도달하지 않는다(D9) → 없음.
  it('회복 SVIGOR', () => {
    expect(spellOf(SPELL_NO.SVIGOR)).toEqual({
      spellNo: SPELL_NO.SVIGOR,
      manaCost: 2,
      gateOrder: ['mana', 'class', 'knowledge'],
      allowedClasses: [CLERIC, PALADIN],
      failClasses: [],
      potionFailExempt: true,
      itemFailClasses: [BARBARIAN, FIGHTER],
      itemPreGates: [],
      itemNotice: { self: { scroll: 'cast', potion: 'item', wand: 'item' }, other: ALL_CAST },
      targeting: 'single',
      effect: { kind: 'heal' },
      messages: {
        mana: '당신의 도력이 부족합니다.',
        class: '불제자와 무사만 쓸 수 있는 마법입니다.',
        knowledge: '당신은 아직 그 주술을 터득하지 못했습니다.',
        noTarget: '그런 사람은 존재하지 않습니다.',
      },
    })
  })

  // 원기회복 mend — magic2.c:463-607.
  // 마나 4(:476-479) → 클래스 검사는 주석 처리(:481-484) → S_ISSET(:487-490).
  // spell_fail BARBARIAN·FIGHTER·ASSASSIN(:491-500). 대상 없음 :561.
  it('원기회복 SMENDW', () => {
    expect(spellOf(SPELL_NO.SMENDW)).toEqual({
      spellNo: SPELL_NO.SMENDW,
      manaCost: 4,
      gateOrder: ['mana', 'knowledge'],
      failClasses: [BARBARIAN, FIGHTER, ASSASSIN],
      potionFailExempt: true,
      itemPreGates: [],
      itemNotice: { self: { scroll: 'cast', potion: 'item', wand: 'item' }, other: ALL_CAST },
      targeting: 'single',
      effect: { kind: 'heal' },
      messages: {
        mana: '당신의 도력이 부족합니다.',
        knowledge: '당신은 아직 그 주술을 터득하지 못했습니다.',
        noTarget: '그러한 사람은 존재하지 않습니다.',
      },
    })
  })

  // 완치 heal — magic5.c:252-353.
  // 마나 20(:264-267) → 클래스 CLERIC·PALADIN(:269-273) → S_ISSET(:275-278). spell_fail 호출 없음.
  // 대상 없음 :325 (원문 오타 "존재하지 습니다" 보존).
  // 일일 제한 dec_daily(DL_FHEAL) :283-287·:330-334 — 거부 문구는 같은 원문(#232).
  it('완치 SFHEAL', () => {
    expect(spellOf(SPELL_NO.SFHEAL)).toEqual({
      spellNo: SPELL_NO.SFHEAL,
      manaCost: 20,
      gateOrder: ['mana', 'class', 'knowledge'],
      allowedClasses: [CLERIC, PALADIN],
      failClasses: [],
      potionFailExempt: false,
      itemPreGates: [],
      itemNotice: { self: { scroll: 'cast', potion: 'item', wand: 'item' }, other: ALL_CAST },
      targeting: 'single',
      effect: { kind: 'fullHeal' },
      dailyLimit: 'fullHeal',
      messages: {
        mana: '당신의 도력이 부족합니다.',
        class: '불제자와 무사만이 이 주술을 사용할 수 있습니다.',
        knowledge: '당신은 아직 그런 주술을 터득하지 못했습니다.',
        noTarget: '그런 사람이 존재하지 습니다.',
        daily: '당신의 몸이 너무 피곤해 이 주술을 더 이상 펼칠 수 없습니다.',
      },
    })
  })

  // 해독 curepoison — magic2.c:176-275.
  // 마나 6(:188-191) → 클래스 검사는 주석 처리(:193-196) → S_ISSET(:198-201).
  // spell_fail 모든 클래스(:202-208). 대상 없음 :250.
  it('해독 SCUREP', () => {
    expect(spellOf(SPELL_NO.SCUREP)).toEqual({
      spellNo: SPELL_NO.SCUREP,
      manaCost: 6,
      gateOrder: ['mana', 'knowledge'],
      failClasses: 'all',
      potionFailExempt: true,
      itemPreGates: [],
      itemNotice: { self: { scroll: 'cast', potion: 'byPoison', wand: 'cast' }, other: ALL_CAST },
      targeting: 'single',
      effect: { kind: 'cure', status: 'poison' },
      messages: {
        mana: '당신의 도력이 부족합니다.',
        knowledge: '당신은 아직 그 주술을 터득하지 못했습니다.',
        noTarget: '그런 것은 존재하지 않습니다.',
      },
    })
  })

  // 치료 rm_disease — magic7.c:532-625.
  // 마나 12(:544-547) → 클래스 CLERIC(:549-553) → S_ISSET(:555-558). spell_fail 모든 클래스(:559-563).
  // 대상 없음 :603 (원문 "존재하지 않습니다 ." 공백 보존).
  it('치료 SRMDIS', () => {
    expect(spellOf(SPELL_NO.SRMDIS)).toEqual({
      spellNo: SPELL_NO.SRMDIS,
      manaCost: 12,
      gateOrder: ['mana', 'class', 'knowledge'],
      allowedClasses: [CLERIC],
      failClasses: 'all',
      potionFailExempt: false,
      itemPreGates: [],
      itemNotice: { self: { scroll: 'cast', potion: 'item', wand: 'cast' }, other: ALL_CAST },
      targeting: 'single',
      effect: { kind: 'cure', status: 'disease' },
      messages: {
        mana: '당신의 도력이 부족합니다.',
        class: '이 주술은 불제자만이 사용할 수 있습니다.',
        knowledge: '당신은 아직 그런 주문을 터득하지 못했습니다.',
        noTarget: '그런사람이 존재하지 않습니다 .',
      },
    })
  })

  // 개안술 rm_blind — magic8.c:80-172.
  // 마나 12(:92-95, 원문 마침표 없음) → 클래스 CLERIC·PALADIN(:97-101) → S_ISSET(:103-106).
  // spell_fail 모든 클래스(:107-111). 대상 없음 :150.
  it('개안술 SRMBLD', () => {
    expect(spellOf(SPELL_NO.SRMBLD)).toEqual({
      spellNo: SPELL_NO.SRMBLD,
      manaCost: 12,
      gateOrder: ['mana', 'class', 'knowledge'],
      allowedClasses: [CLERIC, PALADIN],
      failClasses: 'all',
      potionFailExempt: false,
      itemPreGates: [],
      itemNotice: { self: { scroll: 'cast', potion: 'item', wand: 'cast' }, other: ALL_CAST },
      targeting: 'single',
      effect: { kind: 'cure', status: 'blind' },
      messages: {
        mana: '당신의 도력이 부족합니다',
        class: '이 기술은 불제자와 무사만이 사용할 수 있습니다.',
        knowledge: '당신은 아직 그런 주문을 터득하지 못했습니다.',
        noTarget: '그런 사람이 존재하지 않습니다.',
      },
    })
  })

  // 전회복 room_vigor — magic8.c:15-74.
  // S_ISSET(:30-33) → 클래스 CLERIC(:34-37) → 마나 12(:38-41, 원문 마침표 없음). 차감 :42-43 뒤 spell_fail
  // 모든 클래스(:45-47). 대상 인자를 읽지 않아 대상 없음 분기가 없다 → noTarget 키 없음(P8).
  it('전회복 SRVIGO', () => {
    expect(spellOf(SPELL_NO.SRVIGO)).toEqual({
      spellNo: SPELL_NO.SRVIGO,
      manaCost: 12,
      gateOrder: ['knowledge', 'class', 'mana'],
      allowedClasses: [CLERIC],
      failClasses: 'all',
      potionFailExempt: false,
      itemPreGates: [
        { kind: 'potionReject', message: '주문이 실패했습니다.' },
        'knowledge',
        'class',
        'mana',
      ],
      itemNotice: { self: ALL_CAST, other: ALL_CAST },
      targeting: 'room',
      effect: { kind: 'heal' },
      messages: {
        knowledge: '당신은 아직 그런 주문을 터득하지 못했습니다.',
        class: '이 주술은 불제자만이 사용할 수 있습니다.',
        mana: '당신의 도력이 부족합니다',
      },
    })
  })

  // 도력반 restore — magic3.c:548-661.
  // 클래스 INVINCIBLE↑만(:560-564). 마나 검사·차감·S_ISSET·spell_fail 모두 없음.
  // 자기 시전 INVINCIBLE 거부 :570-573. 대상 없음·자기 지목 :620-624.
  it('도력반 SRESTO', () => {
    expect(spellOf(SPELL_NO.SRESTO)).toEqual({
      spellNo: SPELL_NO.SRESTO,
      manaCost: 0,
      gateOrder: ['class'],
      allowedClasses: [],
      failClasses: [],
      potionFailExempt: false,
      itemPreGates: [],
      itemNotice: {
        self: { scroll: 'silent', potion: 'item', wand: 'cast' },
        other: { scroll: 'silent', potion: 'cast', wand: 'cast' },
      },
      targeting: 'restore',
      effect: { kind: 'restore' },
      messages: {
        class: '당신은 그 주술을 사용할 능력이 없습니다.',
        noTarget: '그런 사람은 존재하지 않습니다.',
        selfForbidden: '자신에게 외울수 없습니다.',
      },
    })
  })

  // 저주해소 remove_curse — magic6.c:216-308.
  // 마나 18(:228-231) → S_ISSET(:233-236), 클래스 검사 없음. spell_fail 모든 클래스·모든 경로(:237-241).
  // 대상 없음 :280. 자기 대상은 CAST·SCROLL·WAND 시전 문구(:250), POTION 아이템 문구(:257).
  it('저주해소 SREMOV', () => {
    expect(spellOf(SPELL_NO.SREMOV)).toEqual({
      spellNo: SPELL_NO.SREMOV,
      manaCost: 18,
      gateOrder: ['mana', 'knowledge'],
      failClasses: 'all',
      potionFailExempt: false,
      itemPreGates: [],
      itemNotice: { self: { scroll: 'cast', potion: 'item', wand: 'cast' }, other: ALL_CAST },
      targeting: 'single',
      effect: { kind: 'uncurse' },
      messages: {
        mana: '당신의 도력이 부족합니다.',
        knowledge: '당신은 아직 그런 주문을 터득하지 못했습니다.',
        noTarget: '그런 사람이 존재하지 않습니다.',
      },
    })
  })

  // 축지법 teleport — magic4.c:262-386.
  // 마나 20(:278-281) → S_ISSET(:283-286), 클래스 검사 없음. spell_fail 모든 클래스·모든 경로(:287-291).
  // 대상 없음 :336-339. 방 통지가 경로를 보지 않아(:300) 자기 대상도 모든 경로가 시전 문구다(D9).
  it('축지법 STELEP', () => {
    expect(spellOf(SPELL_NO.STELEP)).toEqual({
      spellNo: SPELL_NO.STELEP,
      manaCost: 20,
      gateOrder: ['mana', 'knowledge'],
      failClasses: 'all',
      potionFailExempt: false,
      itemPreGates: [],
      itemNotice: { self: ALL_CAST, other: ALL_CAST },
      targeting: 'single',
      effect: { kind: 'teleport' },
      messages: {
        mana: '당신의 도력이 부족합니다.',
        knowledge: '당신은 아직 그런 주술을 터득하지 못했습니다.',
        noTarget: '그런 사람이 존재하지 않습니다.',
      },
    })
  })
})

describe('SUPPORT_SPELLS 표 불변식', () => {
  it('습득 검사(gateOrder의 knowledge)는 도력반만 없다', () => {
    for (const [no, spell] of SUPPORT_SPELLS) {
      expect(spell.gateOrder.includes('knowledge')).toBe(no !== SPELL_NO.SRESTO)
    }
  })

  it('allowedClasses는 P7 의미를 따른다 — 미지정·빈 배열·나열', () => {
    expect(spellOf(SPELL_NO.SMENDW).allowedClasses).toBeUndefined()
    expect(spellOf(SPELL_NO.SCUREP).allowedClasses).toBeUndefined()
    expect(spellOf(SPELL_NO.SRESTO).allowedClasses).toEqual([])
    expect(spellOf(SPELL_NO.SVIGOR).allowedClasses).toEqual([CLERIC, PALADIN])
    expect(spellOf(SPELL_NO.SFHEAL).allowedClasses).toEqual([CLERIC, PALADIN])
    expect(spellOf(SPELL_NO.SRMBLD).allowedClasses).toEqual([CLERIC, PALADIN])
    expect(spellOf(SPELL_NO.SRMDIS).allowedClasses).toEqual([CLERIC])
    expect(spellOf(SPELL_NO.SRVIGO).allowedClasses).toEqual([CLERIC])
  })

  it('클래스 단계 유무와 allowedClasses 지정 여부가 일치한다', () => {
    for (const spell of SUPPORT_SPELLS.values()) {
      expect(spell.gateOrder.includes('class')).toBe(spell.allowedClasses !== undefined)
    }
  })

  it('gateOrder의 각 단계에 대응하는 거부 문구가 비어 있지 않다', () => {
    for (const spell of SUPPORT_SPELLS.values()) {
      for (const step of spell.gateOrder) {
        expect(spell.messages[step]?.length ?? 0).toBeGreaterThan(0)
      }
    }
  })

  it('gateOrder에 중복 단계가 없다', () => {
    for (const spell of SUPPORT_SPELLS.values()) {
      expect(new Set(spell.gateOrder).size).toBe(spell.gateOrder.length)
    }
  })

  it('noTarget은 single·restore 9행에만 있고 room 행(전회복)에는 키가 없다', () => {
    const withTarget = [...SUPPORT_SPELLS.values()].filter((s) => s.targeting !== 'room')
    expect(withTarget).toHaveLength(9)
    for (const spell of withTarget) {
      expect(spell.messages.noTarget?.length ?? 0).toBeGreaterThan(0)
    }
    expect('noTarget' in spellOf(SPELL_NO.SRVIGO).messages).toBe(false)
  })

  it('selfForbidden 문구는 도력반에만 있다', () => {
    for (const [no, spell] of SUPPORT_SPELLS) {
      expect('selfForbidden' in spell.messages).toBe(no === SPELL_NO.SRESTO)
    }
  })

  it('dailyLimit 행은 완치 하나이고, daily 문구는 dailyLimit 행에만 있다(#232)', () => {
    const limited = [...SUPPORT_SPELLS.values()].filter((s) => s.dailyLimit !== undefined)
    expect(limited.map((s) => s.spellNo)).toEqual([SPELL_NO.SFHEAL])
    for (const [no, spell] of SUPPORT_SPELLS) {
      expect('daily' in spell.messages).toBe(no === SPELL_NO.SFHEAL)
    }
    expect(spellOf(SPELL_NO.SFHEAL).messages.daily?.length ?? 0).toBeGreaterThan(0)
  })

  it('거부 문구에 개행 문자가 없다', () => {
    for (const spell of SUPPORT_SPELLS.values()) {
      for (const text of Object.values(spell.messages)) {
        expect(text).not.toContain('\n')
      }
    }
  })

  it('마나 단계가 없는 주문(도력반)만 manaCost가 0이다', () => {
    for (const spell of SUPPORT_SPELLS.values()) {
      expect(spell.manaCost === 0).toBe(!spell.gateOrder.includes('mana'))
    }
  })

  // 아이템 경로 필드(D10·D11·D13 확장) — 원본 how 분기.
  // 물약 spell_fail 면제: vigor magic2.c:51, curepoison :202, mend :493 (`how != POTION`). rm_disease magic7.c:559·
  // rm_blind magic8.c:107·room_vigor magic8.c:45는 how 조건 없이 굴린다.
  it('물약 spell_fail 면제(potionFailExempt)는 회복·해독·원기회복 3종만 true다', () => {
    const exempt = [...SUPPORT_SPELLS.values()]
      .filter((spell) => spell.potionFailExempt)
      .map((spell) => spell.spellNo)
      .sort((a, b) => a - b)
    expect(exempt).toEqual(
      [SPELL_NO.SVIGOR, SPELL_NO.SCUREP, SPELL_NO.SMENDW].sort((a, b) => a - b),
    )
  })

  // vigor magic2.c:50-58 — CAST는 클래스 게이트가 먼저 막지만 아이템 경로는 BARBARIAN·FIGHTER가 굴린다.
  it('itemFailClasses는 회복에만 있다', () => {
    for (const [no, spell] of SUPPORT_SPELLS) {
      expect('itemFailClasses' in spell).toBe(no === SPELL_NO.SVIGOR)
    }
  })

  // 아이템 사전 게이트는 전회복만 있다 — 나머지의 직업·습득·마나 게이트는 모두 `how == CAST` 조건부다.
  it('itemPreGates는 전회복에만 비어 있지 않다', () => {
    for (const [no, spell] of SUPPORT_SPELLS) {
      expect(spell.itemPreGates.length > 0).toBe(no === SPELL_NO.SRVIGO)
    }
  })
})

describe('supportNoticeAnnouncesToRoom — 방·대상 통지 여부(T4.4)', () => {
  it.each([
    ['cast', true],
    ['item', false],
    ['itemAfflicted', false],
    ['silent', false],
  ] as const)('%s → %s', (notice, expected) => {
    expect(supportNoticeAnnouncesToRoom(notice)).toBe(expected)
  })
})
