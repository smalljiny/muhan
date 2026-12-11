import type { ClientCommand, ObjectInstance } from 'shared'
import type { CommandHandler } from '../router.js'
import type { ActorContext } from '../actorContext.js'
import type { ItemCommandDeps } from '../itemCommandDeps.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { isSlotted } from '../../items/inventoryIntegrity.js'
import { F_ISSET, PBLIND } from '../../world/hexFlags.js'
import { toInventoryItemViews } from '../inventoryView.js'
import { makeErrorEvent } from '../serverEvent.js'
import type { HandlerResult } from './itemHandlerCommon.js'
import { EQUIPMENT_REJECT_MESSAGES } from './equipMessages.js'

/** 장비 조회 거부 코드 — 오라클 판정 순서(착용 없음 → 실명) 그대로 둔다. */
export const EQUIPMENT_REJECT_CODES = ['nothing-worn', 'blind'] as const
export type EquipmentRejectCode = (typeof EQUIPMENT_REJECT_CODES)[number]

/**
 * 장비 조회 게이트 — 오라클 `equipment`(command3.c:606-631) 순서다. 착용 칸이 하나도 없으면 실명보다 먼저 거부한다.
 * 착용품은 유효 slot에 든 인스턴스만 센다(`isSlotted` — 오라클 `ready[i]`).
 */
function equipmentRejectCode(
  inventory: readonly ObjectInstance[],
  observerFlags: string,
): EquipmentRejectCode | null {
  if (!inventory.some(isSlotted)) return 'nothing-worn'
  if (F_ISSET(observerFlags, PBLIND)) return 'blind'
  return null
}

/**
 * `equipment:list{id?}` 명령 핸들러 팩토리(스펙 §3.2·D14). `inventory.ts` 구조를 따른다.
 *
 * - 조회라 상태·저장 마킹·관찰 전송·전투상태 재조립이 없다. 은신도 풀지 않는다(D14).
 * - 성공 → `[inventory:snapshot{reason:'equipment', items: 소지품 전체}]`. 상태 이벤트라 상관 키를 싣지 않는다.
 * - 거부 → `error{rule_rejected, 원문}`(문구는 `EQUIPMENT_REJECT_MESSAGES` 표만 쓴다). 상관 키를 반향한다.
 * - 라이브 미등록 행위자 → `error{internal}`(조립 오류). 상관 키를 반향한다.
 */
export function createEquipmentHandler(
  deps: Pick<ItemCommandDeps, 'liveRegistry' | 'now'>,
): CommandHandler {
  return (command: ClientCommand, actor: ActorContext): HandlerResult | undefined => {
    if (command.type !== 'equipment:list') return undefined

    const live = deps.liveRegistry.get(actor.characterId)
    if (live === undefined) {
      return makeErrorEvent('internal', '캐릭터 라이브 상태를 찾을 수 없습니다', command.id)
    }

    // 관찰자 flags는 명령 시점에 1회 합성한다.
    const observerFlags = composeCharacterFlags(live.character, deps.now())
    const code = equipmentRejectCode(live.inventory, observerFlags)
    if (code !== null) {
      return makeErrorEvent('rule_rejected', EQUIPMENT_REJECT_MESSAGES[code]({}), command.id)
    }

    return [
      {
        type: 'inventory:snapshot',
        reason: 'equipment',
        items: toInventoryItemViews(live.inventory),
      },
    ]
  }
}
