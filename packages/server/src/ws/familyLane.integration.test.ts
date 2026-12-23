import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { FAMILY_TEXT, type ClientCommand } from 'shared'
import { makeFamily } from '../family/fakeFamilyStore.testutil.js'
import { createFamilyStore } from '../family/familyStore.js'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { FamilyRepository } from '../repo/familyRepository.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import {
  afterWrite,
  membershipOf,
  NOW_DATE,
  SELF_NAME,
  setupFamily,
  type FamilySetupOptions,
} from './handlers/family.testutil.js'
import { SELF } from './handlers/follow.testutil.js'
import { ruleError } from './handlers/mail.testutil.js'
import { createMongoRepos, type MongoRepos } from './mongoSocketHarness.testutil.js'
import { waitFor } from './wsTestClient.testutil.js'

/**
 * 패거리 레인과 보상 쓰기의 실 Mongo 통합(family-guild-membership 스펙 §3.5·D14) — 조건부 쓰기의 원자성과
 * 되돌린 행을 실제 문서로 확인한다. 라이브 레지스트리·레인·핸들러는 프로덕션 조립이고 저장소만 실 Mongo다.
 */

const apply = (name: string): ClientCommand => ({ type: 'family:apply', id: 'm1', name })
const APPROVE: ClientCommand = { type: 'family:approve', id: 'm1', target: 'Alice' }
const LEAVE: ClientCommand = { type: 'family:leave', id: 'm1' }

const BOSS = { name: '가람', gold: 1_000_000, family: { id: 1 } }
const ALICE = { _id: 'a', name: 'Alice', gold: 500 }
const APPLICATION = membershipOf('a', 'applicant', 1, 2)

let mongo: MongoTestDb
let repos: MongoRepos
let families: FamilyRepository

beforeAll(async () => {
  mongo = await createMongoTestDb('muhan_family_lane_test')
  repos = await createMongoRepos(mongo.db, makeTemplateIndex([]), { warn: vi.fn() })
  families = new FamilyRepository(mongo.db)
  await families.init()
}, 60_000)

afterAll(async () => {
  await mongo.cleanup()
})

beforeEach(async () => {
  await Promise.all(
    ['families', 'familyMembers', 'characters'].map((name) =>
      mongo.db.collection(name).deleteMany({}),
    ),
  )
  await families.putFamily(makeFamily())
  await families.putFamily(makeFamily({ id: 2, name: '사악', bossName: '나리' }))
})

/** 실 저장소를 쓰는 하네스. `drain`은 명령을 보내는 두 사람의 레인과 패거리 1의 레인이 빌 때까지 기다린다. */
function setup(options: FamilySetupOptions) {
  const h = setupFamily({ ...options, store: createFamilyStore(families, repos.characters) })
  const { personLane, lane } = h.deps
  const drain = () =>
    waitFor(() => [SELF, 'a'].every((id) => personLane.isIdle(id)) && lane.isIdle('1'), 5000)
  return { ...h, drain }
}

