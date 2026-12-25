import { describe, expect, it, vi } from 'vitest'
import { FAMILY_TEXT, serverEventSchema, type ClientCommand, type ServerEvent } from 'shared'
import { makeFamily } from '../../family/fakeFamilyStore.testutil.js'
import { createFamilyDirectory } from '../../family/familyDirectory.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { membershipOf, SELF_NAME, setupFamily, type FamilySetupOptions } from './family.testutil.js'
import { SELF } from './follow.testutil.js'
import { createInfoHandler } from './infoCommand.js'
import { actor, setupInfo } from './infoCommand.testutil.js'
import { eventsOf } from './itemUse.testutil.js'
import { ruleError, settle } from './mail.testutil.js'

/**
 * 금지 문자가 든 저장된 이름을 싣는 이벤트(stored-family-names 스펙 §3.2) — 스키마에 어긋난 이벤트는
 * 클라이언트가 통째로 버리므로, 보낸 이벤트가 늘 `serverEventSchema`를 통과해야 한다.
 */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

/** 첫 문제의 위치까지 보이도록 이슈 경로를 단언한다. */
function expectValid(event: unknown): void {
  const parsed = serverEventSchema.safeParse(event)
  expect(parsed.error?.issues.map(({ path }) => path.join('.')) ?? []).toEqual([])
}

/**
 * 명령 하나를 끝까지 돌리고 본인이 받은 이벤트를 모두 돌려준다. 하네스의 송신은 스키마에 어긋나면 던지고
 * 핸들러의 격리가 그 오류를 삼키므로, 모으기만 하는 송신으로 바꾸고 다 받은 뒤에 검사한다.
 */
async function play(
  command: ClientCommand,
  options: FamilySetupOptions,
  arrange?: (h: ReturnType<typeof setupFamily>) => void,
): Promise<ServerEvent[]> {
  const h = setupFamily(options)
  arrange?.(h)
  const received: ServerEvent[] = []
  vi.spyOn(h.deps, 'sendToCharacter').mockImplementation((to, event) => {
    if (to === SELF) received.push(event)
  })
  expect(h.run(command)).toEqual([])
  await settle()
  received.forEach(expectValid)
  return received
}

const ALICE = { _id: 'a', name: 'Alice' }
const BOSS = { _id: 'boss', name: '가람' }

describe.each([
  ['금지 문자가 섞인 이름', '낭\u200B인', '낭인'],
  ['금지 문자뿐인 이름', '\u200B\u3164', '이름없음'],
])('패거리 이름을 싣는 이벤트 — %s', (_label, stored, shown) => {
  const families = [
    makeFamily({ name: stored, subsidyUnits: 0 }),
    makeFamily({ id: 2, name: '사악' }),
  ]
  const mine = { families, memberships: [membershipOf(SELF)] }

  it.each<[string, ClientCommand, FamilySetupOptions, unknown]>([
    [
      '가입 목록',
      { type: 'family:joinOpen' },
      { families },
      {
        type: 'family:composing',
        step: 'join',
        families: [
          { name: shown, boss: '가람', bossOnline: false },
          { name: '사악', boss: '가람', bossOnline: false },
        ],
      },
    ],
    [
      '모든패거리',
      { type: 'family:list' },
      { families },
      {
        type: 'family:listing',
        view: {
          kind: 'all',
          families: [
            { name: shown, boss: '가람' },
            { name: '사악', boss: '가람' },
          ],
        },
      },
    ],
    [
      '가입 신청 결과',
      { type: 'family:apply', name: stored },
      { families, others: [BOSS] },
      { type: 'family:result', result: { kind: 'applied', family: shown } },
    ],
    [
      '가입 알림',
      { type: 'family:approve', target: 'Alice' },
      {
        families,
        self: { name: '가람' },
        others: [ALICE],
        memberships: [membershipOf(SELF), membershipOf('a', 'applicant')],
      },
      { type: 'chat:notice', notice: { kind: 'familyJoined', name: 'Alice', family: shown } },
    ],
    [
      '탈퇴 알림',
      { type: 'family:leave' },
      mine,
      { type: 'chat:notice', notice: { kind: 'familyLeft', name: SELF_NAME, family: shown } },
    ],
    [
      '패거리누구 본인',
      { type: 'family:who' },
      mine,
      {
        type: 'family:listing',
        view: {
          kind: 'online',
          family: shown,
          status: 'member',
          people: [{ name: SELF_NAME, applicant: false }],
        },
      },
    ],
    [
      '패거리누구 대상',
      { type: 'family:who', target: 'Alice' },
      { families, others: [ALICE], memberships: [membershipOf('a')] },
      {
        type: 'family:listing',
        view: { kind: 'whois', name: 'Alice', family: shown, status: 'member' },
      },
    ],
    [
      '패거리원 명부',
      { type: 'family:members' },
      mine,
      {
        type: 'family:listing',
        view: {
          kind: 'roster',
          family: shown,
          members: [expect.objectContaining({ name: SELF_NAME })],
        },
      },
    ],
  ])('%s', async (_name, command, options, expected) => {
    const events = await play(command, options)

    expect(events).toContainEqual(expected)
  })

  it('누구 목록', () => {
    const familyDirectory = createFamilyDirectory(() => Promise.resolve([]))
    familyDirectory.replace(families)
    const { infoDeps } = setupInfo({
      others: [
        makeCharacter({ _id: 'char-2', name: 'Alice', family: { id: 1 } }),
        makeCharacter({ _id: 'char-3', name: 'Bob', family: { id: 3 } }),
      ],
    })
    const run = createInfoHandler({ ...infoDeps, familyDirectory })

    const [event] = eventsOf(run({ type: 'info:query', action: 'who', long: false }, actor))

    expectValid(event)
    expect(event).toMatchObject({
      players: [
        { name: '무한도사', familyName: null },
        { name: 'Alice', familyName: shown },
        { name: 'Bob', familyName: null },
      ],
    })
  })
})

