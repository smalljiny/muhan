import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import type { FamilyMembership } from '../repo/familyRepository.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { makeFamily } from './fakeFamilyStore.testutil.js'
import { reconcileFamily } from './familyReconcile.js'

/** 소속 정리 성질(family-guild-membership 스펙 §3.11). */

const nameArb = fc.constantFrom('가람', '나래')
const idArb = fc.integer({ min: 1, max: 15 })

/** 문서는 소속 행의 번호로 읽으므로 번호가 늘 같고, 행이 없으면 문서도 없다. */
const inputArb = fc
  .record({
    name: nameArb,
    mirrorId: fc.option(idArb),
    familyId: idArb,
    status: fc.constantFrom<(FamilyMembership['status'] | null)[]>('member', 'applicant', null),
    family: fc.option(fc.record({ bossName: nameArb, dissolved: fc.boolean() })),
  })
  .map(({ name, mirrorId, familyId, status, family }) => ({
    character: makeCharacter({ name, family: mirrorId === null ? null : { id: mirrorId } }),
    membership: status && { characterId: 'c1', familyId, status, since: new Date(0) },
    family: status && family && makeFamily({ id: familyId, ...family }),
  }))

describe('reconcileFamily', () => {
  it('결과 거울을 넣고 다시 정리해도 같은 결과다', () => {
    fc.assert(
      fc.property(inputArb, ({ character, membership, family }) => {
        const first = reconcileFamily(character, membership, family)
        const settled = { ...character, family: first.mirror }
        expect(reconcileFamily(settled, membership, family)).toEqual(first)
      }),
    )
  })

  it('거울은 패거리원 행과 해체하지 않은 문서가 있을 때만 켜진다', () => {
    fc.assert(
      fc.property(inputArb, ({ character, membership, family }) => {
        const on = membership?.status === 'member' && family?.dissolved === false
        expect(reconcileFamily(character, membership, family).mirror !== null).toBe(on)
      }),
    )
  })

  it('두목이면 거울이 켜져 있고, 행을 지우면 거울이 꺼져 있다', () => {
    fc.assert(
      fc.property(inputArb, ({ character, membership, family }) => {
        const { mirror, isBoss, dropMembership } = reconcileFamily(character, membership, family)
        expect(isBoss && mirror === null).toBe(false)
        expect(dropMembership && mirror !== null).toBe(false)
      }),
    )
  })
})
