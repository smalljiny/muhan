import { describe, expect, it } from 'vitest'
import { makeFamily } from './fakeFamilyStore.testutil.js'
import type { WarStatus } from './familyWar.js'
import { findWarTarget, judgeWar, type WarInput } from './familyWarRules.js'

/** 선전포고 판정(family-war 스펙 §3.2, 원본 special1.c:178-256). */

const OWN = makeFamily({ id: 1, name: '낭인', bossName: '가람' })
const ENEMY = makeFamily({ id: 2, name: '사악', bossName: '나래' })
const THIRD = makeFamily({ id: 3, name: '회용', bossName: '다솜' })

const NONE: WarStatus = { kind: 'none' }
const DECLARED_BY_ME: WarStatus = { kind: 'declared', challenger: OWN, target: ENEMY }
const DECLARED_TO_ME: WarStatus = { kind: 'declared', challenger: ENEMY, target: OWN }
const DECLARED_BY_OTHERS: WarStatus = { kind: 'declared', challenger: ENEMY, target: THIRD }
const WARRING: WarStatus = { kind: 'war', accepter: OWN, challenger: ENEMY }

/** 모든 앞 조건을 지난 입력. */
const PASSING: WarInput = {
  own: OWN,
  hasTarget: true,
  target: ENEMY,
  bossOnline: true,
  status: NONE,
}
const judge = (patch: Partial<WarInput>) => judgeWar({ ...PASSING, ...patch })

describe('judgeWar — 조건마다', () => {
  it.each([
    ['W1 두목이 아니다', { own: null }, { kind: 'warNotBoss' }],
    ['W2 대상이 비었다', { hasTarget: false, target: null }, { kind: 'warNoTarget' }],
    ['W3 그런 패거리가 없다', { target: null }, { kind: 'warNoSuchFamily' }],
    [
      'W4 상대 두목이 없다',
      { bossOnline: false },
      { kind: 'warBossOffline', bossName: ENEMY.bossName },
    ],
    [
      'W4 해체한 패거리는 두목의 이름을 가진 사람이 있어도',
      { target: { ...ENEMY, dissolved: true } },
      { kind: 'warBossOffline', bossName: '*해체*' },
    ],
    [
      'W4 두목 이름의 금지 문자를 지운다',
      { target: { ...ENEMY, bossName: '나\u200B래' }, bossOnline: false },
      { kind: 'warBossOffline', bossName: '나래' },
    ],
    ['W5 자기 패거리', { target: OWN }, { kind: 'warSelf' }],
    ['W6 전쟁 중이다', { status: WARRING }, { kind: 'warOngoing' }],
    ['W7 상태가 없음이다', {}, { kind: 'declare', family: OWN, target: ENEMY }],
    ['W8 내가 건 선포', { status: DECLARED_BY_ME }, { kind: 'cancel', family: OWN }],
    [
      'W8 대상이 누구든',
      { status: DECLARED_BY_ME, target: THIRD },
      { kind: 'cancel', family: OWN },
    ],
    [
      'W9 내가 받은 선포를 건 패거리',
      { status: DECLARED_TO_ME },
      { kind: 'accept', family: OWN, challenger: ENEMY },
    ],
    [
      'W10 내가 받은 선포와 다른 패거리',
      { status: DECLARED_TO_ME, target: THIRD },
      { kind: 'warOtherApplied' },
    ],
    ['W11 다른 두 패거리의 선포', { status: DECLARED_BY_OTHERS }, { kind: 'warOthersPreparing' }],
  ])('%s', (_label, patch, expected) => {
    expect(judge(patch)).toEqual(expected)
  })
})

describe('judgeWar — 앞 조건이 뒤 조건보다 먼저다', () => {
  it.each([
    ['W1 > W2', { own: null, hasTarget: false, target: null }, 'warNotBoss'],
    ['W1 > W3', { own: null, target: null }, 'warNotBoss'],
    ['W1 > W4', { own: null, bossOnline: false }, 'warNotBoss'],
    ['W1 > W6', { own: null, status: WARRING }, 'warNotBoss'],
    ['W2 > W6', { hasTarget: false, target: null, status: WARRING }, 'warNoTarget'],
    ['W2 > W8', { hasTarget: false, target: null, status: DECLARED_BY_ME }, 'warNoTarget'],
    ['W3 > W6', { target: null, status: WARRING }, 'warNoSuchFamily'],
    ['W3 > W8', { target: null, status: DECLARED_BY_ME }, 'warNoSuchFamily'],
    ['W4 > W5', { target: OWN, bossOnline: false }, 'warBossOffline'],
    ['W4 > W6', { bossOnline: false, status: WARRING }, 'warBossOffline'],
    ['W4 > W8', { bossOnline: false, status: DECLARED_BY_ME }, 'warBossOffline'],
    ['W4 > W9', { bossOnline: false, status: DECLARED_TO_ME }, 'warBossOffline'],
    ['W5 > W6', { target: OWN, status: WARRING }, 'warSelf'],
    ['W5 > W8', { target: OWN, status: DECLARED_BY_ME }, 'warSelf'],
    ['W5 > W10', { target: OWN, status: DECLARED_TO_ME }, 'warSelf'],
    ['W5 > W11', { target: OWN, status: DECLARED_BY_OTHERS }, 'warSelf'],
  ])('%s', (_label, patch, kind) => {
    expect(judge(patch).kind).toBe(kind)
  })
})

describe('findWarTarget', () => {
  const lower = makeFamily({ id: 1, name: 'Dragon' })
  const exact = makeFamily({ id: 4, name: 'dragon' })
  const hidden = makeFamily({ id: 6, name: '낭\u200B인' })

  it.each([
    ['정확히 같은 이름이 번호가 커도 먼저다', [lower, exact], 'dragon', exact],
    ['소문자로 대도 대문자가 든 패거리를 찾는다', [ENEMY, lower], 'dragon', lower],
    ['금지 문자를 지운 이름이 같으면 찾는다', [ENEMY, hidden], '낭인', hidden],
    ['대상의 금지 문자도 지운다', [ENEMY, lower], 'dra\u200Bgon', lower],
    ['느슨하게 같은 것이 둘이면 앞의 것이다', [lower, exact], 'DRAGON', lower],
    ['일부만 같으면 없다', [lower], 'drago', null],
    ['지운 이름이 비면 찾지 않는다', [makeFamily({ name: '\u200B' })], '\u200B\u200B', null],
    ['표가 비었으면 없다', [], '낭인', null],
  ])('%s', (_label, families, name, expected) => {
    expect(findWarTarget(families, name)).toBe(expected)
  })
})
