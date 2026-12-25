import { describe, it, expect, vi } from 'vitest'
import type { CharacterSummary, ServerEvent } from 'shared'
import type { SessionAuthPort } from '../../auth/sessionAuthPort.js'
import {
  ConnectionState,
  CREATE_CONFIRM_VALUE,
  CREATE_PROMPT_IDS,
  stateHandlers,
  type CreateProgress,
  type FsmContext,
  type SessionContext,
} from './sessionFsm.js'

/**
 * 새 캐릭터 이름의 이어진 결합 문자(stacked-marks-limit 스펙 §3.2) — 셋까지 받고 넷부터 거부한다. 결합 문자는
 * 이스케이프로 적는다.
 */

const NAME_STEP: CreateProgress = { step: 'name', collected: {} }
const stacked = (marks: number): string => `가${'\u0301'.repeat(marks)}람`

/** 이름 단계나 확인 단계에 선 생성 대화. `reply`는 지금 단계의 prompt에 답한다. */
function openCreate(progress: CreateProgress = NAME_STEP) {
  const events: ServerEvent[] = []
  const isCharacterNameTaken = vi.fn<SessionAuthPort['isCharacterNameTaken']>(() =>
    Promise.resolve(false),
  )
  const createCharacter = vi.fn<SessionAuthPort['createCharacter']>((_accountId, { name }) =>
    Promise.resolve<CharacterSummary>({ characterId: 'char-1', name, class: 2, race: 3, level: 1 }),
  )
  const session: SessionContext = {
    account: { accountId: 'acc-1' },
    sessionAuth: {
      validateSessionCookie: () => Promise.resolve(null),
      listCharacters: () => Promise.resolve([]),
      isCharacterNameTaken,
      createCharacter,
      assertOwnership: () => Promise.resolve(),
      deleteCharacter: () => Promise.resolve(),
    },
    emit: (event) => {
      events.push(event)
    },
    rearmDeadline: vi.fn(),
    clearDeadline: vi.fn(),
    enterWorld: () => 'entered',
    isClosed: () => false,
  }
  const ctx: FsmContext = {
    state: ConnectionState.create,
    createProgress: progress,
    deleteProgress: null,
  }
  const reply = (value: string): Promise<ConnectionState> =>
    stateHandlers[ConnectionState.create].handleInput(ctx, session, {
      type: 'session:reply',
      promptId: CREATE_PROMPT_IDS[ctx.createProgress?.step ?? 'name'],
      value,
    })
  return { ctx, events, reply, isCharacterNameTaken, createCharacter }
}

/** 이름만 남기고 모두 고른 확인 단계. */
const confirmStep = (name: string): CreateProgress => ({
  step: 'confirm',
  collected: {
    name,
    gender: 1,
    class: 2,
    stats: [10, 10, 10, 10, 10],
    weapon: 2,
    alignment: 1,
    race: 3,
  },
})

describe('create 이름 단계 — 이어진 결합 문자', () => {
  it.each([
    ['결합 문자 셋', stacked(3)],
    ['풀어 쓴 한글', '무한전사'.normalize('NFD')],
    ['풀어 쓴 베트남어', 'Việt'.normalize('NFD')],
  ])('%s: 고치지 않고 받아 그대로 저장한다', async (_label, name) => {
    const naming = openCreate()
    await naming.reply(name)
    expect(naming.ctx.createProgress).toEqual({ step: 'gender', collected: { name } })
    expect(naming.isCharacterNameTaken).toHaveBeenCalledExactlyOnceWith(name)

    const confirming = openCreate(confirmStep(name))
    await confirming.reply(CREATE_CONFIRM_VALUE)
    expect(confirming.createCharacter.mock.calls[0]?.[1].name).toBe(name)
  })

  it.each([
    ['넷', stacked(4)],
    ['여럿', stacked(38)],
    ['끝에 넷', `가람${'\u0301'.repeat(4)}`],
  ])('%s이면 session_state로 거부하고 이름 단계에 머문다', async (_label, name) => {
    const t = openCreate()

    expect(await t.reply(name)).toBe(ConnectionState.create)

    expect(t.events).toEqual([expect.objectContaining({ type: 'error', code: 'session_state' })])
    expect(t.ctx.createProgress).toEqual(NAME_STEP)
    expect(t.isCharacterNameTaken).not.toHaveBeenCalled()
  })

  it('거부된 뒤 셋인 이름을 넣으면 다음 단계로 간다', async () => {
    const t = openCreate()
    await t.reply(stacked(4))

    await t.reply(stacked(3))

    expect(t.ctx.createProgress).toEqual({ step: 'gender', collected: { name: stacked(3) } })
  })
})
