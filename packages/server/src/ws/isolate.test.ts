import { describe, expect, it, vi } from 'vitest'
import { isolateCall, safeLogDebug, safeLogError, type IsolateLogger } from './isolate.js'

function makeLogger(impl?: () => void) {
  const error = vi.fn(impl)
  const logger: IsolateLogger = { error }
  return { logger, error }
}

describe('safeLogError', () => {
  it('logger.error를 필드·메시지 그대로 호출한다', () => {
    const { logger, error } = makeLogger()
    safeLogError(logger)({ a: 1 }, 'msg')
    expect(error).toHaveBeenCalledTimes(1)
    expect(error).toHaveBeenCalledWith({ a: 1 }, 'msg')
  })

  it('logger.error가 던져도 밖으로 새지 않는다', () => {
    const { logger } = makeLogger(() => {
      throw new Error('logger down')
    })
    expect(() => safeLogError(logger)({}, 'msg')).not.toThrow()
  })
})

describe('safeLogDebug', () => {
  it('조립한 필드와 메시지로 logger.debug를 호출한다', () => {
    const debug = vi.fn()
    safeLogDebug({ debug })(() => ({ a: 1 }), 'msg')
    expect(debug).toHaveBeenCalledExactlyOnceWith({ a: 1 }, 'msg')
  })

  it('debug가 없으면 필드를 조립하지 않는다', () => {
    const fields = vi.fn(() => ({}))
    safeLogDebug({})(fields, 'msg')
    expect(fields).not.toHaveBeenCalled()
  })

  it('필드 조립이나 logger.debug가 던져도 밖으로 새지 않는다', () => {
    const boom = (): never => {
      throw new Error('boom')
    }
    expect(() => safeLogDebug({ debug: vi.fn() })(boom, 'msg')).not.toThrow()
    expect(() => safeLogDebug({ debug: boom })(() => ({}), 'msg')).not.toThrow()
  })
})

describe('isolateCall', () => {
  it('work가 정상 완료되면 true를 돌려주고 로그를 남기지 않는다', () => {
    const { logger, error } = makeLogger()
    const work = vi.fn()
    const result = isolateCall(safeLogError(logger), { step: 'x' }, 'msg', work)
    expect(result).toBe(true)
    expect(work).toHaveBeenCalledTimes(1)
    expect(error).not.toHaveBeenCalled()
  })

  it('work가 던지면 false를 돌려주고 { err, ...fields }와 msg로 1건 로그를 남긴다', () => {
    const { logger, error } = makeLogger()
    const boom = new Error('boom')
    const result = isolateCall(safeLogError(logger), { step: 'x', roomId: 3 }, 'failed', () => {
      throw boom
    })
    expect(result).toBe(false)
    expect(error).toHaveBeenCalledTimes(1)
    expect(error).toHaveBeenCalledWith({ err: boom, step: 'x', roomId: 3 }, 'failed')
  })

  it('logError가 safeLogError 산출물이면 로거가 던져도 새지 않는다', () => {
    const { logger, error } = makeLogger(() => {
      throw new Error('logger down')
    })
    let result: boolean | undefined
    expect(() => {
      result = isolateCall(safeLogError(logger), {}, 'failed', () => {
        throw new Error('boom')
      })
    }).not.toThrow()
    expect(result).toBe(false)
    expect(error).toHaveBeenCalledTimes(1)
  })

  it('work를 정확히 한 번만 실행한다', () => {
    const { logger } = makeLogger()
    const work = vi.fn(() => {
      throw new Error('boom')
    })
    isolateCall(safeLogError(logger), {}, 'failed', work)
    expect(work).toHaveBeenCalledTimes(1)
  })
})
