import { describe, it, expect, vi } from 'vitest'
import { createLoggedLane } from './loggedLane.js'

const MESSAGE = 'test lane: 작업이 예상 밖 오류로 끝났다'

function setup(idField?: 'characterId' | 'familyId' | 'houseId') {
  const error = vi.fn<(fields: unknown, msg: string) => void>()
  const lane =
    idField === undefined
      ? createLoggedLane({ error }, MESSAGE)
      : createLoggedLane({ error }, MESSAGE, idField)
  return { error, lane }
}

describe('createLoggedLane', () => {
  describe.each([
    { name: '기본값', idField: undefined, key: 'characterId' },
    { name: 'characterId', idField: 'characterId', key: 'characterId' },
    { name: 'familyId', idField: 'familyId', key: 'familyId' },
    { name: 'houseId', idField: 'houseId', key: 'houseId' },
  ] as const)('필드 이름: $name', ({ idField, key }) => {
    it('동기 예외는 문구와 필드를 갖춘 로그를 한 번 남긴다', async () => {
      const { error, lane } = setup(idField)
      const err = new Error('sync')
      lane.submit('id-1', () => {
        throw err
      })
      await lane.whenIdle()
      expect(error.mock.calls).toEqual([[{ err, [key]: 'id-1' }, MESSAGE]])
    })

    it('거부는 문구와 필드를 갖춘 로그를 한 번 남긴다', async () => {
      const { error, lane } = setup(idField)
      const err = new Error('reject')
      lane.submit('id-2', () => Promise.reject(err))
      await lane.whenIdle()
      expect(error.mock.calls).toEqual([[{ err, [key]: 'id-2' }, MESSAGE]])
    })
  })

  it('오류마다 따로 기록하고 그 뒤의 다음 작업이 돈다', async () => {
    const { error, lane } = setup()
    const first = new Error('first')
    const second = new Error('second')
    const next = vi.fn()
    lane.submit('c1', () => Promise.reject(first))
    lane.submit('c1', () => {
      throw second
    })
    lane.submit('c1', next)
    await lane.whenIdle()
    expect(next).toHaveBeenCalledTimes(1)
    expect(error.mock.calls).toEqual([
      [{ err: first, characterId: 'c1' }, MESSAGE],
      [{ err: second, characterId: 'c1' }, MESSAGE],
    ])
  })

  it('로거가 던져도 다음 작업이 돈다', async () => {
    const error = vi.fn(() => {
      throw new Error('logger down')
    })
    const lane = createLoggedLane({ error }, MESSAGE)
    const next = vi.fn()
    lane.submit('c1', () => Promise.reject(new Error('reject')))
    lane.submit('c1', () => {
      throw new Error('sync')
    })
    lane.submit('c1', next)
    await lane.whenIdle()
    expect(error).toHaveBeenCalledTimes(2)
    expect(next).toHaveBeenCalledTimes(1)
  })

  it('성공한 작업은 로그를 남기지 않는다', async () => {
    const { error, lane } = setup()
    const sync = vi.fn()
    const async = vi.fn(() => Promise.resolve())
    lane.submit('c1', sync)
    lane.submit('c1', async)
    await lane.whenIdle()
    expect(sync).toHaveBeenCalledTimes(1)
    expect(async).toHaveBeenCalledTimes(1)
    expect(error).not.toHaveBeenCalled()
  })

  it('로거의 this를 유지한 채 부른다', async () => {
    // error 안에서 자기 상태를 쓰는 로거(pino가 그렇다)는 메서드만 떼어내 부르면 깨진다
    const logger = {
      lines: [] as string[],
      error(_fields: unknown, msg: string): void {
        this.lines.push(msg)
      },
    }
    const lane = createLoggedLane(logger, MESSAGE)
    lane.submit('c1', () => Promise.reject(new Error('reject')))
    await lane.whenIdle()
    expect(logger.lines).toEqual([MESSAGE])
  })
})
