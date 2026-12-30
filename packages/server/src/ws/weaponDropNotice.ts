import type { ServerEvent } from 'shared'
import type { AttackOutcome } from '../combat/resolveAttack.js'
import { toInventoryItemView } from './inventoryView.js'

/**
 * 떨어뜨린 무기를 본인에게 알리는 이벤트. 공격 결과 뒤, `character:stats` 앞에 보낸다. 본인 명령 없이 떨어뜨렸으면
 * `refresh`를 실어 화면의 일시 오류를 지우지 않게 한다.
 */
export function weaponDropEvents(
  { droppedWeapon }: Pick<AttackOutcome, 'droppedWeapon'>,
  { refresh }: { readonly refresh?: true } = {},
): readonly ServerEvent[] {
  if (droppedWeapon === null) return []
  return [
    {
      type: 'inventory:updated',
      items: [toInventoryItemView(droppedWeapon)],
      ...(refresh && { refresh }),
    },
    { type: 'combat:weaponDropped' },
  ]
}
