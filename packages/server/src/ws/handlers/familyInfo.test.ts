import { describe, expect, it, vi } from 'vitest'
import { FAMILY_TEXT, type ClientCommand, type FamilyListingView } from 'shared'
import { BANK_LANE_MAX_QUEUED } from '../../bank/bankLane.js'
import { makeFamily } from '../../family/fakeFamilyStore.testutil.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import {
  BLINDED,
  holdOnce,
  membershipOf,
  SELF_NAME,
  setupFamily,
  type FamilySetupOptions,
} from './family.testutil.js'
import { DETECTS, INVISIBLE, SELF } from './follow.testutil.js'
import { ruleError, settle } from './mail.testutil.js'

/**
 * 패거리 조회 명령(family-guild-membership 스펙 §3.5) — 패거리누구 W1~W5(command11.c:773-845), 패거리원 M1·M2
 * (command12.c:301-336), 모든패거리 F1(command11.c:847-865)과 명령 공용 앞단(레인·행위자 정리).
 */

const who = (target?: string): ClientCommand => ({
  type: 'family:who',
  id: 'm1',
  ...(target === undefined ? {} : { target }),
})
const MEMBERS: ClientCommand = { type: 'family:members', id: 'm1' }
const LIST: ClientCommand = { type: 'family:list', id: 'm1' }

const FAMILY = { families: [makeFamily()] }
const IN_FAMILY = { family: { id: 1 } }
const listing = (view: FamilyListingView) => ({ type: 'family:listing', view })

/** 명령 하나를 끝까지 돌리고 본인이 받은 이벤트를 돌려준다. */
async function reply(command: ClientCommand, options: FamilySetupOptions) {
  const h = setupFamily(options)
  expect(h.run(command)).toEqual([])
  await settle()
  expect(h.sent.every(({ to }) => to === SELF)).toBe(true)
  return h.eventsTo()
}

describe('family:who — 본인', () => {
  it.each([['인자 없음', who()] as const, ['대상 있음', who('Alice')] as const])(
    'W1(:788) 실명이면 %s에도 맨 먼저 거부하고 저장소를 읽지 않는다',
    async (_name, command) => {
      const h = setupFamily({
        ...FAMILY,
        self: BLINDED,
        others: [{ _id: 'a', name: 'Alice' }],
        memberships: [membershipOf(SELF), membershipOf('a')],
      })
      h.run(command)
      await settle()

      expect(h.eventsTo()).toEqual([ruleError(FAMILY_TEXT.whoBlind)])
      expect(h.calls).toEqual([])
    },
  )

  it('W3(:813) 소속도 신청도 없으면 거부한다', async () => {
    expect(await reply(who(), FAMILY)).toEqual([ruleError(FAMILY_TEXT.whoNone)])
  })

  it('W4·W5(:818-843) 투명한 사람과 본인을 싣고 끊긴 사람과 다른 패거리는 뺀다', async () => {
    const events = await reply(who(), {
      families: [makeFamily(), makeFamily({ id: 2, name: '사악' })],
      others: [
        { _id: 'inv', name: 'Inv', ...INVISIBLE },
        { _id: 'dm', name: 'Dm', dmInvisible: true },
        { _id: 'app', name: 'App' },
        { _id: 'dead', name: 'Dead' },
        { _id: 'enemy', name: 'Enemy' },
        { _id: 'none', name: 'None' },
      ],
      linkDead: ['dead'],
      memberships: [
        ...[SELF, 'inv', 'dm', 'dead', 'offline'].map((id) => membershipOf(id)),
        membershipOf('app', 'applicant'),
        membershipOf('enemy', 'member', 2),
      ],
    })

    expect(events).toEqual([
      listing({
        kind: 'online',
        family: '낭인',
        status: 'member',
        people: [
          { name: SELF_NAME, applicant: false },
          { name: 'Inv', applicant: false },
          { name: 'Dm', applicant: false },
          { name: 'App', applicant: true },
        ],
      }),
    ])
  })

  it('W4(:818) 신청 중이면 신청한 패거리의 접속자를 보여 준다', async () => {
    const memberships = [membershipOf(SELF, 'applicant')]

    expect(await reply(who(), { ...FAMILY, memberships })).toEqual([
      listing({
        kind: 'online',
        family: '낭인',
        status: 'applicant',
        people: [{ name: SELF_NAME, applicant: true }],
      }),
    ])
  })
})

