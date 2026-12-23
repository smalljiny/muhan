import { describe, expect, it } from 'vitest'
import { FAMILY_TEXT, type ClientCommand, type ServerEvent } from 'shared'
import { BANK_LANE_MAX_QUEUED } from '../../bank/bankLane.js'
import { makeFamily } from '../../family/fakeFamilyStore.testutil.js'
import { failFirstSend, membershipOf, setupFamily } from './family.testutil.js'
import { SELF } from './follow.testutil.js'
import { ruleError, settle } from './mail.testutil.js'

/**
 * 패거리 명령의 두 레인(family-membership-hardening 스펙 §3.6) — 모든 명령은 사람 레인에 먼저 서고, 소속이나
 * 공지를 바꾸는 명령만 거울의 패거리 레인을 거친다. 레인을 막고 놓는 것으로 순서를 정한다.
 */

type FamilyHarness = ReturnType<typeof setupFamily>
type LaneName = 'lane' | 'personLane'

const LANE_CAPACITY = 1 + BANK_LANE_MAX_QUEUED

const news = (action: 'read' | 'write' | 'delete', id = 'm1'): ClientCommand => ({
  type: 'family:news',
  id,
  action,
})
const write = (line = '새 줄', id = 'm1'): ClientCommand => ({
  type: 'family:newsWrite',
  id,
  lines: [line],
})
const approve = (target: string): ClientCommand => ({ type: 'family:approve', id: 'm1', target })
const expel = (target: string): ClientCommand => ({ type: 'family:expel', id: 'm1', target })
const APPLY: ClientCommand = { type: 'family:apply', id: 'm1', name: '낭인' }
const JOIN_OPEN: ClientCommand = { type: 'family:joinOpen', id: 'm1' }
const LEAVE_OPEN: ClientCommand = { type: 'family:leaveOpen', id: 'm1' }
const LEAVE: ClientCommand = { type: 'family:leave', id: 'm1' }
const WHO: ClientCommand = { type: 'family:who', id: 'm1' }
const MEMBERS: ClientCommand = { type: 'family:members', id: 'm1' }
const LIST: ClientCommand = { type: 'family:list', id: 'm1' }

const WRITTEN: ServerEvent = { type: 'family:result', result: { kind: 'newsWritten' } }
const DELETED: ServerEvent = { type: 'family:result', result: { kind: 'newsDeleted' } }
const APPLIED: ServerEvent = { type: 'family:result', result: { kind: 'applied', family: '낭인' } }
const shown = (...lines: string[]): ServerEvent => ({ type: 'family:newsShown', lines })
const ALL: ServerEvent = {
  type: 'family:listing',
  view: { kind: 'all', families: [{ name: '낭인', boss: '가람' }] },
}
const NO_NEWS = ruleError(FAMILY_TEXT.newsNone)
const BUSY = ruleError(FAMILY_TEXT.busy)

const IN_FAMILY = { family: { id: 1 } }
const FAMILIES = [makeFamily()]
/** 행위자가 두목이다. */
const AS_BOSS = {
  families: FAMILIES,
  self: { name: '가람', ...IN_FAMILY },
  memberships: [membershipOf(SELF)],
}

/** 행위자를 뺀 사람 다섯. */
const OTHER_IDS = ['p1', 'p2', 'p3', 'p4', 'p5']
const SIX = [...OTHER_IDS, SELF]

/** 레인 한 자리를 차지하고 놓아주는 함수를 돌려준다. */
function occupy(h: FamilyHarness, lane: LaneName, key: string): () => void {
  let release = (): void => undefined
  const gate = new Promise<void>((resolve) => (release = resolve))
  h.deps[lane].submit(key, () => gate)
  return () => release()
}

/** 패거리 1의 레인을 가득 채우고 모두 놓아주는 함수를 돌려준다. */
function fillFamilyLane(h: FamilyHarness): () => void {
  const releases = Array.from({ length: LANE_CAPACITY }, () => occupy(h, 'lane', '1'))
  return () => releases.forEach((release) => release())
}

