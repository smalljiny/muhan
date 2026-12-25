// 본인 인벤을 렌더하는 순수 컴포넌트 — '소지품'과 '착용 장비' 두 구역.
// WsClient를 참조하지 않고 prop 주입만으로 동작한다(StatsPanel·RoomPanel 관례).
//
// - D1 두 구역: 오라클이 `장비`(equip_list)와 `소지품`(inventory)을 별개 명령으로 보이고, 소지품 요약도
//   착용품을 먼저 뺀다. 빈 슬롯은 그리지 않는다 — 오라클도 착용한 슬롯만 보인다.
//   소지품 묶음은 로그 `reason: 'list'` 문구와 같은 함수(groupAdjacentNames)를 써서 같은 결과를 보인다.
// - D4 실명 무관: 클라이언트는 실명 여부를 받지 못하고 진입 스냅샷은 실명과 무관하게 이름을 싣는다.
//   그래서 실명 중에도 그대로 보인다(오라클과의 차이는 스펙 OQ1).
// - D5 라이브 영역 아님: 스탯 패널과 같은 이유로 aria-live를 두지 않는다. 획득은 로그가 알린다.
//   행 선택 상태가 없으므로 listbox·grid 대신 네이티브 <ul>을 쓰고, 행 조작은 행 안 버튼으로 둔다(RoomPanel 관례).
// - #224 D11 `버려` 버튼: onDropItem을 주면 미착용(소지품) 행마다 `버려` 버튼을 두어 그 행의 objectId를 넘긴다.
//   착용 장비 행에는 두지 않는다 — 오라클 drop도 착용품은 지목하지 않는다(벗은 뒤 버린다).
//   이웃한 같은 이름 묶음 행(`단검 2개`)은 묶음 첫 항목 하나만 버린다. 결과는 서버의 inventory:removed가
//   상태에서 빼고, 거부는 기존 오류 배너가 보인다. onDropItem이 없으면 버튼 없는 읽기 전용 목록이다.
// - D16 `벗어` 버튼: onRemoveItem을 주면 착용 장비 행마다 `벗어` 버튼을 두어 그 항목 objectId를 넘긴다. 행 문구는
//   `<span>라벨 이름</span>`으로 두어 버튼과 나눈다(CarriedRow 관례). 결과는 서버의 inventory:updated가 그 항목을
//   제자리 교체해 소지품 구역으로 옮기고, 저주 등 거부는 기존 오류 배너가 보인다. 입기·무장·쥐기는 소지품 뷰에
//   wearflag가 없어 버튼으로 두지 않는다(명령 입력란).
// - #205 T12.2 종류별 사용 버튼: onUseItem을 주면 뷰 useVerb(v29)가 있는 미착용 행마다 `버려` 뒤에 물약 `마셔`
//   (drink)·두루마리 `읽어`(read)·막대 `사용`(zap — 원본 use가 막대를 zap에 넘긴다, command9.c:540)을 두어 그 행 묶음
//   첫 항목의 동사와 objectId를 넘긴다. 대상 없는 버튼이다. useVerb가 없는 종류(무기·방어구·열쇠 등)와 착용 장비
//   행에는 두지 않는다 — 원본 use도 소지품만 찾는다(:501).
import { Fragment, useId } from 'react'
import type { ItemUseVerb } from 'shared'

import type { InventoryState } from '../transport/inventoryState'
import { formatNameGroup, groupAdjacentNames } from './groupAdjacentNames'
import styles from './InventoryPanel.module.css'
import panel from './panel.module.css'
import { formatEquippedEntry, orderEquipped } from './wearSlots'

/** 첫 `inventory:snapshot`을 받기 전(진입 직후)의 대체 문구. */
const WAITING = '소지품 정보를 기다리는 중…'
/** 착용품이 없을 때의 문구. */
const NO_EQUIPPED = '걸치고 있는 것이 없습니다.'
/** 소지품이 없을 때의 문구 — 로그 `소지품: 없음.`과 같은 말. */
const NO_CARRIED = '없음.'

export interface InventoryPanelProps {
  /** 본인 인벤 상태. 진입 직후 첫 스냅샷 전에는 null이다. */
  inventory: InventoryState | null
  /** 소지품 행 `버려` — 그 행 묶음 첫 항목의 objectId를 넘긴다. 없으면 버튼을 그리지 않는다. */
  onDropItem?: (objectId: string) => void
  /** 착용 장비 행 `벗어` — 그 착용 항목의 objectId를 넘긴다. 없으면 버튼을 그리지 않는다. */
  onRemoveItem?: (objectId: string) => void
  /** 소지품 행 종류별 사용 버튼 — 그 행의 사용 동사와 묶음 첫 항목 objectId를 넘긴다. 없으면 버튼을 그리지 않는다. */
  onUseItem?: (verb: ItemUseVerb, objectId: string) => void
  /** 미연결 시 조작 차단 — 참이면 `버려`·`벗어`·사용 버튼을 모두 비활성화한다. */
  disabled?: boolean
}