describe('family:who — 대상', () => {
  const alice = (overrides: object = {}) => ({
    ...FAMILY,
    others: [{ _id: 'a', name: 'Alice', ...overrides }],
    memberships: [membershipOf('a')],
  })
  const whois = listing({ kind: 'whois', name: 'Alice', family: '낭인', status: 'member' })

  it.each([
    ['접속하지 않음', { ...alice(), others: [] }],
    ['DM 투명', { ...alice({ dmInvisible: true }), self: DETECTS }],
    ['감지 없는 투명', alice(INVISIBLE)],
  ])('W2(:796) %s이면 이용중이 아니다', async (_name, options) => {
    expect(await reply(who('Alice'), options)).toEqual([ruleError(FAMILY_TEXT.targetNotOnline)])
  })

  it('W2 투명 감지가 있으면 투명한 대상도 찾는다', async () => {
    expect(await reply(who('Alice'), { ...alice(INVISIBLE), self: DETECTS })).toEqual([whois])
  })

  it('W2 끊긴 사람도 영문 대소문자를 가리지 않고 찾는다', async () => {
    expect(await reply(who('aLICE'), { ...alice(), linkDead: ['a'] })).toEqual([whois])
  })

  it('W2(:801) 대상이 소속도 신청도 없으면 대상 이름을 넣어 거부한다', async () => {
    expect(await reply(who('alice'), { ...alice(), memberships: [] })).toEqual([
      ruleError(FAMILY_TEXT.whoisNone('Alice')),
    ])
  })

  it('W2(:806) 신청 중인 대상은 신청 상태로 싣는다', async () => {
    const memberships = [membershipOf('a', 'applicant')]

    expect(await reply(who('Alice'), { ...alice(), memberships })).toEqual([
      listing({ kind: 'whois', name: 'Alice', family: '낭인', status: 'applicant' }),
    ])
  })

  it('해체된 패거리의 대상은 소속 없음이고 대상의 거울과 행은 고치지 않는다', async () => {
    const h = setupFamily({
      ...alice(IN_FAMILY),
      families: [makeFamily({ dissolved: true })],
    })
    h.run(who('Alice'))
    await settle()

    expect(h.eventsTo()).toEqual([ruleError(FAMILY_TEXT.whoisNone('Alice'))])
    expect(h.mirrorOf('a')).toEqual({ id: 1 })
    expect(h.memberships.has('a')).toBe(true)
    expect(h.marks).toEqual([])
  })
})

describe('family:members', () => {
  it.each([
    ['무소속', []],
    ['신청자', [membershipOf(SELF, 'applicant')]],
  ])('M1(c12:311) %s이면 거부한다', async (_name, memberships) => {
    expect(await reply(MEMBERS, { ...FAMILY, memberships })).toEqual([
      ruleError(FAMILY_TEXT.rosterNotMember),
    ])
  })

  it('M2(c12:315) 오프라인까지 가입 순서로 싣고 신청자와 삭제된 캐릭터는 뺀다', async () => {
    const doc = (_id: string, name: string, status: 'active' | 'deleted' = 'active') =>
      makeCharacter({ _id, name, class: 2, status })
    const events = await reply(MEMBERS, {
      ...FAMILY,
      characters: [
        makeCharacter({ _id: SELF, name: SELF_NAME, class: 4 }),
        doc('off', 'Off'),
        doc('app', 'App'),
        doc('gone', 'Gone', 'deleted'),
      ],
      memberships: [
        membershipOf(SELF, 'member', 1, 3),
        membershipOf('off', 'member', 1, 2),
        membershipOf('app', 'applicant', 1, 1),
        membershipOf('gone', 'member', 1, 1),
      ],
    })

    expect(events).toEqual([
      listing({
        kind: 'roster',
        family: '낭인',
        members: [
          { name: 'Off', class: 2 },
          { name: SELF_NAME, class: 4 },
        ],
      }),
    ])
  })
})

describe('family:list', () => {
  it('F1(:847) 무소속도 전체를 번호 순서로 보고 해체한 패거리는 두목이 null이다', async () => {
    const families = [makeFamily({ id: 2, name: '사악', dissolved: true }), makeFamily()]

    expect(await reply(LIST, { families })).toEqual([
      listing({
        kind: 'all',
        families: [
          { name: '낭인', boss: '가람' },
          { name: '사악', boss: null },
        ],
      }),
    ])
  })
})

