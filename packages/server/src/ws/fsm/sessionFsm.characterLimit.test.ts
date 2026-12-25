import { describe, it, expect, vi } from 'vitest'
import type { CharacterSummary, ServerEvent } from 'shared'
import { CharacterLimitError, type SessionAuthPort } from '../../auth/sessionAuthPort.js'
import {
  ConnectionState,
  CREATE_CONFIRM_VALUE,
  CREATE_PROMPT_IDS,
  CREATE_SENTINEL,
  DELETE_CONFIRM_PROMPT_ID,
  DELETE_SELECT_PROMPT_ID,
  DELETE_SENTINEL,
  handleSessionFrame,
  SELECT_CHARACTER_PROMPT_ID,
  type CreateProgress,
  type FsmContext,
  type SessionContext,
} from './sessionFsm.js'

const LIMIT_ERROR: ServerEvent = {
  type: 'error',
  code: 'rule_rejected',
  message: '캐릭터는 다섯까지 만들 수 있습니다. 새로 만들려면 먼저 캐릭터를 삭제하십시요.',
}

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

const SELECT_PROMPT = expect.objectContaining({
  type: 'session:prompt',
  promptId: SELECT_CHARACTER_PROMPT_ID,
}) as ServerEvent

const characterList = (characters: CharacterSummary[]): ServerEvent => ({
  type: 'session:characterList',
  characters,
})

/** 캐릭터 `count`개. id는 char-1부터다. */
const owned = (count: number): CharacterSummary[] =>
  Array.from({ length: count }, (_, i) => ({
    characterId: `char-${i + 1}`,
    name: `전사${i + 1}`,
    class: 1,
    race: 1,
    level: 1,
  }))

