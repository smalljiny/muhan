import { describe, expect, it } from 'vitest'
import {
  CharacterLimitError,
  CharacterNameTakenError,
  OwnershipError,
} from '../../auth/sessionAuthPort.js'
import {
  ACCOUNT,
  CREATE,
  DELETE,
  LIMIT_ERROR,
  LIST,
  UNAUTHORIZED,
  nameRejected,
  openSelect,
} from './characterRequests.testutil.js'
import { ConnectionState } from './sessionFsm.js'

/** 선택 상태에서 한 번에 만들고 지우는 명령. */

describe('session:createCharacter', () => {
  it.each([
    ['empty', '   '],
    ['too_long', '가'.repeat(41)],
    ['forbidden_char', '한\u200b별'],
    ['space', '한 별'],
    ['stacked_marks', `한${'\u0301'.repeat(4)}`],
  ])('쓸 수 없는 이름이면 까닭 %s만 보내고 만들지 않는다', async (reason, name) => {
    const s = openSelect()

    await s.send({ ...CREATE, name })

    expect(s.events).toEqual([nameRejected(reason)])
    expect(s.auth.createCharacter).not.toHaveBeenCalled()
    expect(s.ctx.state).toBe(ConnectionState.characterSelect)
    expect(s.rearmDeadline).toHaveBeenCalled()
  })

  it('자리가 없으면 거부한 뒤 목록을 보내고 선택 상태에 남는다', async () => {
    const s = openSelect()
    s.auth.createCharacter.mockRejectedValue(new CharacterLimitError(ACCOUNT))

    await s.send(CREATE)

    expect(s.events).toEqual([LIMIT_ERROR, LIST])
    expect(s.ctx.state).toBe(ConnectionState.characterSelect)
    expect(s.enterWorld).not.toHaveBeenCalled()
    expect(s.rearmDeadline).toHaveBeenCalled()
  })

  it('이미 있는 이름이면 taken을 보내고 선택 상태에 남는다', async () => {
    const s = openSelect()
    s.auth.createCharacter.mockRejectedValue(new CharacterNameTakenError('한별'))

    await s.send(CREATE)

    expect(s.events).toEqual([nameRejected('taken')])
    expect(s.ctx.state).toBe(ConnectionState.characterSelect)
    expect(s.enterWorld).not.toHaveBeenCalled()
    expect(s.rearmDeadline).toHaveBeenCalled()
  })

  it('앞뒤 공백을 지운 이름과 고른 값으로 만들고 게임에 들어간다', async () => {
    const s = openSelect()

    await s.send({ ...CREATE, name: '  한별 ' })

    expect(s.auth.createCharacter.mock.calls).toEqual([
      [
        ACCOUNT,
        {
          name: '한별',
          gender: 2,
          class: 4,
          race: 5,
          stats: [12, 10, 12, 10, 10],
          weapon: 2,
          alignment: 1,
        },
      ],
    ])
    expect(s.enterWorld.mock.calls).toEqual([['char-9']])
    expect(s.events).toEqual([{ type: 'session:entered', characterId: 'char-9' }])
    expect(s.ctx.state).toBe(ConnectionState.command)
    expect(s.clearDeadline).toHaveBeenCalledTimes(1)
    expect(s.rearmDeadline).not.toHaveBeenCalled()
  })

  it('이름과 자리를 미리 따로 묻지 않는다', async () => {
    const s = openSelect()

    await s.send(CREATE)

    expect(s.auth.isCharacterNameTaken).not.toHaveBeenCalled()
    expect(s.auth.listCharacters).not.toHaveBeenCalled()
  })

  it('모르는 저장소 오류는 삼키지 않는다', async () => {
    const s = openSelect()
    s.auth.createCharacter.mockRejectedValue(new Error('DB 장애'))

    await expect(s.send(CREATE)).rejects.toThrow('DB 장애')
    expect(s.events).toEqual([])
    expect(s.ctx.state).toBe(ConnectionState.characterSelect)
  })
})

