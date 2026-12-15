// 본인 인벤을 렌더하는 순수 컴포넌트 — '착용 장비'와 '소지품' 두 구역.
// WsClient를 참조하지 않고 prop 주입만으로 동작한다(StatsPanel·RoomPanel 관례).
//
// - D1 두 구역: 오라클이 `장비`(equip_list)와 `소지품`(inventory)을 별개 명령으로 보이고, 소지품 요약도
//   착용품을 먼저 뺀다. 빈 슬롯은 그리지 않는다 — 오라클도 착용한 슬롯만 보인다.
//   소지품 묶음은 이벤트 로그 `reason: 'list'` 문구와 같은 함수(groupAdjacentNames)를 써서 같은 결과를 보인다.
// - D4 실명 무관: 클라이언트는 실명 여부를 받지 못하고 진입 스냅샷은 실명과 무관하게 이름을 싣는다.
//   그래서 실명 중에도 그대로 보인다(오라클과의 차이는 스펙 OQ1).
// - D5 라이브 영역 아님: 스탯 패널과 같은 이유로 aria-live를 두지 않는다. 획득은 이벤트 로그가 알린다.
//   행 선택 상태가 없으므로 listbox·grid 대신 네이티브 <ul>을 쓰고, 행 조작은 행 안 버튼으로 둔다(RoomPanel 관례).
// - #224 D11 `버려` 버튼: onDropItem을 주면 미착용(소지품) 행마다 `버려` 버튼을 두어 그 행의 objectId를 넘긴다.
//   착용 장비 행에는 두지 않는다 — 오라클 drop도 착용품은 지목하지 않는다(벗은 뒤 버린다).
//   이웃한 같은 이름 묶음 행(`단검 2개`)은 묶음 첫 항목 하나만 버린다. 결과는 서버의 inventory:removed가
//   상태에서 빼고, 거부는 기존 오류 배너가 보인다. onDropItem이 없으면 버튼 없는 읽기 전용 목록이다.
// - D16 `벗어` 버튼: onRemoveItem을 주면 착용 장비 행마다 `벗어` 버튼을 두어 그 항목 objectId를 넘긴다. 행 문구는
//   `<span>라벨 이름</span>`으로 두어 버튼과 나눈다(CarriedRow 관례). 결과는 서버의 inventory:updated가 그 항목을
//   제자리 교체해 소지품 구역으로 옮기고, 저주 등 거부는 기존 오류 배너가 보인다. 입기·무장·쥐기는 소지품 뷰에
//   wearflag가 없어 버튼으로 두지 않는다(명령 입력란).
import { useId } from 'react'

import type { InventoryState } from '../transport/inventoryState'
import { formatNameGroup, groupAdjacentNames } from './groupAdjacentNames'
import { formatEquippedEntry, orderEquipped } from './wearSlots'

/** 첫 `inventory:snapshot`을 받기 전(진입 직후)의 대체 문구. */
const WAITING = '소지품 정보를 기다리는 중…'
/** 착용품이 없을 때의 문구. */
const NO_EQUIPPED = '걸치고 있는 것이 없습니다.'
/** 소지품이 없을 때의 문구 — 이벤트 로그 `소지품: 없음.`과 같은 말. */
const NO_CARRIED = '없음.'

export interface InventoryPanelProps {
  /** 본인 인벤 상태. 진입 직후 첫 스냅샷 전에는 null이다. */
  inventory: InventoryState | null
  /** 소지품 행 `버려` — 그 행 묶음 첫 항목의 objectId를 넘긴다. 없으면 버튼을 그리지 않는다. */
  onDropItem?: (objectId: string) => void
  /** 착용 장비 행 `벗어` — 그 착용 항목의 objectId를 넘긴다. 없으면 버튼을 그리지 않는다. */
  onRemoveItem?: (objectId: string) => void
  /** 미연결 시 조작 차단 — 참이면 `버려`·`벗어` 버튼을 모두 비활성화한다. */
  disabled?: boolean
}

