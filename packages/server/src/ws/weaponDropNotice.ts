import type { ServerEvent } from 'shared'
import type { AttackOutcome } from '../combat/resolveAttack.js'
import { toInventoryItemView } from './inventoryView.js'

/** 떨어뜨린 무기를 본인에게 알리는 이벤트. 공격 결과 뒤, `character:stats` 앞에 보낸다. */
export function weaponDropEvents({
  droppedWeapon,
}: Pick<AttackOutcome, 'droppedWeapon'>): readonly ServerEvent[] {
  if (droppedWeapon === null) return []
  return [
    { type: 'inventory:updated', items: [toInventoryItemView(droppedWeapon)] },
    { type: 'combat:weaponDropped' },
  ]
}
