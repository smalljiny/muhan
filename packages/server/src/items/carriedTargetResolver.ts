import { matchTarget, type NameMatchable, type ObjectInstance } from 'shared'
import { F_ISSET, OINVIS, PDINVI } from '../world/hexFlags.js'
import type { EquippedPair } from './equipStats.js'
import { isSlotted } from './inventoryIntegrity.js'
import { pairObject, pairObjects } from './objectPairing.js'

/**
 * 인벤 스코프 대상 리졸버 — 오라클 `study`(`legacy/muhan/src/magic1.c:279-293`)의 2단 탐색을 이식한다.
 * 1단은 `find_obj`(`object.c:134-161`)로 **미착용 인벤**을, 2단은 `ready[]` 배열로 **착용 슬롯**을 훑는다.
 * 매칭 규칙 자체(4필드 순수 접두 + 서수)는 순수 매처 `shared/naming/matchTarget`이 담당하고 이 모듈은
 * **후보 선별·순서 결정**만 한다(`world/roomTargetResolvers.ts` 관례 미러).
 *
 * ```c
 * // 1단 — find_obj (object.c:143-155)
 * op = first_ot;
 * while(op) {
 *     if(EQUAL(op->obj, str) &&
 *        (F_ISSET(ply_ptr, PDINVI) ? 1 : !F_ISSET(op->obj, OINVIS))) {
 *         match++;
 *         if(match == val) { found = 1; break; }
 *     }
 *     op = op->next_tag;
 * }
 *
 * // 2단 — study의 착용 슬롯 스캔 (magic1.c:279-293)
 * obj_ptr = find_obj(ply_ptr, ply_ptr->first_obj, cmnd->str[1], cmnd->val[1]);
 *
 * if(!obj_ptr || !cmnd->val[1]) {
 *     for(n=0; n<MAXWEAR; n++) {
 *         if(!ply_ptr->ready[n]) continue;
 *         if(EQUAL(ply_ptr->ready[n], cmnd->str[1]))
 *             match++;
 *         else continue;
 *         if(match == cmnd->val[1] || !cmnd->val[1]) {
 *             obj_ptr = ply_ptr->ready[n];
 *             break;
 *         }
 *     }
 * }
 * ```
 *
 * ## 게이트는 매칭 **앞**이다 (1단 한정)
 * 1단의 가시성 판정은 `match++` 앞에서 `EQUAL`과 AND로 결합돼 있으므로, 걸린 후보는 **서수 슬롯을
 * 소모하지 않는다**. 그래서 이 모듈은 후보 배열을 먼저 거른 뒤 `matchTarget`에 넘긴다(순서 보존).
 * 매칭 *후에* 거르면 투명 아이템이 인벤 앞에 있을 때 `비법서 2`가 엉뚱한 아이템을 고른다.
 *
 * **2단에는 가시성 게이트가 없다** — 오라클 `ready[]` 루프의 조건은 `EQUAL` 하나뿐이라 `OINVIS` 착용
 * 아이템도 그대로 지목된다. 1단과의 이 비대칭은 오라클 그대로이며 여기서 맞추지 않는다.
 *
 * ## `match`는 2단에서 0부터 다시 센다
 * 오라클 2단의 `match`는 `study` 함수 지역 변수라 `find_obj` 내부의 `match`와 별개다. 즉 1단에서 몇 개가
 * 매치했든 2단 서수는 착용 후보 안에서만 계산된다. 이 포트는 두 단계에 각각 `matchTarget`을 호출해
 * 그 분리를 구조로 얻는다.
 *
 * ## 관찰자 flags는 인자다
 * 리졸버가 `composeCharacterFlags`를 호출하지 않는다 — 호출부(연결 계층)가 합성한 16자 P-flag hex를
 * 넘긴다(`world/roomTargetResolvers.ts`·`combat/playerState.ts` 선례). `now` 의존성을 순수 리졸버 밖에
 * 두어 이 모듈이 시간에 무관한 순수 함수로 남는다.
 *
 * ## 이름·별칭·flags는 인스턴스가 싣는다
 * v2 인스턴스는 자기기술이라 `name`·`keys`·`flags`를 직접 싣는다. 후보는 `pairObjects`가 인스턴스를
 * 투영해 만들며 템플릿 인덱스를 조회하지 않는다. v1 문서의 템플릿 미해석은 저장소 읽기 경계에서 이미
 * 걸러져 라이브 인벤에 들어오지 않는다.
 *
 * ## ⚠ 알려진 divergence — 1단 서수 기준 순서
 * 이 모듈은 인벤 배열 순서를 **서수 기준으로 처음 소비하는 코드**다. 그 순서는 오라클과 다르다 —
 * 오라클 `first_obj`는 이름 정렬 삽입 리스트(`add_obj_crt`, `player.c:857-898`)라 서수가 사전순인데,
 * 이 포트는 `ObjectRepository.findByOwner`의 `_id` 오름차순을 쓴다. 이식하지 않는 이유(EUC-KR
 * collation 재현 불가)와 영향 범위는 `world/liveCharacterEntry.ts` 헤더의 같은 절에 있다.
 * 2단(착용)은 해당 없다 — `ready[]` 인덱스가 곧 순서라 `slot` 오름차순으로 정확히 재현된다.
 * <!-- 추적 이슈: #142 (방 스코프 자매 이슈 #137 — `world/roomTargetResolvers.ts` 헤더) -->
 *
 * 순수 함수다 — 입력 배열·객체를 변형하지 않고 새 배열만 만든다.
 */

