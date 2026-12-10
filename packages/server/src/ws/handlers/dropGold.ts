import type { Character, ClientCommand, RoomNode, ServerEvent } from 'shared'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import type { CommandHandler } from '../router.js'
import type { ActorContext } from '../actorContext.js'
import { resolveDropGold, type DropGoldOutcome } from '../../items/drop.js'
import { makeMoneyItem } from '../../items/moneyItem.js'
import { floorInstanceIdOf } from '../../items/toFloorItem.js'
import type { ItemCommandDeps } from '../itemCommandDeps.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { BAD_PAYLOAD_MESSAGE, makeErrorEvent } from '../serverEvent.js'
import { roomViewFor, sendItemObservers } from './itemObservers.js'

/**
 * item:dropGold 핸들러 — 소지금에서 금액을 빼 금화(MONEY) 바닥 아이템을 방에 둔다. 오라클 `drop_money`
 * (command2.c:1444-1483)다(스펙 §3.1·§3.2, D6).
 *
 * 판정(금액 < 1·소지금 초과)은 순수 게이트 `resolveDropGold`(`items/drop.ts`)가 맡고, 핸들러는 라이브 조회·결과
 * 사상·상태 변경·마킹·전송만 한다.
 *
 * ## 처리 순서
 * narrow → 금액 방어선(안전 정수가 아니면 bad_payload) → 라이브 조회 → 방 해석 → 은신 해제 → `resolveDropGold` →
 * 거부 문구 또는 성공 처리. 은신은 오라클 `drop`이 `drop_money`로 넘기기 전(1278)에 풀므로 거부돼도 풀린다.
 *
 * ## 성공 처리(`dropMoney`)
 * 응답 스탯을 상태 변경 전에 만든 뒤(get.ts `pickUpMoney` 선례) `room.items` 끝에 `drop:<newObjectId()>` 금화
 * 아이템(이름 `N냥`, value N)을 붙이고(라이브 가변 carve-out), 소지금을 뺀 새 엔트리를 `register`하고,
 * `markCharacterDirty` 1회. 관찰자 `item:observed{drop, itemNames:[], amount}` → `world:room`. 본인
 * `[item:droppedGold, character:stats, world:room]`. 오라클에 RDUMPR 처리가 없어 제물 방에서도 바닥에 남는다.
 *
 * 반환:
 *   - 성공 → 위 본인 이벤트 배열.
 *   - 게임 규칙 거부 → `error{rule_rejected, 오라클 문구}` 1개(id 있으면 correlationId 반향). 상태·마킹·관찰 전송 없음.
 *   - 금액이 안전 정수가 아님(스키마가 막아 라이브 도달 불가) → `error{bad_payload}`.
 *   - 라이브 미등록 actor·방 미해석 → `error{internal}`(조립 오류).
 */

/** 핸들러 반환 타입 — 라우터 `CommandHandler` 반환과 같다. */
type HandlerResult = ServerEvent | readonly ServerEvent[]

type RejectKind = Exclude<DropGoldOutcome['kind'], 'drop'>

/** 거부 문구 — 오라클 원문(command2.c). `Record`가 outcome 누락을 컴파일에서 막는다. */
const REJECT_MESSAGES: Record<RejectKind, string> = {
  // command2.c:1458
  negative: '돈의 단위는 음수가 될수 없습니다.',
  // command2.c:1462
  insufficient: '당신은 그만큼의 돈을 가지고 있지 않습니다.',
}

/** 금화 바닥 아이템을 만들고 소지금을 뺀다 — 응답 스탯을 먼저 만든 뒤(순수) 상태를 바꾼다. */
function dropMoney(
  deps: ItemCommandDeps,
  live: LiveCharacter,
  room: RoomNode,
  amount: number,
  now: number,
): HandlerResult {
  const character: Character = { ...live.character, gold: live.character.gold - amount }
  const money = makeMoneyItem(amount, floorInstanceIdOf(deps.newObjectId()))
  // 상태를 바꾸기 전에 응답 스탯을 만든다 — 파생(resolveHpMax 등)이 던져도 레지스트리가 바뀌지 않게 한다.
  const statsEvent = characterStatsEvent(character, now)

  // 상태 변경은 여기서부터다 — 아래 단계는 던지지 않는다.
  room.items.push(money)
  deps.liveRegistry.register({ ...live, character })
  deps.markCharacterDirty(character._id, character)

  sendItemObservers(
    deps,
    room,
    character._id,
    { action: 'drop', itemNames: [], containerName: null, amount },
    { roomView: true },
  )
  return [
    { type: 'item:droppedGold', amount, gold: character.gold },
    statsEvent,
    roomViewFor(deps, room, character._id),
  ]
}

export function createDropGoldHandler(deps: ItemCommandDeps): CommandHandler {
  return (command: ClientCommand, actor: ActorContext): HandlerResult | undefined => {
    if (command.type !== 'item:dropGold') return undefined
    if (!Number.isSafeInteger(command.amount)) {
      return makeErrorEvent('bad_payload', BAD_PAYLOAD_MESSAGE, command.id)
    }

    const live = deps.liveRegistry.get(actor.characterId)
    if (live === undefined) {
      return makeErrorEvent('internal', '캐릭터 라이브 상태를 찾을 수 없습니다', command.id)
    }
    const room = deps.resolveRoom(actor.characterId)
    if (room === undefined) {
      return makeErrorEvent('internal', '현재 방을 찾을 수 없습니다', command.id)
    }

    // 은신 해제(command2.c:1278) — 판정 전이라 거부돼도 풀린다. 이후 단계는 해제된 엔트리를 쓴다.
    const current = deps.releaseStealth(actor.characterId) ?? live
    const outcome = resolveDropGold({ gold: current.character.gold, amount: command.amount })
    if (outcome.kind !== 'drop') {
      return makeErrorEvent('rule_rejected', REJECT_MESSAGES[outcome.kind], command.id)
    }
    return dropMoney(deps, current, room, outcome.amount, deps.now())
  }
}
