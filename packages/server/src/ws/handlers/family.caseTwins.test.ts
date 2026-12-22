import { describe, expect, it } from 'vitest'
import { FAMILY_TEXT, type ClientCommand } from 'shared'
import { makeFamily } from '../../family/fakeFamilyStore.testutil.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { membershipOf, playFamily, SELF_NAME, type FamilySetupOptions } from './family.testutil.js'
import { INVISIBLE, SELF } from './follow.testutil.js'
import { ruleError } from './mail.testutil.js'

/**
 * 대소문자만 다른 이름(`abc`·`Abc`)이 함께 있을 때의 허가·추방·두목 접속 판정. 입력란이 영문을 소문자로
 * 바꿔 보내므로 어느 쪽을 가리켰는지 이름만으로는 알 수 없다. 소속 행으로 한 사람을 가려내지 못하면 아무것도
 * 바꾸지 않는다.
 */

const approve = (target: string): ClientCommand => ({ type: 'family:approve', id: 'm1', target })
const expel = (target: string): ClientCommand => ({ type: 'family:expel', id: 'm1', target })

const BOSS = { name: '가람', gold: 150_000, family: { id: 1 } }
const BOSS_ROW = membershipOf(SELF)
const LOWER = { _id: 'lower', name: 'abc', gold: 500 }
const UPPER = { _id: 'upper', name: 'Abc', gold: 700 }
const BASE = { families: [makeFamily({ subsidyUnits: 10 })], self: BOSS }

type Harness = Awaited<ReturnType<typeof playFamily>>

const goldOf = (h: Harness) => [SELF, 'lower', 'upper'].map((id) => h.goldOf(id))

/** 거부 하나만 갔고 소속 행·금화·거울·마킹이 모두 그대로다. */
function expectUntouched(h: Harness, options: FamilySetupOptions, message: string): void {
  expect(h.sent).toEqual([{ to: SELF, event: ruleError(message) }])
  expect([...h.memberships.values()]).toEqual(options.memberships)
  expect(h.marks).toEqual([])
  const gold = (id: string) => options.others?.find(({ _id }) => _id === id)?.gold
  expect(goldOf(h)).toEqual([150_000, gold('lower'), gold('upper')])
}

describe('family:approve — 대소문자만 다른 접속자', () => {
  const applicants = [
    BOSS_ROW,
    membershipOf('lower', 'applicant', 1, 2),
    membershipOf('upper', 'applicant', 1, 3),
  ]

  describe.each([
    ['abc가 먼저 접속', [LOWER, UPPER]],
    ['Abc가 먼저 접속', [UPPER, LOWER]],
  ])('%s', (_order, others) => {
    it.each(['abc', 'Abc'])('둘 다 신청 중이면 %s를 허가하지 않는다', async (name) => {
      const options = { ...BASE, others, memberships: applicants }
      const h = await playFamily(options, approve(name))

      expectUntouched(h, options, FAMILY_TEXT.targetNotOnline)
    })

    it.each([
      ['lower', 'upper', [150_000 - 100_000, 100_500, 700]],
      ['upper', 'lower', [150_000 - 100_000, 500, 100_700]],
    ])('%s만 신청 중이면 그 사람을 허가하고 보조금을 준다', async (id, other, gold) => {
      const memberships = [BOSS_ROW, membershipOf(id, 'applicant', 1, 2)]
      const h = await playFamily({ ...BASE, others, memberships }, approve('abc'))

      expect(h.memberships.get(id)?.status).toBe('member')
      expect(h.memberships.has(other)).toBe(false)
      expect(goldOf(h)).toEqual(gold)
      expect([h.mirrorOf(id), h.mirrorOf(other)]).toEqual([{ id: 1 }, null])
    })

    it.each([
      ['아무도 신청하지 않음', []],
      [
        '다른 패거리 신청자와 이미 패거리원',
        [membershipOf('lower', 'applicant', 2, 2), membershipOf('upper', 'member', 1, 3)],
      ],
    ])('%s이면 A4로 거부한다', async (_name, rows) => {
      const options = { ...BASE, others, memberships: [BOSS_ROW, ...rows] }
      const h = await playFamily(options, approve('abc'))

      expectUntouched(h, options, FAMILY_TEXT.approveNotApplicant)
    })
  })

  it('둘 다 신청 중이고 한쪽이 투명해도 보이는 쪽을 골라 허가하지 않는다', async () => {
    const options = {
      ...BASE,
      others: [{ ...UPPER, ...INVISIBLE }, LOWER],
      memberships: applicants,
    }
    const h = await playFamily(options, approve('abc'))

    expectUntouched(h, options, FAMILY_TEXT.targetNotOnline)
  })
})

