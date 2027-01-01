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
//   상태에서 빼고, 거부는 로그에 남는다. onDropItem이 없으면 버튼 없는 읽기 전용 목록이다.
// - D16 `벗어` 버튼: onRemoveItem을 주면 착용 장비 행마다 `벗어` 버튼을 두어 그 항목 objectId를 넘긴다. 행 문구는
//   `<span>라벨 이름</span>`으로 두어 버튼과 나눈다(CarriedRow 관례). 결과는 서버의 inventory:updated가 그 항목을
//   제자리 교체해 소지품 구역으로 옮기고, 저주 등 거부는 로그에 남는다.
// - 착용 버튼(#559): onEquipItem을 주면 뷰 equipVerb(v97)가 있는 미착용 행마다 `버려` 뒤, 사용 버튼 앞에 `입어`(wear),
//   `무장`(wield), `쥐어`(hold) 가운데 하나를 두어 그 행 묶음 첫 항목의 동사와 objectId를 넘긴다. 결과는 서버의
//   inventory:updated가 그 항목을 착용 장비 구역으로 옮기고, 거부는 로그에 남는다. 착용한 물건에도 equipVerb가 오지만
//   착용 장비 행에는 두지 않는다.
// - #205 T12.2 종류별 사용 버튼: onUseItem을 주면 뷰 useVerb(v29)가 있는 미착용 행마다 맨 끝에 물약 `마셔`
//   (drink)·두루마리 `읽어`(read)·막대 `사용`(zap — 원본 use가 막대를 zap에 넘긴다, command9.c:540)을 두어 그 행 묶음
//   첫 항목의 동사와 objectId를 넘긴다. 대상 없는 버튼이다. useVerb가 없는 종류(무기·방어구·열쇠 등)와 착용 장비
//   행에는 두지 않는다 — 원본 use도 소지품만 찾는다(:501).
// - 누르던 자리의 막음(#559): guardsTaps가 참이면(터치 배치), 이어 두드리던 손가락이 그 자리로 온 다른 일의 버튼에
//   떨어진 누름을 버린다. 버튼의 종류와 물건의 이름이 모두 같으면 같은 일이라 이어 눌러도 보낸다. objectId로
//   비교하지 않는다 — 묶음에서 하나를 쓰면 첫 항목이 바뀐다. 행의 글로도 비교하지 않는다 — 개수가 줄면 글이 바뀌고
//   착용 행에는 부위가 붙는다. 키보드로 누른 것은 막지 않고 기억하지도 않는다.
import { Fragment, useId, type MouseEvent } from 'react'
import type { ItemEquipVerb, ItemUseVerb } from 'shared'

import { ITEM_EQUIP_VERBS, ITEM_USE_VERBS } from '../commandLine/commandText'
import type { InventoryState } from '../transport/inventoryState'
import { formatNameGroup, groupAdjacentNames } from './groupAdjacentNames'
import styles from './InventoryPanel.module.css'
import panel from './panel.module.css'
import { useStrayTapGuard } from './useStrayTapGuard'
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
  /** 소지품 행 착용 버튼 — 그 행의 착용 동사와 묶음 첫 항목 objectId를 넘긴다. 없으면 버튼을 그리지 않는다. */
  onEquipItem?: (verb: ItemEquipVerb, objectId: string) => void
  /** 소지품 행 종류별 사용 버튼 — 그 행의 사용 동사와 묶음 첫 항목 objectId를 넘긴다. 없으면 버튼을 그리지 않는다. */
  onUseItem?: (verb: ItemUseVerb, objectId: string) => void
  /** 미연결 시 조작 차단 — 참이면 `버려`·`벗어`·착용·사용 버튼을 모두 비활성화한다. */
  disabled?: boolean
  /** 누르던 자리로 온 다른 일의 누름을 버릴지. */
  guardsTaps?: boolean
}

interface TapGuardProps {
  /** 버릴 누름이면 참이다. key가 같으면 같은 일로 본다. */
  readonly isStrayTap: (event: MouseEvent, key: string) => boolean
}

interface CarriedEntry {
  /** 묶음 첫 항목 id — React key이자 `버려`·착용·사용 버튼이 넘기는 objectId다. */
  readonly id: string
  /** 서버가 보낸 물건 이름 — 개수를 붙이지 않는다. */
  readonly name: string
  readonly text: string
  /** 묶음 첫 항목의 착용 동사 — 없으면 착용 버튼이 없다. */
  readonly equipVerb: ItemEquipVerb | undefined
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
          name: group.name,
          text: formatNameGroup(group),
          equipVerb: carried[offset]?.equipVerb,
          useVerb: carried[offset]?.useVerb,
        },
      ],
      offset: offset + group.count,
    }),
    { entries: [], offset: 0 },
  ).entries
}