describe('패거리 명령 공용 — 행위자 정리', () => {
  it.each(['member', 'applicant'] as const)(
    '해체된 패거리의 %s 행을 지우고 거울을 끈 뒤 한 번 마킹한다',
    async (status) => {
      const h = setupFamily({
        families: [makeFamily({ dissolved: true })],
        self: { ...IN_FAMILY, familyRecall: true },
        memberships: [membershipOf(SELF, status)],
      })
      h.run(MEMBERS)
      await settle()

      expect(h.memberships.size).toBe(0)
      expect(h.mirrorOf()).toBeNull()
      expect(h.liveRegistry.get(SELF)?.character.familyRecall).toBe(true)
      expect(h.marks).toEqual([{ kind: 'dirty', id: SELF }])
      expect(h.eventsTo()).toEqual([ruleError(FAMILY_TEXT.rosterNotMember)])
    },
  )

  it('운영자가 넣은 두목 행이 있으면 거울을 켠다', async () => {
    const h = setupFamily({ ...FAMILY, self: { name: '가람' }, memberships: [membershipOf(SELF)] })
    h.run(who())
    await settle()

    expect(h.mirrorOf()).toEqual({ id: 1 })
    expect(h.marks).toEqual([{ kind: 'dirty', id: SELF }])
  })

  it('거울이 이미 맞으면 라이브 참조도 저장 마킹도 그대로다', async () => {
    const h = setupFamily({ ...FAMILY, self: IN_FAMILY, memberships: [membershipOf(SELF)] })
    const before = h.liveRegistry.get(SELF)
    h.run(who())
    await settle()

    expect(h.liveRegistry.get(SELF)).toBe(before)
    expect(h.marks).toEqual([])
  })

  it('읽는 동안 바뀐 라이브 값 위에 거울만 바꾼다', async () => {
    const h = setupFamily({ ...FAMILY, memberships: [membershipOf(SELF)] })
    const release = holdOnce(h.store, 'getFamily')
    h.run(who())
    await settle()
    const live = h.liveRegistry.get(SELF)!
    h.liveRegistry.register({ ...live, character: { ...live.character, gold: 777 } })
    release()
    await settle()

    expect(h.liveRegistry.get(SELF)?.character).toMatchObject({ gold: 777, family: { id: 1 } })
  })

  it('읽는 동안 다른 흐름이 거울을 바꾸면 옛 결과로 덮지 않고 다시 읽는다', async () => {
    const h = setupFamily({ ...FAMILY, memberships: [membershipOf(SELF, 'applicant')] })
    const release = holdOnce(h.store, 'getFamily')
    h.run(who())
    await settle()
    // 그 사이 두목이 허가했다.
    await h.store.promoteApplicant(SELF, 1, membershipOf(SELF).since)
    const live = h.liveRegistry.get(SELF)!
    h.liveRegistry.register({ ...live, character: { ...live.character, ...IN_FAMILY } })
    release()
    await settle()

    expect(h.mirrorOf()).toEqual({ id: 1 })
    expect(h.eventsTo()).toMatchObject([{ view: { kind: 'online', status: 'member' } }])
  })

  it('읽는 동안 나가면 적용하지도 보내지도 않는다', async () => {
    const h = setupFamily({ ...FAMILY, memberships: [membershipOf(SELF)] })
    const release = holdOnce(h.store, 'findMembership')
    h.run(who())
    h.liveRegistry.remove(SELF)
    release()
    await settle()

    expect(h.liveRegistry.has(SELF)).toBe(false)
    expect(h.marks).toEqual([])
    expect(h.sent).toEqual([])
  })
})

describe('패거리 명령 공용 — 레인·오류', () => {
  it(`진행 1 + 대기 ${BANK_LANE_MAX_QUEUED}이 차면 포트 문구를 동기로 돌려준다`, async () => {
    const h = setupFamily({ ...FAMILY, others: [{ _id: 'b', name: 'B', ...IN_FAMILY }] })
    for (let i = 0; i < 1 + BANK_LANE_MAX_QUEUED; i += 1) expect(h.run(LIST)).toEqual([])

    expect(h.run(LIST)).toEqual(ruleError(FAMILY_TEXT.busy))
    // 레인 키는 캐릭터 id라 다른 사람의 명령은 받는다.
    expect(h.run(LIST, 'b')).toEqual([])
    await settle()
    expect(h.eventsTo()).toHaveLength(1 + BANK_LANE_MAX_QUEUED)
  })

  it('차례가 왔을 때 나간 사람의 명령은 돌리지 않는다', async () => {
    const h = setupFamily(FAMILY)
    let release = (): void => undefined
    h.deps.personLane.submit(SELF, () => new Promise<void>((resolve) => (release = resolve)))
    h.run(LIST)
    h.liveRegistry.remove(SELF)
    release()
    await settle()

    expect(h.calls).toEqual([])
    expect(h.sent).toEqual([])
  })

  it('라이브가 없으면 error{internal}을 동기로 돌려준다', () => {
    const h = setupFamily({ self: null })

    expect(h.run(LIST)).toMatchObject({ type: 'error', code: 'internal', correlationId: 'm1' })
  })

  it('저장소가 실패하면 로그 1건과 error{internal}로 답한다', async () => {
    const h = setupFamily(FAMILY)
    const err = new Error('db down')
    vi.spyOn(h.store, 'listFamilies').mockRejectedValueOnce(err)
    h.run(LIST)
    await settle()

    expect(h.eventsTo()).toMatchObject([{ type: 'error', code: 'internal', correlationId: 'm1' }])
    expect(h.logError).toHaveBeenCalledTimes(1)
    expect(h.logError.mock.calls[0]?.[0]).toEqual({ err, characterId: SELF, type: 'family:list' })
  })
})
