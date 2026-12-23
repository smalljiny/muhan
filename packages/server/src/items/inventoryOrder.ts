import { compareIdBytes } from 'shared'
import { compareObjectOrder } from '../world/nameOrder.js'

/**
 * 인벤 순서 계약(스펙 목표 3, D4) — 라이브 인벤은 `compareInventoryOrder` 전순서를 따른다.
 *
 * 1차 이름(EUC-KR 바이트, `compareEucKr`), 2차 `adjustment` 오름차순은 오라클 `add_obj_crt`
 * (`legacy/muhan/src/player.c:857-898`)의 이름 정렬 삽입과 같다. 오라클에는 3차 키가 없지만 포트는
 * 재접속 때 저장소 문서를 다시 정렬하므로 `_id` UTF-8 바이트(`compareIdBytes`)를 3차 키로 둬 전순서를
 * 만든다. 진입 정렬(`world/overlayPendingHoldings.ts`)과 줍기·꺼내기·사기 삽입이 같은 전순서를 써야
 * 서수가 재접속 전후로 같다. 은행 보관함도 같은 함수로 겹쳐 같은 순서를 쓴다.
 */

/** 순서 키를 가진 소유 문서 최소 구조. */
export type InventoryOrderKey = {
  readonly _id: string
  readonly name: string
  readonly adjustment: number
}

/** 인벤 전순서: 이름 → adjustment → `_id` 바이트. */
export function compareInventoryOrder(a: InventoryOrderKey, b: InventoryOrderKey): number {
  return compareObjectOrder(a, b) || compareIdBytes(a._id, b._id)
}

/** `insertByInventoryOrder` 결과 — 새 인벤 배열과 그 안에서 넣은 문서의 위치. */
export type InsertByInventoryOrderResult<T> = { readonly inventory: T[]; readonly index: number }

/**
 * `doc`을 `compareInventoryOrder` 순 위치에 넣은 새 배열과 그 위치를 돌려준다. 입력 배열은 변형하지 않는다.
 *
 * 정렬을 가정하지 않는다 — 오라클 `add_obj_crt` 루프처럼 `doc`보다 큰 첫 문서 앞(없으면 끝)에 넣는다. 수리·강화가
 * 제자리에서 바꾼 문서가 있어도 같은 규칙이고, 정렬돼 있으면 정렬 위치다. 세 키가 모두 같은 문서 뒤에 넣는다(안정 삽입).
 * `index`는 위치 판정 1회의 결과라 `inventory[index]`가 곧 `doc`이다 — 호출부가 다시 찾지 않는다.
 */
export function insertByInventoryOrder<T extends InventoryOrderKey>(
  inventory: readonly T[],
  doc: T,
): InsertByInventoryOrderResult<T> {
  const found = inventory.findIndex((existing) => compareInventoryOrder(existing, doc) > 0)
  const index = found === -1 ? inventory.length : found
  return { inventory: [...inventory.slice(0, index), doc, ...inventory.slice(index)], index }
}

/** `insertAllByInventoryOrder` 결과 — 새 인벤 배열과 넣은 순서대로의 (문서, 넣은 시점 위치) 목록. */
export type InsertAllByInventoryOrderResult<T> = {
  readonly inventory: T[]
  readonly inserted: readonly { readonly doc: T; readonly index: number }[]
}

/**
 * `docs`를 차례로 `insertByInventoryOrder`로 접어 넣은 새 배열과 항목별 위치를 돌려준다. 입력 배열은
 * 변형하지 않는다.
 *
 * `index`는 그 문서를 넣은 **그 시점** 위치다 — 뒤 문서가 앞에 끼면 최종 배열에서의 위치와 다를 수 있다.
 * `inventory:added`를 삽입 순서대로 보내는 `모두` 줍기(`ws/handlers/getAll.ts`)·`모두` 꺼내기
 * (`ws/handlers/takeAll.ts`)가 같이 쓴다.
 */
export function insertAllByInventoryOrder<T extends InventoryOrderKey>(
  inventory: readonly T[],
  docs: readonly T[],
): InsertAllByInventoryOrderResult<T> {
  return docs.reduce<InsertAllByInventoryOrderResult<T>>(
    (acc, doc) => {
      const result = insertByInventoryOrder(acc.inventory, doc)
      return {
        inventory: result.inventory,
        inserted: [...acc.inserted, { doc, index: result.index }],
      }
    },
    { inventory: [...inventory], inserted: [] },
  )
}
