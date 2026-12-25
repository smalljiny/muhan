import { describe, it, expect } from 'vitest'
import { ospellOf, SPELL_NO, spellByNo } from 'shared'
import { CARETAKER, CLERIC, DM, INVINCIBLE, MAGE, SUB_DM } from '../combat/constants.js'
import { BUFF_CAST_RULES } from '../magic/buffSpells.js'
import type { Caster } from '../magic/caster.js'
import { DEBUFF_CAST_RULES } from '../magic/debuffSpells.js'
import { SUPPORT_SPELLS } from '../magic/supportSpells.js'
import { MDINVI, PDMINV, PINVIS } from '../world/hexFlags.js'
import { flagsHex, NO_FLAGS, roomFlags } from '../world/roomFixtures.testutil.js'
import {
  APOLOGY_EXEMPT,
  planTalkCast,
  shouldApologize,
  TALK_CAST_SPELLS,
  type TalkCastInput,
} from './monsterCast.js'

/**
 * 대화 주문 행동 계획 표 테스트 — 원본 `talk_action` case 3(command8.c:928-968)의 줄마다 한 행이다
 * (monster-talk-cast §1.1.2). 게이트 갈래는 `monsterCast.gates.test.ts`가 본다.
 */

const PLAYER_ID = 'player-1'

function makeCaster(overrides: Partial<Caster> = {}): Caster {
  return {
    mpCurrent: 9999,
    level: 25,
    realm: [0, 0, 0, 0],
    class: INVINCIBLE,
    intBonus: 0,
    knows: () => true,
    ...overrides,
  }
}

function inputOf(spellName: string, overrides: Partial<TalkCastInput> = {}): TalkCastInput {
  return {
    spellName,
    creature: { flags: NO_FLAGS, enemies: [] },
    caster: makeCaster(),
    playerId: PLAYER_ID,
    playerName: '홍길동',
    playerFlags: NO_FLAGS,
    playerClass: MAGE,
    room: { flags: roomFlags() },
    ...overrides,
  }
}

const HOSTILE: Partial<TalkCastInput> = { creature: { flags: NO_FLAGS, enemies: [PLAYER_ID] } }

interface PlanRow {
  readonly name: string
  readonly spell: string
  readonly input?: Partial<TalkCastInput>
  readonly expected: object
}

const ORACLE_ROWS: readonly PlanRow[] = [
  {
    name: '미등록 이름 → none // command8.c:947-948',
    spell: '없는주문',
    expected: { kind: 'none' },
  },
  { name: '빈 이름 → none // command8.c:938-948', spell: '', expected: { kind: 'none' } },
  { name: '접두만 맞음 → none(strcmp) // command8.c:940', spell: '회', expected: { kind: 'none' } },
  {
    name: '공격 → 적대여도 execute // command8.c:950-955',
    spell: '뇌전',
    input: HOSTILE,
    expected: {
      kind: 'execute',
      spellNo: SPELL_NO.SLGHTN,
      spellName: '뇌전',
      branch: { kind: 'offensive', spellNo: SPELL_NO.SLGHTN, osp: ospellOf(SPELL_NO.SLGHTN) },
    },
  },
  ...['해독', '수호진', '발광', '혼동', '축지법', '저주해소'].map((spell) => ({
    name: `비공격(${spell}) + 적대 → refused // command8.c:956-959`,
    spell,
    input: HOSTILE,
    expected: { kind: 'refused' },
  })),
  {
    name: '다른 플레이어만 적 → execute // command8.c:956-961',
    spell: '해독',
    input: { creature: { flags: NO_FLAGS, enemies: ['player-2'] } },
    expected: {
      kind: 'execute',
      spellNo: SPELL_NO.SCUREP,
      spellName: '해독',
      branch: { kind: 'support', spell: SUPPORT_SPELLS.get(SPELL_NO.SCUREP) },
    },
  },
  {
    name: '버프 → execute // command8.c:960-961',
    spell: '수호진',
    expected: {
      kind: 'execute',
      spellNo: SPELL_NO.SPROTE,
      spellName: '수호진',
      branch: { kind: 'buff', rule: BUFF_CAST_RULES.get(SPELL_NO.SPROTE) },
    },
  },
  {
    name: '발광 → 시전자 자신 갈래로 execute // command8.c:960-961, magic2.c:284-326',
    spell: '발광',
    expected: {
      kind: 'execute',
      spellNo: SPELL_NO.SLIGHT,
      spellName: '발광',
      branch: { kind: 'light', rule: BUFF_CAST_RULES.get(SPELL_NO.SLIGHT) },
    },
  },
  {
    name: '디버프 → execute // command8.c:960-961',
    spell: '혼동',
    expected: {
      kind: 'execute',
      spellNo: SPELL_NO.SBEFUD,
      spellName: '혼동',
      branch: { kind: 'debuff', rule: DEBUFF_CAST_RULES.get(SPELL_NO.SBEFUD) },
    },
  },
  {
    name: '축지법 → execute // command8.c:960-961',
    spell: '축지법',
    expected: {
      kind: 'execute',
      spellNo: SPELL_NO.STELEP,
      spellName: '축지법',
      branch: { kind: 'support', spell: SUPPORT_SPELLS.get(SPELL_NO.STELEP) },
    },
  },
  {
    name: '저주해소 → execute // command8.c:960-961',
    spell: '저주해소',
    expected: {
      kind: 'execute',
      spellNo: SPELL_NO.SREMOV,
      spellName: '저주해소',
      branch: { kind: 'support', spell: SUPPORT_SPELLS.get(SPELL_NO.SREMOV) },
    },
  },
  {
    name: '귀환 → unported(D5, D16) // command8.c:960-961',
    spell: '귀환',
    expected: { kind: 'unported', spellNo: SPELL_NO.SRECAL },
  },
]

