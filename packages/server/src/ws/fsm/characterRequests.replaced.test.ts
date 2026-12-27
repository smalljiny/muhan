import { describe, expect, it } from 'vitest'
import { CharacterLimitError, CharacterNameTakenError } from '../../auth/sessionAuthPort.js'
import { ACCOUNT, CREATE, LIMIT_ERROR, LIST, openSelect } from './characterRequests.testutil.js'
import { ConnectionState, type SessionLiveWorld } from './sessionFsm.js'

/** 단계마다 묻던 대화의 테스트가 보던 규칙 가운데 만들기 명령에도 남는 것. */

describe('session:createCharacter의 거부 뒤', () => {
  it('자리가 없다고 거부된 뒤에 가진 캐릭터를 골라 들어간다', async () => {
    const s = openSelect()
    s.auth.createCharacter.mockRejectedValue(new CharacterLimitError(ACCOUNT))
    await s.send(CREATE)

    await s.send({ type: 'session:selectCharacter', characterId: 'char-2' })

    expect(s.events.at(-1)).toEqual({ type: 'session:entered', characterId: 'char-2' })
    expect(s.ctx.state).toBe(ConnectionState.command)
  })

  it('거부 뒤의 목록 조회가 실패하면 오류는 한 번만 나가고 선택 상태에 남는다', async () => {
    const s = openSelect()
    s.auth.createCharacter.mockRejectedValue(new CharacterLimitError(ACCOUNT))
    const boom = new Error('조회 실패')
    s.auth.listCharacters.mockRejectedValueOnce(boom)

    await expect(s.send(CREATE)).rejects.toBe(boom)

    expect(s.events).toEqual([LIMIT_ERROR])
    expect(s.ctx.state).toBe(ConnectionState.characterSelect)
  })

  it('만든 뒤의 hydrate 오류는 이름 거부로 다루지 않고, 새 목록을 보낸 뒤 그대로 전파한다', async () => {
    // 같은 오류 타입이어도 createCharacter 밖에서 났으면 전파돼야 한다.
    const fromHydrate = new CharacterNameTakenError('한별')
    const s = openSelect({
      hydrate: () => Promise.reject(fromHydrate),
    } as unknown as SessionLiveWorld)

    await expect(s.send(CREATE)).rejects.toBe(fromHydrate)

    // 만든 캐릭터가 목록에 있어야 화면이 만들어진 줄 안다.
    expect(s.events).toEqual([LIST])
    expect(s.ctx.state).toBe(ConnectionState.characterSelect)
  })

  it('만든 뒤의 hydrate와 목록 조회가 모두 실패하면 두 원인을 함께 전파한다', async () => {
    const hydrateError = new Error('읽기 실패')
    const listError = new Error('조회 실패')
    const s = openSelect({
      hydrate: () => Promise.reject(hydrateError),
    } as unknown as SessionLiveWorld)
    s.auth.listCharacters.mockRejectedValue(listError)

    await expect(s.send(CREATE)).rejects.toMatchObject({ errors: [hydrateError, listError] })

    expect(s.events).toEqual([])
    expect(s.ctx.state).toBe(ConnectionState.characterSelect)
  })
})

describe('session:createCharacter의 이름', () => {
  it('앞뒤 공백을 뺀 뒤 40자면 만든다', async () => {
    const s = openSelect()
    const name = '가'.repeat(40)

    await s.send({ ...CREATE, name: `  ${name}  ` })

    expect(s.auth.createCharacter.mock.calls[0]?.[1].name).toBe(name)
  })
})
