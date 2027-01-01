import { describe, it, expect, vi } from 'vitest'
import type { Account } from 'shared'
import { BANK_LANE_MAX_QUEUED } from '../../bank/bankLane.js'
import { createAdminStore } from '../../admin/adminStore.js'
import { assembleAdminDeps } from '../adminDeps.js'
import {
  broadcastCommand,
  fakeAdminStore,
  setupAdmin,
  type AdminHarness,
  type AdminSetupOptions,
} from './admin.testutil.js'
import { echoHandler } from './echo.js'
import { CHAR_ID, KIM_ID, actor, ruleError, settle } from './mail.testutil.js'

/** 관리 명령 `admin:run`의 권한·기록·방송(essential-admin-commands 스펙 §3.2·§3.3). */

const TEXT = '잠시 뒤 서버를 다시 띄웁니다.'
const LINE = `${TEXT} *방송`
const NEED_TEXT = '무얼 방송합니까?'

const announcement = (text: string) => ({
  type: 'chat:notice',
  notice: { kind: 'announcement', text },
})
const internalError = (correlationId?: string) => ({
  type: 'error',
  code: 'internal',
  message: '명령을 처리할 수 없습니다',
  ...(correlationId === undefined ? {} : { correlationId }),
})

/** 없는 명령의 답 — 같은 줄을 지금의 `debug:echo`에 넣은 결과다. */
function unknownCommandAnswer(line: string, id?: string) {
  const command = { type: 'debug:echo' as const, text: line, ...(id === undefined ? {} : { id }) }
  return echoHandler(command, actor)
}

function auditLine(level: 'info' | 'warn', result: string, over: object = {}) {
  const fields = {
    event: 'admin.command',
    accountId: 'acc-1',
    characterId: CHAR_ID,
    characterName: '철수',
    line: LINE,
    result,
    ...over,
  }
  return { level, fields }
}

/** 방송 한 번을 끝까지 돌린다. */
async function run(options: AdminSetupOptions, text = TEXT, id?: string): Promise<AdminHarness> {
  const h = setupAdmin(options)
  expect(h.run(broadcastCommand(text, id))).toBeUndefined()
  await settle()
  return h
}

/** 레인의 첫 차례를 붙잡는다. 돌려받은 함수를 부르면 놓아준다. */
function holdLane(h: AdminHarness): () => void {
  let release = (): void => undefined
  h.deps.lane.submit(CHAR_ID, () => new Promise<void>((resolve) => (release = resolve)))
  return () => release()
}

describe('관리 명령 — 역할', () => {
  it.each<Account['role']>(['player', 'builder'])('%s는 막힌다', async (role) => {
    const h = await run({ role, others: [{ _id: KIM_ID, name: 'Kim' }] })

    expect(h.sent()).toEqual([{ id: CHAR_ID, event: unknownCommandAnswer(LINE) }])
    expect(h.audit()).toEqual([auditLine('warn', 'forbidden')])
    expect(h.logger.error).not.toHaveBeenCalled()
  })

  it.each<Account['role']>(['dm', 'admin'])('%s은 지난다', async (role) => {
    const h = await run({ role })

    expect(h.sent()).toEqual([{ id: CHAR_ID, event: announcement(TEXT) }])
    expect(h.audit()).toEqual([auditLine('info', 'ok')])
  })

  it('계정을 명령마다 다시 읽어, 역할을 거둔 다음 명령은 막힌다', async () => {
    const h = await run({ role: 'dm' })
    h.store.findAccount.mockResolvedValue({ role: 'player', status: 'active' })

    h.run(broadcastCommand(TEXT))
    await settle()

    expect(h.store.findAccount.mock.calls).toEqual([['acc-1'], ['acc-1']])
    expect(h.sent()).toEqual([
      { id: CHAR_ID, event: announcement(TEXT) },
      { id: CHAR_ID, event: unknownCommandAnswer(LINE) },
    ])
  })

  it('직업이 DM이어도 계정의 역할이 낮으면 막힌다', async () => {
    const h = setupAdmin({ role: 'player', live: false, others: [{ _id: CHAR_ID, class: 12 }] })

    h.run(broadcastCommand(TEXT))
    await settle()

    expect(h.sent()).toEqual([{ id: CHAR_ID, event: unknownCommandAnswer(LINE) }])
  })
})

