// 이야기 소리 테스트(tell-sound 스펙 §3.1의 5초 제한과 §3.2).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { FakeAudioContext, stubAudioContext, stubBlockedAudio } from '../test/audioContext.testutil'
import { createTellSound } from './tellSound'

let now = 0
const rejections: unknown[] = []
const recordRejection = (reason: unknown) => {
  rejections.push(reason)
}

/** 밀린 Promise 콜백과, Node가 처리되지 않은 거부를 알리는 차례까지 지나가게 한다. */
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 5))

/** release가 밀린 Promise 콜백까지 지나가게 하는 막힌 소리. */
function blockedAudio() {
  const { contexts, release } = stubBlockedAudio()
  return {
    contexts,
    release: async () => {
      release()
      await flush()
    },
  }
}

beforeEach(() => {
  now = 1000
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  rejections.length = 0
  process.on('unhandledRejection', recordRejection)
})

afterEach(() => {
  process.off('unhandledRejection', recordRejection)
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('컨텍스트', () => {
  it('부르기 전에는 만들지 않고, 여러 번 불러도 하나만 만든다', () => {
    const contexts = stubAudioContext()
    const sound = createTellSound()
    expect(contexts).toHaveLength(0)

    sound.unlock()
    sound.notify()
    now += 5000
    sound.notify()
    sound.preview()

    expect(contexts).toHaveLength(1)
    expect(contexts[0]?.sounds).toBe(3)
  })

  it('unlock은 멈춰 있을 때만 resume을 부르고 소리는 내지 않는다', async () => {
    const contexts = stubAudioContext({ state: 'suspended' })
    const sound = createTellSound()

    sound.unlock()
    expect(contexts[0]?.resume).toHaveBeenCalledTimes(1)
    await flush()
    sound.unlock()
    expect(contexts[0]?.resume).toHaveBeenCalledTimes(1)

    // iOS는 전화가 오면 도중에 멈춘다. 다음 누름에서 다시 푼다.
    contexts[0]!.state = 'interrupted'
    sound.unlock()
    expect(contexts[0]?.resume).toHaveBeenCalledTimes(2)
    expect(contexts[0]?.sounds).toBe(0)
  })
})

describe('소리의 모양', () => {
  it('겹치지 않는 두 사인음이고 모두 합쳐 0.4초 이하다', () => {
    const contexts = stubAudioContext()
    createTellSound().notify()

    const notes = contexts[0]!.heard
    expect(notes.map(({ type }) => type)).toEqual(['sine', 'sine'])
    const [first, second] = notes
    expect(first!.startedAt).toBeGreaterThanOrEqual(contexts[0]!.currentTime)
    expect(first!.stoppedAt).toBeGreaterThan(first!.startedAt!)
    expect(second!.startedAt).toBeGreaterThanOrEqual(first!.stoppedAt!)
    expect(second!.stoppedAt).toBeGreaterThan(second!.startedAt!)
    expect(second!.stoppedAt! - contexts[0]!.currentTime).toBeLessThanOrEqual(0.4)
  })

  it('음량은 0.2 이하이고 음마다 0에서 올라갔다가 0으로 내려온다', () => {
    const contexts = stubAudioContext()
    createTellSound().notify()

    const events = contexts[0]!.gains.flatMap((node) => node.events)
    const peak = Math.max(...events.map(({ value }) => value))
    expect(peak).toBeGreaterThan(0)
    expect(peak).toBeLessThanOrEqual(0.2)

    const notes = contexts[0]!.heard
    expect(notes).toHaveLength(2)
    for (const { startedAt, stoppedAt } of notes) {
      const during = events.filter(({ time }) => time >= startedAt! && time <= stoppedAt!)
      expect(during).toContainEqual({ kind: 'set', value: 0, time: startedAt })
      expect(during).toContainEqual({ kind: 'linear', value: 0, time: stoppedAt })
      expect(during.some(({ kind, value }) => kind === 'linear' && value > 0)).toBe(true)
    }
  })
})

describe('notify의 5초 제한', () => {
  it('마지막으로 낸 때부터 5초 안에는 내지 않고, 5초가 되면 다시 낸다', () => {
    const contexts = stubAudioContext()
    const sound = createTellSound()

    sound.notify()
    now += 4999
    sound.notify()
    expect(contexts[0]?.sounds).toBe(1)

    // 내지 않은 것은 기준 시각을 옮기지 않는다.
    now += 1
    sound.notify()
    expect(contexts[0]?.sounds).toBe(2)

    now += 4999
    sound.notify()
    expect(contexts[0]?.sounds).toBe(2)
  })

  it('미리 듣기는 제한을 받지 않고, 바로 뒤에 온 이야기를 막지도 제한을 늘리지도 않는다', () => {
    const contexts = stubAudioContext()
    const sound = createTellSound()

    sound.preview()
    sound.notify()
    expect(contexts[0]?.sounds).toBe(2)

    now += 3000
    sound.preview()
    expect(contexts[0]?.sounds).toBe(3)
    now += 2000
    sound.notify()
    expect(contexts[0]?.sounds).toBe(4)
  })

  it('내다가 실패한 것은 들리지 않고 기준 시각도 옮기지 않는다', () => {
    const contexts = stubAudioContext()
    const sound = createTellSound()
    sound.unlock()
    const context = contexts[0]!
    // 둘째 음을 만들다가 실패한다 — 첫 음만 들려서도 안 된다.
    const create = context.createOscillator.bind(context)
    const failing = vi
      .spyOn(context, 'createOscillator')
      .mockImplementationOnce(create)
      .mockImplementationOnce(() => {
        throw new Error('NotSupportedError')
      })

    expect(() => sound.notify()).not.toThrow()
    expect(failing).toHaveBeenCalledTimes(2)
    expect(context.heard).toHaveLength(0)

    sound.notify()
    expect(context.sounds).toBe(1)
  })
})

describe('막혀 있을 때', () => {
  it('막혀 있던 동안의 이야기는 풀린 뒤에도 나지 않고, 풀린 뒤의 이야기는 바로 난다', async () => {
    const { contexts, release } = blockedAudio()
    const sound = createTellSound()

    sound.notify()
    sound.unlock()
    sound.notify()
    await release()
    expect(contexts[0]?.state).toBe('running')
    expect(contexts[0]?.sounds).toBe(0)

    sound.notify()
    expect(contexts[0]?.sounds).toBe(1)
  })

  it('미리 듣기는 resume이 이행한 뒤에 난다', async () => {
    const { contexts, release } = blockedAudio()
    createTellSound().preview()
    expect(contexts[0]?.resume).toHaveBeenCalledTimes(1)
    await flush()
    expect(contexts[0]?.sounds).toBe(0)

    now += 1000
    await release()
    expect(contexts[0]?.sounds).toBe(1)
  })

  it('1초가 넘게 지나 풀리면 미리 듣기를 버린다', async () => {
    const { contexts, release } = blockedAudio()
    createTellSound().preview()

    now += 1001
    await release()
    expect(contexts[0]?.state).toBe('running')
    expect(contexts[0]?.sounds).toBe(0)
  })

  it('이행했어도 running이 아니면 내지 않는다', async () => {
    const contexts = stubAudioContext({ state: 'suspended', onResume: () => Promise.resolve() })
    createTellSound().preview()
    await flush()
    expect(contexts[0]?.resume).toHaveBeenCalledTimes(1)
    expect(contexts[0]?.sounds).toBe(0)
  })

  it('기다리는 미리 듣기가 여럿이어도 한 번만 난다', async () => {
    const { contexts, release } = blockedAudio()
    const sound = createTellSound()
    sound.preview()
    sound.preview()
    sound.preview()
    await release()
    expect(contexts[0]?.sounds).toBe(1)
  })

  it('기다리는 사이에 풀려 바로 낸 미리 듣기가 있으면 밀린 것은 내지 않는다', async () => {
    const { contexts, release } = blockedAudio()
    const sound = createTellSound()
    sound.preview()
    contexts[0]!.state = 'running'
    sound.preview()
    expect(contexts[0]?.sounds).toBe(1)
    await release()
    expect(contexts[0]?.sounds).toBe(1)
  })
})

describe('소리를 낼 수 없는 환경', () => {
  const useAll = async () => {
    const sound = createTellSound()
    expect(() => {
      sound.unlock()
      sound.notify()
      sound.preview()
    }).not.toThrow()
    await flush()
    expect(rejections).toEqual([])
    return sound
  }

  it('AudioContext가 없으면 조용히 넘어간다', async () => {
    vi.stubGlobal('AudioContext', undefined)
    await useAll()
  })

  it('생성이 던지면 조용히 넘어가고, 다음에 만들어지면 그때부터 낸다', async () => {
    const attempts = vi.fn()
    vi.stubGlobal(
      'AudioContext',
      class {
        constructor() {
          attempts()
          throw new Error('NotSupportedError')
        }
      },
    )
    const sound = await useAll()
    expect(attempts).toHaveBeenCalled()

    const contexts = stubAudioContext()
    sound.notify()
    expect(contexts[0]?.sounds).toBe(1)
  })

  it.each<{ name: string; onResume: (context: FakeAudioContext) => Promise<void> }>([
    { name: '거부되면', onResume: () => Promise.reject(new Error('NotAllowedError')) },
    {
      name: '바로 던지면',
      onResume: () => {
        throw new Error('InvalidStateError')
      },
    },
  ])('resume이 $name 처리되지 않은 거부 없이 넘어간다', async ({ onResume }) => {
    const contexts = stubAudioContext({ state: 'suspended', onResume })
    await useAll()
    expect(contexts[0]?.resume).toHaveBeenCalledTimes(2)
    expect(contexts[0]?.sounds).toBe(0)
  })

  it('resume 뒤에 내다가 실패해도 처리되지 않은 거부가 없다', async () => {
    const { contexts, release } = blockedAudio()
    createTellSound().preview()
    const createGain = vi.spyOn(contexts[0]!, 'createGain').mockImplementation(() => {
      throw new Error('NotSupportedError')
    })
    await release()
    expect(createGain).toHaveBeenCalledOnce()
    expect(rejections).toEqual([])
  })
})
