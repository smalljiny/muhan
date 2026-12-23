import type { LiveCharacter } from '../world/liveCharacterRegistry.js'
import { reconcileActor } from './handlers/familyActor.js'
import { sendEntryNews } from './handlers/familyNews.js'
import { safeLogError } from './isolate.js'
import type { LiveWorldWiring } from './liveWorldWiring.js'

/**
 * 접속 소속 정리 연결(family-guild-membership 스펙 §3.4, D15) — 원본 `init_ply`(`player.c:69-82`)가 접속 때
 * 해체된 패거리의 소속을 풀고 두목을 다시 정하던 것을 옮긴다. 라이브 배치(`entry.place`)를 감싸, 접속해 있지
 * 않던 동안 바뀐 소속(해체·추방·운영자 지정)을 캐릭터 거울에 반영한다.
 *
 * - 새 배치 기준은 입장 공지·편지 알림(`mailNoticeWiring.ts`)과 같다 — 내부 `place` 호출 **전** 레지스트리에
 *   없던 캐릭터만 정리한다. link-dead 재연결(rebind)은 하지 않는다.
 * - `place`는 기다리지 않으므로 정리가 끝날 때까지 옛 거울이 남는다. 그동안 옛 패거리의 말이 오가지 않게 배치와
 *   같은 동기 구간에서 미확인으로 표시하고, 성공한 정리가 지운다(family-membership-hardening 스펙 §3.3).
 *   읽는 동안 그 배치가 끝났으면 적용하지 않는다.
 * - 정리한 결과가 패거리원이면 패거리 공지를 한 번 보낸다(family-talk-news 스펙 §3.3, 원본 `player.c:234-241`).
 *   메모·편지 알림과의 순서는 보장하지 않는다.
 * - 실패는 기록만 하고 배치 흐름으로 새지 않는다. 표시가 남아 패거리말은 계속 막히고, 다음 패거리 명령이나
 *   접속, 60초마다 도는 주기 점검(`familySweep.ts`)이 다시 정리한다.
 * - `familyStore`가 없으면 같은 참조를 돌려준다. `place` 밖 필드는 같은 참조로 둔다.
 */
export function withFamilyEntry(wiring: LiveWorldWiring): LiveWorldWiring {
  const { familyStore: store, castDeps, liveWorldBinding: binding } = wiring
  if (store === undefined) return wiring
  const { liveRegistry, markCharacterDirty, sendToCharacter, logger } = castDeps
  const innerEntry = binding.entry
  // 라이브 엔트리는 상태가 바뀔 때마다 새 객체라, 같은 배치인지는 참조 대신 캐릭터별 세대로 판정한다.
  // 미확인 표시의 토큰은 정리가 성공하면 지워져, 그 뒤 공지를 보낼 때까지 배치를 가릴 세대를 대신하지 못한다.
  const generations = new Map<string, number>()

  const place = (live: LiveCharacter): LiveCharacter => {
    const characterId = live.character._id
    const isNew = liveRegistry.get(characterId) === undefined
    // 배치가 등록한 뒤에 던져도 막힌 채로 남도록 먼저 표시한다.
    if (isNew) store.tracker.markUnverified(characterId)
    const placed = innerEntry.place(live)
    if (isNew) {
      const generation = (generations.get(characterId) ?? 0) + 1
      generations.set(characterId, generation)
      const isCurrent = (): boolean => generations.get(characterId) === generation
      const logFailure = (message: string) => (err: unknown) =>
        safeLogError(logger)({ err, characterId }, message)
      reconcileActor({ store, liveRegistry, markCharacterDirty }, characterId, isCurrent)
        .then((actor) => {
          if (actor?.standing.status !== 'member') return undefined
          const { id } = actor.standing.family
          // 공지 실패는 여기서 삼켜 정리 실패로 다시 기록되지 않는다.
          return sendEntryNews(
            { store, liveRegistry, sendToCharacter },
            characterId,
            id,
            isCurrent,
          ).catch(logFailure('접속 패거리 공지 실패'))
        })
        .catch(logFailure('접속 소속 정리 실패'))
    }
    return placed
  }

  return { ...wiring, liveWorldBinding: { ...binding, entry: { ...innerEntry, place } } }
}
