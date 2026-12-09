import { describe, it, expect, vi, afterEach } from 'vitest'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import type { LiveCharacter } from '../world/liveCharacterRegistry.js'
import type { UpDmgExpire } from './upDmgExpiry.js'
import { createUpDmgExpiryHandler } from './upDmgExpiryWiring.js'

/**
 * 잠력격발 만료 슬롯 처리기(#249, 스펙 §3.5 "처리 단계") — 호출당 `now`를 1회 읽고 라이브 플레이어마다 공유
 * 만료 정리 루틴을 부른다. 정리 자체(대상 판정·(a)–(f))는 루틴(`upDmgExpiry.ts`)이 고정하므로 여기서는 순회·
 * 시각·플레이어 단위 격리만 고정한다.
 */

const NOW = 1121

function liveOf(id: string): LiveCharacter {
  return { character: makeCharacter({ _id: id }), inventory: [] }
}

function setup(ids: readonly string[], overrides: { now?: () => number } = {}) {
  const expire = vi.fn<UpDmgExpire>(() => 'none')
  const now = vi.fn(overrides.now ?? (() => NOW))
  const logger = { warn: vi.fn(), error: vi.fn() }
  const list = vi.fn(() => ids.map(liveOf))
  const handler = createUpDmgExpiryHandler({ liveRegistry: { list }, now, expire, logger })
  return { handler, expire, now, logger, list }
}

afterEach(() => {
  vi.clearAllMocks()
})

describe('createUpDmgExpiryHandler', () => {
  it('라이브 플레이어마다 같은 now로 만료 정리 루틴을 1회씩 부른다', () => {
    const { handler, expire, now } = setup(['a', 'b', 'c'])

    handler(99)

    expect(now).toHaveBeenCalledTimes(1)
    expect(expire.mock.calls).toEqual([
      ['a', NOW],
      ['b', NOW],
      ['c', NOW],
    ])
  })

  it('슬롯 tickSec이 아니라 묶음 시계 now를 쓴다', () => {
    const { handler, expire } = setup(['a'])

    handler(5)

    expect(expire).toHaveBeenCalledWith('a', NOW)
  })

  it('라이브 플레이어가 없으면 루틴을 부르지 않는다', () => {
    const { handler, expire } = setup([])

    handler(1)

    expect(expire).not.toHaveBeenCalled()
  })

  it('한 플레이어의 루틴이 던져도 같은 틱의 다른 플레이어를 처리하고 로그 1건을 남긴다', () => {
    const { handler, expire, logger } = setup(['a', 'b', 'c'])
    const failure = new Error('루틴 실패')
    expire.mockImplementation((id) => {
      if (id === 'b') throw failure
      return 'expired'
    })

    expect(() => handler(1)).not.toThrow()

    expect(expire.mock.calls.map(([id]) => id)).toEqual(['a', 'b', 'c'])
    expect(logger.error).toHaveBeenCalledTimes(1)
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ err: failure, characterId: 'b' }),
      expect.any(String),
    )
  })

  it('시계 읽기가 던지면 로그를 남기고 이번 틱을 건너뛴다(던지지 않는다)', () => {
    const { handler, expire, logger } = setup(['a'], {
      now: () => {
        throw new Error('시계 실패')
      },
    })

    expect(() => handler(1)).not.toThrow()

    expect(expire).not.toHaveBeenCalled()
    expect(logger.error).toHaveBeenCalledTimes(1)
  })

  it('로거마저 던져도 처리기는 던지지 않고 나머지 플레이어를 처리한다', () => {
    const { handler, expire, logger } = setup(['a', 'b'])
    expire.mockImplementationOnce(() => {
      throw new Error('루틴 실패')
    })
    logger.error.mockImplementation(() => {
      throw new Error('로거 실패')
    })

    expect(() => handler(1)).not.toThrow()

    expect(expire).toHaveBeenCalledTimes(2)
  })
})
