import { describe, it, expect, vi } from 'vitest'
import { assembleBoardDeps } from './boardDeps.js'
import type { CastHandlerDeps } from './handlers/combatHandlerDeps.js'
import { setupBoard } from './handlers/board.testutil.js'

/**
 * 게시판 명령 묶음 조립 — 저장소가 없으면 `undefined`, 있으면 시전 deps 인스턴스를 참조 그대로 싣고 게시판
 * 전용 레인을 한 번 만든다(room-bulletin-boards 계획 T5.2, `mailDeps.test.ts` 선례).
 */

function castDepsOf() {
  const logger = { error: vi.fn() }
  const castDeps = {
    liveRegistry: { get: () => undefined },
    resolveRoom: () => undefined,
    resolveActorFlags: () => '',
    resolveCharacterName: () => undefined,
    sendToRoom: () => {},
    sendToCharacter: () => {},
    logger,
  } as unknown as CastHandlerDeps
  return { castDeps, logger }
}

describe('assembleBoardDeps', () => {
  it('저장소가 없으면 undefined다', () => {
    expect(assembleBoardDeps(castDepsOf().castDeps, undefined)).toBeUndefined()
  })

  it('시전 deps 인스턴스와 저장소를 참조 그대로 싣는다', () => {
    const { castDeps } = castDepsOf()
    const store = setupBoard().store

    const deps = assembleBoardDeps(castDeps, store)

    expect(deps?.store).toBe(store)
    expect(deps?.liveRegistry).toBe(castDeps.liveRegistry)
    expect(deps?.resolveRoom).toBe(castDeps.resolveRoom)
    expect(deps?.resolveActorFlags).toBe(castDeps.resolveActorFlags)
    expect(deps?.resolveCharacterName).toBe(castDeps.resolveCharacterName)
    expect(deps?.sendToRoom).toBe(castDeps.sendToRoom)
    expect(deps?.sendToCharacter).toBe(castDeps.sendToCharacter)
    expect(deps?.logger).toBe(castDeps.logger)
    expect(deps?.nowDate()).toBeInstanceOf(Date)
    expect(deps?.lane.isIdle('char-1')).toBe(true)
  })

  it('레인 작업의 예상 밖 오류는 캐릭터 id와 함께 기록하고 레인을 멈추지 않는다', () => {
    const { castDeps, logger } = castDepsOf()
    const deps = assembleBoardDeps(castDeps, setupBoard().store)
    const err = new Error('boom')

    deps?.lane.submit('char-1', () => {
      throw err
    })

    expect(logger.error).toHaveBeenCalledWith({ err, characterId: 'char-1' }, expect.any(String))
    expect(deps?.lane.isIdle('char-1')).toBe(true)
  })
})
