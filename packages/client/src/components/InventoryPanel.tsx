// 본인 인벤을 렌더하는 순수 컴포넌트 — '착용 장비'와 '소지품' 두 구역.
// WsClient를 참조하지 않고 prop 주입만으로 동작한다(StatsPanel·RoomPanel 관례).
//
// - D1 두 구역: 오라클이 `장비`(equip_list)와 `소지품`(inventory)을 별개 명령으로 보이고, 소지품 요약도
//   착용품을 먼저 뺀다. 빈 슬롯은 그리지 않는다 — 오라클도 착용한 슬롯만 보인다.
//   소지품 묶음은 이벤트 로그 `reason: 'list'` 문구와 같은 함수(groupAdjacentNames)를 써서 같은 결과를 보인다.
// - D4 실명 무관: 클라이언트는 실명 여부를 받지 못하고 진입 스냅샷은 실명과 무관하게 이름을 싣는다.
//   그래서 실명 중에도 그대로 보인다(오라클과의 차이는 스펙 OQ1).
// - D5 라이브 영역 아님: 스탯 패널과 같은 이유로 aria-live를 두지 않는다. 획득은 이벤트 로그가 알린다.
//   조작이 없는 읽기 전용 목록이라 listbox·grid 대신 네이티브 <ul>을 쓴다.
import { useId } from 'react'

import type { InventoryState } from '../transport/inventoryState'
import { formatNameGroup, groupAdjacentNames } from './groupAdjacentNames'
import { orderEquipped } from './wearSlots'

/** 첫 `inventory:snapshot`을 받기 전(진입 직후)의 대체 문구. */
const WAITING = '소지품 정보를 기다리는 중…'
/** 착용품이 없을 때의 문구. */
const NO_EQUIPPED = '걸치고 있는 것이 없습니다.'
/** 소지품이 없을 때의 문구 — 이벤트 로그 `소지품: 없음.`과 같은 말. */
const NO_CARRIED = '없음.'

export interface InventoryPanelProps {
  /** 본인 인벤 상태. 진입 직후 첫 스냅샷 전에는 null이다. */
  inventory: InventoryState | null
}

interface CarriedEntry {
  readonly key: string
  readonly text: string
}

/** 착용품을 뺀 소지품을 이웃한 같은 이름끼리 묶는다. key는 묶음 첫 항목 id다. */
function groupCarried(inventory: InventoryState): readonly CarriedEntry[] {
  const carried = inventory.filter((item) => !item.equipped)
  const groups = groupAdjacentNames(carried.map((item) => item.name))
  return groups.reduce<{ entries: readonly CarriedEntry[]; offset: number }>(
    ({ entries, offset }, group) => ({
      entries: [
        ...entries,
        // 묶음 count 합이 carried 길이와 같아 carried[offset]은 항상 있다.
        // `??`는 noUncheckedIndexedAccess를 위한 것이며 실행되지 않는다.
        { key: carried[offset]?.id ?? String(offset), text: formatNameGroup(group) },
      ],
      offset: offset + group.count,
    }),
    { entries: [], offset: 0 },
  ).entries
}

function EquippedSection({ inventory }: { inventory: InventoryState }) {
  const headingId = useId()
  const entries = orderEquipped(inventory)
  return (
    <>
      <h2 id={headingId}>착용 장비</h2>
      {entries.length === 0 ? (
        <p>{NO_EQUIPPED}</p>
      ) : (
        <ul aria-labelledby={headingId}>
          {entries.map(({ label, item }) => (
            <li key={item.id}>{`${label} ${item.name}`}</li>
          ))}
        </ul>
      )}
    </>
  )
}

function CarriedSection({ inventory }: { inventory: InventoryState }) {
  const headingId = useId()
  const entries = groupCarried(inventory)
  return (
    <>
      <h2 id={headingId}>소지품</h2>
      {entries.length === 0 ? (
        <p>{NO_CARRIED}</p>
      ) : (
        <ul aria-labelledby={headingId}>
          {entries.map(({ key, text }) => (
            <li key={key}>{text}</li>
          ))}
        </ul>
      )}
    </>
  )
}

export function InventoryPanel({ inventory }: InventoryPanelProps) {
  return (
    <section aria-label="소지품">
      {inventory === null ? (
        <p>{WAITING}</p>
      ) : (
        <>
          <EquippedSection inventory={inventory} />
          <CarriedSection inventory={inventory} />
        </>
      )}
    </section>
  )
}
