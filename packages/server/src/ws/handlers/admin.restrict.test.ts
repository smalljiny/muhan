import { describe, it, expect, vi } from 'vitest'
import type { Account } from 'shared'
import { createAdminStore } from '../../admin/adminStore.js'
import {
  adminTarget,
  restrictCommand,
  setupAdmin,
  type AdminHarness,
  type AdminSetupOptions,
} from './admin.testutil.js'
import { echoHandler } from './echo.js'
import { CHAR_ID, KIM_ID, actor, ruleError, settle } from './mail.testutil.js'

/** `*제한`의 판정과 차례(essential-admin-commands 스펙 §3.5). 접속을 끊는 일은 `adminSessions.test.ts`가 본다. */

const SYNTAX = '문법: <사용자> [해제] *제한'
const NOT_FOUND = '그런 사용자는 없습니다.'
const SELF = '자신은 제한할 수 없습니다.'
const OUTRANKED = '그 사용자는 제한할 수 없습니다.'
const ALREADY = '이미 제한된 사용자입니다.'
const NOT_RESTRICTED = '제한된 사용자가 아닙니다.'

const BAN = ['Kim']
const RELEASE = ['Kim', '해제']
const banned = adminTarget({ status: 'banned' })

const restricted = (released: boolean, name = 'Kim') => ({
  type: 'admin:result',
  kind: 'restricted',
  name,
  released,
})
const toSelf = (event: unknown) => [{ id: CHAR_ID, event }]

async function run(
  args: readonly string[],
  options: AdminSetupOptions = {},
  prepare: (h: AdminHarness) => void = () => undefined,
): Promise<AdminHarness> {
  const h = setupAdmin(options)
  prepare(h)
  expect(h.run(restrictCommand(args, 'cmd-1'))).toBeUndefined()
  await settle()
  return h
}

/** 기록은 한 줄이고 대상을 따로 싣지 않는다. */
function expectAudit(
  h: AdminHarness,
  args: readonly string[],
  result: string,
  level: 'info' | 'warn' = 'info',
) {
  const fields = {
    event: 'admin.command',
    accountId: 'acc-1',
    characterId: CHAR_ID,
    characterName: '철수',
    line: [...args, '*제한'].join(' '),
    result,
  }
  expect(h.audit()).toEqual([{ level, fields }])
}

function expectRejected(h: AdminHarness, args: readonly string[], message: string) {
  expect(h.sent()).toEqual(toSelf(ruleError(message, 'cmd-1')))
  expectAudit(h, args, 'rejected')
  expect(h.store.setStatus).not.toHaveBeenCalled()
  expect(h.sessions.disconnect).not.toHaveBeenCalled()
}