/**
 * 소지품 리졸버 계약 — 연결 계층이 `typeof` 구현 종속 없이 잡을 수 있는 명시 타입
 * (`world/roomTargetResolvers.ts`의 `RoomCreatureResolver` 선례).
 */
export type CarriedObjectResolver = (
  inventory: readonly ObjectInstance[],
  query: string,
  observerFlags: string,
  ordinal?: number,
) => EquippedPair | undefined

/**
 * `matchTarget`에 넘길 중간 후보 — 이름·별칭을 쌍의 투영(`template`)에서 끌어올려 붙인다.
 * `NameMatchable`을 확장해 매처 계약에 묶는다(`keys`는 투영이 항상 배열을 주므로 필수로 좁힌다).
 */
interface CarriedCandidate extends NameMatchable {
  readonly pair: EquippedPair
  readonly keys: readonly string[]
}

/**
 * `find_obj` 가시성 게이트 — 후보 자격이 있으면 true.
 *
 * 관찰자가 `PDINVI`(투명 감지)를 들면 무조건 통과, 아니면 아이템의 `OINVIS`가 없어야 한다.
 * 오라클은 `op->obj`(object 구조체)의 flags를 읽는다. 이 포트에서는 인스턴스가 싣는 flags를
 * 쌍의 투영(`template.flags`)으로 넘긴다(`objectPairing.ts` 헤더 참조).
 */
function isCarriedVisible(objectFlags: string, observerFlags: string): boolean {
  if (F_ISSET(observerFlags, PDINVI)) return true
  return !F_ISSET(objectFlags, OINVIS)
}

/**
 * 인스턴스 배열을 투영과 결합해 매처 후보로 만든다. 결합·순서 보존은 `pairObjects`가 담당하고,
 * 이 함수는 매처가 요구하는 `name`·`keys`를 투영에서 끌어올리기만 한다.
 */
function toCandidates(instances: readonly ObjectInstance[]): readonly CarriedCandidate[] {
  return pairObjects(instances).map((pair) => ({
    pair,
    name: pair.template.name,
    keys: pair.template.keys,
  }))
}

/**
 * 1단 — 미착용 인벤(`find_obj`)에서 이름·서수로 해석한다. 미달이면 `undefined`.
 *
 * 가시성 게이트를 `matchTarget` **호출 전** 필터로 둔다(서수 슬롯 보존, 헤더 "게이트는 매칭 앞이다").
 * 버리기·넣기처럼 착용품을 대상에서 빼는 명령은 이 단계만 쓴다.
 *
 * @param inventory 소유자의 전 소지품(착용·미착용 혼재). `equipped === false`만 후보다
 * @param query 사용자가 친 이름 접두(질의 전처리는 호출부 담당)
 * @param observerFlags 관찰자 P-flag hex 스냅샷
 * @param ordinal 몇 번째 매치를 고를지(1-base, 오라클 `cmnd->val[1]`)
 */
export function resolveUnwornObject(
  inventory: readonly ObjectInstance[],
  query: string,
  observerFlags: string,
  ordinal = 1,
): EquippedPair | undefined {
  const unworn = inventory.filter((instance) => instance.equipped === false)
  const carried = toCandidates(unworn).filter((candidate) =>
    isCarriedVisible(candidate.pair.template.flags, observerFlags),
  )
  return matchTarget(carried, query, ordinal)?.pair
}

