// 나 패널 — 내 레벨과 체력, 소지품과 착용 장비. 방 유무와 무관하게 그리고, 첫 스냅샷 전에는 각 패널이 대기 문구를 보인다.
import type { InventoryState } from '../transport/inventoryState'
import type { StatsState } from '../transport/wsClient'
import { InventoryPanel, type InventoryPanelProps } from './InventoryPanel'
import { SidePanel } from './SidePanel'
import { StatsPanel } from './StatsPanel'
import type { PanelSheet } from './usePanelSheet'

export interface SelfPanelProps extends Pick<
  InventoryPanelProps,
  | 'onDropItem'
  | 'onRemoveItem'
  | 'onEquipItem'
  | 'onUseItem'
  | 'onTradeItem'
  | 'facility'
  | 'appraisal'
  | 'disabled'
  | 'guardsTaps'
> {
  sheet: PanelSheet
  stats: StatsState | null
  inventory: InventoryState | null
}

export function SelfPanel({ sheet, stats, ...inventoryProps }: SelfPanelProps) {
  return (
    <SidePanel sheet={sheet} role="complementary" label="나" side="left">
      <StatsPanel stats={stats} />
      <InventoryPanel {...inventoryProps} />
    </SidePanel>
  )
}
