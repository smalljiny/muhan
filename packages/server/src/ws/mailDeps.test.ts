import { describe, it, expect, vi } from 'vitest'
import type { CastHandlerDeps } from './handlers/combatHandlerDeps.js'
import { assembleMailDeps } from './mailDeps.js'
import { setupMail } from './handlers/mail.testutil.js'

/**
 * 우편 명령 묶음 조립 — 저장소가 없으면 `undefined`, 있으면 시전 deps 인스턴스를 참조 그대로 싣고 우편 전용
 * 레인을 한 번 만든다(post-office-mail 계획 T5.2).
 */

function castDepsOf(sendToCharacter: CastHandlerDeps['sendToCharacter']) {
  const logger = { error: vi.fn() }
  const castDeps = {
    liveRegistry: { get: () => undefined },
    resolveRoom: () => undefined,
    sendToCharacter,
    logger,
  } as unknown as CastHandlerDeps
  return { castDeps, logger }
}

describe('assembleMailDeps', () => {
  it('저장소가 없으면 undefined다', () => {
    expect(assembleMailDeps(castDepsOf(() => {}).castDeps, undefined)).toBeUndefined()
  })

  it('시전 deps 인스턴스와 저장소를 참조 그대로 싣는다', () => {
    const { castDeps } = castDepsOf(() => {})
    const store = setupMail().store

    const deps = assembleMailDeps(castDeps, store)

    expect(deps?.store).toBe(store)
    expect(deps?.liveRegistry).toBe(castDeps.liveRegistry)
    expect(deps?.resolveRoom).toBe(castDeps.resolveRoom)
    expect(deps?.sendToCharacter).toBe(castDeps.sendToCharacter)
    expect(deps?.logger).toBe(castDeps.logger)
    expect(deps?.lane.isIdle('char-1')).toBe(true)
    expect(deps?.perRecipient.size()).toBe(0)
  })

  it('레인 작업의 예상 밖 오류는 캐릭터 id와 함께 기록하고 레인을 멈추지 않는다', () => {
    const { castDeps, logger } = castDepsOf(() => {})
    const deps = assembleMailDeps(castDeps, setupMail().store)
    const err = new Error('boom')

    deps?.lane.submit('char-1', () => {
      throw err
    })

    expect(logger.error).toHaveBeenCalledWith({ err, characterId: 'char-1' }, expect.any(String))
    expect(deps?.lane.isIdle('char-1')).toBe(true)
  })
})
