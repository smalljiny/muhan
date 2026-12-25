import { compareEucKr } from 'shared'

/**
 * 오라클 이름 순서 삽입 도우미(스펙 §3.2).
 *
 * 원본 `add_crt_rom`·`add_obj_rom`·`add_obj_obj`는 목록을 앞에서부터 훑어 "새 원소보다 큰
 * 첫 원소" 앞에 넣고, 없으면 끝에 붙인다. 목록이 정렬돼 있다고 가정하지 않으므로 파일 순서로
 * 시작한 목록에서도 오라클과 같은 자리에 들어간다(전체 정렬과 결과가 다를 수 있다). 동률은
 * "크다"가 아니므로 기존 원소 뒤에 붙는다. 이름 비교는 EUC-KR 바이트 strcmp(`compareEucKr`)다.
 *
 * 라이브 가변 carve-out: `insertCreature`·`insertFloorItem`은 `room.creatures`·`room.items`·바닥
 * 컨테이너 `contains`를 `splice`로 제자리에서 바꾼다. 이 배열들은 RoomNode 계약상 라이브 가변
 * 상태이고(shared worldGraph.ts RoomNode 머리말 — 스폰 push·사망 제거), 지금 호출부가 쓰는
 * `push`와 같은 범위의 변경이다. 소유 컨테이너는 불변 갱신을 쓰므로 `withContained`를 쓴다.
 *
 * 이 모듈은 `items/`를 import하지 않는다(items가 이 모듈을 import하므로 순환 방지).
 */

/** 이름·adjustment로 순서를 정하는 객체(바닥 아이템·내용물·소유 문서 공통 최소 구조). */
export type ObjectOrderKey = { readonly name: string; readonly adjustment: number }

/** 아이템 순서: 이름(EUC-KR 바이트), 같으면 adjustment 오름차순. */
export function compareObjectOrder(a: ObjectOrderKey, b: ObjectOrderKey): number {
  return compareEucKr(a.name, b.name) || a.adjustment - b.adjustment
}

/** `cmp(list[i], item) > 0`인 첫 `i`, 없으면 `list.length`(오라클 루프 그대로, 정렬 가정 없음). */
export function insertionIndex<T>(
  list: readonly T[],
  item: T,
  cmp: (existing: T, incoming: T) => number,
): number {
  const index = list.findIndex((existing) => cmp(existing, item) > 0)
  return index === -1 ? list.length : index
}

const compareByName = (a: { readonly name: string }, b: { readonly name: string }): number =>
  compareEucKr(a.name, b.name)

/** 몬스터를 이름 순서 자리에 제자리 삽입한다(`add_crt_rom` — 이름만 비교). */
export function insertCreature<C extends { readonly name: string }>(
  room: { creatures: C[] },
  creature: C,
): void {
  room.creatures.splice(insertionIndex(room.creatures, creature, compareByName), 0, creature)
}

/** 바닥 아이템·바닥 컨테이너 내용물을 (이름, adjustment) 순서 자리에 제자리 삽입한다(`add_obj_rom`·`add_obj_obj`). */
export function insertFloorItem<T extends ObjectOrderKey>(items: T[], item: T): void {
  items.splice(insertionIndex(items, item, compareObjectOrder), 0, item)
}

/** 소유 컨테이너용 불변 삽입. 입력 배열은 바꾸지 않고 새 배열과 새 원소 위치를 돌려준다. */
export function withContained<T extends ObjectOrderKey>(
  contains: readonly T[],
  item: T,
): { contains: T[]; index: number } {
  const index = insertionIndex(contains, item, compareObjectOrder)
  return { contains: [...contains.slice(0, index), item, ...contains.slice(index)], index }
}

/** 이름이 해석되는 점유자. */
export type OrderedOccupant = { characterId: string; name: string }

/**
 * 점유자를 이름 순서로 읽는다. 이름이 `undefined`·빈 문자열인 id는 뺀다. 입력은 바꾸지 않는다.
 *
 * 플레이어 이름은 unique 인덱스라 동률이 없으므로 정렬 안정성에 기대지 않으며, "빈 목록에서
 * 시작한 정렬 삽입"인 원본 `first_ply` 순서와 결과가 같다.
 */
export function orderOccupants(
  ids: Iterable<string>,
  nameOf: (characterId: string) => string | undefined,
): OrderedOccupant[] {
  const occupants: OrderedOccupant[] = []
  for (const characterId of ids) {
    const name = nameOf(characterId)
    if (name) occupants.push({ characterId, name })
  }
  return occupants.sort((a, b) => compareEucKr(a.name, b.name))
}
