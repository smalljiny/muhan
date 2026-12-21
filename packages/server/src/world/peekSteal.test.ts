import { SPELL_NO } from 'shared'
import { describe, expect, it } from 'vitest'
import { composeCharacterFlags } from '../character/flags.js'
import { CARETAKER, DM, INVINCIBLE, SUB_DM, THIEF } from '../combat/constants.js'
import { ONEWEV } from '../items/flags.js'
import { grantBuff } from '../magic/spellDuration.js'
import { makeCharacter } from './characterFixtures.testutil.js'
import {
  F_ISSET,
  MMALES,
  MPURIT,
  MTRADE,
  MUNKIL,
  MUNSTL,
  OHIDDN,
  OINVIS,
  OSCENE,
  PBRWAT,
  PCHAOS,
  PDINVI,
  PRCOLD,
} from './hexFlags.js'
import { RNOKIL } from './moveGates.js'
import {
  PEEK_STEAL_CLASS,
  PEEK_STEAL_TEXT,
  PEEK_WAIT_SEC,
  STEAL_WAIT_SEC,
  canPeekOrSteal,
  isPeekProtected,
  listPeekItems,
  peekChance,
  peekNoticeChance,
  resolveCreatureItem,
  stealChance,
  stealCreatureGate,
  stealPlayerGate,
  stealTransition,
  targetIsMale,
} from './peekSteal.js'
import { NO_FLAGS, flagsHex, makeCreature, makeItem, roomFlags } from './roomFixtures.testutil.js'

/**
 * 엿봐·훔쳐 순수 규칙 원본 대조 표(command4.c:940-1028 peek, command6.c:723-884 steal, object.c:134-200).
 * 행마다 원본 줄 번호와 리터럴 기대값을 둔다. `c(x) = trunc((x+3)/4)`.
 * combat/constants.ts는 테스트에서만 import해 로컬 사본과 값이 같은지 단언한다.
 */

describe('PEEK_STEAL_CLASS — combat/constants.ts 사본 일치', () => {
  it('THIEF·INVINCIBLE·CARETAKER·SUB_DM·DM 값이 같다', () => {
    expect(PEEK_STEAL_CLASS).toEqual({ THIEF, INVINCIBLE, CARETAKER, SUB_DM, DM })
    expect(PEEK_STEAL_CLASS).toEqual({ THIEF: 8, INVINCIBLE: 9, CARETAKER: 10, SUB_DM: 11, DM: 12 })
  })

  it('대기는 엿봐·훔쳐 모두 5초', () => {
    expect(PEEK_WAIT_SEC).toBe(5) // command4.c:994
    expect(STEAL_WAIT_SEC).toBe(5) // command6.c:770
  })
})

describe('PEEK_STEAL_TEXT — 엿봐 원문', () => {
  const t = PEEK_STEAL_TEXT
  it.each([
    [t.peekNoTarget, '누구의 소지품을 보려구요?'], // command4.c:955
    [t.peekClass, '당신 직업으로는 다른사람의 소지품을 볼 수 없습니다.'], // command4.c:960
    [t.peekBlind, '당신은 눈이 멀어 있습니다!'], // command4.c:966
    [t.peekNotFound, '그런 사람 없어요!'], // command4.c:980
    [
      t.peekProtected,
      '당신은 다른사람의 소지품을 볼 수 없습니다.\n다른사람이 당신보고 도둑이라고 생각할 것입니다.',
    ], // command4.c:997
    [t.peekFailed, '실패하였습니다!'], // command4.c:1006
    [t.peekNoticed('도둑'), '도둑님이 당신의 소지품을 슬쩍 엿봅니다.'], // command4.c:1012
    [t.peekObserved('도둑님', '주정뱅이'), '도둑님이 주정뱅이의 소지품을 슬쩍 엿봅니다.'], // command4.c:1014
    [t.peekList(true, ['소주', '단검']), '그의 소지품: 소주, 단검'], // command4.c:1018
    [t.peekList(false, ['소주']), '그녀의 소지품: 소주'], // command4.c:1018
    [t.peekEmpty(true), '그는 아무것도 들고 있지 않습니다.'], // command4.c:1023
    [t.peekEmpty(false), '그녀는 아무것도 들고 있지 않습니다.'], // command4.c:1023
  ])('%s', (actual, expected) => {
    expect(actual).toBe(expected)
  })
})

