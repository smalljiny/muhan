import type { LiveCharacter } from '../world/liveCharacterRegistry.js'
import { safeLogError } from './isolate.js'
import type { LiveWorldWiring } from './liveWorldWiring.js'
import { deliverMemos } from './memoNoticeWiring.js'

/**
 * 접속 편지 알림 연결(post-office-mail D5·D8) — 원본 `init_ply`(`player.c:251-253`)가 접속 때 우편함에
 * 편지가 있으면 "편지가 와 있습니다"를 알리던 것을 옮긴다. `createLiveWorldWiring` 결과의 라이브 배치
 * (`entry.place`)를 감싸 본인에게 `mail:waiting`을 한 번 보낸다.
 *
 * - 새 배치 기준은 입장 공지(`worldNoticeWiring.ts`)와 같다 — 내부 `place` 호출 **전** 레지스트리에 없던
 *   캐릭터만 알린다. link-dead 재연결(rebind)은 알리지 않는다.
 * - 우편함 조회는 비동기이고 `place`는 기다리지 않는다. 그래서 알림은 `session:entered`·진입 뷰 뒤에
 *   도착한다(D5). 조회가 풀린 때 레지스트리에 그 배치가 없으면(연결 종료·재배치) 보내지 않는다.
 * - 조회 실패(동기 throw·reject)는 `safeLogError`로 기록만 하고 배치 흐름으로 새지 않는다.
 * - `memoStore`가 있으면 같은 새 배치에서 메모 전달(`memoNoticeWiring.ts`)을 먼저 끝낸 뒤 편지를 조회한다.
 *   원본도 메모(R3, `player.c:243-248`) 다음에 편지 알림(R4, `:251-253`)을 보인다(offline-memo-notes D15).
 *   메모 단계가 실패해도 편지 알림은 돈다. 메모를 기다리는 사이 배치가 끝났으면 편지를 조회하지 않는다.
 *   `memoStore`가 없으면 편지 조회를 `place` 안에서 바로 시작한다.
 * - `mailStore`와 `memoStore`가 모두 없으면 같은 참조를 돌려준다. `entry`의 `place` 밖 필드와 묶음의 다른 필드는 같은 참조로 둔다.
 */
export function withMailNotice(wiring: LiveWorldWiring): LiveWorldWiring {
  const store = wiring.mailStore
  const { memoStore } = wiring
  if (store === undefined && memoStore === undefined) return wiring
  const { castDeps } = wiring
  const binding = wiring.liveWorldBinding
  const innerEntry = binding.entry
  // 캐릭터별 배치 세대 — 라이브 엔트리는 상태가 바뀔 때마다 새 객체로 교체되므로 참조 대신 세대로 같은 배치를 판정한다.
  const generations = new Map<string, number>()

  const notify = (characterId: string, generation: number): void => {
    if (store === undefined) return
    const logError = safeLogError(castDeps.logger)
    const fail = (err: unknown): void => logError({ err, characterId }, '편지 알림 조회 실패')
    try {
      // 송신 실패도 같은 catch로 기록한다(배치 흐름은 이미 끝났다).
      store
        .hasLetters(characterId)
        .then((has) => {
          // 조회 중 끊었다 다시 들어오면 새 배치가 따로 알린다 — 같은 배치일 때만 보내 두 번 가지 않게 한다.
          const sameBatch = generations.get(characterId) === generation
          if (has && sameBatch && castDeps.liveRegistry.get(characterId) !== undefined) {
            castDeps.sendToCharacter(characterId, { type: 'mail:waiting' })
          }
        })
        .catch(fail)
    } catch (err) {
      fail(err)
    }
  }

  const place = (live: LiveCharacter): LiveCharacter => {
    const characterId = live.character._id
    const isNew = castDeps.liveRegistry.get(characterId) === undefined
    const placed = innerEntry.place(live)
    if (isNew) {
      const generation = (generations.get(characterId) ?? 0) + 1
      generations.set(characterId, generation)
      if (memoStore === undefined) notify(characterId, generation)
      else {
        const isCurrentBatch = (): boolean =>
          generations.get(characterId) === generation &&
          castDeps.liveRegistry.get(characterId) !== undefined
        const { sendToCharacter, logger } = castDeps
        void deliverMemos(
          { store: memoStore, sendToCharacter, logger },
          characterId,
          isCurrentBatch,
        )
          // deliverMemos는 reject하지 않으므로 메모 단계가 실패해도 이어진다.
          .then(() => {
            if (isCurrentBatch()) notify(characterId, generation)
          })
      }
    }
    return placed
  }

  return { ...wiring, liveWorldBinding: { ...binding, entry: { ...innerEntry, place } } }
}