describe('한 사람이 이어 보낸 명령', () => {
  it.each([
    ['조회', news('read'), NO_NEWS],
    ['거부될 허가', approve('Alice'), ruleError(FAMILY_TEXT.approveNotBoss)],
  ])('패거리원의 %s 5건 뒤에도 두목의 추방을 처리한다', async (_name, command, answer) => {
    const h = setupFamily({
      families: FAMILIES,
      self: IN_FAMILY,
      others: [
        { _id: 'boss', name: '가람', ...IN_FAMILY },
        { _id: 'a', name: 'Alice', ...IN_FAMILY },
      ],
      memberships: [SELF, 'boss', 'a'].map((id) => membershipOf(id)),
    })
    for (let i = 0; i < LANE_CAPACITY; i += 1) expect(h.run(command)).toEqual([])

    expect(h.run(expel('Alice'), 'boss')).toEqual([])
    await settle()

    expect(h.eventsTo('boss')).toEqual([
      { type: 'family:result', result: { kind: 'expelled', name: 'Alice' } },
    ])
    expect(h.memberships.has('a')).toBe(false)
    expect(h.eventsTo()).toEqual(Array.from({ length: LANE_CAPACITY }, () => answer))
  })

  it('패거리 레인을 쓰는 명령과 안 쓰는 명령이 섞여도 보낸 순서로 끝난다', async () => {
    const h = setupFamily(AS_BOSS)
    const release = occupy(h, 'lane', '1')
    for (const command of [LIST, write(), news('read'), news('delete'), news('read')]) {
      expect(h.run(command)).toEqual([])
    }
    await settle()
    // 쓰기가 패거리 레인을 기다리는 동안 뒤의 조회가 앞지르지 않는다.
    expect(h.eventsTo()).toEqual([ALL])

    release()
    await settle()

    expect(h.eventsTo()).toEqual([ALL, WRITTEN, shown('새 줄'), DELETED, NO_NEWS])
  })

  it(`${LANE_CAPACITY + 1}번째 명령은 종류와 상관없이 동기로 busy다`, async () => {
    const h = setupFamily(AS_BOSS)
    const release = occupy(h, 'lane', '1')
    for (const command of [write(), LIST, news('read'), WHO, MEMBERS]) {
      expect(h.run(command)).toEqual([])
    }

    expect(h.run(LIST)).toEqual(BUSY)
    expect(h.run(write())).toEqual(BUSY)
    release()
    await settle()

    expect(h.eventsTo()).toHaveLength(LANE_CAPACITY)
    expect(h.eventsTo()).not.toContainEqual(BUSY)
  })
})

describe('여러 사람이 함께 보낸 명령', () => {
  const sixMembers = () =>
    setupFamily({
      families: FAMILIES,
      self: IN_FAMILY,
      others: OTHER_IDS.map((id) => ({ _id: id, name: id, ...IN_FAMILY })),
      memberships: SIX.map((id) => membershipOf(id)),
    })

  it('여섯 사람이 동시에 쓰면 여섯째만 비동기로 busy를 한 번 받고 다음 명령은 돈다', async () => {
    const h = sixMembers()

    for (const id of SIX) expect(h.run(write(id), id)).toEqual([])
    expect(h.run(LIST)).toEqual([])
    expect(h.sent).toEqual([])
    await settle()

    for (const id of OTHER_IDS) expect(h.eventsTo(id), id).toEqual([WRITTEN])
    expect(h.eventsTo()).toEqual([BUSY, ALL])
    expect(h.news.get(1)).toEqual(OTHER_IDS)
    expect(h.logError).not.toHaveBeenCalled()

    h.run(write('다시'))
    await settle()
    expect(h.eventsTo().at(-1)).toEqual(WRITTEN)
  })

  it('다섯 사람이 레인을 채운 채 이어 쓰면 앞 쓰기가 비운 자리에 들어간다', async () => {
    const h = sixMembers()

    for (const line of ['하나', '둘']) {
      for (const id of OTHER_IDS) expect(h.run(write(line), id)).toEqual([])
    }
    await settle()

    for (const id of OTHER_IDS) expect(h.eventsTo(id), id).toEqual([WRITTEN, WRITTEN])
  })

  it('무소속 여섯 명의 신청을 모두 처리한다', async () => {
    const h = setupFamily({
      families: FAMILIES,
      others: [
        { _id: 'boss', name: '가람', ...IN_FAMILY },
        ...OTHER_IDS.map((id) => ({ _id: id, name: id })),
      ],
      memberships: [membershipOf('boss')],
    })

    for (const id of SIX) expect(h.run(APPLY, id)).toEqual([])
    await settle()

    for (const id of SIX) {
      expect(h.eventsTo(id), id).toEqual([APPLIED])
      expect(h.memberships.get(id)?.status, id).toBe('applicant')
    }
  })
})

describe('거울이 꺼진 사람들의 동시 명령', () => {
  const BOSS_GOLD = 1_000_000
  const SUBSIDY = 100_000

  it.each([
    { name: '허가를 먼저 보내면', bossFirst: true },
    { name: '취소를 먼저 보내면', bossFirst: false },
  ])('$name 허가와 신청 취소 가운데 하나만 되고 금화와 소속이 맞는다', async ({ bossFirst }) => {
    const h = setupFamily({
      families: FAMILIES,
      self: { name: '가람', gold: BOSS_GOLD },
      others: [{ _id: 'a', name: 'Alice', gold: 0 }],
      memberships: [membershipOf(SELF), membershipOf('a', 'applicant')],
    })
    const sends = [() => h.run(approve('Alice')), () => h.run(LEAVE_OPEN, 'a')]
    for (const send of bossFirst ? sends : sends.reverse()) expect(send()).toEqual([])
    await settle()

    const joined = h.memberships.get('a')?.status === 'member'
    expect(h.memberships.has('a')).toBe(joined)
    expect(h.mirrorOf('a')).toEqual(joined ? { id: 1 } : null)
    expect([h.goldOf(), h.goldOf('a')]).toEqual(
      joined ? [BOSS_GOLD - SUBSIDY, SUBSIDY] : [BOSS_GOLD, 0],
    )
  })
})

