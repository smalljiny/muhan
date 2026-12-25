import { describe, expect, it } from 'vitest'
import { FAMILY_TEXT, type ClientCommand, type ServerEvent } from 'shared'
import { makeFamily } from '../../family/fakeFamilyStore.testutil.js'
import type { Family } from '../../repo/familyRepository.js'
import { membershipOf, NOW_DATE, playFamily, SELF_NAME } from './family.testutil.js'
import { SELF } from './follow.testutil.js'
import { ruleError } from './mail.testutil.js'

/**
 * 보이는 이름으로 가입 신청(stored-family-names 스펙 §3.3) — 저장된 이름이 정확히 같은 패거리가 먼저이고,
 * 없을 때만 금지 문자를 지운 이름이 같은 첫 패거리(번호 순)를 찾는다.
 */

const OPEN: ClientCommand = { type: 'family:joinOpen', id: 'm1' }
const apply = (name = '낭인'): ClientCommand => ({ type: 'family:apply', id: 'm1', name })
const applied = (family = '낭인'): ServerEvent => ({
  type: 'family:result',
  result: { kind: 'applied', family },
})

/** 두목이 접속한 채로 신청한다. */
const play = (families: readonly Family[], ...commands: readonly ClientCommand[]) =>
  playFamily({ families, others: [{ _id: 'boss', name: '가람' }] }, ...commands)
type Played = Awaited<ReturnType<typeof play>>

const listReads = ({ calls }: Played) =>
  calls.filter(({ method }) => method === 'listFamilies').length

function expectApplied(h: Played, familyId: number, shown = '낭인'): void {
  expect(h.eventsTo()).toEqual([applied(shown)])
  expect(h.memberships.get(SELF)).toEqual({
    ...membershipOf(SELF, 'applicant', familyId),
    since: NOW_DATE,
  })
}

function expectRejected(h: Played, message: string): void {
  expect(h.sent).toEqual([{ to: SELF, event: ruleError(message) }])
  expect(h.memberships.size).toBe(0)
}

describe('family:apply — 저장된 이름에 금지 문자가 있음', () => {
  it('가입 목록에 보인 이름으로 신청하고 두목에게 알린다', async () => {
    const h = await play(
      [makeFamily({ name: '사악' }), makeFamily({ id: 2, name: '낭\u200B인' })],
      OPEN,
      apply(),
    )

    expect(h.eventsTo()).toEqual([
      {
        type: 'family:composing',
        step: 'join',
        families: [
          { name: '사악', boss: '가람', bossOnline: true },
          { name: '낭인', boss: '가람', bossOnline: true },
        ],
      },
      applied(),
    ])
    expect(h.memberships.get(SELF)?.familyId).toBe(2)
    expect(h.eventsTo('boss')).toEqual([
      { type: 'family:notice', notice: { kind: 'applicationReceived', name: SELF_NAME } },
    ])
  })

  it('정확히 같은 이름이 있으면 번호가 커도 그 패거리이고 목록을 읽지 않는다', async () => {
    const h = await play([makeFamily({ name: '낭\u200B인' }), makeFamily({ id: 2 })], apply())

    expectApplied(h, 2)
    expect(listReads(h)).toBe(0)
  })

  it('지운 이름이 같은 것이 둘이면 번호가 작은 쪽이고 목록은 한 번 읽는다', async () => {
    const h = await play(
      [makeFamily({ id: 3, name: '낭\u200B인' }), makeFamily({ id: 2, name: '낭인\u200D' })],
      apply(),
    )

    expectApplied(h, 2)
    expect(listReads(h)).toBe(1)
  })

  it('해체한 패거리를 건너뛰지 않는다 — 번호 순 첫 패거리의 판정을 따른다', async () => {
    const h = await play(
      [
        makeFamily({ name: '낭\u200B인', dissolved: true }),
        makeFamily({ id: 2, name: '낭인\u200D' }),
      ],
      apply(),
    )

    expectRejected(h, FAMILY_TEXT.joinDissolved)
  })

  it('찾은 패거리의 두목이 접속하지 않았으면 전과 같이 거부한다', async () => {
    const h = await play([makeFamily({ name: '낭\u200B인', bossName: '나간이' })], apply())

    expectRejected(h, FAMILY_TEXT.joinBossOffline('나간이'))
  })
})

describe('family:apply — 이름없음', () => {
  it.each([
    ['금지 문자뿐인 이름', '\u200B\u3164'],
    ['지우면 해체 표시가 되는 이름', '*해\u200B체*'],
  ])('%s은 이름없음으로 찾지 않는다', async (_label, name) => {
    const h = await play([makeFamily({ name })], apply('이름없음'))

    expectRejected(h, FAMILY_TEXT.joinNoSuchFamily)
  })

  it('저장된 이름이 실제로 이름없음이면 그 패거리다', async () => {
    const h = await play(
      [makeFamily({ name: '\u200B' }), makeFamily({ id: 2, name: '이름없음' })],
      apply('이름없음'),
    )

    expectApplied(h, 2, '이름없음')
  })
})

it('없는 이름은 전과 같은 문구로 거부한다', async () => {
  const h = await play([makeFamily({ name: '낭\u200B인' })], apply('낭'))

  expectRejected(h, FAMILY_TEXT.joinNoSuchFamily)
})
