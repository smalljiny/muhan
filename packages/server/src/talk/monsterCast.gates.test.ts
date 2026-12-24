import { describe, it, expect } from 'vitest'
import { ospellOf, spellByNo, SPELL_NO } from 'shared'
import { CLERIC, DM, INVINCIBLE, MAGE, PALADIN, RANGER, SUB_DM } from '../combat/constants.js'
import type { Caster } from '../magic/caster.js'
import { spellFamilyOf, type SpellFamily } from '../magic/spellFamily.js'
import { checkBuffGates } from '../ws/buffCastGates.js'
import { checkSupportGates } from '../ws/castGates.js'
import { checkDebuffGates } from '../ws/debuffCastGates.js'
import { roomFlags, NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { planTalkCast, TALK_CAST_SPELLS, type TalkCastPlan } from './monsterCast.js'

/**
 * 대화 주문 행동의 시전 게이트 — 몬스터 직업·마나·습득 갈래(monster-talk-cast §1.1.3)와 플레이어 시전 게이트
 * (`ws/`)와의 패리티를 고정한다. `ws/` import는 테스트에서만 한다(`bank/bankVault.property.test.ts` 선례).
 */

interface CasterSetup {
  readonly cls: number
  readonly mp?: number
  readonly knows?: Caster['knows']
}

const KNOWS_ALL: Caster['knows'] = () => true
const KNOWS_NONE: Caster['knows'] = () => false

function makeCaster({ cls, mp = 9999, knows = KNOWS_ALL }: CasterSetup): Caster {
  return {
    mpCurrent: mp,
    level: 25,
    realm: [0, 0, 0, 0],
    class: cls,
    intBonus: 0,
    knows,
  }
}

function planWith(spellName: string, caster: Caster): TalkCastPlan {
  return planTalkCast({
    spellName,
    creature: { flags: NO_FLAGS, enemies: [] },
    caster,
    playerId: 'player-1',
    playerName: '홍길동',
    playerFlags: NO_FLAGS,
    playerClass: MAGE,
    room: { flags: roomFlags() },
  })
}

/** 실데이터 시전 몬스터의 직업 — 0(대부분)·1(문주)·7(포도대장). */
const DATA_CLASSES = [0, 1, RANGER]

describe('planTalkCast — 직업 게이트', () => {
  it.each(
    ['회복', '치료', '개안술', '실명'].flatMap((s) => DATA_CLASSES.map((c) => [s, c] as const)),
  )('%s, class %i → 게이트에 막힌다', (spell, cls) => {
    const plan = planWith(spell, makeCaster({ cls }))
    expect(plan).toMatchObject({ kind: 'blocked', reason: 'gate' })
  })

  it.each(['회복', '치료', '개안술'])('%s, INVINCIBLE → execute', (spell) => {
    expect(planWith(spell, makeCaster({ cls: INVINCIBLE })).kind).toBe('execute')
  })

  // magic2.c:22·magic7.c:532·magic8.c:80 — 원본 직업 조건을 리터럴로 고정한다.
  it.each([
    ['회복', CLERIC, 'execute'],
    ['회복', PALADIN, 'execute'],
    ['개안술', CLERIC, 'execute'],
    ['개안술', PALADIN, 'execute'],
    ['치료', CLERIC, 'execute'],
    ['치료', PALADIN, 'blocked'],
  ] as const)('%s, class %i → %s', (spell, cls, expected) => {
    expect(planWith(spell, makeCaster({ cls })).kind).toBe(expected)
  })

  it('실명은 SUB_DM부터 execute다 // magic8.c:204', () => {
    expect(planWith('실명', makeCaster({ cls: SUB_DM - 1 })).kind).toBe('blocked')
    expect(planWith('실명', makeCaster({ cls: SUB_DM })).kind).toBe('execute')
  })

  it('해독은 직업 게이트가 없다 → class 0도 execute', () => {
    expect(planWith('해독', makeCaster({ cls: 0 })).kind).toBe('execute')
  })

  it.each(['동설주', '파천풍', '태양안'])(
    '마법사 전용 %s, class 0 → execute(코어가 MP 차감 뒤 막는다)',
    (spell) => {
      expect(planWith(spell, makeCaster({ cls: 0 })).kind).toBe('execute')
    },
  )
})

function familyOf(spellNo: number): SpellFamily {
  const family = spellFamilyOf(spellNo)
  if (family === undefined) throw new Error(`계열 없는 주문: ${spellNo}`)
  return family
}

function nameOf(spellNo: number): string {
  const entry = spellByNo(spellNo)
  if (entry === undefined) throw new Error(`카탈로그에 없는 주문: ${spellNo}`)
  return entry.koreanName
}

function manaCostOf(family: SpellFamily): number {
  return family.kind === 'offensive' ? family.row.mp : family.row.manaCost
}

const SPELLS = [...TALK_CAST_SPELLS].map((spellNo) => {
  const family = familyOf(spellNo)
  return { spellNo, name: nameOf(spellNo), family, cost: manaCostOf(family) }
})

describe('planTalkCast — 마나·습득 게이트', () => {
  it('검사할 주문이 31종이다', () => {
    expect(SPELLS).toHaveLength(31)
  })

  it.each(SPELLS)('$name: 마나 경계와 습득', ({ spellNo, name, cost }) => {
    const blocked = { kind: 'blocked', spellNo, reason: 'gate' }
    expect(planWith(name, makeCaster({ cls: DM, mp: cost })).kind).toBe('execute')
    expect(planWith(name, makeCaster({ cls: DM, mp: cost - 1 }))).toEqual(blocked)
    expect(planWith(name, makeCaster({ cls: DM, knows: (no) => no !== spellNo }))).toEqual(blocked)
    expect(planWith(name, makeCaster({ cls: DM, knows: (no) => no === spellNo })).kind).toBe(
      'execute',
    )
  })
})

/** 플레이어 시전 게이트의 통과 여부. 공격은 원본 공용 갈래(마나·습득)만 비교한다. */
function playerGateOk(family: SpellFamily, caster: Caster): boolean {
  switch (family.kind) {
    case 'support':
      return checkSupportGates(caster, family.row).ok
    case 'debuff':
      return checkDebuffGates(caster, family.row, { flags: roomFlags() }).ok
    case 'buff':
      return checkBuffGates(caster, family.row).ok
    case 'offensive':
      throw new Error('공격 갈래는 패리티 대상이 아니다')
  }
}

describe('planTalkCast — 플레이어 시전 게이트 패리티', () => {
  const classes = Array.from({ length: DM + 1 }, (_, cls) => cls)
  const nonOffensive = SPELLS.filter(({ spellNo }) => ospellOf(spellNo) === undefined)

  it('비공격 주문은 24종이고 실명을 포함한다', () => {
    expect(nonOffensive).toHaveLength(24)
    expect(nonOffensive.map(({ spellNo }) => spellNo)).toContain(SPELL_NO.SBLIND)
  })

  it.each(nonOffensive)('$name: class × 마나 × 습득에서 결과가 같다', ({ name, family, cost }) => {
    for (const cls of classes) {
      for (const mp of [cost, cost - 1]) {
        for (const knows of [KNOWS_ALL, KNOWS_NONE]) {
          const caster = makeCaster({ cls, mp, knows })
          const expected = playerGateOk(family, caster) ? 'execute' : 'blocked'
          expect(planWith(name, caster).kind, `class ${cls} mp ${mp} knows ${knows(0)}`).toBe(
            expected,
          )
        }
      }
    }
  })
})
