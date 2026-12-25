import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { Family } from '../repo/familyRepository.js'
import { READ_TIMEOUT_MS } from '../repo/readLimit.js'
import { FakeClock } from '../util/clock.testutil.js'
import { createFamilyDirectory, REFRESH_INTERVAL_MS } from './familyDirectory.js'
import { makeFamily } from './fakeFamilyStore.testutil.js'

const NANGIN = makeFamily({ id: 1, name: '낭인' })
const MUYEONG = makeFamily({ id: 2, name: '무영문' })

describe('createFamilyDirectory', () => {
  const load = vi.fn<() => Promise<readonly Family[]>>()
  const onError = vi.fn<(error: unknown) => void>()

  beforeEach(() => {
    vi.useFakeTimers()
    load.mockReset().mockResolvedValue([NANGIN])
    onError.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  describe('표', () => {
    it('처음에는 비어 있고 없는 번호와 undefined는 undefined다', () => {
      const directory = createFamilyDirectory(load)

      expect(directory.list()).toEqual([])
      expect(directory.get(1)).toBeUndefined()
      expect(directory.get(undefined)).toBeUndefined()
      expect(load).not.toHaveBeenCalled()
    })

    it('replace는 표 전체를 바꿔 빠진 번호를 지운다', () => {
      const directory = createFamilyDirectory(load)
      directory.replace([NANGIN])
      directory.replace([MUYEONG])

      expect(directory.get(1)).toBeUndefined()
      expect(directory.get(2)).toBe(MUYEONG)
    })

    it('upsert는 그 번호만 넣거나 바꾸고 list는 번호 순서를 지킨다', () => {
      const directory = createFamilyDirectory(load)
      const dissolved = { ...MUYEONG, dissolved: true }
      directory.replace([MUYEONG])
      directory.upsert(NANGIN)
      directory.upsert(dissolved)

      expect(directory.get(2)).toBe(dissolved)
      expect(directory.list()).toEqual([NANGIN, dissolved])
    })
  })

  describe('주기 갱신', () => {
    it('start는 바로 한 번 읽고 60초마다 다시 읽는다', async () => {
      const directory = createFamilyDirectory(load)
      directory.start(onError)
      await vi.advanceTimersByTimeAsync(0)
      expect(directory.list()).toEqual([NANGIN])

      load.mockResolvedValue([NANGIN, MUYEONG])
      await vi.advanceTimersByTimeAsync(59_999)
      expect(load).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(1)
      expect(load).toHaveBeenCalledTimes(2)
      expect(directory.get(2)).toBe(MUYEONG)
      await vi.advanceTimersByTimeAsync(60_000)
      expect(load).toHaveBeenCalledTimes(3)
      expect(onError).not.toHaveBeenCalled()
      directory.stop()
    })

    it('stop 뒤에는 읽지 않고 두 번 멈춰도, 시작 전에 멈춰도 안전하다', async () => {
      const directory = createFamilyDirectory(load)
      directory.stop()
      directory.start(onError)
      directory.stop()
      directory.stop()
      await vi.advanceTimersByTimeAsync(180_000)

      expect(load).toHaveBeenCalledTimes(1)
    })

    it('두 번 시작해도 타이머는 하나다', () => {
      const directory = createFamilyDirectory(load)
      directory.start(onError)
      directory.start(onError)
      expect(vi.getTimerCount()).toBe(1)
      directory.stop()
      expect(vi.getTimerCount()).toBe(0)
    })

    it('읽기 실패는 onError로 한 번 알리고, 표와 타이머를 유지한다', async () => {
      const failure = new Error('연결 끊김')
      const directory = createFamilyDirectory(load)
      directory.replace([MUYEONG])
      load.mockRejectedValueOnce(failure)
      directory.start(onError)
      await vi.advanceTimersByTimeAsync(0)
      expect(onError.mock.calls).toEqual([[failure]])
      expect(directory.list()).toEqual([MUYEONG])

      await vi.advanceTimersByTimeAsync(60_000)
      expect(onError).toHaveBeenCalledTimes(1)
      expect(directory.list()).toEqual([NANGIN])
      directory.stop()
    })

    it('주입한 clock으로 60초 타이머를 걸고 stop이 거둔다', () => {
      const clock = new FakeClock()
      const directory = createFamilyDirectory(load, clock)
      directory.start(onError)
      expect(clock.lastMs).toBe(60_000)
      expect(clock.activeCount).toBe(1)

      directory.stop()
      expect(clock.activeCount).toBe(0)
    })

    it('갱신 간격은 읽기 제한보다 길어 앞 읽기와 겹치지 않는다', () => {
      expect(REFRESH_INTERVAL_MS).toBeGreaterThan(READ_TIMEOUT_MS)
    })

    it('기본 타이머는 프로세스 종료를 붙잡지 않는다', () => {
      const setIntervalSpy = vi.spyOn(globalThis, 'setInterval')
      const directory = createFamilyDirectory(load)
      directory.start(onError)
      const [timer] = setIntervalSpy.mock.results
      expect((timer?.value as NodeJS.Timeout).hasRef()).toBe(false)

      directory.stop()
      setIntervalSpy.mockRestore()
    })
  })
})
