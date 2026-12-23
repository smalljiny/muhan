import type { ObjectInstance } from 'shared'
import type { EntryLogger } from './liveCharacterEntry.js'
import { overlayPendingHoldings } from './overlayPendingHoldings.js'

/**
 * 저장소 인벤 위에 objects 라우트의 미영속 스냅샷(문서·툼스톤)을 겹친다(D15 재적재 반영).
 *
 * 겹치는 규칙과 정렬은 은행과 함께 쓰는 `overlayPendingHoldings`가 정한다. 여기서는 읽는 주체(이 캐릭터)와
 * 로그만 정한다. 정렬은 라이브 삽입(`insertByInventoryOrder`)과 같은 전순서라 인벤 서수가 재접속·flush 전후로
 * 바뀌지 않는다. 저장소 조회(`findByOwner`의 `_id` 오름차순)는 결정적 조회 순서일 뿐이다.
 *
 * 검증에 실패한 스냅샷은 error 1건을 남기고 **그 건만** 건너뛴다 — 손상 스냅샷 하나 때문에 진입 전체가 막히는
 * 것보다 그 한 건을 저장소 값으로 두는 편이 낫다(캐릭터 overlay와 같은 판단).
 *
 * 입력을 변경하지 않고, 겹친 문서는 pending 스냅샷과 참조를 공유하지 않는다 — 라이브 인벤의 in-place 변이가
 * 대기 중인 스냅샷을 오염시키지 않는다.
 */
export function overlayPendingObjects(
  stored: readonly ObjectInstance[],
  pending: ReadonlyArray<unknown>,
  characterId: string,
  logger: EntryLogger,
): ObjectInstance[] {
  return overlayPendingHoldings(stored, pending, { type: 'character', id: characterId }, (issues) =>
    logger.error(
      { characterId, issues },
      'hydrate: pending objects 스냅샷 검증 실패 — 그 건만 건너뛴다',
    ),
  )
}