describe('*제한 — 거부', () => {
  it.each([
    ['단어가 없다', []],
    ['단어가 셋이다', ['Kim', '해제', '해제']],
    ['둘째 단어가 해제가 아니다', ['Kim', '풀기']],
    ['해제를 줄여 썼다', ['Kim', '해']],
  ])('문법 — %s', async (_name, args) => {
    const h = await run(args, { target: adminTarget() })

    expectRejected(h, args, SYNTAX)
    expect(h.store.findTarget).not.toHaveBeenCalled()
  })

  it.each([[BAN], [RELEASE]])('그런 캐릭터가 없다 — %j', async (args) => {
    const h = await run(args)

    expectRejected(h, args, NOT_FOUND)
    expect(h.store.findTarget.mock.calls).toEqual([['Kim']])
  })

  it.each([[BAN], [RELEASE]])('자기 계정이다(다른 캐릭터의 이름) — %j', async (args) => {
    const h = await run(args, { role: 'admin', target: adminTarget({ accountId: 'acc-1' }) })

    expectRejected(h, args, SELF)
  })

  it('자기 계정은 역할과 상태보다 먼저 본다', async () => {
    const target = adminTarget({ accountId: 'acc-1', role: 'dm', status: 'banned' })

    expectRejected(await run(BAN, { role: 'dm', target }), BAN, SELF)
  })

  it.each<[Account['role'], Account['role']]>([
    ['dm', 'dm'],
    ['dm', 'admin'],
    ['admin', 'admin'],
  ])('역할이 같거나 높다 — %s가 %s를', async (role, targetRole) => {
    const active = adminTarget({ role: targetRole })
    const held = adminTarget({ role: targetRole, status: 'banned' })

    expectRejected(await run(BAN, { role, target: active }), BAN, OUTRANKED)
    // 상태보다 먼저 본다. 풀 때도 같다.
    expectRejected(await run(BAN, { role, target: held, connected: true }), BAN, OUTRANKED)
    expectRejected(await run(RELEASE, { role, target: held }), RELEASE, OUTRANKED)
    expectRejected(await run(RELEASE, { role, target: active }), RELEASE, OUTRANKED)
  })

  it('이미 막힌 계정이고 남은 접속도 없다', async () => {
    const h = await run(BAN, { target: banned })

    expectRejected(h, BAN, ALREADY)
    expect(h.sessions.isConnected.mock.calls).toEqual([['acc-kim']])
  })

  it.each([false, true])('막히지 않은 계정을 풀려 한다 — 접속 %s', async (connected) => {
    const h = await run(RELEASE, { target: adminTarget(), connected })

    expectRejected(h, RELEASE, NOT_RESTRICTED)
  })

  it.each([[[]], [BAN], [RELEASE]])(
    '권한이 없으면 문구 대신 없는 명령의 답을 주고 대상을 찾지 않는다 — %j',
    async (args) => {
      const h = await run(args, { role: 'builder', target: adminTarget() })

      const line = [...args, '*제한'].join(' ')
      const echo = echoHandler({ type: 'debug:echo', text: line, id: 'cmd-1' }, actor)
      expect(h.sent()).toEqual(toSelf(echo))
      expectAudit(h, args, 'forbidden', 'warn')
      expect(h.store.findTarget).not.toHaveBeenCalled()
      expect(h.store.setStatus).not.toHaveBeenCalled()
      expect(h.sessions.disconnect).not.toHaveBeenCalled()
    },
  )
})

describe('*제한 — 막기', () => {
  it.each([true, false])(
    '상태를 저장하고 끊은 뒤 친 사람에게만 저장된 이름으로 답한다 — 접속 %s',
    async (connected) => {
      const others = [{ _id: KIM_ID, name: 'Kim' }]
      const h = await run(['kim'], { target: adminTarget(), connected, others })

      expect(h.store.findTarget.mock.calls).toEqual([['kim']])
      expect(h.store.setStatus.mock.calls).toEqual([['acc-kim', 'banned']])
      expect(h.sessions.disconnect.mock.calls).toEqual([['acc-kim']])
      expect(h.sent()).toEqual(toSelf(restricted(false)))
      expectAudit(h, ['kim'], 'ok')
    },
  )

  it('admin은 dm을 막는다', async () => {
    const h = await run(BAN, { role: 'admin', target: adminTarget({ role: 'dm' }) })

    expect(h.store.setStatus.mock.calls).toEqual([['acc-kim', 'banned']])
  })

  it('저장이 끝나기 전에는 끊지도 답하지도 기록하지도 않는다', async () => {
    let saved = (): void => undefined
    const h = await run(BAN, { target: adminTarget(), connected: true }, ({ store }) => {
      store.setStatus.mockReturnValueOnce(new Promise<void>((resolve) => (saved = resolve)))
    })

    expect(h.store.setStatus).toHaveBeenCalledOnce()
    expect(h.sessions.disconnect).not.toHaveBeenCalled()
    expect(h.sent()).toEqual([])
    expect(h.audit()).toEqual([])

    saved()
    await settle()

    expect(h.sessions.disconnect.mock.calls).toEqual([['acc-kim']])
    expect(h.sent()).toEqual(toSelf(restricted(false)))
  })

  it('이미 막힌 계정에 접속이 남았으면 다시 저장하지 않고 끊고 같은 답을 준다', async () => {
    const h = await run(BAN, { target: banned, connected: true })

    expect(h.store.setStatus).not.toHaveBeenCalled()
    expect(h.sessions.disconnect.mock.calls).toEqual([['acc-kim']])
    expect(h.sent()).toEqual(toSelf(restricted(false)))
    expectAudit(h, BAN, 'ok')
  })
})

