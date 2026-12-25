// Web Audio 대역 — jsdom에는 AudioContext가 없다. 만든 컨텍스트, 음의 시작·끝, 음량 예약을 기록하고, 상태와
// resume의 결과를 테스트가 정한다.
import { vi } from 'vitest'

interface GainEvent {
  readonly kind: 'set' | 'linear' | 'exponential'
  readonly value: number
  readonly time: number
}

class FakeNode {
  readonly targets: FakeNode[] = []

  connect(target: FakeNode): FakeNode {
    this.targets.push(target)
    return target
  }

  disconnect(): void {
    this.targets.length = 0
  }

  /** 이 노드에서 to까지 이어져 있는가. */
  reaches(to: FakeNode): boolean {
    return this.targets.some((target) => target === to || target.reaches(to))
  }
}

class FakeOscillator extends FakeNode {
  type = 'sine'
  readonly frequency = { value: 440 }
  startedAt: number | undefined
  stoppedAt: number | undefined

  start(time: number): void {
    this.startedAt = time
  }

  stop(time: number): void {
    this.stoppedAt = time
  }
}

class FakeGain extends FakeNode {
  readonly events: GainEvent[] = []
  private readonly record =
    (kind: GainEvent['kind']) =>
    (value: number, time: number): void => {
      this.events.push({ kind, value, time })
    }
  readonly gain = {
    value: 1,
    setValueAtTime: this.record('set'),
    linearRampToValueAtTime: this.record('linear'),
    exponentialRampToValueAtTime: this.record('exponential'),
  }
}

interface FakeAudioOptions {
  readonly state?: string
  /** resume이 할 일. 주지 않으면 곧바로 running이 되고 이행한다. */
  readonly onResume?: (context: FakeAudioContext) => Promise<void>
}

export class FakeAudioContext {
  state: string
  currentTime = 10
  readonly destination = new FakeNode()
  readonly oscillators: FakeOscillator[] = []
  readonly gains: FakeGain[] = []
  readonly resume = vi.fn((): Promise<void> => {
    if (this.options.onResume !== undefined) return this.options.onResume(this)
    this.state = 'running'
    return Promise.resolve()
  })

  constructor(private readonly options: FakeAudioOptions = {}) {
    this.state = options.state ?? 'running'
  }

  createOscillator(): FakeOscillator {
    const node = new FakeOscillator()
    this.oscillators.push(node)
    return node
  }

  createGain(): FakeGain {
    const node = new FakeGain()
    this.gains.push(node)
    return node
  }

  /** 시작했고 출력까지 이어진, 실제로 들리는 음. */
  get heard(): readonly FakeOscillator[] {
    return this.oscillators.filter(
      (node) => node.startedAt !== undefined && node.reaches(this.destination),
    )
  }

  /** 낸 소리의 수. 소리 하나는 두 음이다. */
  get sounds(): number {
    return this.heard.length / 2
  }
}

/** 전역 AudioContext를 바꾸고, 앞으로 만들어지는 컨텍스트가 쌓이는 배열을 준다. */
export function stubAudioContext(options: FakeAudioOptions = {}): readonly FakeAudioContext[] {
  const contexts: FakeAudioContext[] = []
  vi.stubGlobal(
    'AudioContext',
    class extends FakeAudioContext {
      constructor() {
        super(options)
        contexts.push(this)
      }
    },
  )
  return contexts
}

/** 테스트가 풀어 줄 때까지 resume이 끝나지 않는 AudioContext. release를 부르면 running이 되고 밀린 것이 모두 이행한다. */
export function stubBlockedAudio() {
  const waiting: (() => void)[] = []
  const contexts = stubAudioContext({
    state: 'suspended',
    onResume: (context) =>
      new Promise((resolve) => {
        waiting.push(() => {
          context.state = 'running'
          resolve()
        })
      }),
  })
  const release = () => waiting.splice(0).forEach((resolve) => resolve())
  return { contexts, release }
}
