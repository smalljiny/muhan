// 착용 슬롯 라벨·표시 순서 표 — 순수 모듈. 전송 계층 클래스를 import하지 않고 shared 계약 타입만 쓴다
// (presence 모듈과의 기존 순환을 늘리지 않기 위함, combatLogFilter.ts 관례).
//
// 근거: 오라클 `equip_list`(legacy/muhan/src/command3.c:637-682)가 `ready[HEAD-1]`부터 `ready[WIELD-1]`까지
// 이 순서로 `[ 머리 ]`·`[ 얼굴 ]`·… 라벨을 찍는다. slot은 와이어 계약과 같은 0-based(`wearflag − 1`,
// legacy/muhan/src/mtype.h:209-230)다. 라벨의 대괄호·공백 패딩은 터미널 정렬용이라 뺐다(스펙 §3.4·D6).

import type { InventoryItemView } from 'shared/protocol'

export interface WearSlot {
  readonly slot: number
  readonly label: string
}

export interface EquippedEntry {
  readonly label: string
  readonly item: InventoryItemView
}

const FINGER_SLOTS: readonly WearSlot[] = Array.from({ length: 8 }, (_, i) => ({
  slot: 8 + i,
  label: '손가락',
}))

/** 오라클 `equip_list` 출력 순서의 20칸 표. slot 0~19가 정확히 한 번씩 나온다. */
export const WEAR_SLOT_ORDER: readonly WearSlot[] = [
  { slot: 6, label: '머리' }, // HEAD
  { slot: 18, label: '얼굴' }, // FACE
  { slot: 3, label: '목' }, // NECK1
  { slot: 4, label: '목' }, // NECK2
  { slot: 0, label: '몸' }, // BODY
  { slot: 1, label: '팔' }, // ARMS
  { slot: 5, label: '손' }, // HANDS
  ...FINGER_SLOTS, // FINGER1~8
  { slot: 2, label: '다리' }, // LEGS
  { slot: 7, label: '발' }, // FEET
  { slot: 16, label: '쥔물건' }, // HELD
  { slot: 17, label: '방패' }, // SHIELD
  { slot: 19, label: '무기' }, // WIELD
]

/**
 * 착용품을 오라클 표시 순서로 라벨과 짝지어 돌려준다. 표를 순회하며 해당 slot 항목을 인벤 순서로 모으므로
 * 같은 slot이 여럿(데이터 정합 실패)이어도 인벤 순서대로 모두 나온다. `equipped: false`와
 * slot이 null·범위 밖인 착용품은 표에 걸리지 않아 자연히 빠진다.
 */
export function orderEquipped(items: readonly InventoryItemView[]): readonly EquippedEntry[] {
  const equipped = items.filter((item) => item.equipped)
  return WEAR_SLOT_ORDER.flatMap(({ slot, label }) =>
    equipped.filter((item) => item.slot === slot).map((item) => ({ label, item })),
  )
}

/** 착용 항목 한 줄 문구(`머리 투구`) — 장비 조회 로그와 인벤토리 패널이 같이 쓴다. */
export function formatEquippedEntry({ label, item }: EquippedEntry): string {
  return `${label} ${item.name}`
}
