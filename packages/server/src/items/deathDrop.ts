import type { ItemInstance, OwnedObject } from 'shared'
import { isSlotted } from './inventoryIntegrity.js'
import { WIELD_SLOT } from './taxonomy.js'
import { ONEWEV } from './flags.js'
import { floorInstanceIdOf, toFloorItem } from './toFloorItem.js'
import { F_ISSET, F_SET, OCURSE, OPERM2, OTEMPP } from '../world/hexFlags.js'

/**
 * 플레이어 사망 장비 낙하 규칙 — 오라클 `die()` PLAYER 분기의 장비 단계(`creature.c:471-497`, 스펙 §3.1).
 *
 * 순수 함수 묶음이다 — 입력 소지품·문서를 변형하지 않고 새 배열·객체만 만든다.
 * 오라클 `check_war`(`creature.c:472`)의 판정은 호출자가 대련장과 함께 `survivalRoom`에 담아 넘긴다.
 * 소비처는 이 모듈 경로로 직접 import한다.
 */

/** 사망 원인 — 몬스터 처치는 `'creature'`, 자기 사망(DoT)·PvP는 `'player'`(스펙 D2). */
type DeathCause = 'creature' | 'player'

interface DeathEquipmentDropPlan {
  /** 사망한 방 바닥에 이 순서대로 하나씩 이름 순서 자리에 넣을 문서 — (a) 무기 다음 (b) 슬롯 오름차순(스펙 D6). */
  readonly toFloor: readonly OwnedObject[]
  /** 소지품으로 내릴 문서(`cause === 'creature'`의 (b)). */
  readonly unequip: readonly OwnedObject[]
  /** temp_perm 대상 `_id` — (a) 무기뿐이다. */
  readonly tempPerm: ReadonlySet<string>
}

const EMPTY_PLAN: DeathEquipmentDropPlan = { toFloor: [], unequip: [], tempPerm: new Set() }

/**
 * (a)·(b) 공통 자격 — `!questnum && !ONEWEV && !OCURSE`(`creature.c:474-475`, `484-486`).
 * `questnum`은 0일 때만 대상이다. 음수도 퀘스트로 보고 남긴다(`docs/specs/items-equipment.md` §플레이어 사망 장비 처리).
 */
function isDroppable(doc: OwnedObject): boolean {
  return doc.questnum === 0 && !F_ISSET(doc.flags, ONEWEV) && !F_ISSET(doc.flags, OCURSE)
}

/**
 * 착용품을 슬롯 오름차순으로 — 오라클 `for(i=0; i<MAXWEAR; i++)`(`creature.c:483`).
 * 무효 슬롯은 `ready[]`에 자리가 없으므로 뺀다. 같은 슬롯이 둘 이상이면 소지품 순서를 유지한다(안정 정렬, `docs/specs/items-equipment.md` §플레이어 사망 장비 처리).
 */
function wornBySlot(inventory: readonly OwnedObject[]): (OwnedObject & { slot: number })[] {
  return inventory.filter(isSlotted).sort((a, b) => a.slot - b.slot)
}

/**
 * @param inventory 사망자 소지품(입력 불변).
 * @param cause 사망 원인(스펙 D2).
 * @param survivalRoom 사망한 방이 RSUVIV거나 전쟁 상대에게 죽었으면 참 — 장비 그대로(`creature.c:471-472`).
 */
export function planDeathEquipmentDrop(
  inventory: readonly OwnedObject[],
  cause: DeathCause,
  survivalRoom: boolean,
): DeathEquipmentDropPlan {
  if (survivalRoom) return EMPTY_PLAN

  const worn = wornBySlot(inventory)
  // (a) 무기 칸 — `F_ISSET(obj, CONTAINER)`는 타입 상수 9를 플래그로 읽어 실제로 OPERM2를 검사한다(`creature.c:473-481`, 스펙 D3).
  const weapon = worn.find(
    (doc) => doc.slot === WIELD_SLOT && isDroppable(doc) && !F_ISSET(doc.flags, OPERM2),
  )
  // (b) 모든 칸 — 몬스터 처치는 `add_obj_crt`(내림), 자기 사망은 `add_obj_rom`(바닥)(`creature.c:483-495`).
  const rest = worn.filter((doc) => doc !== weapon && isDroppable(doc))
  const weaponPart = weapon === undefined ? [] : [weapon]
  const tempPermIds = new Set(weaponPart.map((doc) => doc._id))

  return cause === 'creature'
    ? { toFloor: weaponPart, unequip: rest, tempPerm: tempPermIds }
    : { toFloor: [...weaponPart, ...rest], unequip: [], tempPerm: tempPermIds }
}

/** 오라클 `temp_perm`(`creature.c:533-546`) — 대상과 내용물 전체에 OPERM2·OTEMPP를 재귀로 켠다. */
function tempPerm(item: ItemInstance): ItemInstance {
  return {
    ...item,
    flags: F_SET(F_SET(item.flags, OPERM2), OTEMPP),
    contains: item.contains.map(tempPerm),
  }
}

/**
 * 계획의 바닥 문서를 바닥 아이템으로 바꾼다 — 순서는 `plan.toFloor` 그대로(스펙 D6).
 * instanceId는 `drop:<_id>`이고 `plan.tempPerm`에 든 문서만 temp_perm을 적용한다.
 */
export function toDeathFloorItems(plan: DeathEquipmentDropPlan): ItemInstance[] {
  return plan.toFloor.map((doc) => {
    const item = toFloorItem(doc, floorInstanceIdOf(doc._id))
    return plan.tempPerm.has(doc._id) ? tempPerm(item) : item
  })
}

/**
 * 부활 소지품 — 바닥 문서는 `_id`로 빼고, 내린 문서는 같은 자리에서 `equipped:false`·`slot:null`로 바꾼다
 * (벗기 명령의 위치 불변 관례, 스펙 §3.1 "소지품 내림").
 */
export function applyDeathDropToInventory(
  inventory: readonly OwnedObject[],
  plan: DeathEquipmentDropPlan,
): OwnedObject[] {
  const floorIds = new Set(plan.toFloor.map((doc) => doc._id))
  const unequipIds = new Set(plan.unequip.map((doc) => doc._id))
  return inventory
    .filter((doc) => !floorIds.has(doc._id))
    .map((doc) => (unequipIds.has(doc._id) ? { ...doc, equipped: false, slot: null } : doc))
}
