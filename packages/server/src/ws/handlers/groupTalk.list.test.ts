import { describe, expect, it } from 'vitest'
import { GROUP_TEXT, type GroupMemberView, type ServerEvent } from 'shared'
import { createCombatRegistry } from '../../combat/combatRegistry.js'
import { makePlayer } from '../../combat/combatTick.testutil.js'
import { DM, SUB_DM } from '../../combat/constants.js'
import { makeErrorEvent } from '../serverEvent.js'
import {
  AWAY,
  FOLLOWING,
  INVISIBLE,
  LEADING,
  rejected,
  SELF,
  setupFollow,
  type FollowSetupOptions,
  type Person,
} from './follow.testutil.js'
import { createGroupListHandler } from './groupTalk.js'

/** group:list 핸들러 — 스펙 §3.5 list와 §1.1.4 R1~R4(원본 command4.c:817-871). */

const A: Person = { _id: 'a', name: '검객', hpCurrent: 11, mpCurrent: 12 }
const B: Person = { _id: 'b', name: '도사', hpCurrent: 21, mpCurrent: 22 }
const C: Person = { _id: 'c', name: '자객', hpCurrent: 31, mpCurrent: 32 }
const SELF_VITALS = { hpCurrent: 1, mpCurrent: 2 }

function run({ self, ...options }: FollowSetupOptions) {
  const h = setupFollow({ ...options, self: self === null ? null : { ...SELF_VITALS, ...self } })
  const events = h.fire(createGroupListHandler, { type: 'group:list', id: 'g1' })
  return { ...h, events }
}

const row = (name: string | null, hp: number, mp: number, invisible = false): GroupMemberView => ({
  name,
  invisible,
  hp,
  mp,
})
const ROW_SELF = row('무한도사', 1, 2)
const ROW_A = row('검객', 11, 12)
const ROW_B = row('도사', 21, 22)

const listed = (leader: GroupMemberView, ...members: GroupMemberView[]): ServerEvent[] => [
  { type: 'group:members', leader, members },
]

describe('createGroupListHandler — 판정', () => {
  it('R1 혼자면 거부한다 // command4.c:840', () => {
    expect(run({ others: [A] }).events).toEqual(rejected(GROUP_TEXT.groupNone))
  })

  it('R2·R3 대장이면 자기 줄과 최근 순 그룹원이다 // command4.c:846-859', () => {
    const h = run({
      others: [A, B],
      follows: LEADING,
    })

    expect(h.events).toEqual(listed(ROW_SELF, ROW_B, ROW_A))
  })

  it('R1 따르는 사람이면 대장의 목록이고 자기도 들어 있다 // command4.c:833-836', () => {
    const h = run({
      others: [A, B],
      follows: FOLLOWING,
    })

    expect(h.events).toEqual(listed(ROW_A, ROW_B, ROW_SELF))
  })

  it('R3 PDMINV 그룹원은 빼고 나머지만 싣는다 // command4.c:852', () => {
    const h = run({
      others: [A, { ...B, dmInvisible: true }],
      follows: LEADING,
    })

    expect(h.events).toEqual(listed(ROW_SELF, ROW_A))
  })

  it('R4 그룹원이 모두 PDMINV면 R1과 같이 거부한다 // command4.c:861', () => {
    const h = run({ others: [{ ...A, dmInvisible: true }], follows: [['a', SELF]] })

    expect(h.events).toEqual(rejected(GROUP_TEXT.groupNone))
  })

  it('다른 방 그룹원도 나온다', () => {
    const h = run({ others: [{ ...A, currentRoom: AWAY }], follows: [['a', SELF]] })

    expect(h.events).toEqual(listed(ROW_SELF, ROW_A))
  })

  it('대장의 대장과 내 목록(사슬 위·아래)은 나오지 않는다', () => {
    // c → self → a → b
    const h = run({
      others: [A, B, C],
      follows: [
        ['a', 'b'],
        [SELF, 'a'],
        ['c', SELF],
      ],
    })

    expect(h.events).toEqual(listed(ROW_A, ROW_SELF))
  })
})

