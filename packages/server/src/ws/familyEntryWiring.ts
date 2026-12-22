import type { LiveCharacter } from '../world/liveCharacterRegistry.js'
import { reconcileActor } from './handlers/familyActor.js'
import { safeLogError } from './isolate.js'
import type { LiveWorldWiring } from './liveWorldWiring.js'

/**
 * 접속 소속 정리 연결(family-guild-membership 스펙 §3.4, D15) — 원본 `init_ply`(`player.c:69-82`)가 접속 때
 * 해체된 패거리의 소속을 풀고 두목을 다시 정하던 것을 옮긴다. 라이브 배치(`entry.place`)를 감싸, 접속해 있지
 * 않던 동안 바뀐 소속(해체·추방·운영자 지정)을 캐릭터 거울에 반영한다.
 *
 * - 새 배치 기준은 입장 공지·편지 알림(`mailNoticeWiring.ts`)과 같다 — 내부 `place` 호출 **전** 레지스트리에
 *   없던 캐릭터만 정리한다. link-dead 재연결(rebind)은 하지 않는다.
 * - `place`는 기다리지 않으므로 아주 짧게 옛 거울이 보일 수 있다(스펙 §3.9). 읽는 동안 그 배치가 끝났으면
 *   적용하지 않는다.
 * - 실패는 기록만 하고 배치 흐름으로 새지 않는다. 다음 패거리 명령이나 접속이 다시 정리한다.
 * - `familyStore`가 없으면 같은 참조를 돌려준다. `place` 밖 필드는 같은 참조로 둔다.
 */
export function withFamilyEntry(wiring: LiveWorldWiring): LiveWorldWiring {
  const { familyStore: store, castDeps, liveWorldBinding: binding } = wiring
  if (store === undefined) return wiring
  const { liveRegistry, markCharacterDirty, logger } = castDeps
  const innerEntry = binding.entry
  // 라이브 엔트리는 상태가 바뀔 때마다 새 객체라, 같은 배치인지는 참조 대신 캐릭터별 세대로 판정한다.
  const generations = new Map<string, number>()

  const place = (live: LiveCharacter): LiveCharacter => {
    const characterId = live.character._id
    const isNew = liveRegistry.get(characterId) === undefined
    const placed = innerEntry.place(live)
    if (isNew) {
      const generation = (generations.get(characterId) ?? 0) + 1
      generations.set(characterId, generation)
      reconcileActor(
        { store, liveRegistry, markCharacterDirty },
        characterId,
        () => generations.get(characterId) === generation,
      ).catch((err: unknown) => {
        safeLogError(logger)({ err, characterId }, '접속 소속 정리 실패')
      })
    }
    return placed
  }

  return { ...wiring, liveWorldBinding: { ...binding, entry: { ...innerEntry, place } } }
}
