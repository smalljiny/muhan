import { objectSchema, objectTombstoneSchema, type ObjectInstance } from 'shared'
import { compareInventoryOrder } from '../items/inventoryOrder.js'
import type { EntryLogger } from './liveCharacterEntry.js'

/**
 * 저장소 인벤 위에 objects 라우트의 미영속 스냅샷(문서·툼스톤)을 겹친다(D15 재적재 반영).
 *
 * 규칙:
 *  - 툼스톤의 id → 제외(삭제 대기 중인 문서가 되살아나지 않는다)
 *  - owner가 이 캐릭터인 문서 → 추가 또는 같은 id 교체(줍기 등 쓰기 대기 중인 문서)
 *  - owner가 다른 주체인 문서 → 제외(저장소에 같은 id가 있어도 — 소유가 옮겨 간 것이다)
 *  - 결과는 `compareInventoryOrder`(이름 → adjustment → `_id` 바이트) 오름차순 — 라이브 삽입
 *    (`insertByInventoryOrder`)과 같은 전순서라 인벤 서수가 재접속·flush 전후로 바뀌지 않는다. 저장소
 *    조회(`findByOwner`의 `_id` 오름차순)는 결정적 조회 순서일 뿐이고 여기서 다시 정렬한다.
 *
 * pending은 save 계층이 검증 없이 보관한 원시 스냅샷(`unknown`)이다. 여기가 소비 지점이므로 툼스톤·
 * 문서 스키마로 직접 검증한다. 둘 다 아니면 error 1건을 남기고 **그 건만** 건너뛴다 — 손상 스냅샷 하나
 * 때문에 진입 전체가 막히는 것보다 그 한 건을 저장소 값으로 두는 편이 낫다(캐릭터 overlay와 같은 판단).
 *
 * 입력을 변경하지 않는다. 겹친 문서는 safeParse가 새로 만든 값이라 앞으로 영속될 pending 스냅샷과
 * 참조를 공유하지 않는다 — 라이브 인벤의 in-place 변이가 대기 중인 스냅샷을 오염시키지 않는다.
 */
export function overlayPendingObjects(
  stored: readonly ObjectInstance[],
  pending: ReadonlyArray<unknown>,
  characterId: string,
  logger: EntryLogger,
): ObjectInstance[] {
  const byId = new Map<string, ObjectInstance>(stored.map((obj) => [obj._id, obj]))

  for (const snapshot of pending) {
    const tombstone = objectTombstoneSchema.safeParse(snapshot)
    if (tombstone.success) {
      byId.delete(tombstone.data._id)
      continue
    }

    const doc = objectSchema.safeParse(snapshot)
    if (!doc.success) {
      logger.error(
        { characterId, issues: doc.error.issues },
        'hydrate: pending objects 스냅샷 검증 실패 — 그 건만 건너뛴다',
      )
      continue
    }

    const { owner } = doc.data
    if (owner.type === 'character' && owner.id === characterId) {
      byId.set(doc.data._id, doc.data)
    } else {
      byId.delete(doc.data._id)
    }
  }

  return [...byId.values()].sort(compareInventoryOrder)
}
