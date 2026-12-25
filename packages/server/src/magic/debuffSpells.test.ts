import { describe, it, expect } from 'vitest'
import { OSPELL_GRID, SPELL_NO } from 'shared'
import { DM, SUB_DM } from '../combat/constants.js'
import { DEBUFF_SPELLS } from './debuffEffects.js'
import { DEBUFF_CAST_RULES, type DebuffCastRule } from './debuffSpells.js'
import { SUPPORT_SPELLS } from './supportSpells.js'

/**
 * DEBUFF_CAST_RULES 표 — 디버프 6종의 시전 규칙을 오라클 원문 값에 고정한다(스펙 §3.1·§3.2, 계획 PD2).
 * 문구는 오라클 print 인자에서 앞뒤 `\n`만 뺀 것이다(마침표 누락·띄어쓰기 보존, #228 D6 선례).
 */

function ruleOf(spellNo: number): DebuffCastRule {
  const rule = DEBUFF_CAST_RULES.get(spellNo)
  if (rule === undefined) throw new Error(`DEBUFF_CAST_RULES에 ${spellNo}가 없다`)
  return rule
}

describe('DEBUFF_CAST_RULES 키 집합', () => {
  it('디버프 효과 디스패치(DEBUFF_SPELLS)와 정확히 같다', () => {
    expect(new Set(DEBUFF_CAST_RULES.keys())).toEqual(new Set(DEBUFF_SPELLS))
  })

  it('공격 주문 격자(OSPELL_GRID)와 겹치지 않는다', () => {
    const offensive = new Set(OSPELL_GRID.map((osp) => osp.spellNo))
    expect([...DEBUFF_CAST_RULES.keys()].filter((no) => offensive.has(no))).toEqual([])
  })

  it('지원 주문 표(SUPPORT_SPELLS)와 겹치지 않는다', () => {
    expect([...DEBUFF_CAST_RULES.keys()].filter((no) => SUPPORT_SPELLS.has(no))).toEqual([])
  })
})

/**
 * 아이템 경로 통지(T6.6) — 몬스터(타인) 대상 칸만 둔다(포트에 자기 대상 디버프 없음, D3). 혼동·실명·공포·봉합구·
 * 이혼대법은 `how == CAST || SCROLL || WAND`(magic3.c:793, magic8.c:274·406·539·758)이고 물약은 앞에서
 * "자신에게만" 거부라 닿지 않아 `cast`로 채운다.
 */
const STD_NOTICE = { scroll: 'cast', potion: 'cast', wand: 'cast' }
/**
 * 백치술 — 통지가 `how == CAST || how == WAND`뿐이다(magic7.c:508). 두루마리는 사전 게이트가 먼저 거부해
 * 닿지 않지만 원본 분기대로 `silent`다.
 */
const DRAIN_NOTICE = { scroll: 'silent', potion: 'cast', wand: 'cast' }