describe('PEEK_STEAL_TEXT — 훔쳐 원문', () => {
  const t = PEEK_STEAL_TEXT
  it.each([
    [t.stealNoItem, '무엇을 훔치려구요?'], // command6.c:738
    [t.stealNoVictim, '누구한테서 훔치려구요?'], // command6.c:743
    [t.stealClass, '도둑만 훔칠수 있습니다.'], // command6.c:748
    [t.stealNotFound, '그런건 여기 없습니다.'], // command6.c:781
    [t.stealUnkillable(true), '당신은 그를 해칠수 없습니다.'], // command6.c:789
    [t.stealUnkillable(false), '당신은 그녀를 해칠수 없습니다.'], // command6.c:789
    [t.stealAlreadyEnemy(true), '그는 싸우는 중이 아닙니다.'], // command6.c:794
    [t.stealAlreadyEnemy(false), '그녀는 싸우는 중이 아닙니다.'], // command6.c:794
    [t.stealNoKillRoom, '이 방에서는 훔칠 수 없습니다.'], // command6.c:801
    [t.stealActorLawful, '당신은 선해서 훔칠 수 없습니다.'], // command6.c:806
    [t.stealVictimLawful, '그 사용자는 선해서 보호받고 있습니다.'], // command6.c:811
    [t.stealBlind, '당신은 눈이 멀어 훔칠 수 없습니다.'], // command6.c:816
    [t.stealNoSuchItem(true), '그는 그런 물건을 갖고 있지 않습니다.'], // command6.c:823
    [t.stealNoSuchItem(false), '그녀는 그런 물건을 갖고 있지 않습니다.'], // command6.c:823
    [t.stolen, '훔쳤습니다.'], // command6.c:855
    [t.stealFailed(false), '실패하였습니다.'], // command6.c:869
    [t.stealFailed(true), '실패하였습니다.\n그가 당신을 공격합니다.'], // command6.c:869-870
    [t.stealObserved('도둑님', '주정뱅이'), '도둑님이 주정뱅이에게서 물건을 훔치려고 합니다.'], // command6.c:872
    [t.stealNoticed('도둑님', '소주'), '도둑님이 당신에게서 소주을(를) 훔치려고 합니다.'], // command6.c:876
  ])('%s', (actual, expected) => {
    expect(actual).toBe(expected)
  })
})

describe('canPeekOrSteal — 직업 게이트', () => {
  it.each([0, 1, 2, 3, 4, 5, 6, 7])('class %i는 거부', (cls) => {
    expect(canPeekOrSteal(cls)).toBe(false) // command4.c:959, command6.c:747
  })
  it.each([8, 9, 10, 11, 12])('class %i는 허용', (cls) => {
    expect(canPeekOrSteal(cls)).toBe(true) // command4.c:959, command6.c:747
  })
})

describe('peekChance — 엿봐 성공 확률', () => {
  it.each([
    ['레벨 1 대 1: 25 + 10 − 5', { level: 1, targetLevel: 1, class: THIEF }, 30], // command4.c:1001
    ['레벨 4 대 1: c(4)=1', { level: 4, targetLevel: 1, class: THIEF }, 30], // command4.c:1001
    ['레벨 5 대 1: c(5)=2', { level: 5, targetLevel: 1, class: THIEF }, 40], // command4.c:1001
    ['대상 레벨 33: 25 + 10 − 45 → 0', { level: 1, targetLevel: 33, class: THIEF }, 0], // command4.c:1002
    ['대상 레벨 29: 25 + 10 − 40 → 0', { level: 1, targetLevel: 29, class: INVINCIBLE }, 0], // command4.c:1002
    ['레벨 64 대 1: 180은 굴림상 100과 같다', { level: 64, targetLevel: 1, class: THIEF }, 100], // command4.c:1001-1007
    ['CARETAKER는 100', { level: 1, targetLevel: 64, class: CARETAKER }, 100], // command4.c:1003
    ['SUB_DM은 100', { level: 1, targetLevel: 1, class: SUB_DM }, 100], // command4.c:1003
    ['DM은 100', { level: 1, targetLevel: 1, class: DM }, 100], // command4.c:1003
  ] as const)('%s', (_label, input, expected) => {
    expect(peekChance(input)).toBe(expected)
  })
})

describe('peekNoticeChance — 들킴 판정 문턱', () => {
  it.each([
    [1, 20], // command4.c:1009
    [5, 25], // command4.c:1009
    [56, 85], // command4.c:1009
    [61, 90], // command4.c:1009
    [64, 90], // command4.c:1009 — min(90, 95)
  ])('레벨 %i → %i', (level, expected) => {
    expect(peekNoticeChance(level)).toBe(expected)
  })
})