describe('session:deleteCharacter', () => {
  it.each(['뻥으로', '찐짜로 ', ' 찐짜로', '찐짜'])(
    '확인하는 글이 "%s"이면 저장소를 부르지 않고 거부한다',
    async (confirm) => {
      const s = openSelect()

      await s.send({ ...DELETE, confirm })

      expect(s.events).toEqual([
        {
          type: 'error',
          code: 'rule_rejected',
          message: expect.stringContaining('찐짜로') as string,
          correlationId: 'd1',
        },
      ])
      expect(s.auth.deleteCharacter).not.toHaveBeenCalled()
      expect(s.auth.assertOwnership).not.toHaveBeenCalled()
      expect(s.auth.listCharacters).not.toHaveBeenCalled()
      expect(s.ctx.state).toBe(ConnectionState.characterSelect)
      expect(s.rearmDeadline).toHaveBeenCalled()
    },
  )

  it('남의 캐릭터면 권한이 없다고 답하고 목록을 보내지 않는다', async () => {
    const s = openSelect()
    s.auth.deleteCharacter.mockRejectedValue(new OwnershipError(ACCOUNT, 'char-1'))

    await s.send(DELETE)

    expect(s.events).toEqual([UNAUTHORIZED])
    expect(s.ctx.state).toBe(ConnectionState.characterSelect)
    expect(s.rearmDeadline).toHaveBeenCalled()
  })

  it('맞으면 지운 뒤 새 목록을 보내고 선택 상태에 남는다', async () => {
    const s = openSelect()

    await s.send(DELETE)

    expect(s.auth.deleteCharacter.mock.calls).toEqual([[ACCOUNT, 'char-1']])
    expect(s.auth.deleteCharacter.mock.invocationCallOrder[0]).toBeLessThan(
      s.auth.listCharacters.mock.invocationCallOrder[0] ?? 0,
    )
    expect(s.events).toEqual([LIST])
    expect(s.ctx.state).toBe(ConnectionState.characterSelect)
    expect(s.rearmDeadline).toHaveBeenCalled()
  })

  it('모르는 저장소 오류는 삼키지 않는다', async () => {
    const s = openSelect()
    s.auth.deleteCharacter.mockRejectedValue(new Error('DB 장애'))

    await expect(s.send(DELETE)).rejects.toThrow('DB 장애')
    expect(s.events).toEqual([])
  })
})

describe('형식과 상관 키', () => {
  it.each([
    { ...CREATE, class: 9 },
    { ...DELETE, confirm: '' },
  ])('형식이 어긋난 $type은 bad_payload이고 제한을 다시 재지 않는다', async (frame) => {
    const s = openSelect()

    await s.send(frame)

    expect(s.events).toEqual([
      {
        type: 'error',
        code: 'bad_payload',
        message: '명령 payload 형식이 올바르지 않다',
        correlationId: frame.id,
      },
    ])
    expect(s.auth.createCharacter).not.toHaveBeenCalled()
    expect(s.auth.deleteCharacter).not.toHaveBeenCalled()
    expect(s.ctx.state).toBe(ConnectionState.characterSelect)
    expect(s.rearmDeadline).not.toHaveBeenCalled()
  })

  it('상한을 넘는 id는 되돌려 싣지 않는다', async () => {
    const s = openSelect()

    await s.send({ ...CREATE, id: 'x'.repeat(65) })

    expect(s.events).toMatchObject([{ type: 'error', code: 'bad_payload' }])
    expect(s.events[0]).not.toHaveProperty('correlationId')
  })

  it.each([
    { ...CREATE, name: ' ', id: undefined },
    { ...DELETE, confirm: '뻥으로', id: undefined },
  ])('id가 없는 $type의 답에는 상관 키도 없다', async (frame) => {
    const s = openSelect()

    await s.send(frame)

    expect(s.events).toHaveLength(1)
    expect(s.events[0]).not.toHaveProperty('correlationId')
  })

  it.each([{ type: 'session:selectCharacter' }, { type: 'chat:say', text: 1 }, null])(
    '그 밖의 어긋난 프레임 %o은 지금처럼 session_state다',
    async (frame) => {
      const s = openSelect()

      await s.send(frame)

      expect(s.events).toMatchObject([{ type: 'error', code: 'session_state' }])
    },
  )
})
