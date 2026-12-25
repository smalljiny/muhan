import type { ServerEvent } from 'shared'
import type { MessageReader } from './wsTestClient.testutil.js'

/** `vi.fn<(characterId, event) => void>()` 송신 spy의 호출 기록 모양. */
interface SendToCharacterSpyLike {
  readonly mock: { readonly calls: Array<[characterId: string, event: ServerEvent]> }
}

/**
 * 전 서버 공지(`chat:notice`) 건너뛰기 헬퍼(test-only) — 사망·입장·퇴장 공지는 라이브 접속자 전원에게 가므로
 * 공지와 무관한 기존 테스트의 엄격한 프레임 순서 단언에 끼어든다. 그 테스트가 공지 프레임만 건너뛰고 나머지
 * 단언을 그대로 두게 한다.
 *
 * - 소켓 리더를 받으면 `next()`가 `chat:notice` 프레임을 건너뛰는 새 리더를 돌려준다.
 * - 송신 기록 배열(`{ event }` 항목)을 받으면 `chat:notice` 항목을 그 자리에서 빼고 같은 배열을 돌려준다.
 * - `sendToCharacter` spy를 받으면 이벤트가 `chat:notice`인 호출 기록을 그 자리에서 뺀다(`receivedBy` 등이
 *   `mock.calls`를 읽는 단위 테스트용). `mock.results`·`invocationCallOrder`·`contexts`는 고치지 않으므로 이 값의
 *   인덱스는 `mock.calls`와 어긋난다 — 그 값을 단언하는 테스트에는 쓰지 않는다.
 */
export function skipWorldNotices(reader: MessageReader): MessageReader
export function skipWorldNotices<T extends { readonly event: ServerEvent }>(sent: T[]): T[]
export function skipWorldNotices(spy: SendToCharacterSpyLike): void
export function skipWorldNotices<T extends { readonly event: ServerEvent }>(
  source: MessageReader | T[] | SendToCharacterSpyLike,
): MessageReader | T[] | void {
  if ('mock' in source) {
    const { calls } = source.mock
    for (let i = calls.length - 1; i >= 0; i -= 1) {
      if (calls[i]?.[1].type === 'chat:notice') calls.splice(i, 1)
    }
    return
  }
  if (Array.isArray(source)) {
    for (let i = source.length - 1; i >= 0; i -= 1) {
      if (source[i]?.event.type === 'chat:notice') source.splice(i, 1)
    }
    return source
  }
  return {
    async next(timeoutMs?: number): Promise<ServerEvent> {
      for (;;) {
        const event = await source.next(timeoutMs)
        if (event.type !== 'chat:notice') return event
      }
    },
  }
}
