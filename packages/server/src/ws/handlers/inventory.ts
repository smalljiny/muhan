import type { ClientCommand, ServerEvent } from 'shared'
import type { CommandHandler } from '../commandHandler.js'
import type { ActorContext } from '../actorContext.js'
import type { LiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { F_ISSET, PBLIND } from '../../world/hexFlags.js'
import { toInventoryItemViews } from '../inventoryView.js'
import { makeErrorEvent } from '../serverEvent.js'

/**
 * inventory:list 핸들러 의존성 seam(전역 금지 — 인자 주입).
 *
 * `liveRegistry`는 라이브 캐릭터 단일 출처로, 조회(`get`)만 쓴다 — 소지품 조회는 상태를 바꾸지 않는다.
 * `now`는 관찰자 P-flag 합성 시점이다(`worldClock.currentTick()` 도메인).
 */
export interface InventoryHandlerDeps {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get'>
  readonly now: () => number
}

/** 실명 거부 문구 — 오라클 `inventory`(`legacy/muhan/src/command2.c:1205`)를 그대로 옮긴다. */
const BLIND_MESSAGE = '당신은 눈이 멀어서 아무것도 볼 수가 없습니다!'

/**
 * `inventory:list{id?}` 명령을 소지품 조회로 연결하는 핸들러 팩토리(spec §3.5).
 *
 * - D12: PBLIND면 오라클 문구로 거부한다. 진입 스냅샷(`reason:'entry'`)은 실명과 무관하게 나간다 —
 *   거부는 이 명령에만 있다.
 * - D14: OINVIS를 거르지 않는다. 착용품을 포함한 라이브 인벤 전체를 입력 순서대로 싣는다
 *   (`toInventoryItemViews`).
 * - 스냅샷은 상태 이벤트라 correlationId를 싣지 않는다(get 핸들러 관례). 거부·오류만 id를 반향한다.
 *
 * 반환:
 *   - 성공 → `[inventory:snapshot{reason:'list', items}]`.
 *   - PBLIND → `error{rule_rejected, message}` 1개.
 *   - 라이브 미등록 actor → `error{internal}`(조립 오류 — 게임 규칙 거부와 구분).
 */
export function createInventoryHandler(deps: InventoryHandlerDeps): CommandHandler {
  return (
    command: ClientCommand,
    actor: ActorContext,
  ): ServerEvent | readonly ServerEvent[] | undefined => {
    // (1) defensive narrow — router는 inventory:list type에만 이 핸들러를 연결한다.
    if (command.type !== 'inventory:list') return undefined

    // (2) 라이브 캐릭터 단일 출처 조회. 미등록 actor는 조립 오류다.
    const live = deps.liveRegistry.get(actor.characterId)
    if (live === undefined) {
      return makeErrorEvent('internal', '캐릭터 라이브 상태를 찾을 수 없습니다', command.id)
    }

    // (3) 실명 게이트(D12) — 관찰자 flags는 명령 시점에 1회 합성한다.
    if (F_ISSET(composeCharacterFlags(live.character, deps.now()), PBLIND)) {
      return makeErrorEvent('rule_rejected', BLIND_MESSAGE, command.id)
    }

    return [
      { type: 'inventory:snapshot', reason: 'list', items: toInventoryItemViews(live.inventory) },
    ]
  }
}
