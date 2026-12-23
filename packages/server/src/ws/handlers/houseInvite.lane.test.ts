import { describe, expect, it } from 'vitest'
import { HOUSE_INVITES_MAX, HOUSE_TEXT } from 'shared'
import { BANK_LANE_MAX_QUEUED } from '../../bank/bankLane.js'
import {
  GUEST_NAME,
  HOUSE_ID,
  NEIGHBOR,
  OTHER_HOUSE_ID,
  OWNER,
  SPOUSE,
  changed,
  setupHouse,
} from './houseInvite.testutil.js'
import { ruleError, settle } from './mail.testutil.js'

/** 초대 핸들러의 번호별 순서·포화·오류·세션 종료(private-house-invite 스펙 §3.4). */

const guests = (count: number) => Array.from({ length: count }, (_, i) => `손님${i}`)

describe('초대 — 번호별 순서', () => {
  it('같은 번호의 두 사람이 함께 넣어도 둘 다 남는다', async () => {
    const h = await setupHouse()
    const { release } = h.holdSave()

    h.invite('나래', OWNER)
    h.invite('다솜', SPOUSE)
    await settle()
    expect(h.saveInvites).toHaveBeenCalledTimes(1)
    release()
    await settle()

    expect(h.saveInvites.mock.lastCall?.[1]).toEqual(['나래', '다솜'])
    expect(h.directory.invitesOf(HOUSE_ID)).toEqual(['나래', '다솜'])
    expect(h.sent()).toEqual([
      [OWNER, changed('나래', 'first')],
      [SPOUSE, changed('다솜', 'added')],
    ])
  })

  it('아홉 명일 때 함께 넣으면 한 사람만 들어가고 열 명을 넘지 않는다', async () => {
    const h = await setupHouse({ [HOUSE_ID]: guests(HOUSE_INVITES_MAX - 1) })

    h.invite('나래', OWNER)
    h.invite('다솜', SPOUSE)
    await settle()

    expect(h.directory.invitesOf(HOUSE_ID)).toEqual([...guests(HOUSE_INVITES_MAX - 1), '나래'])
    expect(h.sent()).toEqual([
      [OWNER, changed('나래', 'added')],
      [SPOUSE, ruleError(HOUSE_TEXT.full)],
    ])
  })

  it('명단이 찬 동안에도 앞의 빼기를 기다려 판정한다', async () => {
    const h = await setupHouse({ [HOUSE_ID]: guests(HOUSE_INVITES_MAX) })
    const { release } = h.holdSave()

    expect(h.invite('손님0')).toBeUndefined()
    expect(h.invite('나래')).toBeUndefined()
    release()
    await settle()

    expect(h.directory.invitesOf(HOUSE_ID)).toEqual([...guests(HOUSE_INVITES_MAX).slice(1), '나래'])
  })

  it('다른 번호는 서로 기다리지 않는다', async () => {
    const h = await setupHouse()
    const { release } = h.holdSave()

    h.invite('나래', OWNER)
    h.invite('나래', NEIGHBOR)
    await settle()

    expect(h.directory.invitesOf(HOUSE_ID)).toEqual([])
    expect(h.directory.invitesOf(OTHER_HOUSE_ID)).toEqual(['나래'])
    release()
    await settle()
  })

  it('가득 차면 포트 문구로 거부하고, 명단 보기는 기다리지 않는다', async () => {
    const h = await setupHouse({ [HOUSE_ID]: ['나래'] })
    const { release } = h.holdSave()
    for (let i = 0; i < 1 + BANK_LANE_MAX_QUEUED; i += 1) {
      expect(h.invite(`손님${i}`)).toBeUndefined()
    }

    expect(h.invite('다솜', SPOUSE, 'full')).toEqual(
      ruleError('초대 명단을 고치고 있습니다. 잠시 후 다시 하세요.', 'full'),
    )
    expect(h.invite('')).toEqual({ type: 'house:inviteList', names: ['나래'] })
    release()
    await settle()

    expect(h.directory.invitesOf(HOUSE_ID)).toEqual(['나래', ...guests(1 + BANK_LANE_MAX_QUEUED)])
  })
})

