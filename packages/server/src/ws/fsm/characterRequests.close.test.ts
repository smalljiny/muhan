import { describe, expect, it, vi } from 'vitest'
import {
  CharacterLimitError,
  CharacterNameTakenError,
  OwnershipError,
} from '../../auth/sessionAuthPort.js'
import {
  ACCOUNT,
  CREATE,
  CREATED,
  DELETE,
  LIMIT_ERROR,
  OWNED,
  openSelect,
  type SelectSession,
} from './characterRequests.testutil.js'
import { ConnectionState, type SessionLiveWorld } from './sessionFsm.js'

/** 만들기와 삭제가 저장소를 기다리는 사이 소켓이 닫히는 경우. */

describe('기다리는 사이 소켓이 닫히면', () => {
  /** 부르면 안 되는 것만 있는 라이브 월드. */
  function untouchedWorld() {
    const hydrate = vi.fn<SessionLiveWorld['hydrate']>(() => Promise.reject(new Error('읽으면 안 된다')))
    const unused = (): never => {
      throw new Error('부르면 안 된다')
    }
    const liveWorld: SessionLiveWorld = {
      hydrate,
      place: unused,
      isFresh: unused,
      captureRelease: unused,
      roomSummary: unused,
      now: unused,
      combatState: unused,
    }
    return { hydrate, liveWorld }
  }

  function expectSilent(s: SelectSession, events: readonly object[] = []): void {
    expect(s.events).toEqual(events)
    expect(s.enterWorld).not.toHaveBeenCalled()
    expect(s.ctx.state).toBe(ConnectionState.characterSelect)
    // 닫힌 연결의 타이머를 다시 걸면 남는다.
    expect(s.rearmDeadline).toHaveBeenCalledTimes(events.length)
  }

  it('만든 뒤에는 캐릭터를 읽지도 들어가지도 않는다', async () => {
    const { hydrate, liveWorld } = untouchedWorld()
    const s = openSelect(liveWorld)
    s.auth.createCharacter.mockImplementation(s.closeThen(() => Promise.resolve(CREATED)))

    await s.send(CREATE)

    expectSilent(s)
    expect(hydrate).not.toHaveBeenCalled()
  })

  it('만든 캐릭터를 읽는 사이라면 들어가지 않는다', async () => {
    const { hydrate, liveWorld } = untouchedWorld()
    const s = openSelect(liveWorld)
    hydrate.mockImplementation(s.closeThen(() => Promise.resolve({} as never)))

    await s.send(CREATE)

    expectSilent(s)
    expect(hydrate).toHaveBeenCalledTimes(1)
  })

  it.each([new CharacterNameTakenError('한별'), new CharacterLimitError(ACCOUNT)])(
    '만들기가 거부돼도($name) 보내지 않는다',
    async (error) => {
      const s = openSelect()
      s.auth.createCharacter.mockImplementation(s.closeThen(() => Promise.reject(error)))

      await s.send(CREATE)

      expectSilent(s)
      expect(s.auth.listCharacters).not.toHaveBeenCalled()
    },
  )

  it('상한을 알린 뒤 목록을 읽는 사이라면 목록을 보내지 않는다', async () => {
    const s = openSelect()
    s.auth.createCharacter.mockRejectedValue(new CharacterLimitError(ACCOUNT))
    s.auth.listCharacters.mockImplementation(s.closeThen(() => Promise.resolve(OWNED)))

    await s.send(CREATE)

    expectSilent(s, [LIMIT_ERROR])
  })

  it('지운 뒤에는 목록을 읽지도 보내지도 않는다', async () => {
    const s = openSelect()
    s.auth.deleteCharacter.mockImplementation(s.closeThen(() => Promise.resolve()))

    await s.send(DELETE)

    expectSilent(s)
    expect(s.auth.listCharacters).not.toHaveBeenCalled()
  })

  it('남의 캐릭터라고 거부돼도 보내지 않는다', async () => {
    const s = openSelect()
    s.auth.deleteCharacter.mockImplementation(
      s.closeThen(() => Promise.reject(new OwnershipError(ACCOUNT, 'char-1'))),
    )

    await s.send(DELETE)

    expectSilent(s)
    expect(s.auth.listCharacters).not.toHaveBeenCalled()
  })

  it('만든 캐릭터를 읽다 실패한 사이라면 목록을 읽지도 보내지도 않는다', async () => {
    const { hydrate, liveWorld } = untouchedWorld()
    const s = openSelect(liveWorld)
    const boom = new Error('읽기 실패')
    hydrate.mockImplementation(s.closeThen(() => Promise.reject(boom)))

    await expect(s.send(CREATE)).rejects.toBe(boom)

    expectSilent(s)
    expect(s.auth.listCharacters).not.toHaveBeenCalled()
  })

  it('지운 뒤 목록을 읽는 사이라면 목록을 보내지 않는다', async () => {
    const s = openSelect()
    s.auth.listCharacters.mockImplementation(s.closeThen(() => Promise.resolve(OWNED)))

    await s.send(DELETE)

    expectSilent(s)
  })
})