/** 사용 동사별 버튼 라벨 — 막대는 원본 `사용` 명령으로 보낸다(플랜 T12.2). */
const USE_LABEL: Readonly<Record<ItemUseVerb, string>> = {
  drink: '마셔',
  read: '읽어',
  zap: '사용',
}

interface CarriedEntry {
  /** 묶음 첫 항목 id — React key이자 `버려`·사용 버튼이 넘기는 objectId다. */
  readonly id: string
  readonly text: string
  /** 묶음 첫 항목의 사용 동사 — 없으면 사용 버튼이 없다. */
  readonly useVerb: ItemUseVerb | undefined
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
        // `?.`·`??`는 noUncheckedIndexedAccess를 위한 것이며 빈 갈래는 실행되지 않는다.
        {
          id: carried[offset]?.id ?? String(offset),
          text: formatNameGroup(group),
          useVerb: carried[offset]?.useVerb,
        },
      ],
      offset: offset + group.count,
    }),
    { entries: [], offset: 0 },
  ).entries
}

type ItemAction = ((objectId: string) => void) | undefined

/** 행 버튼 하나 — 라벨과 누를 때 부를 동작. 동작이 없으면 그 버튼을 그리지 않는다. */
interface RowButton {
  readonly label: string
  readonly onAction: ItemAction
}

interface ItemRowProps {
  readonly className: string | undefined
  readonly text: string
  readonly objectId: string
  readonly buttons: readonly RowButton[]
  readonly disabled: boolean | undefined
}

/** 텍스트 + 행동 버튼들 한 행. 그릴 버튼이 없으면 버튼 없는 읽기 전용 행이다. */
function ItemRow({ className, text, objectId, buttons, disabled }: ItemRowProps) {
  const shown = buttons.flatMap(({ label, onAction }) =>
    onAction === undefined ? [] : [{ label, onAction }],
  )
  return (
    <li className={className}>
      <span className={panel.name}>{text}</span>
      {shown.map(({ label, onAction }) => (
        <Fragment key={label}>
          {' '}
          <button
            type="button"
            className={panel.action}
            disabled={disabled}
            onClick={() => onAction(objectId)}
          >
            {label}
          </button>
        </Fragment>
      ))}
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
    <div className={panel.section}>
      <h2 id={headingId} className={panel.title}>
        착용 장비
      </h2>
      {entries.length === 0 ? (
        <p className={panel.empty}>{NO_EQUIPPED}</p>
      ) : (
        <ul role="list" aria-labelledby={headingId} className={panel.list}>
          {entries.map((entry) => (
            <ItemRow
              key={entry.item.id}
              className={panel.plainRow}
              text={formatEquippedEntry(entry)}
              objectId={entry.item.id}
              buttons={[{ label: '벗어', onAction: onRemoveItem }]}
              disabled={disabled}
            />
          ))}
        </ul>
      )}
    </div>
  )
}

type UseAction = InventoryPanelProps['onUseItem']

interface CarriedSectionProps {
  inventory: InventoryState
  onDropItem: ItemAction
  onUseItem: UseAction
  disabled: boolean | undefined
}

/** 소지품 행 버튼 — `버려`, 그리고 사용 동사가 있으면 종류별 사용 버튼. */
function carriedButtons(
  entry: CarriedEntry,
  onDropItem: ItemAction,
  onUseItem: UseAction,
): readonly RowButton[] {
  const drop = { label: '버려', onAction: onDropItem }
  const verb = entry.useVerb
  if (verb === undefined || onUseItem === undefined) return [drop]
  return [drop, { label: USE_LABEL[verb], onAction: (id: string) => onUseItem(verb, id) }]
}

function CarriedSection({ inventory, onDropItem, onUseItem, disabled }: CarriedSectionProps) {
  const headingId = useId()
  const entries = groupCarried(inventory)
  return (
    <div className={panel.section}>
      <h2 id={headingId} className={panel.title}>
        소지품
      </h2>
      {entries.length === 0 ? (
        <p className={panel.empty}>{NO_CARRIED}</p>
      ) : (
        <ul role="list" aria-labelledby={headingId} className={panel.list}>
          {entries.map((entry) => (
            <ItemRow
              key={entry.id}
              className={panel.row}
              text={entry.text}
              objectId={entry.id}
              buttons={carriedButtons(entry, onDropItem, onUseItem)}
              disabled={disabled}
            />
          ))}
        </ul>
      )}
    </div>
  )
}

export function InventoryPanel({
  inventory,
  onDropItem,
  onRemoveItem,
  onUseItem,
  disabled,
}: InventoryPanelProps) {
  return (
    <section aria-label="소지품" className={styles.inventory}>
      {inventory === null ? (
        <p className={panel.empty}>{WAITING}</p>
      ) : (
        <>
          <CarriedSection
            inventory={inventory}
            onDropItem={onDropItem}
            onUseItem={onUseItem}
            disabled={disabled}
          />
          <EquippedSection inventory={inventory} onRemoveItem={onRemoveItem} disabled={disabled} />
        </>
      )}
    </section>
  )
}