/**
 * 2단 — 착용 슬롯(`ready[]`)에서 이름·서수로 해석한다. 미달이면 `undefined`. 가시성 게이트가 없다.
 *
 * 오라클은 `ready[]`를 인덱스 오름차순으로 훑으므로 슬롯 번호가 곧 서수 기준이다(인벤 배열 순서가 아니다).
 * `slot`이 null이거나 `[0, MAXWEAR)` 밖인 착용 인스턴스는 `ready[]`에 자리가 없어 오라클 루프가
 * 도달할 수 없으므로 후보에서 뺀다(`isSlotted` 참조) — 착용 상태와 슬롯 번호가 어긋난 데이터 일치
 * 실패이지, 이름으로 지목 가능한 대상이 아니다. 이 탈락은 세션 진입 시 `diagnoseInventory`가 경고로 남긴다.
 *
 * @param ordinal 착용 후보 안에서 몇 번째 매치를 고를지(1-base). 서수는 1단과 별개로 0부터 센다
 */
export function resolveWornObject(
  inventory: readonly ObjectInstance[],
  query: string,
  ordinal = 1,
): EquippedPair | undefined {
  // 가시성 게이트를 두지 않는다 — 오라클 `ready[]` 루프 조건이 `EQUAL` 하나뿐이다(magic1.c:285).
  return matchTarget(toCandidates(wornInSlotOrder(inventory)), query, ordinal)?.pair
}

/**
 * 착용 슬롯에 자리가 있는 착용품을 슬롯 오름차순으로 — 오라클 `ready[]` 인덱스 순서. 새 배열을 만든다.
 * 벗기 `모두`(`planRemoveAll`, `remove_all`의 `ready[]` 루프)도 같은 순서를 쓴다.
 */
export function wornInSlotOrder(
  inventory: readonly ObjectInstance[],
): Array<ObjectInstance & { slot: number }> {
  return inventory.filter(isSlotted).sort((a, b) => a.slot - b.slot)
}

/**
 * 착용 슬롯 → 착용품 지도 — 착용 계열 판정(`resolveWear`·`resolveReady`·`planWearAll`)의 점유 슬롯과 점유물 이름의
 * 단일 출처다. 같은 슬롯이 둘이면 먼저 온 것(오라클 `ready[]`는 한 칸에 하나다). 범위 밖 slot 문서는 뺀다(`isSlotted`).
 */
export function wornBySlot(
  inventory: readonly ObjectInstance[],
): ReadonlyMap<number, ObjectInstance> {
  const bySlot = new Map<number, ObjectInstance>()
  for (const instance of inventory) {
    if (isSlotted(instance) && !bySlot.has(instance.slot)) bySlot.set(instance.slot, instance)
  }
  return bySlot
}

/**
 * 착용품 이름 지목(가시성 게이트) — 오라클 `remove_obj`(`command3.c:514-530`)를 이식한다. 미달이면 `undefined`.
 *
 * `ready[0..19]`를 슬롯 오름차순으로 훑고, 가시성(`PDINVI` 또는 `OINVIS` 아님)을 `matchTarget` **호출 전**
 * 필터로 둔다 — 오라클 조건이 `match++` 앞에서 `EQUAL`과 AND로 묶여 있어 투명 착용품은 서수 슬롯을 소모하지
 * 않는다. `study`용 `resolveWornObject`(게이트 없음)와 동작이 달라 따로 둔다(스펙 D9).
 *
 * @param inventory 소유자의 전 소지품(착용·미착용 혼재). `isSlotted` 착용품만 후보다
 * @param query 사용자가 친 이름 접두
 * @param observerFlags 관찰자 P-flag hex 스냅샷
 * @param ordinal 착용 후보 안에서 몇 번째 매치를 고를지(1-base)
 */
export function resolveWornObjectVisible(
  inventory: readonly ObjectInstance[],
  query: string,
  observerFlags: string,
  ordinal = 1,
): EquippedPair | undefined {
  const visible = toCandidates(wornInSlotOrder(inventory)).filter((candidate) =>
    isCarriedVisible(candidate.pair.template.flags, observerFlags),
  )
  return matchTarget(visible, query, ordinal)?.pair
}