/** `characters`를 가진 계정의 연결. 프레임은 전이까지 관통한다. */
function openSession(state: ConnectionState, characters: CharacterSummary[]) {
  const events: ServerEvent[] = []
  const listCharacters = vi.fn<SessionAuthPort['listCharacters']>(() => Promise.resolve(characters))
  const createCharacter = vi.fn<SessionAuthPort['createCharacter']>(() =>
    Promise.reject(new CharacterLimitError('acc-1')),
  )
  const rearmDeadline = vi.fn()
  const enterWorld = vi.fn((): 'entered' | 'resumed' => 'entered')
  const isClosed = vi.fn((): boolean => false)
  const session: SessionContext = {
    account: { accountId: 'acc-1' },
    sessionAuth: {
      validateSessionCookie: () => Promise.resolve(null),
      listCharacters,
      isCharacterNameTaken: () => Promise.resolve(false),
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
  }
  const ctx: FsmContext = {
    state,
    createProgress: state === ConnectionState.create ? CONFIRM_STEP : null,
    deleteProgress: null,
  }
  const send = (frame: unknown): Promise<void> => handleSessionFrame(ctx, session, frame)
  const reply = (promptId: string, value: string): Promise<void> =>
    send({ type: 'session:reply', promptId, value })
  return {
    ctx,
    events,
    listCharacters,
    createCharacter,
    rearmDeadline,
    enterWorld,
    isClosed,
    select: (characterId: string) => send({ type: 'session:selectCharacter', characterId }),
    chooseCreate: () => reply(SELECT_CHARACTER_PROMPT_ID, CREATE_SENTINEL),
    chooseDelete: () => reply(SELECT_CHARACTER_PROMPT_ID, DELETE_SENTINEL),
    cancelDelete: () => reply(DELETE_CONFIRM_PROMPT_ID, '뻥으로'),
    confirmCreate: () => reply(CREATE_PROMPT_IDS.confirm, CREATE_CONFIRM_VALUE),
  }
}

describe('선택 화면에서 새 캐릭터 생성을 고를 때의 상한', () => {
  it.each([5, 6])(
    '%i개를 가졌으면 거부만 보내고 머물며, 이어서 가진 캐릭터를 고른다',
    async (count) => {
      const t = openSession(ConnectionState.characterSelect, owned(count))

      await t.chooseCreate()

      expect(t.listCharacters).toHaveBeenCalledExactlyOnceWith('acc-1')
      expect(t.events).toEqual([LIMIT_ERROR])
      expect(t.ctx.state).toBe(ConnectionState.characterSelect)
      expect(t.ctx.createProgress).toBeNull()
      expect(t.rearmDeadline).not.toHaveBeenCalled()

      await t.select('char-5')

      expect(t.events).toEqual([LIMIT_ERROR, { type: 'session:entered', characterId: 'char-5' }])
      expect(t.ctx.state).toBe(ConnectionState.command)
    },
  )

  it('넷을 가졌으면 이름을 묻는다', async () => {
    const t = openSession(ConnectionState.characterSelect, owned(4))

    await t.chooseCreate()

    expect(t.events).toEqual([
      { type: 'session:prompt', promptId: CREATE_PROMPT_IDS.name, kind: 'createField' },
    ])
    expect(t.ctx.state).toBe(ConnectionState.create)
  })

  it('다섯을 가졌어도 삭제는 바로 시작한다', async () => {
    const t = openSession(ConnectionState.characterSelect, owned(5))

    await t.chooseDelete()

    // 한 번은 삭제 화면의 목록이다. 진입하면서 따로 세지 않는다.
    expect(t.listCharacters).toHaveBeenCalledOnce()
    expect(t.events).toEqual([
      characterList(owned(5)),
      { type: 'session:prompt', promptId: DELETE_SELECT_PROMPT_ID, kind: 'selectCharacter' },
    ])
    expect(t.ctx.state).toBe(ConnectionState.delete)
  })

  it.each([5, 4])('%i개를 세는 사이 닫히면 아무것도 하지 않는다', async (count) => {
    const t = openSession(ConnectionState.characterSelect, [])
    t.listCharacters.mockImplementationOnce(() => {
      t.isClosed.mockReturnValue(true)
      return Promise.resolve(owned(count))
    })
    const before = { ...t.ctx }

    await t.chooseCreate()

    expect(t.listCharacters).toHaveBeenCalledOnce()
    expect(t.events).toEqual([])
    expect(t.ctx).toEqual(before)
    expect(t.rearmDeadline).not.toHaveBeenCalled()
  })

  it('세는 조회의 오류는 그대로 전파하고 선택 화면에 남는다', async () => {
    const t = openSession(ConnectionState.characterSelect, [])
    const boom = new Error('조회 실패')
    t.listCharacters.mockRejectedValueOnce(boom)

    await expect(t.chooseCreate()).rejects.toBe(boom)

    expect(t.events).toEqual([])
    expect(t.ctx.state).toBe(ConnectionState.characterSelect)
  })
})

describe('생성 확정이 상한으로 거부될 때', () => {
  it('선택 화면으로 돌아가 목록, 물음, 오류의 순서로 보낸다', async () => {
    const t = openSession(ConnectionState.create, owned(5))

    await t.confirmCreate()

    // 클라이언트는 session:prompt를 받으면 일시 오류를 지운다. 오류가 뒤에 와야 보인다.
    expect(t.events).toEqual([characterList(owned(5)), SELECT_PROMPT, LIMIT_ERROR])
    expect(t.ctx.state).toBe(ConnectionState.characterSelect)
    expect(t.ctx.createProgress).toBeNull()
    // 확정 직전에 남은 짧은 데드라인으로 선택 화면이 끊기지 않게 다시 건다.
    expect(t.rearmDeadline).toHaveBeenCalledOnce()
    expect(t.enterWorld).not.toHaveBeenCalled()
  })

  it('오류는 한 번만 나가고, 삭제를 취소하고 돌아온 선택 화면에는 나가지 않는다', async () => {
    const t = openSession(ConnectionState.create, owned(5))
    await t.confirmCreate()
    expect(t.events.filter((event) => event.type === 'error')).toEqual([LIMIT_ERROR])

    await t.chooseDelete()
    await t.select('char-1')
    t.events.length = 0
    await t.cancelDelete()

    expect(t.events).toEqual([characterList(owned(5)), SELECT_PROMPT])
    expect(t.ctx.state).toBe(ConnectionState.characterSelect)
  })

  it('돌아가며 읽는 목록 조회가 실패해도 오류가 남아 다음에 나가지 않는다', async () => {
    const t = openSession(ConnectionState.create, owned(5))
    const boom = new Error('조회 실패')
    t.listCharacters.mockRejectedValueOnce(boom)
    await expect(t.confirmCreate()).rejects.toBe(boom)
    expect(t.events).toEqual([])
    expect(t.ctx.state).toBe(ConnectionState.characterSelect)

    await t.chooseDelete()
    await t.select('char-1')
    t.events.length = 0
    await t.cancelDelete()

    expect(t.events).toEqual([characterList(owned(5)), SELECT_PROMPT])
  })

  it('거부를 기다리는 사이 닫히면 아무것도 하지 않는다', async () => {
    const t = openSession(ConnectionState.create, owned(5))
    t.createCharacter.mockImplementationOnce(() => {
      t.isClosed.mockReturnValue(true)
      return Promise.reject(new CharacterLimitError('acc-1'))
    })
    const before = { ...t.ctx }

    await t.confirmCreate()

    expect(t.createCharacter).toHaveBeenCalledOnce()
    expect(t.events).toEqual([])
    expect(t.ctx).toEqual(before)
    expect(t.listCharacters).not.toHaveBeenCalled()
    expect(t.rearmDeadline).not.toHaveBeenCalled()
  })
})