describe('초대 — 차례에 다시 판정한다', () => {
  it('기다리는 사이 집을 나왔으면 거부한다', async () => {
    const h = await setupHouse()
    const { release } = h.holdSave()
    h.invite('나래', SPOUSE)
    h.invite('다솜')

    h.moveTo(OWNER, 'hall')
    release()
    await settle()

    expect(h.directory.invitesOf(HOUSE_ID)).toEqual(['나래'])
    expect(h.sent()).toContainEqual([OWNER, ruleError(HOUSE_TEXT.notHome)])
  })

  it('기다리는 사이 번호를 잃었으면 거부한다', async () => {
    const h = await setupHouse()
    const { release } = h.holdSave()
    h.invite('나래', SPOUSE)
    h.invite('다솜')

    await h.reassign(OWNER, null)
    release()
    await settle()

    expect(h.directory.invitesOf(HOUSE_ID)).toEqual(['나래'])
    expect(h.sent()).toContainEqual([OWNER, ruleError(HOUSE_TEXT.noHouse)])
  })

  it('기다리는 사이 번호가 바뀌면 새 번호의 차례에서 고쳐 그 집의 변경을 잃지 않는다', async () => {
    const h = await setupHouse()
    const old = h.holdSave()
    h.invite('나래', SPOUSE)
    h.invite('다솜')
    const next = h.holdSave()
    h.invite('라온', NEIGHBOR)
    await h.reassign(OWNER, OTHER_HOUSE_ID)

    old.release()
    await settle()
    // 6번 집의 저장이 끝나지 않았으므로 옮겨 온 명령도 기다린다.
    expect(h.saveInvites).toHaveBeenCalledTimes(2)
    next.release()
    await settle()

    expect(h.directory.invitesOf(HOUSE_ID)).toEqual(['나래'])
    expect(h.directory.invitesOf(OTHER_HOUSE_ID)).toEqual(['라온', '다솜'])
    expect(h.sent()).toContainEqual([OWNER, changed('다솜', 'added')])
  })

  it('옮겨 갈 번호의 차례가 가득 찼으면 본인에게 포트 문구를 보낸다', async () => {
    const h = await setupHouse()
    const old = h.holdSave()
    h.invite('나래', SPOUSE)
    h.invite('다솜')
    const next = h.holdSave()
    for (const target of guests(1 + BANK_LANE_MAX_QUEUED)) h.invite(target, NEIGHBOR)
    await h.reassign(OWNER, OTHER_HOUSE_ID)

    old.release()
    await settle()

    expect(h.sent()).toContainEqual([OWNER, ruleError(HOUSE_TEXT.busy)])
    next.release()
    await settle()
    expect(h.directory.invitesOf(OTHER_HOUSE_ID)).toEqual(guests(1 + BANK_LANE_MAX_QUEUED))
  })
})

describe('초대 — 저장', () => {
  it('저장이 끝나기 전에는 표를 바꾸지 않고 답하지 않는다', async () => {
    const h = await setupHouse()
    const { release } = h.holdSave()

    h.invite(GUEST_NAME)
    await settle()
    expect(h.directory.invitesOf(HOUSE_ID)).toEqual([])
    expect(h.sent()).toEqual([])

    release()
    await settle()
    expect(h.directory.invitesOf(HOUSE_ID)).toEqual([GUEST_NAME])
  })

  it('저장이 실패하면 internal로 답하고 명단은 그대로며, 이름을 로그에 남기지 않는다', async () => {
    const h = await setupHouse({ [HOUSE_ID]: ['나래'] })
    const { fail } = h.holdSave()
    const err = new Error('저장 실패')

    h.invite(GUEST_NAME)
    fail(err)
    await settle()

    expect(h.directory.invitesOf(HOUSE_ID)).toEqual(['나래'])
    expect(h.sent()).toEqual([
      [
        OWNER,
        {
          type: 'error',
          code: 'internal',
          message: '초대 명단을 처리할 수 없습니다',
          correlationId: 'm1',
        },
      ],
    ])
    expect(h.logger.error.mock.calls).toEqual([
      [{ err, characterId: OWNER, houseId: HOUSE_ID }, expect.any(String)],
    ])
    expect(JSON.stringify(h.logger.error.mock.calls)).not.toContain(GUEST_NAME)
  })

  it('실패한 뒤의 명령은 이어서 처리한다', async () => {
    const h = await setupHouse()
    const { fail } = h.holdSave()

    h.invite(GUEST_NAME)
    h.invite('나래')
    fail(new Error('저장 실패'))
    await settle()

    expect(h.directory.invitesOf(HOUSE_ID)).toEqual(['나래'])
  })
})

describe('초대 — 세션 종료', () => {
  it('저장을 기다리는 사이 끝났으면 답하지 않고 명단은 바뀐다', async () => {
    const h = await setupHouse()
    const { release } = h.holdSave()

    h.invite(GUEST_NAME)
    h.registry.remove(OWNER)
    release()
    await settle()

    expect(h.sent()).toEqual([])
    expect(h.directory.invitesOf(HOUSE_ID)).toEqual([GUEST_NAME])
  })

  it('저장이 실패하기 전에 끝났으면 로그만 남긴다', async () => {
    const h = await setupHouse()
    const { fail } = h.holdSave()

    h.invite(GUEST_NAME)
    h.registry.remove(OWNER)
    fail(new Error('저장 실패'))
    await settle()

    expect(h.sent()).toEqual([])
    expect(h.logger.error).toHaveBeenCalledTimes(1)
  })

  it('차례가 오기 전에 끝났으면 아무것도 하지 않는다', async () => {
    const h = await setupHouse()
    const { release } = h.holdSave()
    h.invite('나래', SPOUSE)
    h.invite(GUEST_NAME)

    h.registry.remove(OWNER)
    release()
    await settle()

    expect(h.saveInvites).toHaveBeenCalledTimes(1)
    expect(h.directory.invitesOf(HOUSE_ID)).toEqual(['나래'])
    expect(h.sent()).toEqual([[SPOUSE, changed('나래', 'first')]])
  })
})