describe('isPeekProtected — 보호 비트(P7)', () => {
  it.each([
    ['MUNSTL', flagsHex(MUNSTL), THIEF, true], // command4.c:996
    ['MTRADE', flagsHex(MTRADE), THIEF, true], // command4.c:996
    ['MPURIT', flagsHex(MPURIT), SUB_DM, true], // command4.c:996
    ['DM은 통과', flagsHex(MUNSTL, MTRADE, MPURIT), DM, false], // command4.c:996
    ['비트 없음', NO_FLAGS, THIEF, false], // command4.c:996
  ] as const)('%s', (_label, flags, cls, expected) => {
    expect(isPeekProtected(flags, cls)).toBe(expected)
  })
})

describe('원본 헬퍼와 플래그 번호 겹침 — 사람 대상', () => {
  const NOW = 1000
  const buffed = (...spellNos: number[]) => buffedFrom(makeCharacter(), spellNos)
  const buffedFrom = (base: ReturnType<typeof makeCharacter>, spellNos: number[]) =>
    composeCharacterFlags(
      spellNos.reduce((c, no) => grantBuff(c, no, NOW + 100), base),
      NOW,
    )

  it('냉기 저항(PRCOLD 36)만 걸린 사람은 MPURIT로 읽혀 보호된다', () => {
    const flags = buffed(SPELL_NO.SRCOLD)
    expect(PRCOLD).toBe(MPURIT)
    expect(F_ISSET(flags, PRCOLD)).toBe(true)
    expect(isPeekProtected(flags, THIEF)).toBe(true) // command4.c:996
  })

  it('수생(PBRWAT 37)만 걸린 사람은 MTRADE로 읽혀 보호된다', () => {
    const flags = buffed(SPELL_NO.SBRWAT)
    expect(PBRWAT).toBe(MTRADE)
    expect(F_ISSET(flags, PBRWAT)).toBe(true)
    expect(isPeekProtected(flags, THIEF)).toBe(true) // command4.c:996
  })

  it('비트 15(PEAVES)는 사람 생산자가 없어 늘 꺼진다', () => {
    const base = makeCharacter({ chaos: true, dmInvisible: true, hidden: { until: NOW + 100 } })
    const flags = buffedFrom(base, [SPELL_NO.SRFIRE, SPELL_NO.SDINVI, SPELL_NO.SINVIS])
    expect(F_ISSET(flags, MUNSTL)).toBe(false)
    expect(isPeekProtected(flags, THIEF)).toBe(false) // command4.c:996
    expect(stealChance({ ...STEAL_BASE, victimFlags: flags })).toBe(4) // command6.c:836
  })

  it('사람 대명사는 gender === 1, 몬스터는 MMALES 비트', () => {
    expect(targetIsMale({ kind: 'player', gender: 1 })).toBe(true) // command4.c:1018
    expect(targetIsMale({ kind: 'player', gender: 2 })).toBe(false) // command4.c:1018
    expect(targetIsMale({ kind: 'creature', flags: flagsHex(MMALES) })).toBe(true) // command6.c:790
    expect(targetIsMale({ kind: 'creature', flags: NO_FLAGS })).toBe(false) // command6.c:790
  })
})

describe('listPeekItems — 엿봐 목록(list_obj)', () => {
  const items = [
    makeItem('a', '소주'),
    makeItem('b', '숨은칼', flagsHex(OHIDDN)),
    makeItem('c', '풍경', flagsHex(OSCENE)),
    makeItem('d', '투명반지', flagsHex(OINVIS)),
    makeItem('e', '소주'),
  ]

  it('OHIDDN·OSCENE·OINVIS를 빼고 같은 이름을 묶지 않는다', () => {
    expect(listPeekItems(items, NO_FLAGS)).toEqual(['소주', '소주']) // object.c:189-190
  })

  it('PDINVI 관찰자는 OINVIS를 본다', () => {
    expect(listPeekItems(items, flagsHex(PDINVI))).toEqual(['소주', '투명반지', '소주']) // object.c:189
  })

  it('PDINVI여도 OHIDDN·OSCENE은 뺀다', () => {
    const hidden = [makeItem('x', '숨김', flagsHex(OHIDDN, OSCENE))]
    expect(listPeekItems(hidden, flagsHex(PDINVI))).toEqual([]) // object.c:190
  })
})