describe('*제한 — 풀기', () => {
  it.each([true, false])('막힌 계정을 풀고 접속은 끊지 않는다 — 접속 %s', async (connected) => {
    const h = await run(RELEASE, { target: banned, connected })

    expect(h.store.setStatus.mock.calls).toEqual([['acc-kim', 'active']])
    expect(h.sessions.disconnect).not.toHaveBeenCalled()
    expect(h.sent()).toEqual(toSelf(restricted(true)))
    expectAudit(h, RELEASE, 'ok')
  })
})

describe('*제한 — 저장소 실패', () => {
  const internal = {
    type: 'error',
    code: 'internal',
    message: '명령을 처리할 수 없습니다',
    correlationId: 'cmd-1',
  }

  it.each([
    ['막는 저장이', BAN, adminTarget(), 'setStatus' as const],
    ['푸는 저장이', RELEASE, banned, 'setStatus' as const],
    ['상대 찾기가', BAN, adminTarget(), 'findTarget' as const],
  ])('%s 실패하면 아무도 끊지 않고 failed다', async (_name, args, target, method) => {
    const h = await run(args, { target, connected: true }, ({ store }) => {
      store[method].mockRejectedValueOnce(new Error('저장소 끊김'))
    })

    expect(h.sessions.disconnect).not.toHaveBeenCalled()
    expect(h.sent()).toEqual(toSelf(internal))
    expectAudit(h, args, 'failed')
  })
})

describe('createAdminStore — 상대 찾기와 상태 쓰기', () => {
  const account: Account = {
    _id: 'acc-kim',
    role: 'dm',
    status: 'banned',
    email: 'kim@example.com',
    createdAt: new Date(0),
  }
  const ref = { _id: KIM_ID, name: 'Kim', accountId: 'acc-kim' }

  function setup(found: typeof ref | null = ref, owner: Account | null = account) {
    const findById = vi.fn(() => Promise.resolve(owner))
    const setStatus = vi.fn(() => Promise.resolve())
    const findAccountRefByName = vi.fn(() => Promise.resolve(found))
    const store = createAdminStore(
      { findById, setStatus },
      { findAccountRefByName },
      { info: vi.fn(), warn: vi.fn() },
    )
    return { store, findById, setStatus, findAccountRefByName }
  }

  it('저장된 이름과 계정 id, 역할, 상태만 준다', async () => {
    const h = setup()

    expect(await h.store.findTarget('kim')).toStrictEqual(
      adminTarget({ role: 'dm', status: 'banned' }),
    )
    expect(h.findAccountRefByName.mock.calls).toEqual([['kim']])
    expect(h.findById.mock.calls).toEqual([['acc-kim']])
  })

  it('캐릭터가 없으면 null이고 계정을 읽지 않는다', async () => {
    const h = setup(null)

    expect(await h.store.findTarget('없음')).toBeNull()
    expect(h.findById).not.toHaveBeenCalled()
  })

  it('캐릭터는 있는데 계정 문서가 없으면 없는 사용자로 답하지 않고 던진다', async () => {
    await expect(setup(ref, null).store.findTarget('Kim')).rejects.toThrow()
  })

  it('상태를 계정 저장소에 쓰고, 역할을 쓰는 길은 없다', async () => {
    const h = setup()

    await h.store.setStatus('acc-kim', 'banned')

    expect(h.setStatus.mock.calls).toEqual([['acc-kim', 'banned']])
    expect(Object.keys(h.store).sort()).toEqual([
      'auditLogger',
      'findAccount',
      'findTarget',
      'setStatus',
    ])
  })
})