/**
 * 착용품을 `_id`로 지목한다. 착용 슬롯에 자리가 없거나(`isSlotted` 거짓) 없으면 `undefined`.
 *
 * 가시성 게이트가 없다 — id 지목은 클라이언트 소지품 목록에서 오는 본인 지목이다(`resolveUnwornObjectById`와 같은 근거).
 */
export function resolveWornObjectById(
  inventory: readonly ObjectInstance[],
  objectId: string,
): EquippedPair | undefined {
  const found = inventory.find((instance) => isSlotted(instance) && instance._id === objectId)
  return found === undefined ? undefined : pairObject(found)
}

/**
 * 미착용 소지품을 `_id`로 지목한다. 착용 중이거나 없으면 `undefined`.
 *
 * 가시성 게이트가 없다 — id 지목은 클라이언트 소지품 목록에서 오고, 그 목록은 OINVIS와 무관하게 이름을
 * 싣는다(`shared` `inventoryItemViewSchema` 주석, D14). 본인 소지품을 본인이 고르는 경로라 가릴 대상이 없다.
 */
export function resolveUnwornObjectById(
  inventory: readonly ObjectInstance[],
  objectId: string,
): EquippedPair | undefined {
  const found = inventory.find(
    (instance) => instance.equipped === false && instance._id === objectId,
  )
  return found === undefined ? undefined : pairObject(found)
}

/**
 * 소지품(인벤 → 착용 슬롯)에서 아이템을 이름(별칭 포함)·서수로 해석한다. 미달이면 `undefined`.
 * 1단(`resolveUnwornObject`)과 2단(`resolveWornObject`)을 오라클 `study` 순서로 조합한다.
 *
 * @param inventory 소유자의 전 소지품(착용·미착용 혼재). 두 단계가 `equipped`로 스스로 갈라 쓴다
 * @param query 사용자가 친 이름 접두(질의 전처리는 호출부 담당)
 * @param observerFlags 관찰자 P-flag hex 스냅샷. 호출부가 `composeCharacterFlags(character, now)`로 합성해 넘긴다
 * @param ordinal 몇 번째 매치를 고를지(1-base, 오라클 `cmnd->val[1]`)
 */
export const resolveCarriedObject: CarriedObjectResolver = (
  inventory,
  query,
  observerFlags,
  ordinal = 1,
) => {
  const carriedMatch = resolveUnwornObject(inventory, query, observerFlags, ordinal)

  // 2단 진입 조건은 오라클 `if(!obj_ptr || !cmnd->val[1])` 그대로다.
  if (carriedMatch !== undefined && ordinal !== 0) return carriedMatch

  // ordinal 0의 선택 조건은 `match == val || !val`의 뒷항이라 **첫 매치**다 → 서수 1과 동치다.
  const wornMatch = resolveWornObject(inventory, query, ordinal === 0 ? 1 : ordinal)

  // 오라클은 2단이 아무것도 못 찾으면 `obj_ptr`에 1단 결과를 그대로 남긴다. 다만 여기 도달했다는 것은
  // "1단 미해석" 또는 "ordinal === 0"이라는 뜻이고, `matchTarget`은 ordinal 0에서 `match++` 뒤에
  // `match === 0`을 비교하므로 구조적으로 항상 `undefined`다 — 즉 이 시점의 `carriedMatch`는 늘
  // `undefined`이며, 이 fallback은 오라클 형태를 보존할 뿐 값이 바뀌는 경로가 아니다.
  //
  // 덧붙여 ordinal 0 자체가 와이어에서는 도달 불가다. 오라클 `parse`(command1.c:505-580)는 토큰마다
  // `cmnd->val[m] = 1L`을 세팅하고 마지막에 `if(n > m) cmnd->val[m++] = 1L`로 남은 슬롯도 1로 채운다.
  // 숫자 토큰이 명시될 때만(`is_number` 분기, 562행) 그 숫자로 대체되므로 `비법서 연마` → `val[1]=1`,
  // `비법서 2 연마` → `val[1]=2`이고, `!val`이 참인 경우는 사용자가 `비법서 0 연마`처럼 0을 직접 친
  // 때뿐이다. 이 포트의 와이어 스키마는 `ordinal >= 1`을 강제하므로 0 갈래는 단위 테스트로만 고정한다.
  return wornMatch ?? carriedMatch
}