describe('createGroupListHandler — 줄 내용', () => {
  it('전투상태의 음수 체력은 0으로 싣는다(character:stats와 같다)', () => {
    const combatRegistry = createCombatRegistry()
    combatRegistry.register(makePlayer({ characterId: 'a', hpCurrent: -7, mpCurrent: 3 }))
    const h = run({ others: [A], follows: [['a', SELF]], overrides: { combatRegistry } })

    expect(h.events).toEqual(listed(ROW_SELF, row('검객', 0, 3)))
  })

  it('체력·도력은 전투상태가 먼저이고 없으면 문서 값이다', () => {
    const combatRegistry = createCombatRegistry()
    combatRegistry.register(makePlayer({ characterId: 'a', hpCurrent: 5, mpCurrent: 0 }))
    combatRegistry.register(makePlayer({ characterId: SELF, hpCurrent: 7, mpCurrent: 8 }))
    const h = run({
      others: [A, B],
      follows: LEADING,
      overrides: { combatRegistry },
    })

    expect(h.events).toEqual(listed(row('무한도사', 7, 8), ROW_B, row('검객', 5, 0)))
  })

  it('투명한 사람은 감지하지 못해도 이름이 보이고 invisible이 선다 // misc.c:142-144', () => {
    const h = run({
      others: [
        { ...A, ...INVISIBLE },
        { ...B, ...INVISIBLE },
      ],
      follows: FOLLOWING,
    })

    expect(h.events).toEqual(listed(row('검객', 11, 12, true), row('도사', 21, 22, true), ROW_SELF))
  })

  it.each([
    { name: 'SUB_DM에게 가린다', observer: SUB_DM, expected: row(null, 11, 12) },
    { name: 'DM에게 보인다', observer: DM, expected: row('검객', 11, 12, true) },
  ])(
    'PDMINV이면서 투명한 대장은 $name — 가린 줄에는 투명 여부를 싣지 않는다 // misc.c:138-145',
    ({ observer, expected }) => {
      const h = run({
        self: { class: observer },
        others: [{ ...A, ...INVISIBLE, dmInvisible: true }],
        follows: [[SELF, 'a']],
      })

      expect(h.events).toEqual(listed(expected, ROW_SELF))
    },
  )
})

describe('createGroupListHandler — 경계', () => {
  it('은신을 풀지 않고 아무에게도 보내지 않으며 시계를 한 번만 읽는다', () => {
    const h = run({ others: [A], follows: [['a', SELF]] })

    expect(h.releaseStealth).not.toHaveBeenCalled()
    expect(h.sent).toEqual([])
    expect(h.sendToRoom).not.toHaveBeenCalled()
    expect(h.now).toHaveBeenCalledTimes(1)
  })

  it('라이브 엔트리가 없는 그룹원은 뺀다', () => {
    const h = run({
      others: [A],
      follows: [
        ['a', SELF],
        ['ghost', SELF],
      ],
    })

    expect(h.events).toEqual(listed(ROW_SELF, ROW_A))
  })

  it('라이브 엔트리가 없는 그룹원뿐이면 그룹이 없는 것과 같다', () => {
    expect(run({ follows: [['ghost', SELF]] }).events).toEqual(rejected(GROUP_TEXT.groupNone))
  })

  it('대장의 라이브 엔트리가 없으면 internal이다', () => {
    const h = run({ follows: [[SELF, 'ghost']] })

    expect(h.events).toEqual([makeErrorEvent('internal', '대장을 찾을 수 없습니다', 'g1')])
  })

  it('본인의 라이브 엔트리가 없으면 internal이다', () => {
    expect(run({ self: null }).events).toMatchObject([
      { type: 'error', code: 'internal', correlationId: 'g1' },
    ])
  })
})