describe('패거리 레인을 쓰는 명령', () => {
  const memberships = [membershipOf(SELF)]

  it.each([approve('x'), expel('x'), LEAVE, write(), news('delete')])(
    '$type은 거울의 패거리 레인을 기다린다',
    async (command) => {
      const h = setupFamily(AS_BOSS)
      const release = occupy(h, 'lane', '1')
      h.run(command)
      await settle()
      expect(h.calls).toEqual([])
      expect(h.sent).toEqual([])

      release()
      await settle()

      expect(h.eventsTo()).toHaveLength(1)
    },
  )

  it.each([
    ...[JOIN_OPEN, APPLY, LEAVE_OPEN, WHO, MEMBERS, LIST].map((command) => ({
      name: command.type,
      command,
    })),
    { name: 'family:news 읽기', command: news('read') },
    { name: 'family:news 쓰기 시작', command: news('write') },
  ])('거울이 켜져 있어도 패거리 레인을 쓰지 않는다 — $name', async ({ command }) => {
    const h = setupFamily(AS_BOSS)
    occupy(h, 'lane', '1')
    h.run(command)
    await settle()

    expect(h.eventsTo()).toHaveLength(1)
  })

  it('레인이 차도 공지를 읽을 수 있고 지우기는 busy다', async () => {
    const h = setupFamily({ ...AS_BOSS, news: { 1: ['옛 줄'] } })
    fillFamilyLane(h)

    expect(h.run(news('read'))).toEqual([])
    expect(h.run(news('delete', 'm2'))).toEqual([])
    await settle()

    expect(h.eventsTo()).toEqual([shown('옛 줄'), ruleError(FAMILY_TEXT.busy, 'm2')])
    expect(h.news.get(1)).toEqual(['옛 줄'])
  })

  it('거울이 꺼져 있으면 패거리 레인을 쓰지 않고 바로 돈다', async () => {
    const h = setupFamily({ families: FAMILIES, memberships })
    fillFamilyLane(h)
    h.run(write())
    await settle()

    expect(h.eventsTo()).toEqual([WRITTEN])
  })

  it('패거리 레인은 보낸 때가 아니라 차례가 온 때의 거울로 고른다', async () => {
    const h = setupFamily({ families: FAMILIES, memberships })
    const release = occupy(h, 'lane', '1')
    // 앞 명령의 정리가 거울을 켠다.
    h.run(news('read'))
    h.run(write())
    await settle()
    expect(h.eventsTo()).toEqual([NO_NEWS])

    release()
    await settle()

    expect(h.eventsTo()).toEqual([NO_NEWS, WRITTEN])
  })
})

describe('오류와 퇴장', () => {
  it('패거리 레인의 일이 던져도 두 레인이 다음 일을 돌리고 로그는 한 번만 남는다', async () => {
    const h = setupFamily({
      ...AS_BOSS,
      others: [{ _id: 'a', name: 'Alice', ...IN_FAMILY }],
      memberships: [membershipOf(SELF), membershipOf('a')],
    })
    failFirstSend(h)
    h.run(write('하나'))
    h.run(LIST)
    h.run(write('둘'), 'a')
    await settle()

    expect(h.eventsTo()).toEqual([ALL])
    expect(h.eventsTo('a')).toEqual([WRITTEN])
    expect(h.logError).toHaveBeenCalledTimes(1)
    expect(h.logError.mock.calls[0]?.[0]).toEqual({ err: new Error('send boom'), familyId: '1' })
    expect([h.deps.personLane.isIdle(SELF), h.deps.lane.isIdle('1')]).toEqual([true, true])
  })

  it('패거리 레인을 기다리는 사이 나가면 돌리지도 보내지도 않는다', async () => {
    const h = setupFamily(AS_BOSS)
    const release = occupy(h, 'lane', '1')
    h.run(write())
    await settle()
    h.liveRegistry.remove(SELF)
    release()
    await settle()

    expect(h.calls).toEqual([])
    expect(h.sent).toEqual([])
    expect(h.deps.personLane.isIdle(SELF)).toBe(true)
  })

  it('패거리 레인이 찬 것을 알리기 전에 나가면 busy를 보내지 않는다', async () => {
    const h = setupFamily(AS_BOSS)
    fillFamilyLane(h)
    h.run(write())
    h.liveRegistry.remove(SELF)
    await settle()

    expect(h.sent).toEqual([])
    expect(h.logError).not.toHaveBeenCalled()
  })
})