type ItemAction = ((objectId: string) => void) | undefined

/** 행 버튼 하나 — 라벨, 같은 일을 가리는 키, 누를 때 부를 동작. 동작이 없으면 그 버튼을 그리지 않는다. */
interface RowButton {
  readonly label: string
  readonly tapKey: string
  readonly onAction: ItemAction
}

interface ItemRowProps extends TapGuardProps {
  readonly className: string | undefined
  readonly text: string
  readonly objectId: string
  readonly buttons: readonly RowButton[]
  readonly disabled: boolean | undefined
}

/** 텍스트 + 행동 버튼들 한 행. 그릴 버튼이 없으면 버튼 없는 읽기 전용 행이다. */
function ItemRow({ className, text, objectId, buttons, isStrayTap, disabled }: ItemRowProps) {
  const shown = buttons.flatMap(({ label, tapKey, onAction }) =>
    onAction === undefined ? [] : [{ label, tapKey, onAction }],
  )
  return (
    <li className={className}>
      <span className={panel.name}>{text}</span>
      {shown.map(({ label, tapKey, onAction }) => (
        <Fragment key={label}>
          {' '}
          <button
            type="button"
            className={panel.action}
            disabled={disabled}
            onClick={(event) => {
              if (!isStrayTap(event, tapKey)) onAction(objectId)
            }}
          >
            {label}
          </button>
        </Fragment>
      ))}
    </li>
  )
}

interface EquippedSectionProps extends TapGuardProps {
  inventory: InventoryState
  onRemoveItem: ItemAction
  disabled: boolean | undefined
}

function EquippedSection({ inventory, onRemoveItem, isStrayTap, disabled }: EquippedSectionProps) {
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
              buttons={[
                { label: '벗어', tapKey: `remove:${entry.item.name}`, onAction: onRemoveItem },
              ]}
              isStrayTap={isStrayTap}
              disabled={disabled}
            />
          ))}
        </ul>
      )}
    </div>
  )
}

type CarriedActions = Pick<InventoryPanelProps, 'onDropItem' | 'onEquipItem' | 'onUseItem'>

interface CarriedSectionProps extends TapGuardProps, CarriedActions {
  inventory: InventoryState
  disabled: boolean | undefined
}

/** 동사로 고르는 행 버튼. 그 행에 동사가 없거나 동작을 주지 않았으면 비어 있다. */
function verbButtons<Verb extends string>(
  name: string,
  verb: Verb | undefined,
  labels: Readonly<Record<Verb, string>>,
  onVerb: ((verb: Verb, objectId: string) => void) | undefined,
): readonly RowButton[] {
  if (verb === undefined || onVerb === undefined) return []
  return [
    { label: labels[verb], tapKey: `${verb}:${name}`, onAction: (id: string) => onVerb(verb, id) },
  ]
}

/** 소지품 행 버튼 — `버려`, 그리고 동사가 있으면 착용 버튼과 종류별 사용 버튼. */
function carriedButtons(
  { name, equipVerb, useVerb }: CarriedEntry,
  { onDropItem, onEquipItem, onUseItem }: CarriedActions,
): readonly RowButton[] {
  return [
    { label: '버려', tapKey: `drop:${name}`, onAction: onDropItem },
    ...verbButtons(name, equipVerb, ITEM_EQUIP_VERBS, onEquipItem),
    ...verbButtons(name, useVerb, ITEM_USE_VERBS, onUseItem),
  ]
}

function CarriedSection({ inventory, isStrayTap, disabled, ...actions }: CarriedSectionProps) {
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
              buttons={carriedButtons(entry, actions)}
              isStrayTap={isStrayTap}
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
  onEquipItem,
  onUseItem,
  disabled,
  guardsTaps = false,
}: InventoryPanelProps) {
  // 기억이 패널 전체에서 하나라, 소지품을 누른 자리로 온 착용 장비의 `벗어`도 막는다.
  const isStrayTap = useStrayTapGuard(guardsTaps)
  return (
    <section aria-label="소지품" className={styles.inventory}>
      {inventory === null ? (
        <p className={panel.empty}>{WAITING}</p>
      ) : (
        <>
          <CarriedSection
            inventory={inventory}
            onDropItem={onDropItem}
            onEquipItem={onEquipItem}
            onUseItem={onUseItem}
            isStrayTap={isStrayTap}
            disabled={disabled}
          />
          <EquippedSection
            inventory={inventory}
            onRemoveItem={onRemoveItem}
            isStrayTap={isStrayTap}
            disabled={disabled}
          />
        </>
      )}
    </section>
  )
}
