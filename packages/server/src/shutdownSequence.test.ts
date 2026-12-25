import { describe, expect, it, vi } from 'vitest'
import { runShutdownSequence, type ShutdownSteps } from './shutdownSequence.js'

/** 종료 순서의 단위 테스트(shutdown-waits-for-commands 스펙 §3.3). 단계마다 이름을 기록하고 원하는 단계만 던진다. */

type StepName = keyof ShutdownSteps

const TAIL = ['waitForCommands', 'flushSaves', 'closeDb']

function setup(failures: Partial<Record<StepName, Error>> = {}) {
  const calls: StepName[] = []
  const step = (name: StepName) => () => {
    calls.push(name)
    const failure = failures[name]
    if (failure !== undefined) throw failure
  }
  const asyncStep = (name: StepName) => () => Promise.resolve().then(step(name))
  const steps: ShutdownSteps = {
    stopIntake: step('stopIntake'),
    convergeSessions: step('convergeSessions'),
    closeApp: asyncStep('closeApp'),
    waitForCommands: asyncStep('waitForCommands'),
    flushSaves: asyncStep('flushSaves'),
    closeDb: asyncStep('closeDb'),
  }
  return { calls, steps }
}

describe('runShutdownSequence', () => {
  it('세션 종결과 app.close 뒤에 명령을 기다리고, 저장한 다음 연결을 닫는다', async () => {
    const { calls, steps } = setup()

    await expect(runShutdownSequence(steps)).resolves.toBeUndefined()

    expect(calls).toEqual([
      'stopIntake',
      'convergeSessions',
      'closeApp',
      'convergeSessions',
      ...TAIL,
    ])
  })

  it('명령 대기가 끝나기 전에는 저장을 시작하지 않는다', async () => {
    const { calls, steps } = setup()
    let finish = (): void => {}
    const waiting = new Promise<void>((resolve) => {
      finish = resolve
    })
    const waitForCommands = vi.fn(() => waiting)
    const done = runShutdownSequence({ ...steps, waitForCommands })
    await new Promise((resolve) => setImmediate(resolve))

    expect(waitForCommands).toHaveBeenCalledTimes(1)
    expect(calls).not.toContain('flushSaves')

    finish()
    await done
    expect(calls.slice(-2)).toEqual(['flushSaves', 'closeDb'])
  })

  it.each([
    { name: 'stopIntake', before: ['stopIntake'] },
    { name: 'convergeSessions', before: ['stopIntake', 'convergeSessions'] },
    { name: 'closeApp', before: ['stopIntake', 'convergeSessions', 'closeApp'] },
  ] as const)(
    '$name이 던져도 대기·저장·닫기를 순서대로 하고 오류를 전달한다',
    async ({ name, before }) => {
      const failure = new Error(name)
      const { calls, steps } = setup({ [name]: failure })

      await expect(runShutdownSequence(steps)).rejects.toBe(failure)

      expect(calls).toEqual([...before, ...TAIL])
    },
  )

  it('2차 세션 종결이 던져도 대기·저장·닫기를 순서대로 하고 오류를 전달한다', async () => {
    const failure = new Error('second converge')
    const { calls, steps } = setup()
    const convergeSessions = vi
      .fn<() => void>()
      .mockImplementationOnce(() => {})
      .mockImplementationOnce(() => {
        throw failure
      })

    await expect(runShutdownSequence({ ...steps, convergeSessions })).rejects.toBe(failure)

    expect(convergeSessions).toHaveBeenCalledTimes(2)
    expect(calls).toEqual(['stopIntake', 'closeApp', ...TAIL])
  })

  it('명령 대기가 거부해도 저장하고 연결을 닫은 뒤 오류를 전달한다', async () => {
    const failure = new Error('wait')
    const { calls, steps } = setup({ waitForCommands: failure })

    await expect(runShutdownSequence(steps)).rejects.toBe(failure)

    expect(calls.slice(-3)).toEqual(TAIL)
  })

  it('명령 대기가 동기로 던져도 저장하고 연결을 닫은 뒤 오류를 전달한다', async () => {
    const failure = new Error('wait sync')
    const { calls, steps } = setup()
    const waitForCommands = (): Promise<void> => {
      throw failure
    }

    await expect(runShutdownSequence({ ...steps, waitForCommands })).rejects.toBe(failure)

    expect(calls.slice(-2)).toEqual(['flushSaves', 'closeDb'])
  })

  it('앞 단계와 명령 대기가 모두 던지면 앞 단계의 오류를 전달한다', async () => {
    const first = new Error('close')
    const { calls, steps } = setup({ closeApp: first, waitForCommands: new Error('wait') })

    await expect(runShutdownSequence(steps)).rejects.toBe(first)

    expect(calls.slice(-3)).toEqual(TAIL)
  })

  it('저장이 던지면 연결을 닫지 않고 오류를 전달한다', async () => {
    const failure = new Error('save')
    const { calls, steps } = setup({ flushSaves: failure })

    await expect(runShutdownSequence(steps)).rejects.toBe(failure)

    expect(calls.at(-1)).toBe('flushSaves')
  })

  it('앞 단계와 저장이 모두 던지면 저장 오류를 전달한다', async () => {
    const failure = new Error('save')
    const { calls, steps } = setup({ closeApp: new Error('close'), flushSaves: failure })

    await expect(runShutdownSequence(steps)).rejects.toBe(failure)

    expect(calls.at(-1)).toBe('flushSaves')
  })

  it('연결 닫기가 던지면 오류를 전달한다', async () => {
    const failure = new Error('db')
    const { steps } = setup({ closeDb: failure })

    await expect(runShutdownSequence(steps)).rejects.toBe(failure)
  })
})
