import { describe, it, expect, vi } from 'vitest'
import type { CharacterSummary, ServerEvent } from 'shared'
import { createOptions } from './createOptions.js'
import { CharacterNameTakenError, type SessionAuthPort } from '../../auth/sessionAuthPort.js'
import {
  ConnectionState,
  CREATE_CONFIRM_VALUE,
  CREATE_PROMPT_IDS,
  stateHandlers,
  type CreateProgress,
  type CreateStep,
  type FsmContext,
  type SessionContext,
  type SessionLiveWorld,
} from './sessionFsm.js'

const NAME_TAKEN_ERROR: ServerEvent = {
  type: 'error',
  code: 'rule_rejected',
  message: '이미 있는 이름입니다. 영문 대소문자만 다른 이름도 쓸 수 없습니다.',
}

const NAME_STEP: CreateProgress = { step: 'name', collected: {} }

const CONFIRM_STEP: CreateProgress = {
  step: 'confirm',
  collected: {
    name: 'kim',
    gender: 1,
    class: 2,
    stats: [10, 10, 10, 10, 10],
    weapon: 2,
    alignment: 1,
    race: 3,
  },
}

const CREATED: CharacterSummary = {
  characterId: 'char-1',
  name: 'kim',
  class: 2,
  race: 3,
  level: 1,
}

const prompt = (step: CreateStep): ServerEvent => ({
  type: 'session:prompt',
  promptId: CREATE_PROMPT_IDS[step],
  kind: 'createField',
  ...(createOptions(step) !== undefined && { options: createOptions(step) }),
})

/** 지정한 단계에 선 생성 대화. `reply`는 지금 단계의 prompt에 답한다. */
function openCreate(progress: CreateProgress, liveWorld?: SessionLiveWorld) {
  const events: ServerEvent[] = []
  const isCharacterNameTaken = vi.fn<SessionAuthPort['isCharacterNameTaken']>(() =>
    Promise.resolve(false),
  )
  const createCharacter = vi.fn<SessionAuthPort['createCharacter']>(() => Promise.resolve(CREATED))
  const rearmDeadline = vi.fn()
  const enterWorld = vi.fn((): 'entered' | 'resumed' => 'entered')
  const isClosed = vi.fn((): boolean => false)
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
    rearmDeadline,
    clearDeadline: vi.fn(),
    enterWorld,
    isClosed,
    ...(liveWorld === undefined ? {} : { liveWorld }),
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
  return {
    ctx,
    events,
    reply,
    isCharacterNameTaken,
    createCharacter,
    rearmDeadline,
    enterWorld,
    isClosed,
  }
}

describe('create 이름 단계의 중복 확인', () => {
  it('이미 있는 이름이면 rule_rejected만 보내고 이름 단계에 머문다', async () => {
    const t = openCreate(NAME_STEP)
    t.isCharacterNameTaken.mockResolvedValueOnce(true)

    expect(await t.reply(' kim ')).toBe(ConnectionState.create)

    // 앞뒤 공백을 뗀, 실제로 저장될 이름으로 묻는다.
    expect(t.isCharacterNameTaken).toHaveBeenCalledExactlyOnceWith('kim')
    expect(t.events).toEqual([NAME_TAKEN_ERROR])
    expect(t.ctx.createProgress).toEqual(NAME_STEP)
    expect(t.rearmDeadline).not.toHaveBeenCalled()
  })

  it('거부된 뒤 다른 이름을 넣으면 gender 단계로 간다', async () => {
    const t = openCreate(NAME_STEP)
    t.isCharacterNameTaken.mockResolvedValueOnce(true)
    await t.reply('kim')

    expect(await t.reply('Lee')).toBe(ConnectionState.create)

    expect(t.events).toEqual([NAME_TAKEN_ERROR, prompt('gender')])
    expect(t.ctx.createProgress).toEqual({ step: 'gender', collected: { name: 'Lee' } })
    expect(t.rearmDeadline).toHaveBeenCalledOnce()
  })

  it('형식이 틀린 이름은 조회하지 않고 session_state로 거부한다', async () => {
    const t = openCreate(NAME_STEP)

    await t.reply('   ')

    expect(t.isCharacterNameTaken).not.toHaveBeenCalled()
    expect(t.events).toEqual([expect.objectContaining({ type: 'error', code: 'session_state' })])
  })

  it('다른 단계의 응답은 이름을 조회하지 않는다', async () => {
    const t = openCreate({ step: 'gender', collected: { name: 'kim' } })

    await t.reply('1')

    expect(t.isCharacterNameTaken).not.toHaveBeenCalled()
    expect(t.ctx.createProgress?.step).toBe('class')
  })

  it.each([{ taken: true }, { taken: false }])(
    '조회(결과 $taken)를 기다리는 사이 닫히면 아무것도 하지 않는다',
    async ({ taken }) => {
      const t = openCreate(NAME_STEP)
      t.isCharacterNameTaken.mockImplementationOnce(() => {
        t.isClosed.mockReturnValue(true)
        return Promise.resolve(taken)
      })

      expect(await t.reply('kim')).toBe(ConnectionState.create)

      expect(t.events).toEqual([])
      expect(t.ctx.createProgress).toEqual(NAME_STEP)
      expect(t.rearmDeadline).not.toHaveBeenCalled()
    },
  )

  it('조회 오류는 그대로 전파한다', async () => {
    const t = openCreate(NAME_STEP)
    const boom = new Error('조회 실패')
    t.isCharacterNameTaken.mockRejectedValueOnce(boom)

    await expect(t.reply('kim')).rejects.toBe(boom)

    expect(t.events).toEqual([])
    expect(t.ctx.createProgress).toEqual(NAME_STEP)
  })
})

