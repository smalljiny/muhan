import { compareIdBytes } from 'shared'

/**
 * 인벤 순서 계약(스펙 §3.4) — 라이브 인벤과 저장소 조회 모두 `_id` UTF-8 바이트 사전순이다.
 *
 * 줍기는 끝에 붙이지 않고 정렬 위치에 삽입한다. 그래야 기존 id(예: `seed-book`)와 새 ObjectId가
 * 섞여도 라이브 순서와 재적재 순서(Mongo simple 콜레이션)가 같고, 서수 선택이 재접속 전후로 같다.
 */

/** `insertById` 결과 — 새 인벤 배열과 그 안에서 넣은 문서의 위치. */
export type InsertByIdResult<T> = { readonly inventory: T[]; readonly index: number }

/**
 * `doc`을 `compareIdBytes` 순 위치에 넣은 새 배열과 그 위치를 돌려준다. 입력 배열은 변형하지 않는다.
 *
 * 입력이 이미 정렬돼 있다고 가정한다. 같은 `_id`가 있으면 그 뒤에 넣는다(안정 삽입).
 * `index`는 위치 판정 1회의 결과라 `inventory[index]`가 곧 `doc`이다 — 호출부가 다시 찾지 않는다.
 */
export function insertById<T extends { readonly _id: string }>(
  inventory: readonly T[],
  doc: T,
): InsertByIdResult<T> {
  const found = inventory.findIndex((existing) => compareIdBytes(existing._id, doc._id) > 0)
  const index = found === -1 ? inventory.length : found
  return { inventory: [...inventory.slice(0, index), doc, ...inventory.slice(index)], index }
}

/** `insertAllById` 결과 — 새 인벤 배열과 넣은 순서대로의 (문서, 넣은 시점 위치) 목록. */
export type InsertAllByIdResult<T> = {
  readonly inventory: T[]
  readonly inserted: readonly { readonly doc: T; readonly index: number }[]
}

/**
 * `docs`를 차례로 `insertById`로 접어 넣은 새 배열과 항목별 위치를 돌려준다. 입력 배열은 변형하지 않는다.
 *
 * `index`는 그 문서를 넣은 **그 시점** 위치다 — 뒤 문서가 앞에 끼면 최종 배열에서의 위치와 다를 수 있다.
 * `inventory:added`를 삽입 순서대로 보내는 `모두` 줍기(`ws/handlers/getAll.ts`)·`모두` 꺼내기
 * (`ws/handlers/takeAll.ts`)가 같이 쓴다.
 */
export function insertAllById<T extends { readonly _id: string }>(
  inventory: readonly T[],
  docs: readonly T[],
): InsertAllByIdResult<T> {
  return docs.reduce<InsertAllByIdResult<T>>(
    (acc, doc) => {
      const result = insertById(acc.inventory, doc)
      return {
        inventory: result.inventory,
        inserted: [...acc.inserted, { doc, index: result.index }],
      }
    },
    { inventory: [...inventory], inserted: [] },
  )
}