interface CarriedEntry {
  /** 묶음 첫 항목 id — React key이자 `버려`가 넘기는 objectId다. */
  readonly id: string
  readonly text: string
}

/** 착용품을 뺀 소지품을 이웃한 같은 이름끼리 묶는다. id는 묶음 첫 항목 id다. */
function groupCarried(inventory: InventoryState): readonly CarriedEntry[] {
  const carried = inventory.filter((item) => !item.equipped)
  const groups = groupAdjacentNames(carried.map((item) => item.name))
  return groups.reduce<{ entries: readonly CarriedEntry[]; offset: number }>(
    ({ entries, offset }, group) => ({
      entries: [
        ...entries,
        // 묶음 count 합이 carried 길이와 같아 carried[offset]은 항상 있다.
        // `??`는 noUncheckedIndexedAccess를 위한 것이며 실행되지 않는다.
        { id: carried[offset]?.id ?? String(offset), text: formatNameGroup(group) },
      ],
      offset: offset + group.count,
    }),
    { entries: [], offset: 0 },
  ).entries
}

type ItemAction = ((objectId: string) => void) | undefined

interface ItemRowProps {
  readonly text: string
  readonly objectId: string
  readonly buttonLabel: string
  readonly onAction: ItemAction
  readonly disabled: boolean | undefined
}

/** 텍스트 + 행동 버튼 한 행. onAction이 없으면 버튼 없는 읽기 전용 행이다. */
function ItemRow({ text, objectId, buttonLabel, onAction, disabled }: ItemRowProps) {
  if (onAction === undefined) return <li>{text}</li>
  return (
    <li>
      <span>{text}</span>{' '}
      <button type="button" disabled={disabled} onClick={() => onAction(objectId)}>
        {buttonLabel}
      </button>
    </li>
  )
}

interface EquippedSectionProps {
  inventory: InventoryState
  onRemoveItem: ItemAction
  disabled: boolean | undefined
}

function EquippedSection({ inventory, onRemoveItem, disabled }: EquippedSectionProps) {
  const headingId = useId()
  const entries = orderEquipped(inventory)
  return (
    <>
      <h2 id={headingId}>착용 장비</h2>
      {entries.length === 0 ? (
        <p>{NO_EQUIPPED}</p>
      ) : (
        <ul aria-labelledby={headingId}>
          {entries.map((entry) => (
            <ItemRow
              key={entry.item.id}
              text={formatEquippedEntry(entry)}
              objectId={entry.item.id}
              buttonLabel="벗어"
              onAction={onRemoveItem}
              disabled={disabled}
            />
          ))}
        </ul>
      )}
    </>
  )
}

interface CarriedSectionProps {
  inventory: InventoryState
  onDropItem: ItemAction
  disabled: boolean | undefined
}

function CarriedSection({ inventory, onDropItem, disabled }: CarriedSectionProps) {
  const headingId = useId()
  const entries = groupCarried(inventory)
  return (
    <>
      <h2 id={headingId}>소지품</h2>
      {entries.length === 0 ? (
        <p>{NO_CARRIED}</p>
      ) : (
        <ul aria-labelledby={headingId}>
          {entries.map((entry) => (
            <ItemRow
              key={entry.id}
              text={entry.text}
              objectId={entry.id}
              buttonLabel="버려"
              onAction={onDropItem}
              disabled={disabled}
            />
          ))}
        </ul>
      )}
    </>
  )
}

export function InventoryPanel({
  inventory,
  onDropItem,
  onRemoveItem,
  disabled,
}: InventoryPanelProps) {
  return (
    <section aria-label="소지품">
      {inventory === null ? (
        <p>{WAITING}</p>
      ) : (
        <>
          <EquippedSection inventory={inventory} onRemoveItem={onRemoveItem} disabled={disabled} />
          <CarriedSection inventory={inventory} onDropItem={onDropItem} disabled={disabled} />
        </>
      )}
    </section>
  )
}