describe('관리 명령 — 권한 없는 답', () => {
  it.each([
    ['id 없음', undefined],
    ['id 있음', 'cmd-1'],
    ['빈 id', ''],
  ])('없는 명령의 답과 같다 — %s', async (_name, id) => {
    const h = await run({ role: 'player' }, TEXT, id)

    expect(h.sent()).toEqual([{ id: CHAR_ID, event: unknownCommandAnswer(LINE, id) }])
  })

  it('내용이 빈 방송도 거부 문구가 아니라 같은 답이다', async () => {
    const h = await run({ role: 'builder' }, '', 'cmd-1')

    expect(h.sent()).toEqual([{ id: CHAR_ID, event: unknownCommandAnswer(' *방송', 'cmd-1') }])
    expect(h.audit()).toEqual([auditLine('warn', 'forbidden', { line: ' *방송' })])
  })
})

describe('관리 명령 — 방송', () => {
  it('보낸 사람과 잡담듣기를 끈 사람을 포함해 모두 한 번씩 받는다', async () => {
    const h = await run({
      others: [
        { _id: KIM_ID, name: 'Kim', noBroadcast: true },
        { _id: 'char-3', name: '영희' },
      ],
    })

    const event = announcement(TEXT)
    expect(h.sent()).toEqual([
      { id: CHAR_ID, event },
      { id: KIM_ID, event },
      { id: 'char-3', event },
    ])
  })

  it('앞뒤 공백을 떼고 제어 문자를 정리한다', async () => {
    const h = await run({}, '  점검\n\u202e합니다\u0007 ')

    expect(h.sent()).toEqual([{ id: CHAR_ID, event: announcement('점검 합니다') }])
  })

  it.each([
    ['빈 글', ''],
    ['공백만', '   '],
    ['제어 문자와 보이지 않는 문자만', '\n\u200b\u0007'],
  ])('정리한 뒤 비면 본인에게만 거부한다 — %s', async (_name, text) => {
    const h = await run({ others: [{ _id: KIM_ID, name: 'Kim' }] }, text, 'cmd-1')

    expect(h.sent()).toEqual([{ id: CHAR_ID, event: ruleError(NEED_TEXT, 'cmd-1') }])
    expect(h.audit()).toEqual([auditLine('info', 'rejected', { line: `${text} *방송` })])
  })

  it('한 사람에게 보내다 던져도 나머지가 받고 기록은 ok다', async () => {
    const h = setupAdmin({ others: [{ _id: KIM_ID, name: 'Kim' }] })
    h.sendToCharacter.mockImplementationOnce(() => {
      throw new Error('송신 실패')
    })

    h.run(broadcastCommand(TEXT))
    await settle()

    expect(h.sent().map(({ id }) => id)).toEqual([CHAR_ID, KIM_ID])
    expect(h.audit()).toEqual([auditLine('info', 'ok')])
  })
})