describe('planTalkCast — 원본 줄 대조', () => {
  it.each(ORACLE_ROWS)('$name', ({ spell, input, expected }) => {
    expect(planTalkCast(inputOf(spell, input))).toEqual(expected)
  })

  it.each(['뇌전', '해독', '수호진', '발광', '혼동', '없는주문'])(
    '%s 계획은 시전자 MP를 바꾸지 않는다 // command8.c:930',
    (spell) => {
      const caster = makeCaster({ mpCurrent: 100 })
      planTalkCast(inputOf(spell, { caster }))
      expect(caster.mpCurrent).toBe(100)
    },
  )
})

interface TargetRow {
  readonly name: string
  readonly spell: string
  readonly input: Partial<TalkCastInput>
  readonly expected: 'execute' | 'target'
}

const INVISIBLE = { playerFlags: flagsHex(PINVIS) }
const SEES_INVISIBLE = { creature: { flags: flagsHex(MDINVI), enemies: [] } }
const DM_INVISIBLE = { ...SEES_INVISIBLE, playerFlags: flagsHex(PDMINV) }

const TARGET_ROWS: readonly TargetRow[] = [
  ...['뇌전', '해독', '수호진', '혼동'].flatMap((spell): TargetRow[] => [
    {
      name: `${spell}: PINVIS + MDINVI 없음 → 대상 없음 // creature.c:44-46`,
      spell,
      input: INVISIBLE,
      expected: 'target',
    },
    {
      name: `${spell}: PINVIS + MDINVI → 봄 // creature.c:44-46`,
      spell,
      input: { ...INVISIBLE, ...SEES_INVISIBLE },
      expected: 'execute',
    },
  ]),
  ...[CARETAKER, SUB_DM, DM].map((playerClass): TargetRow => ({
    name: `class ${playerClass} + PDMINV → MDINVI여도 대상 없음 // creature.c:40-43`,
    spell: '해독',
    input: { ...DM_INVISIBLE, playerClass },
    expected: 'target',
  })),
  {
    name: 'class 9 + PDMINV → 봄(운영진 미만) // creature.c:40-43',
    spell: '해독',
    input: { ...DM_INVISIBLE, playerClass: INVINCIBLE },
    expected: 'execute',
  },
  {
    name: '발광은 투명 플레이어여도 execute // magic2.c:284-326',
    spell: '발광',
    input: INVISIBLE,
    expected: 'execute',
  },
  {
    name: '혼동 + 2바이트 이름 → 대상 없음 // magic3.c:751',
    spell: '혼동',
    input: { playerName: '김' },
    expected: 'target',
  },
  {
    name: '공포 + 2바이트 이름 → 대상 없음 // magic8.c:377',
    spell: '공포',
    input: { playerName: '김' },
    expected: 'target',
  },
  {
    name: '공포 + 3바이트 이름 → execute // magic8.c:377',
    spell: '공포',
    input: { playerName: 'abc' },
    expected: 'execute',
  },
  {
    name: '공격 + 2바이트 이름 → execute // magic1.c:1026',
    spell: '뇌전',
    input: { playerName: '김' },
    expected: 'execute',
  },
  {
    name: '공격 + 1바이트 이름 → 대상 없음 // magic1.c:1026',
    spell: '뇌전',
    input: { playerName: 'a' },
    expected: 'target',
  },
  {
    name: '지원은 이름 길이를 보지 않음 → execute // magic2.c:176',
    spell: '해독',
    input: { playerName: 'a' },
    expected: 'execute',
  },
]

