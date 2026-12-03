import { compareIdBytes } from 'shared'

/**
 * 인벤 순서 계약(스펙 §3.4) — 라이브 인벤과 저장소 조회 모두 `_id` UTF-8 바이트 사전순이다.
 *
 * 줍기는 끝에 붙이지 않고 정렬 위치에 삽입한다. 그래야 기존 id(예: `seed-book`)와 새 ObjectId가
 * 섞여도 라이브 순서와 재적재 순서(Mongo simple 콜레이션)가 같고, 서수 선택이 재접속 전후로 같다.
 */

/**
 * `doc`을 `compareIdBytes` 순 위치에 넣은 새 배열을 돌려준다. 입력 배열은 변형하지 않는다.
 *
 * 입력이 이미 정렬돼 있다고 가정한다. 같은 `_id`가 있으면 그 뒤에 넣는다(안정 삽입).
 */
export function insertById<T extends { readonly _id: string }>(
  inventory: readonly T[],
  doc: T,
): T[] {
  const index = inventory.findIndex((existing) => compareIdBytes(existing._id, doc._id) > 0)
  const at = index === -1 ? inventory.length : index
  return [...inventory.slice(0, at), doc, ...inventory.slice(at)]
}
