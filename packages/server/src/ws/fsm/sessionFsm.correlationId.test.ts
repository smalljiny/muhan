import { describe, it, expect, vi } from 'vitest'
import { serverEventSchema, type ServerEvent } from 'shared'
import {
  createSeededAuthAdapter,
  SEED_ACCOUNT_ID,
  SEED_CHARACTER_ID,
} from '../../auth/seedSessionAuth.testutil.js'
import {
  ConnectionState,
  CREATE_SENTINEL,
  SELECT_CHARACTER_PROMPT_ID,
  handleSessionFrame,
  type FsmContext,
  type SessionContext,
} from './sessionFsm.js'

/**
 * 캐릭터를 고르기 전 단계의 상관 키 상한(command-id-length-cap 스펙 §3.2). 이 단계의 명령은 라우터가 아니라
 * sessionDeciders가 검증하고, 형식이 틀리면 correlationId 없는 session_state 오류를 낸다.
 */

/** characterSelect 상태에서 프레임 하나를 처리하고 나간 이벤트와 도착 상태를 돌려준다. */
async function handleAtCharacterSelect(frame: unknown) {
  const events: ServerEvent[] = []
  const enterWorld = vi.fn((): 'entered' | 'resumed' => 'entered')
  const session: SessionContext = {
    account: { accountId: SEED_ACCOUNT_ID },
    sessionAuth: createSeededAuthAdapter(),
    emit: (event) => {
      events.push(event)
    },
    rearmDeadline: vi.fn(),
    clearDeadline: vi.fn(),
    enterWorld,
    isClosed: () => false,
  }
  const ctx: FsmContext = {
    state: ConnectionState.characterSelect,
    createProgress: null,
    deleteProgress: null,
  }
  await handleSessionFrame(ctx, session, frame)
  return { events, state: ctx.state, enterWorld }
}

const SELECT = { type: 'session:selectCharacter', characterId: SEED_CHARACTER_ID }
const REPLY = {
  type: 'session:reply',
  promptId: SELECT_CHARACTER_PROMPT_ID,
  value: CREATE_SENTINEL,
}

describe('캐릭터 선택 전 단계의 상관 키', () => {
  it.each([SELECT, REPLY])(
    '65자 id를 실은 $type은 correlationId 없는 session_state 하나로 거부하고 상태를 유지한다',
    async (command) => {
      const frame = { ...command, id: 'x'.repeat(65) }

      const { events, state, enterWorld } = await handleAtCharacterSelect(frame)

      expect(events).toHaveLength(1)
      expect(events[0]).toMatchObject({ type: 'error', code: 'session_state' })
      expect(events[0]).not.toHaveProperty('correlationId')
      expect(serverEventSchema.parse(events[0])).toEqual(events[0])
      expect(state).toBe(ConnectionState.characterSelect)
      expect(enterWorld).not.toHaveBeenCalled()
    },
  )

  it.each([
    [SELECT, ConnectionState.command],
    [REPLY, ConnectionState.create],
  ] as const)('64자 id를 실은 %o는 받아들여 다음 상태로 넘어간다', async (command, next) => {
    const { events, state } = await handleAtCharacterSelect({ ...command, id: 'x'.repeat(64) })

    expect(state).toBe(next)
    expect(events.filter((event) => event.type === 'error')).toEqual([])
  })
})
