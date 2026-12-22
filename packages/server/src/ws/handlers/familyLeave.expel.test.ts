import { describe, expect, it, vi } from 'vitest'
import { FAMILY_TEXT, type ClientCommand, type ServerEvent } from 'shared'
import { makeFamily } from '../../family/fakeFamilyStore.testutil.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import {
  failFirstSend,
  membershipOf,
  playFamily,
  setupFamily,
  type FamilySetupOptions,
} from './family.testutil.js'
import { INVISIBLE, SELF } from './follow.testutil.js'
import { ruleError, settle } from './mail.testutil.js'

/**
 * 패거리추방(family-guild-membership 스펙 §3.5, 원본 fm_out command12.c:151-232) — 판정 X1~X6. 행위자가 두목
 * `가람`이다. 접속하지 않은 대상은 소속 행만 지우고 캐릭터 문서는 쓰지 않는다(D10).
 */

const expel = (target = 'Alice'): ClientCommand => ({ type: 'family:expel', id: 'm1', target })

const BOSS = { name: '가람', family: { id: 1 } }
const BOSS_ROW = membershipOf(SELF)
const ALICE = { _id: 'a', name: 'Alice', family: { id: 1 }, familyRecall: true }
const ALICE_ROW = membershipOf('a', 'member', 1, 2)
const ONLINE = {
  families: [makeFamily()],
  self: BOSS,
  others: [ALICE, { _id: 'c', name: 'Carol' }],
  memberships: [BOSS_ROW, ALICE_ROW],
}
/** Alice가 접속하지 않았고 캐릭터 문서만 있다. */
const OFFLINE = {
  ...ONLINE,
  others: [],
  characters: [makeCharacter({ ...BOSS, _id: SELF }), makeCharacter(ALICE)],
}

const EXPELLED: ServerEvent = { type: 'family:result', result: { kind: 'expelled', name: 'Alice' } }
const TOLD: ServerEvent = { type: 'family:notice', notice: { kind: 'expelled' } }

describe('family:expel — 거부', () => {
  it.each<[string, FamilySetupOptions, string, string]>([
    [
      'X1(:169) 두목이 아님',
      { ...ONLINE, self: { ...BOSS, name: '나리' } },
      '',
      FAMILY_TEXT.expelNotBoss,
    ],
    ['X2(:173) 대상 이름이 없음', ONLINE, '', FAMILY_TEXT.expelNoTarget],
    ['X3(:179) 본인', ONLINE, '가람', FAMILY_TEXT.expelSelf],
    ['X4(:184) 없는 사람', ONLINE, 'Nobody', FAMILY_TEXT.expelNoSuchUser],
    [
      'X4(:184) 삭제된 캐릭터',
      { ...OFFLINE, characters: [makeCharacter({ ...ALICE, status: 'deleted' })] },
      'Alice',
      FAMILY_TEXT.expelNoSuchUser,
    ],
  ])('%s', async (_name, options, target, message) => {
    const h = await playFamily(options, expel(target))

    expect(h.sent).toEqual([{ to: SELF, event: ruleError(message) }])
    expect(h.memberships.get('a')).toEqual(ALICE_ROW)
    expect(h.marks).toEqual([])
  })

  it('X2(:173) 빈 이름으로는 저장소에서 캐릭터를 찾지 않는다', async () => {
    const h = await playFamily(ONLINE, expel(''))

    // 실 저장소는 빈 이름을 검증 오류로 던진다.
    expect(h.calls.filter(({ method }) => method === 'findActiveCharacter')).toEqual([])
  })

  it('X1(:169) 두목이 아니면 대상을 저장소에서 읽지 않는다', async () => {
    const h = setupFamily({ ...OFFLINE, self: { ...BOSS, name: '나리' } })
    const find = vi.spyOn(h.store, 'findActiveCharacter')
    h.run(expel())
    await settle()

    expect(h.sent).toEqual([{ to: SELF, event: ruleError(FAMILY_TEXT.expelNotBoss) }])
    expect(find).not.toHaveBeenCalled()
  })

  describe.each([
    ['X6(:216) 접속 중인', ONLINE],
    ['X5(:193) 접속하지 않은', OFFLINE],
  ])('%s 대상이', (_name, options) => {
    it.each([
      ['소속 없음', []],
      ['신청자', [membershipOf('a', 'applicant')]],
      ['다른 패거리원', [membershipOf('a', 'member', 2)]],
    ])('%s이면 거부하고 행을 그대로 둔다', async (_row, rows) => {
      const h = await playFamily({ ...options, memberships: [BOSS_ROW, ...rows] }, expel())

      expect(h.sent).toEqual([{ to: SELF, event: ruleError(FAMILY_TEXT.expelNotMember) }])
      expect(h.memberships.get('a')).toEqual(rows[0])
    })
  })

  it('판정 뒤 대상의 행이 사라져 지우지 못하면 X6 문구로 거부하고 대상에게 알리지 않는다', async () => {
    const h = setupFamily({ ...ONLINE, beforeWrite: () => void h.memberships.delete('a') })
    h.run(expel())
    await settle()

    expect(h.sent).toEqual([{ to: SELF, event: ruleError(FAMILY_TEXT.expelNotMember) }])
    expect(h.marks).toEqual([])
  })
})

