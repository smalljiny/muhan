import { describe, expect, it } from 'vitest'
import type { FamilyMembership } from '../repo/familyRepository.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { makeFamily } from './fakeFamilyStore.testutil.js'
import { reconcileFamily } from './familyReconcile.js'

/** 소속 정리와 두목 판정(family-guild-membership 스펙 §3.4) — 원본은 접속 처리 player.c:69-82다. */

const FAMILY = makeFamily({ id: 3, bossName: 'Garam' })
const DISSOLVED = { ...FAMILY, dissolved: true }
const MEMBER: FamilyMembership = {
  characterId: 'c1',
  familyId: 3,
  status: 'member',
  since: new Date(0),
}
const APPLICANT: FamilyMembership = { ...MEMBER, status: 'applicant' }

const ORDINARY = makeCharacter({ name: '나래' })
const BOSS = makeCharacter({ name: 'Garam' })

const OFF = { mirror: null, isBoss: false, dropMembership: false }
const DROPPED = { mirror: null, isBoss: false, dropMembership: true }

describe('reconcileFamily — 거울 (§3.4 표) // player.c:69-82', () => {
  it.each([
    {
      row: '패거리원 + 정상 문서 → 거울 켬',
      membership: MEMBER,
      family: FAMILY,
      expected: { mirror: { id: 3 }, isBoss: false, dropMembership: false },
    },
    { row: '패거리원 + 해체', membership: MEMBER, family: DISSOLVED, expected: DROPPED },
    { row: '패거리원 + 문서 없음', membership: MEMBER, family: null, expected: DROPPED },
    { row: '신청자 + 해체', membership: APPLICANT, family: DISSOLVED, expected: DROPPED },
    { row: '신청자 + 문서 없음', membership: APPLICANT, family: null, expected: DROPPED },
    { row: '신청자 + 정상 문서 → 거울 끔', membership: APPLICANT, family: FAMILY, expected: OFF },
    { row: '소속 행 없음', membership: null, family: null, expected: OFF },
  ])('$row', ({ membership, family, expected }) => {
    expect(reconcileFamily(ORDINARY, membership, family)).toEqual(expected)
  })

  it('거울이 다른 번호를 가리켜도 소속 행의 번호로 바로잡는다', () => {
    const stale = makeCharacter({ name: '나래', family: { id: 9 } })
    expect(reconcileFamily(stale, MEMBER, FAMILY).mirror).toEqual({ id: 3 })
  })
})

describe('reconcileFamily — 두목 이름 대조 // player.c:79-82', () => {
  it.each([
    { row: '이름이 같은 패거리원', character: BOSS, membership: MEMBER, expected: true },
    {
      row: '대소문자만 다른 이름(strcmp)',
      character: makeCharacter({ name: 'garam' }),
      membership: MEMBER,
      expected: false,
    },
    { row: '이름이 같은 신청자', character: BOSS, membership: APPLICANT, expected: false },
  ])('$row → $expected', ({ character, membership, expected }) => {
    expect(reconcileFamily(character, membership, FAMILY).isBoss).toBe(expected)
  })

  it('해체한 패거리의 두목은 거울이 꺼지고 두목이 아니다', () => {
    expect(reconcileFamily(BOSS, MEMBER, DISSOLVED)).toEqual(DROPPED)
  })
})
