import { describe, it, expect, vi } from 'vitest'
import type { CastHandlerDeps } from './handlers/combatHandlerDeps.js'
import { setupMail } from './handlers/mail.testutil.js'
import { fakeMemoStore } from './handlers/memo.testutil.js'
import { assembleMailDeps } from './mailDeps.js'
import { assembleMemoDeps } from './memoDeps.js'

/**
 * 메모 명령 묶음 조립 — 저장소가 없으면 `undefined`, 있으면 시전 deps 인스턴스를 참조 그대로 싣고 메모 전용
 * 레인을 한 번 만든다(offline-memo-notes D14·D18).
 */

function castDepsOf() {
  const logger = { error: vi.fn() }
  const castDeps = {
    liveRegistry: { get: () => undefined },
    resolveRoom: () => undefined,
    sendToCharacter: () => {},
    logger,
  } as unknown as CastHandlerDeps
  return { castDeps, logger }
}

describe('assembleMemoDeps', () => {
  it('저장소가 없으면 undefined다', () => {
    expect(assembleMemoDeps(castDepsOf().castDeps, undefined)).toBeUndefined()
  })

  it('시전 deps 인스턴스와 저장소를 참조 그대로 싣는다', () => {
    const { castDeps } = castDepsOf()
    const store = fakeMemoStore()

    const deps = assembleMemoDeps(castDeps, store)

    expect(deps?.store).toBe(store)
    expect(deps?.liveRegistry).toBe(castDeps.liveRegistry)
    expect(deps?.sendToCharacter).toBe(castDeps.sendToCharacter)
    expect(deps?.logger).toBe(castDeps.logger)
    expect(deps?.nowDate()).toBeInstanceOf(Date)
    expect(deps?.perRecipient.size()).toBe(0)
  })

  it('레인은 같은 시전 deps로 만든 우편 레인과 다른 인스턴스다', () => {
    const { castDeps } = castDepsOf()
    const mail = assembleMailDeps(castDeps, setupMail().store)
    const memo = assembleMemoDeps(castDeps, fakeMemoStore())

    mail?.lane.submit('char-1', () => new Promise<void>(() => {}))

    expect(memo?.lane).toBeDefined()
    expect(memo?.lane).not.toBe(mail?.lane)
    expect(memo?.lane.isIdle('char-1')).toBe(true)
  })

  it('받는 사람별 차례는 같은 시전 deps로 만든 우편의 차례와 다른 인스턴스다', () => {
    const { castDeps } = castDepsOf()
    const mail = assembleMailDeps(castDeps, setupMail().store)
    const memo = assembleMemoDeps(castDeps, fakeMemoStore())

    void mail?.perRecipient.run('char-1', () => new Promise<void>(() => {}))

    expect(mail?.perRecipient.size()).toBe(1)
    expect(memo?.perRecipient).toBeDefined()
    expect(memo?.perRecipient).not.toBe(mail?.perRecipient)
    expect(memo?.perRecipient.size()).toBe(0)
  })

  it('레인 작업의 예상 밖 오류는 캐릭터 id와 함께 기록하고 레인을 멈추지 않는다', () => {
    const { castDeps, logger } = castDepsOf()
    const deps = assembleMemoDeps(castDeps, fakeMemoStore())
    const err = new Error('boom')

    deps?.lane.submit('char-1', () => {
      throw err
    })

    expect(logger.error).toHaveBeenCalledWith({ err, characterId: 'char-1' }, expect.any(String))
    expect(deps?.lane.isIdle('char-1')).toBe(true)
  })
})