describe('DEBUFF_CAST_RULES 행별 오라클 값', () => {
  // 혼동 befuddle — magic3.c:667-810. 마나 10(:679-683) → 습득(:685-689). spell_fail 탐색 전(:699-703).
  // 몬스터 → 사람(:742-757), MUNKIL "해칠수 없습니다"(:759-764), 적대(:803-804).
  it('혼동 SBEFUD', () => {
    expect(ruleOf(SPELL_NO.SBEFUD)).toEqual({
      spellNo: SPELL_NO.SBEFUD,
      manaCost: 10,
      gateOrder: ['mana', 'knowledge'],
      failRoll: 'beforeEffect',
      lookup: 'creatureFirst',
      munkil: 'harm',
      enmity: true,
      effect: 'befuddle',
      revealsInvisible: true,
      itemPreGates: [],
      itemNotice: STD_NOTICE,
      messages: {
        mana: '당신의 도력이 부족합니다.',
        knowledge: '당신은 아직 그 주술을 터득하지 못했습니다.',
        notFound: '그런 사람이 존재하지 않습니다.',
      },
    })
  })

  // 실명 blind — magic8.c:182-291. 마나 15(:194-197, 마침표 없음) → 습득(:199-202) → class<SUB_DM(:204-207).
  // spell_fail 탐색 전(:215-219). 몬스터 → 사람(:247-261), MUNKIL "주술을 걸 수 없습니다"(:263-267), 적대(:284-285).
  it('실명 SBLIND', () => {
    expect(ruleOf(SPELL_NO.SBLIND)).toEqual({
      spellNo: SPELL_NO.SBLIND,
      manaCost: 15,
      gateOrder: ['mana', 'knowledge', 'class'],
      minClass: SUB_DM,
      failRoll: 'beforeEffect',
      lookup: 'creatureFirst',
      munkil: 'spell',
      enmity: true,
      effect: 'blind',
      revealsInvisible: true,
      itemPreGates: ['class'],
      itemNotice: STD_NOTICE,
      messages: {
        mana: '당신의 도력이 부족합니다',
        knowledge: '당신은 아직 그런 주문을 터득하지 못했습니다.',
        class: '당신은 사용할 권한이 없는 주문입니다.',
        notFound: '그런 사람이 존재하지 않습니다.',
      },
    })
  })

  // 공포 fear — magic8.c:299-423. 마나 15(:311-314) → 습득(:316-319). dur 굴림 뒤 spell_fail(:328-339).
  // 몬스터 → 사람, 없음 문구 띄어쓰기 원문(:368-382), MUNKIL(:384-388), 적대(:416-417).
  it('공포 SFEARS', () => {
    expect(ruleOf(SPELL_NO.SFEARS)).toEqual({
      spellNo: SPELL_NO.SFEARS,
      manaCost: 15,
      gateOrder: ['mana', 'knowledge'],
      failRoll: 'afterEffect',
      lookup: 'creatureFirst',
      munkil: 'spell',
      enmity: true,
      effect: 'fear',
      revealsInvisible: true,
      itemPreGates: [],
      itemNotice: STD_NOTICE,
      messages: {
        mana: '당신의 도력이 부족합니다.',
        knowledge: '당신은 아직 그런 주문을 터득하지 못했습니다.',
        notFound: '그런 사람이 존재 하지 않습니다.',
      },
    })
  })

  // 봉합구 silence — magic8.c:432-556. 마나 12(:444-447) → 습득(:449-452) → class<SUB_DM(:454-457).
  // dur 3600·차감 뒤 spell_fail(:466-477). 몬스터 → 사람(:506-520), MUNKIL(:522-526), 적대(:549-550).
  it('봉합구 SSILNC', () => {
    expect(ruleOf(SPELL_NO.SSILNC)).toEqual({
      spellNo: SPELL_NO.SSILNC,
      manaCost: 12,
      gateOrder: ['mana', 'knowledge', 'class'],
      minClass: SUB_DM,
      failRoll: 'afterEffect',
      lookup: 'creatureFirst',
      munkil: 'spell',
      enmity: true,
      effect: 'silence',
      revealsInvisible: true,
      itemPreGates: ['class'],
      itemNotice: STD_NOTICE,
      messages: {
        mana: '당신의 도력이 부족합니다.',
        knowledge: '당신은 아직 그런 주문을 터득하지 못했습니다.',
        class: '그 주문을 펼치기엔 당신의 능력이 부족합니다.',
        notFound: '그런 사람이 존재하지 않습니다.',
      },
    })
  })

  // 이혼대법 charm — magic8.c:662-781. 마나 15(:674-677, 마침표 없음) → 습득(:680-683) → RSUVIV(:684-687).
  // spell_fail 없음. 사람 → 몬스터(:727-740), MUNKIL 검사 없음, add_enm_crt 없음.
  it('이혼대법 SCHARM', () => {
    expect(ruleOf(SPELL_NO.SCHARM)).toEqual({
      spellNo: SPELL_NO.SCHARM,
      manaCost: 15,
      gateOrder: ['mana', 'knowledge', 'arena'],
      failRoll: 'none',
      lookup: 'playerFirst',
      enmity: false,
      effect: 'charm',
      revealsInvisible: false,
      itemPreGates: ['arena'],
      itemNotice: STD_NOTICE,
      messages: {
        mana: '당신의 도력이 부족합니다',
        knowledge: '당신은 아직 그런 주문을 터득하지 못했습니다.',
        arena: '대련장에서는 이 주문을 사용할 수 없습니다.',
        notFound: '그런 사람이 존재하지 않습니다.',
      },
    })
  })

  // 백치술 drain_exp — magic7.c:423-526. 습득(:437-440) → class<DM(:442-445). 마나·spell_fail 없음.
  // 사람 → 몬스터, 없음 문구 공백·마침표 원문(:491-504), MUNKIL 검사 없음, add_enm_crt 없음.
  it('백치술 SDREXP', () => {
    expect(ruleOf(SPELL_NO.SDREXP)).toEqual({
      spellNo: SPELL_NO.SDREXP,
      manaCost: 0,
      gateOrder: ['knowledge', 'class'],
      minClass: DM,
      failRoll: 'none',
      lookup: 'playerFirst',
      enmity: false,
      effect: 'drainExp',
      revealsInvisible: false,
      itemPreGates: [{ kind: 'scrollReject', message: '그런 주문을 외울수 없습니다.' }],
      itemNotice: DRAIN_NOTICE,
      messages: {
        knowledge: '당신은 아직 그런 주문을 터득하지 못했습니다.',
        class: '그런 주문을 외울수 없습니다.',
        notFound: '그런 사람이 존재하지 않습니다 .',
      },
    })
  })
})

