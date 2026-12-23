import { objectSchema, objectTombstoneSchema, type ObjectInstance, type ObjectOwner } from 'shared'
import { compareInventoryOrder } from '../items/inventoryOrder.js'

/** 원시 값에서 문자열 `_id`를 읽는다. 없거나 문자열이 아니면 undefined. */
function rawId(snapshot: object): string | undefined {
  return '_id' in snapshot && typeof snapshot._id === 'string' ? snapshot._id : undefined
}

/** 원시 값의 `owner`가 종류와 id를 알 수 있는 값이고 `reader`가 아닌지. 알 수 없으면 false다. */
function isOwnedByOther(snapshot: object, reader: ObjectOwner): boolean {
  if (!('owner' in snapshot)) return false
  const { owner } = snapshot
  if (typeof owner !== 'object' || owner === null) return false
  if (!('type' in owner) || typeof owner.type !== 'string') return false
  if (!('id' in owner) || typeof owner.id !== 'string') return false
  return owner.type !== reader.type || owner.id !== reader.id
}

/**
 * 검증하지 않아도 결과가 같은 대기 문서인지 원시 값만 보고 정한다.
 *
 * 겹친 집합에 없는 id이고 주인이 다른 주체면, 검증을 통과해도 "집합에 없는 id를 뺀다"가 되어 아무것도 바꾸지
 * 않는다. 집합에 있는 id는 주인이 누구든 false다 — 옮겨 간 물건을 빼야 한다.
 */
function isIrrelevant(
  snapshot: unknown,
  byId: ReadonlyMap<string, ObjectInstance>,
  reader: ObjectOwner,
): boolean {
  if (typeof snapshot !== 'object' || snapshot === null) return false
  const id = rawId(snapshot)
  return id !== undefined && !byId.has(id) && isOwnedByOther(snapshot, reader)
}

/**
 * 저장소에서 읽은 `reader`의 물건 위에 objects 라우트의 미영속 스냅샷(문서·툼스톤)을 겹친다. 접속
 * (`overlayPendingObjects`)과 은행(`bank/bankVault.ts`의 `overlayPendingBankHoldings`)이 함께 쓴다.
 *
 * 규칙(pending 순서대로 적용 — 같은 id의 뒤 스냅샷이 이긴다):
 *  - 집합에 없는 id이고 주인이 다른 주체인 문서 → 검증하지 않고 건너뛴다. pending은 서버 전체의 대기 문서라
 *    대부분이 여기에 든다. 손상됐어도 로그를 남기지 않는다 — 그 주인이 읽을 때와 저장할 때 남는다(스키마에
 *    없는 종류의 주인이면 읽을 주체가 없어 저장할 때만 남는다).
 *  - 툼스톤의 id → 제외(삭제 대기 중인 문서가 되살아나지 않는다)
 *  - owner가 `reader`인 문서 → 추가 또는 같은 id 교체
 *  - owner가 다른 주체인 문서 → 제외(저장소에 같은 id가 있어도 — 소유가 옮겨 간 것이다)
 *  - 결과는 `compareInventoryOrder`(이름 → adjustment → `_id` 바이트) 오름차순
 *
 * pending은 save 계층이 검증 없이 보관한 원시 스냅샷(`unknown`)이라 여기서 툼스톤·문서 스키마로 검증한다. 둘 다
 * 아니면 `reportInvalid`를 한 번 부르고 그 건만 건너뛴다 — 손상 스냅샷 하나가 읽기 전체를 막지 않게 한다.
 *
 * 입력을 변경하지 않는다. 겹친 문서는 safeParse가 새로 만든 값이라 대기 중인 스냅샷과 참조를 공유하지 않는다.
 */
export function overlayPendingHoldings(
  stored: readonly ObjectInstance[],
  pending: ReadonlyArray<unknown>,
  reader: ObjectOwner,
  reportInvalid: (issues: readonly unknown[]) => void,
): ObjectInstance[] {
  const byId = new Map<string, ObjectInstance>(stored.map((obj) => [obj._id, obj]))

  for (const snapshot of pending) {
    if (isIrrelevant(snapshot, byId, reader)) continue

    const tombstone = objectTombstoneSchema.safeParse(snapshot)
    if (tombstone.success) {
      byId.delete(tombstone.data._id)
      continue
    }

    const doc = objectSchema.safeParse(snapshot)
    if (!doc.success) {
      reportInvalid(doc.error.issues)
      continue
    }

    const { _id, owner } = doc.data
    if (owner.type === reader.type && owner.id === reader.id) {
      byId.set(_id, doc.data)
    } else {
      byId.delete(_id)
    }
  }

  return [...byId.values()].sort(compareInventoryOrder)
}