describe('목록의 두목 이름', () => {
  /** 접속한 사람의 이름은 등록한 뒤에 바꾼다 — 캐릭터 픽스처는 40자를 넘는 이름을 받지 않는다. */
  const joinOpen = (bossName: string, onlineName: string, dissolved = false) =>
    play(
      { type: 'family:joinOpen' },
      { families: [makeFamily({ bossName, dissolved })], others: [ALICE] },
      ({ patchLive }) => patchLive(ALICE._id, { name: onlineName }),
    )
  const composing = (boss: string | null, bossOnline: boolean) => ({
    type: 'family:composing',
    step: 'join',
    families: [{ name: '낭인', boss, bossOnline }],
  })

  const NAMES: [string, string, string][] = [
    ['금지 문자가 섞임', '가\u200B람', '가람'],
    ['금지 문자뿐임', '\u200B', '누군가'],
    ['40자를 넘음', '가'.repeat(41), '가'.repeat(40)],
    ['64자를 넘음', '가'.repeat(65), '가'.repeat(40)],
    ['경계에 이모지가 있음', `${'a'.repeat(39)}😀😀`, `${'a'.repeat(39)}😀`],
  ]

  it.each(NAMES)(
    '%s — 접속해 있으면 가입 목록에 접속 중으로 싣는다',
    async (_label, stored, shown) => {
      const events = await joinOpen(stored, stored)

      expect(events).toEqual([composing(shown, true)])
    },
  )

  it.each(NAMES)('%s — 모든패거리도 통과한다', async (_label, stored, shown) => {
    const events = await play(
      { type: 'family:list' },
      { families: [makeFamily({ bossName: stored })] },
    )

    expect(events).toEqual([
      { type: 'family:listing', view: { kind: 'all', families: [{ name: '낭인', boss: shown }] } },
    ])
  })

  it('접속하지 않은 두목의 거부 문구에도 보이는 이름을 싣는다', async () => {
    const events = await play(
      { type: 'family:apply', id: 'm1', name: '낭인' },
      { families: [makeFamily({ bossName: '가\u200B람' })] },
    )

    expect(events).toEqual([ruleError(FAMILY_TEXT.joinBossOffline('가람'))])
  })

  it('보이는 이름만 같은 다른 사람은 두목으로 보지 않는다', async () => {
    const events = await joinOpen('가\u200B람', '가람')

    expect(events).toEqual([composing('가람', false)])
  })

  it('해체한 패거리는 옛 두목이 접속해 있어도 두목 칸이 비고 접속 중이 아니다', async () => {
    const events = await joinOpen('가람', '가람', true)

    expect(events).toEqual([composing(null, false)])
  })
})
