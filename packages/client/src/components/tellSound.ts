// 이야기가 온 것을 알리는 짧은 두 음(tell-sound 스펙 §3.1·§3.2). 소리 파일 없이 Web Audio로 만든다.
//
// - AudioContext는 처음 필요할 때 하나만 만들고 계속 쓴다. 켜졌는지는 부르는 쪽(useTellSound)이 본다.
// - 브라우저는 사람이 페이지를 조작하기 전에는 소리를 막는다. 막혀 있던 동안의 소리는 버리고 나중에 몰아서 내지 않는다.
// - 소리는 편의 기능이다. API가 없거나, 만들고 내고 푸는 중에 난 오류는 모두 조용히 삼킨다.

/** 두 음의 높이(Hz). 차례로 낸다. */
const NOTE_FREQUENCIES = [660, 880] as const
/** 음 하나의 길이(초). 쉬지 않고 이어 내므로 전체는 0.3초다(상한 0.4초). */
const NOTE_SECONDS = 0.15
/** 0에서 가장 큰 음량까지 올라가는 시간(초). 갑자기 시작하면 딱 소리가 난다. */
const ATTACK_SECONDS = 0.01
/** 가장 큰 음량(상한 0.2). */
const PEAK_GAIN = 0.15

/** 이야기의 소리는 이 시간(ms)에 한 번까지 낸다. */
const NOTIFY_INTERVAL_MS = 5000
/** 미리 듣기는 켠 때부터 이 시간(ms) 안에 풀렸을 때만 낸다. */
const PREVIEW_WAIT_MS = 1000

interface TellSound {
  /** 사람이 조작할 때 부른다. 막혀 있으면 풀어 달라고 한다. 소리는 내지 않는다. */
  readonly unlock: () => void
  /** 이야기가 왔다. 지금 낼 수 있고 마지막으로 낸 때부터 5초가 지났을 때만 낸다. */
  readonly notify: () => void
  /** 켤 때 들려준다. 5초 제한을 받지 않고 기준 시각도 바꾸지 않는다. */
  readonly preview: () => void
  /** 끌 때 부른다. 풀리기를 기다리던 미리 듣기를 버린다. */
  readonly cancelPreview: () => void
}

function createContext(): AudioContext | null {
  try {
    // lib.dom은 늘 있다고 선언하므로 없을 수 있는 값으로 받는다.
    const host: { readonly AudioContext?: typeof AudioContext } = window
    return host.AudioContext === undefined ? null : new host.AudioContext()
  } catch {
    return null
  }
}

/** 멈춘 컨텍스트를 푼다. 바로 던지거나 거부되면 false다. */
async function resume(context: AudioContext): Promise<boolean> {
  try {
    await context.resume()
    return true
  } catch {
    return false
  }
}

/** 두 음을 지금부터 차례로 낸다. 냈으면 true다. */
function play(context: AudioContext): boolean {
  if (context.state !== 'running') return false
  try {
    const volume = context.createGain()
    const base = context.currentTime
    NOTE_FREQUENCIES.forEach((frequency, index) => {
      const start = base + index * NOTE_SECONDS
      const end = base + (index + 1) * NOTE_SECONDS
      volume.gain.setValueAtTime(0, start)
      volume.gain.linearRampToValueAtTime(PEAK_GAIN, start + ATTACK_SECONDS)
      volume.gain.linearRampToValueAtTime(0, end)

      const note = context.createOscillator()
      note.type = 'sine'
      note.frequency.value = frequency
      note.connect(volume)
      note.start(start)
      note.stop(end)
    })
    // 출력에는 마지막에 잇는다. 도중에 실패하면 반쪽짜리 소리도 나지 않는다.
    volume.connect(context.destination)
    return true
  } catch {
    return false
  }
}

export function createTellSound(): TellSound {
  let context: AudioContext | null = null
  let lastNotifiedAt: number | null = null
  // 풀리기를 기다리는 미리 듣기의 요청 시각. 여럿이면 마지막 것만 남아 한 번만 난다.
  let previewRequestedAt: number | null = null

  const ensureContext = () => (context ??= createContext())

  const playWaitingPreview = (target: AudioContext) => {
    if (previewRequestedAt === null) return
    const waited = performance.now() - previewRequestedAt
    previewRequestedAt = null
    if (waited <= PREVIEW_WAIT_MS) play(target)
  }

  return {
    unlock: () => {
      const target = ensureContext()
      if (target !== null && target.state !== 'running') void resume(target)
    },
    notify: () => {
      const target = ensureContext()
      if (target === null) return
      const now = performance.now()
      if (lastNotifiedAt !== null && now - lastNotifiedAt < NOTIFY_INTERVAL_MS) return
      if (play(target)) lastNotifiedAt = now
    },
    preview: () => {
      const target = ensureContext()
      if (target === null) return
      previewRequestedAt = performance.now()
      if (target.state === 'running') {
        playWaitingPreview(target)
        return
      }
      void resume(target).then((resumed) => {
        if (resumed) playWaitingPreview(target)
      })
    },
    cancelPreview: () => {
      previewRequestedAt = null
    },
  }
}