describe('resolveCreatureItem — 몬스터 소지품 해석(find_obj)', () => {
  const creature = makeCreature('m1', '주정뱅이', {
    inventory: [
      makeItem('i1', '소주잔', flagsHex(OINVIS)),
      makeItem('i2', '소주병'),
      makeItem('i3', '소주통', flagsHex(OHIDDN)),
      makeItem('i4', '단검', NO_FLAGS, [], { keys: ['칼'] }),
    ],
  })

  it.each([
    ['접두 1번째(투명은 건너뜀)', '소주', NO_FLAGS, 1, 'i2'], // object.c:145-147
    ['서수 2는 숨은 물건도 센다', '소주', NO_FLAGS, 2, 'i3'], // object.c:145
    ['PDINVI면 투명이 1번째', '소주', flagsHex(PDINVI), 1, 'i1'], // object.c:146
    ['별칭 접두', '칼', NO_FLAGS, 1, 'i4'], // object.c:145
    ['서수 초과는 없음', '소주', NO_FLAGS, 3, undefined], // object.c:157
    ['투명 물건 이름은 PDINVI 없이 없음', '소주잔', NO_FLAGS, 1, undefined], // object.c:146
  ] as const)('%s', (_label, query, flags, ordinal, expected) => {
    expect(resolveCreatureItem(creature, query, flags, ordinal)?.instanceId).toBe(expected)
  })

  it('서수 기본값은 1', () => {
    expect(resolveCreatureItem(creature, '단', NO_FLAGS)?.instanceId).toBe('i4') // object.c:149
  })
})

describe('stealCreatureGate — 몬스터 게이트', () => {
  it.each([
    [
      'MUNKIL은 S9',
      { flags: flagsHex(MUNKIL, MMALES), enemies: [] },
      '당신은 그를 해칠수 없습니다.',
    ], // command6.c:788-792
    [
      '적 목록에 행위자면 S10',
      { flags: NO_FLAGS, enemies: ['x', 'me'] },
      '그녀는 싸우는 중이 아닙니다.',
    ], // command6.c:793-797
    [
      'MUNKIL이 S10보다 먼저',
      { flags: flagsHex(MUNKIL), enemies: ['me'] },
      '당신은 그녀를 해칠수 없습니다.',
    ], // command6.c:788
    ['통과', { flags: NO_FLAGS, enemies: ['x'] }, undefined], // command6.c:788-797
  ] as const)('%s', (_label, creature, expected) => {
    expect(stealCreatureGate(creature, 'me')).toBe(expected)
  })
})

describe('stealPlayerGate — 사람 게이트', () => {
  const chaos = flagsHex(PCHAOS)
  const base = { roomFlags: roomFlags(), actorFlags: chaos, actorClass: THIEF, victimFlags: chaos }
  it.each([
    [
      'RNOKIL은 S11',
      { roomFlags: roomFlags(RNOKIL), actorFlags: NO_FLAGS, victimFlags: NO_FLAGS },
      PEEK_STEAL_TEXT.stealNoKillRoom,
    ], // command6.c:800-803
    [
      '행위자 선은 S12(대상 선보다 먼저)',
      { actorFlags: NO_FLAGS, victimFlags: NO_FLAGS },
      PEEK_STEAL_TEXT.stealActorLawful,
    ], // command6.c:805-808
    ['대상 선은 S13', { victimFlags: NO_FLAGS }, PEEK_STEAL_TEXT.stealVictimLawful], // command6.c:810-813
    [
      'INVINCIBLE 선은 S12',
      { actorClass: INVINCIBLE, actorFlags: NO_FLAGS },
      PEEK_STEAL_TEXT.stealActorLawful,
    ], // command6.c:805
    [
      'CARETAKER 선은 S12',
      { actorClass: CARETAKER, actorFlags: NO_FLAGS },
      PEEK_STEAL_TEXT.stealActorLawful,
    ], // command6.c:805
    [
      'SUB_DM은 S12·S13 우회',
      { actorClass: SUB_DM, actorFlags: NO_FLAGS, victimFlags: NO_FLAGS },
      undefined,
    ], // command6.c:805-813
    [
      'DM도 RNOKIL은 거부',
      { actorClass: DM, roomFlags: roomFlags(RNOKIL) },
      PEEK_STEAL_TEXT.stealNoKillRoom,
    ], // command6.c:800
    ['둘 다 혼돈이면 통과', {}, undefined], // command6.c:800-813
  ] as const)('%s', (_label, overrides, expected) => {
    expect(stealPlayerGate({ ...base, ...overrides })).toBe(expected)
  })
})