describe('패거리 레인 (실 Mongo)', () => {
  it('(a) 같은 두목이 허가를 두 번 이어 보내면 두 번째는 A4이고 보조금은 한 번만 옮긴다', async () => {
    await families.restoreMember(SELF, 1, NOW_DATE)
    await families.insertApplicant('a', 1, APPLICATION.since)
    const h = setup({ self: BOSS, others: [ALICE] })
    h.run(APPROVE)
    h.run(APPROVE)
    await h.drain()

    expect(h.eventsTo().at(-1)).toEqual(ruleError(FAMILY_TEXT.approveNotApplicant))
    expect(await families.countMemberships(1)).toEqual({ members: 2, applicants: 0 })
    expect([h.goldOf(), h.goldOf('a')]).toEqual([900_000, 100_500])
  })

  it('(b) 서로 다른 두 사람이 같은 패거리에 이어서 신청하면 둘 다 신청자다', async () => {
    const h = setup({ others: [ALICE, { ...BOSS, _id: 'boss' }] })
    h.run(apply('낭인'))
    // 무소속 두 사람은 서로 다른 레인에서 돌아 순서가 정해지지 않으므로 앞 신청이 끝난 뒤 보낸다.
    await h.drain()
    h.run(apply('낭인'), 'a')
    await h.drain()

    expect(await families.countMemberships(1)).toEqual({ members: 0, applicants: 2 })
    expect(h.eventsTo('boss')).toEqual(
      [SELF_NAME, 'Alice'].map((name) => ({
        type: 'family:notice',
        notice: { kind: 'applicationReceived', name },
      })),
    )
  })

  it('(b-2) 두 사람의 신청이 함께 돌아도 둘 다 신청자이고 두목이 두 번 듣는다', async () => {
    const h = setup({ others: [ALICE, { ...BOSS, _id: 'boss' }] })
    h.run(apply('낭인'))
    h.run(apply('낭인'), 'a')
    await h.drain()

    expect(await families.countMemberships(1)).toEqual({ members: 0, applicants: 2 })
    const names = h
      .eventsTo('boss')
      .map((event) => event.type === 'family:notice' && 'name' in event.notice && event.notice.name)
    expect(names.sort()).toEqual(['Alice', SELF_NAME].sort())
  })

  it('(c) 한 사람이 두 패거리에 이어서 신청하면 하나만 받는다', async () => {
    const h = setup({
      others: [
        { _id: 'boss', name: '가람' },
        { _id: 'boss2', name: '나리' },
      ],
    })
    h.run(apply('낭인'))
    h.run(apply('사악'))
    await h.drain()

    expect(h.eventsTo()).toEqual([
      { type: 'family:result', result: { kind: 'applied', family: '낭인' } },
      ruleError(FAMILY_TEXT.joinAlreadyApplied),
    ])
    expect(await families.findMembership(SELF)).toEqual({
      ...membershipOf(SELF, 'applicant'),
      since: NOW_DATE,
    })
    expect(await families.countMemberships(2)).toEqual({ members: 0, applicants: 0 })
  })

  it('(d) 허가 중 두목의 소지금이 바닥나면 신청 행이 신청 시각까지 돌아온다', async () => {
    await families.restoreMember(SELF, 1, NOW_DATE)
    await families.insertApplicant('a', 1, APPLICATION.since)
    const h = setup({ self: BOSS, others: [ALICE] })
    afterWrite(h.store, 'promoteApplicant', async () => {
      expect((await families.findMembership('a'))?.status).toBe('member')
      h.patchLive(SELF, { gold: 0 })
    })
    h.run(APPROVE)
    await h.drain()

    expect(h.sent).toEqual([{ to: SELF, event: ruleError(FAMILY_TEXT.approveShortOfGold) }])
    expect(await families.findMembership('a')).toEqual(APPLICATION)
  })

  it('(e) 탈퇴 중 소지금이 바닥나면 패거리원 행이 가입 시각까지 돌아온다', async () => {
    const row = membershipOf(SELF, 'member', 1, 3)
    await families.restoreMember(SELF, 1, row.since)
    const h = setup({ self: { gold: 200_000, family: { id: 1 } } })
    afterWrite(h.store, 'removeMember', async () => {
      expect(await families.findMembership(SELF)).toBeNull()
      h.patchLive(SELF, { gold: 0 })
    })
    h.run(LEAVE)
    await h.drain()

    expect(h.sent).toEqual([
      {
        to: SELF,
        event: ruleError(`${FAMILY_TEXT.leaveShortOfGold}\n${FAMILY_TEXT.leaveDeclined}`),
      },
    ])
    expect(await families.findMembership(SELF)).toEqual(row)
    expect([h.mirrorOf(), h.marks]).toEqual([{ id: 1 }, []])
  })
  it('(f) 판정과 쓰기 사이에 다른 신청이 먼저 들어오면 J2이고 먼저 들어온 행이 남는다', async () => {
    const h = setup({ others: [{ _id: 'boss', name: '가람' }] })
    const insert = h.store.insertApplicant
    vi.spyOn(h.store, 'insertApplicant').mockImplementationOnce(async (...args) => {
      await families.insertApplicant(SELF, 2, APPLICATION.since)
      return insert(...args)
    })
    h.run(apply('낭인'))
    await h.drain()

    expect(h.sent).toEqual([{ to: SELF, event: ruleError(FAMILY_TEXT.joinAlreadyApplied) }])
    expect(await families.findMembership(SELF)).toEqual({
      ...membershipOf(SELF, 'applicant', 2),
      since: APPLICATION.since,
    })
  })
})
