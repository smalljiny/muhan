// 끈 채팅 채널 목록의 브라우저 저장(chat-channel-stream-filter 스펙 §3.4).
// - 끈 채널만 저장한다. 나중에 채널이 늘면 새 채널은 켜진 채로 시작한다(D7).
// - 저장은 편의 기능이라 읽기·쓰기 실패를 모두 조용히 삼킨다. 읽기 실패는 빈 집합(모두 켬)이다.
import { CHAT_STREAM_CHANNELS, type ChatStreamChannel } from './streamChannel'

const STORAGE_KEY = 'muhan:eventLog:hiddenChannels:v1'

const CHANNEL_IDS = CHAT_STREAM_CHANNELS.map(({ id }) => id)

interface StoredHiddenChannels {
  readonly hidden: readonly string[]
}

function isStoredHiddenChannels(value: unknown): value is StoredHiddenChannels {
  return (
    typeof value === 'object' &&
    value !== null &&
    'hidden' in value &&
    Array.isArray(value.hidden) &&
    value.hidden.every((item) => typeof item === 'string')
  )
}

/** 저장된 끈 채널을 읽는다. 알 수 없는 채널 이름은 다른 버전이 쓴 값일 수 있어 그것만 버린다. */
export function loadHiddenChannels(
  storage: Pick<Storage, 'getItem'>,
): ReadonlySet<ChatStreamChannel> {
  try {
    const raw = storage.getItem(STORAGE_KEY)
    const parsed: unknown = raw === null ? null : JSON.parse(raw)
    if (!isStoredHiddenChannels(parsed)) return new Set()
    return new Set(CHANNEL_IDS.filter((id) => parsed.hidden.includes(id)))
  } catch {
    // 저장소 접근 거부나 깨진 JSON — 기본값으로 시작한다.
    return new Set()
  }
}

/** 끈 채널을 저장한다. 실패해도 화면 상태는 호출자의 메모리에 남는다. */
export function saveHiddenChannels(
  storage: Pick<Storage, 'setItem'>,
  hidden: ReadonlySet<ChatStreamChannel>,
): void {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify({ hidden: [...hidden] }))
  } catch {
    // 용량 초과나 보안 정책 — 이번 세션은 메모리 상태로만 동작한다.
  }
}
