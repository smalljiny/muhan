import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { HouseInvites, HouseResident } from '../repo/houseRepository.js'
import { FakeClock } from '../util/clock.testutil.js'
import { createHouseDirectory, type HouseDirectory } from './houseDirectory.js'

const SINCE = new Date(Date.UTC(2026, 11, 24, 0, 0, 0))
const MINUTE_MS = 60_000

const resident = (characterId: string, houseId: number): HouseResident => ({
  characterId,
  houseId,
  since: SINCE,
})
const invites = (houseId: number, names: readonly string[]): HouseInvites => ({
  houseId,
  names,
  updatedAt: SINCE,
})

/** 끝나는 때를 테스트가 정하는 거주자 읽기. */
interface PendingLoad {
  readonly resolve: (rows: readonly HouseResident[]) => void
  readonly reject: (error: unknown) => void
}

const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))

describe('createHouseDirectory', () => {
  const loadResidents = vi.fn<() => Promise<readonly HouseResident[]>>()
  const loadInvites = vi.fn<() => Promise<readonly HouseInvites[]>>()
  const onError = vi.fn<(error: unknown) => void>()
  let clock: FakeClock
  let nowMs: number
  let directory: HouseDirectory

  const holdNextLoad = (): PendingLoad => {
    let handles: PendingLoad = { resolve: () => {}, reject: () => {} }
    const pending = new Promise<readonly HouseResident[]>((resolve, reject) => {
      handles = { resolve, reject }
    })
    loadResidents.mockReturnValueOnce(pending)
    return handles
  }
  /** 한 주기가 지난 것으로 친다. */
  const nextPeriod = (): void => {
    nowMs += MINUTE_MS
    clock.tick()
  }

  beforeEach(() => {
    loadResidents.mockReset().mockResolvedValue([resident('char-a', 5)])
    loadInvites.mockReset().mockResolvedValue([invites(5, ['나그네', 'Alice'])])
    onError.mockReset()
    clock = new FakeClock()
    nowMs = 1_000_000
    directory = createHouseDirectory({ loadResidents, loadInvites, now: () => nowMs, clock })
  })

  describe('첫 읽기', () => {
    it('start를 기다리면 거주자와 명단이 둘 다 있고 60초 타이머가 하나 걸린다', async () => {
      expect(directory.houseIdOf('char-a')).toBe(0)
      await directory.start(onError)

      expect(directory.houseIdOf('char-a')).toBe(5)
      expect(directory.invitesOf(5)).toEqual(['나그네', 'Alice'])
      expect(clock.lastMs).toBe(MINUTE_MS)
      expect(clock.activeCount).toBe(1)
    })

    it.each([
      ['거주자', loadResidents],
      ['명단', loadInvites],
    ])('%s 읽기가 실패하면 start가 실패하고 타이머를 걸지 않는다', async (_label, load) => {
      const failure = new Error('연결 끊김')
      load.mockReset().mockRejectedValue(failure)

      await expect(directory.start(onError)).rejects.toBe(failure)
      expect(clock.activeCount).toBe(0)
      expect(directory.houseIdOf('char-a')).toBe(0)
      expect(directory.invitesOf(5)).toEqual([])
    })

    it('첫 읽기를 기다리는 사이에 멈추면 결과를 싣지 않고 타이머도 걸지 않는다', async () => {
      const first = holdNextLoad()
      const started = directory.start(onError)
      directory.stop()
      first.resolve([resident('char-a', 5)])
      await started

      expect(clock.activeCount).toBe(0)
      expect(directory.houseIdOf('char-a')).toBe(0)
    })
  })

  describe('조회', () => {
    beforeEach(() => directory.start(onError))

    it('번호가 없는 캐릭터는 0이다', () => {
      expect(directory.houseIdOf('char-z')).toBe(0)
    })

    it('isInvited는 영문 대소문자를 무시하고 명단에는 넣은 글자가 남는다', () => {
      expect(directory.isInvited(5, 'aLICE')).toBe(true)
      expect(directory.isInvited(5, '나그네')).toBe(true)
      expect(directory.invitesOf(5)).toEqual(['나그네', 'Alice'])
    })

    it('이름의 일부, 다른 번호, 번호 0은 초대가 아니다', () => {
      expect(directory.isInvited(5, 'Ali')).toBe(false)
      expect(directory.isInvited(6, 'Alice')).toBe(false)
      expect(directory.isInvited(0, 'Alice')).toBe(false)
      expect(directory.invitesOf(6)).toEqual([])
    })

    it('replaceInvites는 그 번호의 명단만 바꾸고 빈 명단이면 지운다', () => {
      directory.replaceInvites(6, ['Bob'])
      directory.replaceInvites(5, ['가람'])
      expect(directory.isInvited(5, 'Alice')).toBe(false)
      expect(directory.isInvited(5, '가람')).toBe(true)
      expect(directory.isInvited(6, 'bob')).toBe(true)

      directory.replaceInvites(5, [])
      expect(directory.invitesOf(5)).toEqual([])
      expect(directory.invitesOf(6)).toEqual(['Bob'])
    })

    it('넘긴 배열을 나중에 바꿔도 명단은 그대로다', () => {
      const names = ['가람']
      directory.replaceInvites(5, names)
      names.push('나그네')

      expect(directory.invitesOf(5)).toEqual(['가람'])
    })
  })

  describe('주기 읽기', () => {
    beforeEach(() => directory.start(onError))

    it('거주자 표를 통째로 바꾸고 명단은 다시 읽지 않는다', async () => {
      directory.replaceInvites(5, ['가람'])
      loadResidents.mockResolvedValue([resident('char-b', 6)])
      nextPeriod()
      await settle()

      expect(directory.houseIdOf('char-a')).toBe(0)
      expect(directory.houseIdOf('char-b')).toBe(6)
      expect(loadInvites).toHaveBeenCalledTimes(1)
      expect(directory.invitesOf(5)).toEqual(['가람'])
    })

    it('실패하면 앞의 표를 두고 오류를 알리며, 다음 주기에 다시 읽는다', async () => {
      const failure = new Error('연결 끊김')
      loadResidents.mockRejectedValueOnce(failure)
      nextPeriod()
      await settle()
      expect(onError.mock.calls).toEqual([[failure]])
      expect(directory.houseIdOf('char-a')).toBe(5)

      loadResidents.mockResolvedValue([resident('char-a', 7)])
      nextPeriod()
      await settle()
      expect(directory.houseIdOf('char-a')).toBe(7)
      expect(onError).toHaveBeenCalledTimes(1)
    })

    it('끝나지 않은 읽기가 있으면 주기를 거르고, 5분이 지나면 다시 읽는다', () => {
      holdNextLoad()
      nextPeriod()
      expect(loadResidents).toHaveBeenCalledTimes(2)

      for (let skipped = 0; skipped < 4; skipped++) nextPeriod()
      nowMs += MINUTE_MS - 1
      clock.tick()
      expect(loadResidents).toHaveBeenCalledTimes(2)

      nowMs += 1
      clock.tick()
      expect(loadResidents).toHaveBeenCalledTimes(3)
    })

    it('5분이 지나 새로 시작한 읽기도 끝나지 않으면 다시 주기를 거른다', () => {
      holdNextLoad()
      nextPeriod()
      holdNextLoad()
      nowMs += 5 * MINUTE_MS
      clock.tick()
      expect(loadResidents).toHaveBeenCalledTimes(3)

      nextPeriod()
      expect(loadResidents).toHaveBeenCalledTimes(3)
    })

    it('먼저 시작한 읽기가 나중에 끝나면 그 결과를 버린다', async () => {
      const slow = holdNextLoad()
      nextPeriod()
      loadResidents.mockResolvedValue([resident('char-a', 7)])
      nowMs += 5 * MINUTE_MS
      clock.tick()
      await settle()
      expect(directory.houseIdOf('char-a')).toBe(7)

      slow.resolve([resident('char-a', 6)])
      await settle()
      expect(directory.houseIdOf('char-a')).toBe(7)
    })

    it('늦게 시작한 읽기가 실패했으면 먼저 시작한 읽기의 결과를 싣는다', async () => {
      const slow = holdNextLoad()
      nextPeriod()
      loadResidents.mockRejectedValueOnce(new Error('연결 끊김'))
      nowMs += 5 * MINUTE_MS
      clock.tick()
      await settle()

      slow.resolve([resident('char-a', 6)])
      await settle()
      expect(directory.houseIdOf('char-a')).toBe(6)
    })
  })

  describe('멈춤', () => {
    it('시작 전에 멈춰도, 두 번 멈춰도 안전하다', async () => {
      directory.stop()
      await directory.start(onError)
      directory.stop()
      directory.stop()

      expect(clock.activeCount).toBe(0)
    })

    it('멈춘 뒤에는 읽지 않고 표는 남는다', async () => {
      await directory.start(onError)
      directory.stop()
      nextPeriod()

      expect(loadResidents).toHaveBeenCalledTimes(1)
      expect(directory.houseIdOf('char-a')).toBe(5)
    })

    it('멈추기 전에 시작한 읽기가 늦게 끝나면 싣지 않는다', async () => {
      await directory.start(onError)
      const late = holdNextLoad()
      nextPeriod()
      directory.stop()
      late.resolve([resident('char-a', 6)])
      await settle()

      expect(directory.houseIdOf('char-a')).toBe(5)
    })

    it('멈추기 전에 시작한 읽기가 늦게 실패하면 알리지 않는다', async () => {
      await directory.start(onError)
      const late = holdNextLoad()
      nextPeriod()
      directory.stop()
      late.reject(new Error('연결이 닫혔다'))
      await settle()

      expect(onError).not.toHaveBeenCalled()
    })
  })

  it('기본 타이머는 프로세스 종료를 붙잡지 않는다', async () => {
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval')
    const withDefaults = createHouseDirectory({ loadResidents, loadInvites })
    await withDefaults.start(onError)
    const [timer] = setIntervalSpy.mock.results
    withDefaults.stop()
    setIntervalSpy.mockRestore()

    expect((timer?.value as NodeJS.Timeout).hasRef()).toBe(false)
  })
})