describe('family:expel — 추방', () => {
  it.each([
    ['Alice', {}],
    ['aLICE', {}],
    ['Alice', INVISIBLE],
    ['Alice', { dmInvisible: true }],
  ])('X6(:217-222) 접속 중인 %s(%j)의 거울을 끄고 두목·대상 순서로 알린다', async (name, extra) => {
    const h = await playFamily(
      {
        ...ONLINE,
        others: [
          { ...ALICE, ...extra },
          { _id: 'c', name: 'Carol' },
        ],
      },
      expel(name),
    )

    expect([...h.memberships.values()]).toEqual([BOSS_ROW])
    expect(h.mirrorOf('a')).toBeNull()
    expect(h.liveRegistry.get('a')?.character.familyRecall).toBe(true)
    expect(h.marks).toEqual([{ kind: 'dirty', id: 'a' }])
    // 방송은 없다.
    expect(h.sent).toEqual([
      { to: SELF, event: EXPELLED },
      { to: 'a', event: TOLD },
    ])
  })

  it.each(['Alice', 'aLICE'])(
    'X5(:194-198) 접속하지 않은 %s는 행만 지우고 캐릭터를 쓰지 않는다',
    async (name) => {
      const h = await playFamily(OFFLINE, expel(name))

      expect([...h.memberships.values()]).toEqual([BOSS_ROW])
      expect(h.characters.get('a')?.family).toEqual({ id: 1 })
      expect(h.marks).toEqual([])
      expect(h.sent).toEqual([{ to: SELF, event: EXPELLED }])
    },
  )

  it('행을 지우는 사이 대상이 나가면 접속하지 않은 추방과 같다', async () => {
    const h = setupFamily({ ...ONLINE, beforeWrite: () => void h.liveRegistry.remove('a') })
    h.run(expel())
    await settle()

    expect(h.memberships.has('a')).toBe(false)
    expect(h.liveRegistry.has('a')).toBe(false)
    expect(h.marks).toEqual([])
    expect(h.sent).toEqual([{ to: SELF, event: EXPELLED }])
  })

  it('행을 지우는 사이 대상이 들어오거나 바뀌면 다시 찾은 캐릭터의 거울을 끈다', async () => {
    const h = setupFamily({
      ...OFFLINE,
      beforeWrite: () =>
        h.liveRegistry.register({
          character: makeCharacter({ ...ALICE, gold: 77 }),
          inventory: [],
        }),
    })
    h.run(expel())
    await settle()

    expect([h.mirrorOf('a'), h.goldOf('a')]).toEqual([null, 77])
    expect(h.eventsTo('a')).toEqual([TOLD])
  })

  it('두목에게 보내다 던져도 대상에게 알린다', async () => {
    const h = setupFamily(ONLINE)
    failFirstSend(h)
    h.run(expel())
    await settle()

    expect(h.eventsTo('a')).toEqual([TOLD])
  })
})