describe('관리 명령 — 실패', () => {
  it.each([
    ['거부', () => Promise.reject(new Error('저장소 끊김'))],
    [
      '동기 예외',
      () => {
        throw new Error('저장소 끊김')
      },
    ],
    ['문서 없음', () => Promise.resolve(null)],
  ])('계정을 읽지 못하면 권한 없음이 아니라 error{internal}이다 — %s', async (_name, read) => {
    const h = setupAdmin({ others: [{ _id: KIM_ID, name: 'Kim' }] })
    h.store.findAccount.mockImplementationOnce(read)

    h.run(broadcastCommand(TEXT, 'cmd-1'))
    await settle()

    expect(h.sent()).toEqual([{ id: CHAR_ID, event: internalError('cmd-1') }])
    expect(h.audit()).toEqual([auditLine('info', 'failed')])
    // 원인은 오류 로그에 남긴다. 친 줄과 계정 id는 싣지 않는다.
    expect(h.logger.error).toHaveBeenCalledExactlyOnceWith(
      { err: expect.any(Error) as Error, characterId: CHAR_ID, type: 'admin:run' },
      expect.not.stringContaining('acc-1'),
    )
  })

  it('명령을 처리하다 던진 것도 권한 없음으로 삼키지 않는다', async () => {
    const h = setupAdmin()
    vi.spyOn(h.registry, 'list').mockImplementationOnce(() => {
      throw new Error('목록 실패')
    })

    h.run(broadcastCommand(TEXT))
    await settle()

    expect(h.sent()).toEqual([{ id: CHAR_ID, event: internalError() }])
    expect(h.audit()).toEqual([auditLine('info', 'failed')])
  })

  it('레인이 가득 차면 권한 없는 답을 바로 주고 failed로 기록한다', async () => {
    const h = setupAdmin()
    for (let i = 0; i < 1 + BANK_LANE_MAX_QUEUED; i += 1) {
      expect(h.run(broadcastCommand(TEXT))).toBeUndefined()
    }

    expect(h.run(broadcastCommand(TEXT, 'full'))).toEqual(unknownCommandAnswer(LINE, 'full'))
    expect(h.audit()).toEqual([auditLine('info', 'failed')])
    await settle()

    expect(h.store.findAccount).toHaveBeenCalledTimes(1 + BANK_LANE_MAX_QUEUED)
    expect(h.audit()).toHaveLength(2 + BANK_LANE_MAX_QUEUED)
  })

  it('차례가 왔을 때 이미 나갔으면 계정도 읽지 않고 failed로 기록한다', async () => {
    const h = setupAdmin({ others: [{ _id: KIM_ID, name: 'Kim' }] })
    const release = holdLane(h)
    expect(h.run(broadcastCommand(TEXT))).toBeUndefined()

    h.registry.remove(CHAR_ID)
    release()
    await settle()

    expect(h.store.findAccount).not.toHaveBeenCalled()
    expect(h.sent()).toEqual([])
    expect(h.audit()).toEqual([auditLine('info', 'failed')])
  })

  it('칠 때 이미 라이브가 없으면 권한 없는 답을 주고 이름 없이 기록한다', async () => {
    const h = setupAdmin({ live: false })

    expect(h.run(broadcastCommand(TEXT, 'cmd-1'))).toEqual(unknownCommandAnswer(LINE, 'cmd-1'))
    await settle()

    expect(h.store.findAccount).not.toHaveBeenCalled()
    expect(h.sent()).toEqual([])
    expect(h.audit()).toEqual([auditLine('info', 'failed', { characterName: null })])
  })
})

describe('관리 명령 — 기록', () => {
  it.each([
    { name: 'ok', options: {}, text: TEXT, answer: announcement(TEXT) },
    { name: 'rejected', options: {}, text: '', answer: ruleError(NEED_TEXT, 'cmd-1') },
    {
      name: 'forbidden',
      options: { role: 'player' as const },
      text: TEXT,
      answer: unknownCommandAnswer(LINE, 'cmd-1'),
    },
  ])('로거가 던져도 답은 나간다 — $name', async ({ options, text, answer }) => {
    const h = setupAdmin(options)
    const fail = () => {
      throw new Error('로거 실패')
    }
    h.store.auditLogger.info.mockImplementation(fail)
    h.store.auditLogger.warn.mockImplementation(fail)

    h.run(broadcastCommand(text, 'cmd-1'))
    await settle()

    expect(h.sent()).toEqual([{ id: CHAR_ID, event: answer }])
    expect(h.audit()).toHaveLength(1)
    expect(h.logger.error).not.toHaveBeenCalled()
  })

  it('답을 보내다 던져도 기록은 한 줄 그대로다', async () => {
    const h = setupAdmin({ role: 'player' })
    h.sendToCharacter.mockImplementationOnce(() => {
      throw new Error('송신 실패')
    })

    h.run(broadcastCommand(TEXT))
    await settle()

    expect(h.audit()).toEqual([auditLine('warn', 'forbidden')])
  })
})

describe('관리 명령 — 묶음', () => {
  it('저장소가 없으면 묶음이 없고, 묶음마다 레인이 따로다', () => {
    const h = setupAdmin()
    const castDeps = {
      liveRegistry: h.registry,
      sendToCharacter: h.sendToCharacter,
      logger: h.logger,
    }

    expect(assembleAdminDeps(castDeps, undefined)).toBeUndefined()
    expect(assembleAdminDeps(castDeps, fakeAdminStore())?.lane).not.toBe(h.deps.lane)
  })

  it('계정에서 역할과 상태만 꺼내고 이메일은 넘기지 않는다', async () => {
    const account: Account = {
      _id: 'acc-1',
      role: 'dm',
      status: 'active',
      email: 'dm@example.com',
      createdAt: new Date(0),
    }
    const findById = vi.fn((id: string) => Promise.resolve(id === 'acc-1' ? account : null))
    const store = createAdminStore({ findById }, { info: vi.fn(), warn: vi.fn() })

    expect(await store.findAccount('acc-1')).toEqual({ role: 'dm', status: 'active' })
    expect(await store.findAccount('acc-9')).toBeNull()
  })
})