describe('create 확정의 이름 충돌', () => {
  it('이름 단계로 되돌리고 prompt 다음에 rule_rejected를 보낸다', async () => {
    const t = openCreate(CONFIRM_STEP)
    t.createCharacter.mockRejectedValueOnce(new CharacterNameTakenError('kim'))

    expect(await t.reply(CREATE_CONFIRM_VALUE)).toBe(ConnectionState.create)

    // 클라이언트는 session:prompt를 받으면 일시 오류를 지운다 — 오류가 뒤에 와야 보인다.
    expect(t.events).toEqual([prompt('name'), NAME_TAKEN_ERROR])
    expect(t.ctx.createProgress).toEqual({ step: 'name', collected: {} })
    expect(t.rearmDeadline).toHaveBeenCalledOnce()
    expect(t.enterWorld).not.toHaveBeenCalled()
  })

  it('충돌을 기다리는 사이 닫히면 아무것도 하지 않는다', async () => {
    const t = openCreate(CONFIRM_STEP)
    t.createCharacter.mockImplementationOnce(() => {
      t.isClosed.mockReturnValue(true)
      return Promise.reject(new CharacterNameTakenError('kim'))
    })

    expect(await t.reply(CREATE_CONFIRM_VALUE)).toBe(ConnectionState.create)

    expect(t.events).toEqual([])
    expect(t.ctx.createProgress).toEqual(CONFIRM_STEP)
    expect(t.rearmDeadline).not.toHaveBeenCalled()
    expect(t.enterWorld).not.toHaveBeenCalled()
  })

  it('생성의 다른 오류는 그대로 전파한다', async () => {
    const t = openCreate(CONFIRM_STEP)
    const boom = new Error('저장 실패')
    t.createCharacter.mockRejectedValueOnce(boom)

    await expect(t.reply(CREATE_CONFIRM_VALUE)).rejects.toBe(boom)

    expect(t.events).toEqual([])
    expect(t.ctx.createProgress).toEqual(CONFIRM_STEP)
  })

  it('생성 뒤 hydrate 오류는 이름 충돌로 다루지 않는다', async () => {
    // 같은 오류 타입이어도 createCharacter 밖에서 났으면 전파돼야 한다.
    const fromHydrate = new CharacterNameTakenError('kim')
    const t = openCreate(CONFIRM_STEP, {
      hydrate: () => Promise.reject(fromHydrate),
    } as unknown as SessionLiveWorld)

    await expect(t.reply(CREATE_CONFIRM_VALUE)).rejects.toBe(fromHydrate)

    expect(t.events).toEqual([])
    expect(t.ctx.createProgress).toEqual(CONFIRM_STEP)
  })
})