describe('DEBUFF_CAST_RULES 표 불변식', () => {
  it('클래스 단계 유무와 minClass 지정 여부가 일치한다', () => {
    for (const rule of DEBUFF_CAST_RULES.values()) {
      expect(rule.gateOrder.includes('class')).toBe(rule.minClass !== undefined)
    }
  })

  it('gateOrder의 각 단계에 대응하는 거부 문구가 있고, 없는 단계의 문구 키는 없다', () => {
    for (const rule of DEBUFF_CAST_RULES.values()) {
      for (const step of ['mana', 'knowledge', 'class', 'arena'] as const) {
        expect(step in rule.messages).toBe(rule.gateOrder.includes(step))
      }
      for (const step of rule.gateOrder) {
        expect(rule.messages[step]?.length ?? 0).toBeGreaterThan(0)
      }
    }
  })

  it('gateOrder에 중복 단계가 없다', () => {
    for (const rule of DEBUFF_CAST_RULES.values()) {
      expect(new Set(rule.gateOrder).size).toBe(rule.gateOrder.length)
    }
  })

  it('마나 단계가 없는 주문(백치술)만 manaCost가 0이다', () => {
    for (const rule of DEBUFF_CAST_RULES.values()) {
      expect(rule.manaCost === 0).toBe(!rule.gateOrder.includes('mana'))
    }
  })

  it('MUNKIL 검사·적대 등록은 몬스터 먼저 탐색하는 네 주문에만 있다', () => {
    for (const rule of DEBUFF_CAST_RULES.values()) {
      const creatureFirst = rule.lookup === 'creatureFirst'
      expect('munkil' in rule).toBe(creatureFirst)
      expect(rule.enmity).toBe(creatureFirst)
    }
  })

  it('투명 해제는 혼동·실명·공포·봉합구 네 주문에만 있다(스펙 §3.8, D9)', () => {
    const reveals = [...DEBUFF_CAST_RULES.values()]
      .filter((rule) => rule.revealsInvisible)
      .map((rule) => rule.effect)
    expect(reveals).toEqual(['befuddle', 'blind', 'fear', 'silence'])
  })

  // D13 확장 — 아이템 경로에서 무작위 없이 거부되는 how 무관 게이트: 실명 class<SUB_DM(magic8.c:204),
  // 봉합구 class<SUB_DM(:454), 이혼대법 대련장(:684), 백치술 두루마리(magic7.c:447-450).
  it('itemPreGates는 실명·봉합구(class)·이혼대법(arena)·백치술(scrollReject)에만 있다', () => {
    const withGates = [...DEBUFF_CAST_RULES.values()]
      .filter((rule) => rule.itemPreGates.length > 0)
      .map((rule) => rule.effect)
    expect(withGates).toEqual(['blind', 'silence', 'charm', 'drainExp'])
  })

  it('itemPreGates의 문자열 단계는 같은 행 messages에 문구가 있다', () => {
    for (const rule of DEBUFF_CAST_RULES.values()) {
      for (const step of rule.itemPreGates) {
        if (typeof step === 'string') expect(rule.messages[step]?.length ?? 0).toBeGreaterThan(0)
      }
    }
  })

  it('거부 문구에 개행 문자가 없다', () => {
    for (const rule of DEBUFF_CAST_RULES.values()) {
      for (const text of Object.values(rule.messages)) {
        expect(text).not.toContain('\n')
      }
    }
  })
})