const STEAL_BASE = {
  actorClass: THIEF,
  actorLevel: 1,
  dexBonus: 0,
  victimClass: 0,
  victimLevel: 1,
  victimFlags: NO_FLAGS,
  item: { questnum: 0, flags: NO_FLAGS, contains: [] },
} as const

const quest = { questnum: 3, flags: NO_FLAGS, contains: [] }
const bound = { questnum: 0, flags: flagsHex(ONEWEV), contains: [] }
const plain = { questnum: 0, flags: NO_FLAGS, contains: [] }

describe('stealChance — S16 확률식 줄마다', () => {
  it.each([
    ['THIEF 계수 4 × c(1)', {}, 4], // command6.c:828
    ['THIEF 계수 4 × c(5)', { actorLevel: 5, victimLevel: 5 }, 8], // command6.c:828
    ['INVINCIBLE 계수 3 × c(5)', { actorClass: INVINCIBLE, actorLevel: 5, victimLevel: 5 }, 6], // command6.c:829
    ['민첩 보너스 × 3', { dexBonus: 2 }, 10], // command6.c:830
    ['음의 민첩 보너스', { dexBonus: -3 }, -5], // command6.c:830
    ['대상 레벨이 높으면 15 × 차 감산', { victimLevel: 9 }, -26], // command6.c:831-832
    ['대상 레벨이 높아도 c가 같으면 감산 0', { actorLevel: 5, victimLevel: 8 }, 8], // command6.c:831-832
    ['대상 레벨이 같으면 감산 없음', { actorLevel: 9, victimLevel: 9 }, 12], // command6.c:831
    ['대상 레벨이 낮으면 감산 없음', { actorLevel: 9, victimLevel: 1 }, 12], // command6.c:831
    ['최상위 임무는 0', { actorLevel: 64, dexBonus: 4, item: quest }, 0], // command6.c:833
    ['65 상한', { actorLevel: 127, dexBonus: 4 }, 65], // command6.c:834
    ['음수는 그대로 남는다', { victimLevel: 13 }, -41], // command6.c:834
    ['대상 MUNSTL은 0', { actorLevel: 64, victimFlags: flagsHex(MUNSTL) }, 0], // command6.c:836-837
    ['DM은 100', { actorClass: DM, victimLevel: 127 }, 100], // command6.c:839-840
    ['DM은 대상 MUNSTL도 100', { actorClass: DM, victimFlags: flagsHex(MUNSTL) }, 100], // command6.c:839
    ['대상 DM은 0', { actorLevel: 64, victimClass: DM }, 0], // command6.c:842
    ['DM 대 DM도 0', { actorClass: DM, victimClass: DM }, 0], // command6.c:842
    ['최상위 ONEWEV는 0', { actorLevel: 64, item: bound }, 0], // command6.c:843
    ['최상위 ONEWEV는 DM도 0', { actorClass: DM, item: bound }, 0], // command6.c:843
    ['최상위 임무를 DM은 100', { actorClass: DM, item: quest }, 100], // command6.c:844
    ['최상위 임무 SUB_DM은 0', { actorClass: SUB_DM, actorLevel: 64, item: quest }, 0], // command6.c:844
    ['내용물 임무는 비DM 0', { actorLevel: 64, item: { ...plain, contains: [quest] } }, 0], // command6.c:845-850
    ['내용물 ONEWEV는 비DM 0', { actorLevel: 64, item: { ...plain, contains: [plain, bound] } }, 0], // command6.c:845-850
    [
      '내용물 임무·ONEWEV를 DM은 유지',
      { actorClass: DM, item: { ...plain, contains: [quest, bound] } },
      100,
    ], // command6.c:845-850
    [
      '내용물 평범은 영향 없음',
      { actorLevel: 5, victimLevel: 5, item: { ...plain, contains: [plain] } },
      8,
    ], // command6.c:845-850
    ['questnum 음수는 임무 아님', { item: { ...plain, questnum: -1 } }, 4], // command6.c:833
  ] as const)('%s', (_label, overrides, expected) => {
    expect(stealChance({ ...STEAL_BASE, ...overrides })).toBe(expected)
  })

  it('입력을 바꾸지 않는다', () => {
    const input = { ...STEAL_BASE, item: { ...plain, contains: [quest] } }
    const snapshot = structuredClone(input)
    stealChance(input)
    expect(input).toEqual(snapshot)
  })
})

describe('stealTransition — 항등 전이', () => {
  it('flags를 그대로 돌려준다', () => {
    const flags = flagsHex(OHIDDN, OINVIS, ONEWEV)
    expect(stealTransition(flags)).toBe(flags) // command6.c:856-857
  })
})
