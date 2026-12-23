import { describe, expect, it } from 'vitest'
import { HOUSE_INVITES_MAX, HOUSE_TEXT } from 'shared'
import {
  GUEST,
  GUEST_NAME,
  HOUSE_ID,
  NEIGHBOR,
  OTHER_HOUSE_ID,
  OWNER,
  changed,
  setupHouse,
} from './houseInvite.testutil.js'
import { ruleError, settle } from './mail.testutil.js'

/** 초대 핸들러의 응답과 저장(private-house-invite 스펙 §3.4). 순서와 오류는 `houseInvite.lane.test.ts`가 맡는다. */

const FULL = Array.from({ length: HOUSE_INVITES_MAX }, (_, i) => `손님${i}`)

describe('초대 — 바로 답하는 갈래', () => {
  it('번호가 없으면 거부한다', async () => {
    const h = await setupHouse()

    expect(h.invite('나래', GUEST)).toEqual(ruleError(HOUSE_TEXT.noHouse))
    expect(h.invite('', GUEST)).toEqual(ruleError(HOUSE_TEXT.noHouse))
  })

  it('사유지 방이 아니면 거부한다', async () => {
    const h = await setupHouse()
    h.moveTo(OWNER, 'hall')

    expect(h.invite(GUEST_NAME)).toEqual(ruleError(HOUSE_TEXT.notHome))
  })

  it('이름이 될 수 없는 글을 거부한다', async () => {
    const h = await setupHouse()

    expect(h.invite('가\u202e람')).toEqual(ruleError(HOUSE_TEXT.badName))
  })

  it('이름이 비면 명단을 넣은 순서로 보이고, 빈 명단은 문구로 답한다', async () => {
    const h = await setupHouse({ [HOUSE_ID]: ['나래', 'ArIn'] })

    expect(h.invite('')).toEqual({ type: 'house:inviteList', names: ['나래', 'ArIn'] })
    expect(h.invite('', NEIGHBOR)).toEqual(ruleError(HOUSE_TEXT.listEmpty))
  })

  it('라이브가 없으면 internal이다', async () => {
    const h = await setupHouse()

    expect(h.invite(GUEST_NAME, 'nobody')).toMatchObject({ code: 'internal', correlationId: 'm1' })
  })

  it('바로 답한 명령은 저장도 송신도 하지 않는다', async () => {
    const h = await setupHouse()
    h.moveTo(OWNER, 'hall')
    h.invite(GUEST_NAME)
    h.invite('나래', GUEST)
    await settle()

    expect(h.saveInvites).not.toHaveBeenCalled()
    expect(h.sent()).toEqual([])
  })
})

describe('초대 — 명단 고치기', () => {
  it('처음 넣고, 더 넣고, 뺀다. 저장한 명단이 표에 그대로 있다', async () => {
    const h = await setupHouse()

    for (const target of [GUEST_NAME, '나래', GUEST_NAME]) {
      expect(h.invite(target)).toBeUndefined()
      await settle()
    }

    expect(h.saveInvites.mock.calls).toEqual([
      [HOUSE_ID, [GUEST_NAME], expect.any(Date)],
      [HOUSE_ID, [GUEST_NAME, '나래'], expect.any(Date)],
      [HOUSE_ID, ['나래'], expect.any(Date)],
    ])
    expect(h.directory.invitesOf(HOUSE_ID)).toEqual(['나래'])
    expect(h.sent()).toEqual([
      [OWNER, changed(GUEST_NAME, 'first')],
      [OWNER, changed('나래', 'added')],
      [OWNER, changed(GUEST_NAME, 'removed')],
    ])
  })

  it('영문 이름을 넣은 글자로 두고, 대소문자만 다른 이름으로 뺀다', async () => {
    const h = await setupHouse()

    h.invite('ArIn')
    await settle()
    expect(h.directory.invitesOf(HOUSE_ID)).toEqual(['ArIn'])
    expect(h.directory.isInvited(HOUSE_ID, 'arin')).toBe(true)

    h.invite('arin')
    await settle()
    expect(h.directory.invitesOf(HOUSE_ID)).toEqual([])
    expect(h.sent()).toEqual([
      [OWNER, changed('ArIn', 'first')],
      [OWNER, changed('ArIn', 'removed')],
    ])
  })

  it('없는 캐릭터의 이름도 넣는다', async () => {
    const h = await setupHouse()

    h.invite('없는사람')
    await settle()

    expect(h.directory.invitesOf(HOUSE_ID)).toEqual(['없는사람'])
  })

  it('남의 집에서 고쳐도 자기 번호의 명단만 바뀐다', async () => {
    const h = await setupHouse({ [OTHER_HOUSE_ID]: ['나래'] })
    h.moveTo(OWNER, 'otherHome')

    h.invite('나래')
    await settle()

    expect(h.directory.invitesOf(HOUSE_ID)).toEqual(['나래'])
    expect(h.directory.invitesOf(OTHER_HOUSE_ID)).toEqual(['나래'])
    expect(h.saveInvites.mock.calls.map(([houseId]) => houseId)).toEqual([HOUSE_ID])
    expect(h.sent()).toEqual([[OWNER, changed('나래', 'first')]])
  })

  it('열 명이 있으면 넣지 않는다', async () => {
    const h = await setupHouse({ [HOUSE_ID]: FULL })

    h.invite(GUEST_NAME)
    await settle()

    expect(h.sent()).toEqual([[OWNER, ruleError(HOUSE_TEXT.full)]])
    expect(h.saveInvites).not.toHaveBeenCalled()
  })

  it('접속 중인 초대받은 사람에게 넣을 때도 뺄 때도 아무것도 보내지 않는다', async () => {
    const h = await setupHouse()
    expect(h.registry.get(GUEST)?.character.name).toBe(GUEST_NAME)

    h.invite(GUEST_NAME)
    await settle()
    h.invite(GUEST_NAME)
    await settle()

    expect(h.sent().map(([id]) => id)).toEqual([OWNER, OWNER])
  })
})

describe('초대 — 이름 규칙보다 먼저 저장된 이름', () => {
  const STORED = '나\u202e래'

  it('명단을 보낼 때만 금지 문자를 지운다', async () => {
    const h = await setupHouse({ [HOUSE_ID]: [STORED, '\u202e'] })

    expect(h.invite('')).toEqual({ type: 'house:inviteList', names: ['나래', '누군가'] })
  })

  it('다른 이름을 고쳐도 저장된 글자를 바꾸지 않는다', async () => {
    const h = await setupHouse({ [HOUSE_ID]: [STORED] })

    h.invite(GUEST_NAME)
    await settle()

    expect(h.saveInvites.mock.calls[0]?.[1]).toEqual([STORED, GUEST_NAME])
    expect(h.directory.invitesOf(HOUSE_ID)).toEqual([STORED, GUEST_NAME])
  })
})