describe('planTalkCast — 대상 판정', () => {
  it.each(TARGET_ROWS)('$name', ({ spell, input, expected }) => {
    const plan = planTalkCast(inputOf(spell, input))
    if (expected === 'execute') expect(plan.kind).toBe('execute')
    else expect(plan).toMatchObject({ kind: 'blocked', reason: 'target' })
  })

  it('적대 거부가 대상 판정보다 앞선다 // command8.c:956-959', () => {
    const plan = planTalkCast(inputOf('해독', { ...HOSTILE, ...INVISIBLE }))
    expect(plan).toEqual({ kind: 'refused' })
  })

  it('대상 판정이 게이트보다 앞선다 — 마나가 모자라도 이유는 대상이다', () => {
    const caster = makeCaster({ mpCurrent: 0, class: CLERIC })
    const plan = planTalkCast(inputOf('해독', { ...INVISIBLE, caster }))
    expect(plan).toEqual({ kind: 'blocked', spellNo: SPELL_NO.SCUREP, reason: 'target' })
  })
})

describe('shouldApologize — command8.c:964-967', () => {
  it.each([
    { name: 'MP 그대로 → 사과', spellNo: SPELL_NO.SVIGOR, after: 100, expected: true },
    { name: 'MP 감소 → 사과 없음', spellNo: SPELL_NO.SVIGOR, after: 98, expected: false },
    { name: '공격 + MP 그대로 → 사과', spellNo: SPELL_NO.SLGHTN, after: 100, expected: true },
    {
      name: '권풍술 + MP 그대로 → 사과 없음(원본 인덱스 버그, D7)',
      spellNo: SPELL_NO.SSHOCK,
      after: 100,
      expected: false,
    },
    {
      name: '도력반 + MP 그대로 → 사과 없음',
      spellNo: SPELL_NO.SRESTO,
      after: 100,
      expected: false,
    },
  ])('$name', ({ spellNo, after, expected }) => {
    expect(shouldApologize(spellNo, 100, after)).toBe(expected)
  })

  it('면제는 도력반과 권풍술뿐이다', () => {
    expect([...APOLOGY_EXEMPT].sort((a, b) => a - b)).toEqual([SPELL_NO.SRESTO, SPELL_NO.SSHOCK])
  })
})

describe('TALK_CAST_SPELLS', () => {
  it('실데이터 31종 전부다', () => {
    const names = [...TALK_CAST_SPELLS].map((spellNo) => spellByNo(spellNo)?.koreanName).sort()
    const expected = [
      ...['지동술', '권풍술', '뇌전', '화풍술', '동설주', '파천풍', '태양안'],
      ...['회복', '원기회복', '해독', '치료', '개안술', '축지법', '저주해소'],
      ...['혼동', '실명', '공포'],
      ...['발광', '수호진', '성현진', '은둔법', '은둔감지술', '주문감지술', '부양술'],
      ...['방열진', '비상술', '보마진', '선악감지', '방한진', '수생술', '지방호'],
    ]
    expect(expected).toHaveLength(31)
    expect(names).toEqual(expected.sort())
  })
})