describe('family:expel — 대소문자만 다른 이름', () => {
  const lower = { ...LOWER, family: { id: 1 } }
  const upper = { ...UPPER, family: { id: 1 } }
  const both = [
    BOSS_ROW,
    membershipOf('lower', 'member', 1, 2),
    membershipOf('upper', 'member', 1, 3),
  ]
  const docs = (...people: Parameters<typeof makeCharacter>[0][]) => [
    makeCharacter({ ...BOSS, _id: SELF }),
    ...people.map((person) => makeCharacter(person)),
  ]

  it.each<[string, FamilySetupOptions['others']]>([
    ['둘 다 접속 중', [lower, upper]],
    ['둘 다 접속 중(반대 순서)', [upper, lower]],
    ['abc만 접속 중', [lower]],
    ['Abc만 접속 중', [upper]],
    ['둘 다 접속하지 않음', []],
  ])('둘 다 패거리원이고 %s이면 아무도 추방하지 않는다', async (_name, others) => {
    for (const name of ['abc', 'Abc']) {
      const options = { ...BASE, others, characters: docs(lower, upper), memberships: both }
      const h = await playFamily(options, expel(name))

      expectUntouched(h, options, FAMILY_TEXT.expelNoSuchUser)
    }
  })

  it.each<[string, FamilySetupOptions['others']]>([
    ['Abc가 접속하지 않았어도', []],
    ['Abc가 접속 중이어도', [UPPER]],
  ])('비소속 부캐 %s 접속하지 않은 abc를 추방한다', async (_name, others) => {
    const h = await playFamily(
      {
        ...BASE,
        others,
        characters: docs(lower, UPPER),
        memberships: [BOSS_ROW, membershipOf('lower', 'member', 1, 2)],
      },
      expel('abc'),
    )

    expect([...h.memberships.values()]).toEqual([BOSS_ROW])
    expect(h.sent).toEqual([
      { to: SELF, event: { type: 'family:result', result: { kind: 'expelled', name: 'abc' } } },
    ])
    expect(h.marks).toEqual([])
  })

  it('패거리원 이름이 두목과 대소문자만 다르면 X3으로 거부한다', async () => {
    const options = {
      families: [makeFamily({ bossName: 'Abc' })],
      self: { ...BOSS, name: 'Abc' },
      others: [lower],
      memberships: [BOSS_ROW, membershipOf('lower', 'member', 1, 2)],
    }
    const h = await playFamily(options, expel('abc'))

    expectUntouched(h, options, FAMILY_TEXT.expelSelf)
  })

  it('둘 다 패거리원이 아니면 X5 문구로 거부한다', async () => {
    const options = { ...BASE, others: [LOWER, UPPER], memberships: [BOSS_ROW] }
    const h = await playFamily(options, expel('abc'))

    expectUntouched(h, options, FAMILY_TEXT.expelNotMember)
  })
})

describe('두목 접속 판정 — 이름이 완전히 같은 사람만 본다', () => {
  const families = [makeFamily({ bossName: 'abc' })]

  it('두목 abc가 없고 남 Abc만 접속 중이면 목록은 미접속이고 신청은 J5다', async () => {
    const h = await playFamily(
      { families, others: [UPPER] },
      { type: 'family:joinOpen', id: 'm1' },
      { type: 'family:apply', id: 'm1', name: '낭인' },
    )

    expect(h.eventsTo()).toEqual([
      {
        type: 'family:composing',
        step: 'join',
        families: [{ name: '낭인', boss: 'abc', bossOnline: false }],
      },
      ruleError(FAMILY_TEXT.joinBossOffline('abc')),
    ])
    expect(h.eventsTo('upper')).toEqual([])
    expect(h.memberships.size).toBe(0)
  })

  it('Abc가 먼저 접속해 있어도 신청 알림은 두목 abc에게만 간다', async () => {
    const h = await playFamily(
      { families, others: [UPPER, LOWER] },
      { type: 'family:apply', id: 'm1', name: '낭인' },
    )

    expect(h.eventsTo('lower')).toEqual([
      { type: 'family:notice', notice: { kind: 'applicationReceived', name: SELF_NAME } },
    ])
    expect(h.eventsTo('upper')).toEqual([])
  })
})
