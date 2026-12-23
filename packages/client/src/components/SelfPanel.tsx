// 왼쪽 칸 — 내 레벨과 체력, 소지품과 착용 장비. 방 유무와 무관하게 그리고, 첫 스냅샷 전에는 각 패널이 대기 문구를 보인다.
import type { InventoryState } from '../transport/inventoryState'
import type { StatsState } from '../transport/wsClient'
import { InventoryPanel, type InventoryPanelProps } from './InventoryPanel'
import styles from './GameScreen.module.css'
import { StatsPanel } from './StatsPanel'

export interface SelfPanelProps extends Pick<
  InventoryPanelProps,
  'onDropItem' | 'onRemoveItem' | 'onUseItem' | 'disabled'
> {
  stats: StatsState | null
  inventory: InventoryState | null
}

export function SelfPanel({ stats, ...inventoryProps }: SelfPanelProps) {
  return (
    <aside aria-label="나" className={`${styles.side} ${styles.self}`}>
      <StatsPanel stats={stats} />
      <InventoryPanel {...inventoryProps} />
    </aside>
  )
}
