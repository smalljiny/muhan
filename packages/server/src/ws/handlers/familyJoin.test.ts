import { describe, expect, it } from 'vitest'
import { FAMILY_TEXT, type ClientCommand, type ServerEvent } from 'shared'
import { makeFamily } from '../../family/fakeFamilyStore.testutil.js'
import {
  membershipOf,
  NOW_DATE,
  SELF_NAME,
  setupFamily,
  type FamilySetupOptions,
} from './family.testutil.js'
import { INVISIBLE, SELF } from './follow.testutil.js'
import { ruleError, settle } from './mail.testutil.js'

/**
 * 패거리가입(family-guild-membership 스펙 §3.5) — 목록(J3)과 확정 신청(J9), 확정 때 다시 보는 선행 판정
 * (command11.c:494-583). 확인 질문(J6)과 `예`가 아닌 답(J8 :568)은 입력란이 맡아 서버 명령이 없다.
 */

const OPEN: ClientCommand = { type: 'family:joinOpen', id: 'm1' }
const apply = (name = '낭인'): ClientCommand => ({ type: 'family:apply', id: 'm1', name })

const BOSS = { _id: 'boss', name: '가람' }
const WITH_BOSS = { families: [makeFamily()], others: [BOSS] }
const APPLIED: ServerEvent = { type: 'family:result', result: { kind: 'applied', family: '낭인' } }

/** 명령을 차례로 넣고 모두 끝까지 돌린다. */
async function play(options: FamilySetupOptions, ...commands: readonly ClientCommand[]) {
  const h = setupFamily(options)
  for (const command of commands) expect(h.run(command)).toEqual([])
  await settle()
  return h
}

describe.each([
  ['family:joinOpen', OPEN],
  ['family:apply', apply()],
] as const)('%s — 이미 소속·신청', (_type, command) => {
  it.each([
    // command11.c:505
    ['J1 패거리원', 'member', FAMILY_TEXT.joinAlreadyMember],
    // command11.c:511
    ['J2 신청자', 'applicant', FAMILY_TEXT.joinAlreadyApplied],
  ] as const)('%s이면 거부하고 소속 행을 그대로 둔다', async (_name, status, message) => {
    const row = membershipOf(SELF, status)
    const h = await play({ ...WITH_BOSS, memberships: [row] }, command)

    expect(h.sent).toEqual([{ to: SELF, event: ruleError(message) }])
    expect(h.memberships.get(SELF)).toEqual(row)
  })
})

describe('family:joinOpen', () => {
  it('J3(:536) 해체한 패거리까지 번호 순서로 두목 접속 여부와 함께 보낸다', async () => {
    const h = await play(
      {
        families: [
          makeFamily({ id: 3, name: '타이', bossName: '나간이' }),
          // 해체한 패거리의 옛 두목이 접속해 있어도 두목은 없다.
          makeFamily({ id: 2, name: '사악', dissolved: true }),
          makeFamily(),
        ],
        others: [{ ...BOSS, ...INVISIBLE }],
      },
      OPEN,
    )

    expect(h.eventsTo()).toEqual([
      {
        type: 'family:composing',
        step: 'join',
        families: [
          { name: '낭인', boss: '가람', bossOnline: true },
          { name: '사악', boss: null, bossOnline: false },
          { name: '타이', boss: '나간이', bossOnline: false },
        ],
      },
    ])
  })
})

describe('family:apply', () => {
  it.each([
    ['J7(:563) 이름이 완전히 같은 패거리가 없음', '낭', WITH_BOSS, FAMILY_TEXT.joinNoSuchFamily],
    [
      'J4(:548) 해체됨',
      '낭인',
      { ...WITH_BOSS, families: [makeFamily({ dissolved: true })] },
      FAMILY_TEXT.joinDissolved,
    ],
    [
      'J5(:553) 두목이 접속하지 않음',
      '낭인',
      { families: [makeFamily()] },
      FAMILY_TEXT.joinBossOffline('가람'),
    ],
  ])('%s이면 거부하고 신청 행을 만들지 않는다', async (_name, name, options, message) => {
    const h = await play(options, apply(name))

    expect(h.sent).toEqual([{ to: SELF, event: ruleError(message) }])
    expect(h.memberships.size).toBe(0)
  })

  it('J9(:575) 신청 행을 넣고 투명한 두목과 본인에게 원본 순서로 알린다', async () => {
    const h = await play({ ...WITH_BOSS, others: [{ ...BOSS, ...INVISIBLE }] }, apply())

    expect(h.memberships.get(SELF)).toEqual({
      ...membershipOf(SELF, 'applicant'),
      since: NOW_DATE,
    })
    expect(h.sent).toEqual([
      {
        to: 'boss',
        event: { type: 'family:notice', notice: { kind: 'applicationReceived', name: SELF_NAME } },
      },
      { to: SELF, event: APPLIED },
    ])
    // 신청만으로는 패거리원이 아니다.
    expect(h.mirrorOf()).toBeNull()
    expect(h.marks).toEqual([])
  })

  it('목록을 본 뒤 두목이 나가면 확정에서 J5로 거부한다 — 원본 :575 역참조 결함을 옮기지 않는다', async () => {
    const h = await play(WITH_BOSS, OPEN)
    h.liveRegistry.remove('boss')
    h.run(apply())
    await settle()

    expect(h.eventsTo().at(-1)).toEqual(ruleError(FAMILY_TEXT.joinBossOffline('가람')))
    expect(h.memberships.size).toBe(0)
  })

  it('같은 캐릭터가 동시에 두 번 신청하면 하나만 받고 나머지는 J2다', async () => {
    const h = await play(WITH_BOSS, apply(), apply())

    expect(h.eventsTo()).toEqual([APPLIED, ruleError(FAMILY_TEXT.joinAlreadyApplied)])
    expect(h.eventsTo('boss')).toHaveLength(1)
  })

  it('판정 뒤 다른 경로가 먼저 행을 넣어 쓰기가 실패하면 J2로 거부하고 두목에게 알리지 않는다', async () => {
    const other = membershipOf(SELF, 'applicant', 2)
    const h = setupFamily({
      ...WITH_BOSS,
      beforeWrite: () => void h.memberships.set(SELF, other),
    })
    h.run(apply())
    await settle()

    expect(h.sent).toEqual([{ to: SELF, event: ruleError(FAMILY_TEXT.joinAlreadyApplied) }])
    expect(h.memberships.get(SELF)).toEqual(other)
  })
})
