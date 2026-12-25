import {
  FORGE_TEXT,
  stripForbiddenChatChars,
  type ClientCommand,
  type RoomNode,
  type ServerEvent,
} from 'shared'
import { purchaseTransition } from '../../items/flagTransitions.js'
import {
  craftForgedItem,
  FORGE_TEMPLATE_BASE,
  forgeCost,
  isForgeClassBarred,
  judgeForgeRoom,
} from '../../items/forge.js'
import { instantiateObjectTemplate } from '../../items/objectTemplate.js'
import type { ActorContext } from '../actorContext.js'
import type { ForgeHandlerDeps } from '../forgeDeps.js'
import { isolateCall, safeLogError, type SafeLogError } from '../isolate.js'
import { actorObservedFor } from '../observerBroadcast.js'
import type { CommandHandler } from '../commandHandler.js'
import { makeErrorEvent } from '../serverEvent.js'
import { resolveLiveScope, type HandlerResult } from './itemHandlerCommon.js'
import { applyBuy } from './shopTrade.js'

/**
 * `forge:open{variant}`·`forge:make{variant, kind, material, temper, name}` — 대장간 무기 제작(원본 `forge`·
 * `select_arm` command7.c:669-861, `newforge`·`select_newarm` :871-1103, smithy-forge-commands 스펙 §3.3).
 *
 * 서버는 대화 상태를 갖지 않는다(D2). `forge:open`은 진입 게이트만 보고 쓰기 허락을 돌려주고, `forge:make`는
 * 시작 게이트와 금강석 직업을 다시 본 뒤 만든다(D4). 무작위·대기·은신 해제·무게·개수 검사가 원본에 없다.
 *
 * ## forge:open
 * 0. narrow → `resolveLiveScope`(라이브·방 없으면 `error{internal}`).
 * 1~2. `judgeForgeRoom` — 대장간 아님(:683·:887) → 무기만들기는 611만(:892).
 * 3. 본인 `forge:composing{variant, classBarred}`(:714·:929). 상태 불변.
 *
 * ## forge:make
 * 0. narrow → `now` → `resolveLiveScope`.
 * 1~2. `forge:open`과 같은 방 게이트.
 * 3. 제련 재료 3이고 직업이 막혔으면 첫 문장만으로 거부(:751-752).
 * 4. 템플릿 900 + kind − 1이 없으면 로그 + `error{internal}`(:722·:939).
 * 5. 금화 < 합계면 외상 문구(:842-846·:1083-1087).
 * 6. 템플릿 복사본에 재료·담금질·이름을 덮어쓴다(:743-832·:964-1068). 이름은 이어진 결합 문자를 셋까지만
 *    남긴다(stacked-marks-limit 스펙 §3.2).
 * 7. `applyBuy`(항등 `purchaseTransition`, 출처 `forge`) — 새 문서 먼저, 금화 차감 꼬리(D7). 변환 실패면 그
 *    `error{internal}`을 그대로 돌려준다.
 * 8. 관찰자 `forge:observed{actor}` — 본인 제외, 투명 행위자를 못 보는 관찰자 건너뜀, 격리 전송(:849·:1091).
 * 9. 본인 `[inventory:added, character:stats, forge:made]`(:848·:1090).
 *
 * 거부는 원문 `error{rule_rejected}` 1건이고 상태를 바꾸지 않는다.
 */

type ForgeOpen = Extract<ClientCommand, { type: 'forge:open' }>
type ForgeMake = Extract<ClientCommand, { type: 'forge:make' }>

/** 템플릿이 없을 때(데이터 오류) 본인에게 보내는 내부 오류 문구. */
const FORGE_INTERNAL_MESSAGE = '대장간 무기를 만들 수 없습니다'

const ruleRejected = (message: string, id: string | undefined): ServerEvent =>
  makeErrorEvent('rule_rejected', message, id)

/** forge:open — 방 게이트를 통과하면 composer 갈래를 여는 허락 이벤트. */
function runOpen(deps: ForgeHandlerDeps, command: ForgeOpen, actorId: string): HandlerResult {
  const scope = resolveLiveScope(deps, actorId, command.id)
  if (!scope.ok) return scope.error
  const room = judgeForgeRoom(scope.room, command.variant)
  if (!room.ok) return ruleRejected(room.message, command.id)
  return {
    type: 'forge:composing',
    variant: command.variant,
    classBarred: isForgeClassBarred(scope.live.character.class, command.variant),
  }
}

/** 단계 8 — 본인을 뺀 관찰자 통지(격리). 행위자 이름이 해석되지 않으면 생략한다(`sendItemObservers` 관례). */
function notifyObservers(
  deps: ForgeHandlerDeps,
  logError: SafeLogError,
  room: RoomNode,
  actorId: string,
): void {
  const fields = { actorId, roomId: room.roomId, step: 'forgeObserved' }
  isolateCall(logError, fields, '대장간 관찰자 통지 전송 실패 — 건너뛴다', () => {
    const name = deps.resolveCharacterName(actorId)
    if (name === undefined || name === '') return
    const observed: ServerEvent = { type: 'forge:observed', actor: { characterId: actorId, name } }
    deps.sendToRoom(
      room,
      actorObservedFor(deps.resolveActorFlags, observed, actorId),
      new Set([actorId]),
    )
  })
}

/** forge:make — 게이트 재검사 → 템플릿 → 금화 → 제작 → applyBuy → 관찰 → 본인 결과. */
function runMake(
  deps: ForgeHandlerDeps,
  logError: SafeLogError,
  command: ForgeMake,
  actorId: string,
): HandlerResult {
  const now = deps.now()
  const scope = resolveLiveScope(deps, actorId, command.id)
  if (!scope.ok) return scope.error
  const { live, room } = scope
  const { variant, kind, material, temper } = command

  const gate = judgeForgeRoom(room, variant)
  if (!gate.ok) return ruleRejected(gate.message, command.id)
  // 금강석(재료 3) 직업 제한 — 확정 때는 대화가 끝났으므로 첫 문장만(D4).
  if (material === 3 && isForgeClassBarred(live.character.class, variant)) {
    return ruleRejected(FORGE_TEXT.classBarred, command.id)
  }
  const objnum = FORGE_TEMPLATE_BASE + kind - 1
  const template = deps.objectTemplates.get(objnum)
  if (template === undefined) {
    logError({ actorId, objnum, variant }, '대장간 무기 템플릿 없음')
    return makeErrorEvent('internal', FORGE_INTERNAL_MESSAGE, command.id)
  }
  const cost = forgeCost(variant, material, temper)
  const gold = live.character.gold
  if (gold < cost) return ruleRejected(FORGE_TEXT.noGold, command.id)

  // 인스턴스 id는 소유 문서 변환에서 새 `_id`로 바뀌므로 템플릿 번호만 담아 둔다(로그 식별용).
  const item = craftForgedItem(
    instantiateObjectTemplate(template, `forge:${String(objnum)}`),
    variant,
    { material, temper },
    stripForbiddenChatChars(command.name),
  )
  const applied = applyBuy(
    deps,
    live,
    { stockItem: item, goldAfter: gold - cost },
    now,
    command.id,
    {
      transition: purchaseTransition,
      source: 'forge',
    },
  )
  if (!applied.ok) return applied.error
  notifyObservers(deps, logError, room, actorId)
  return [...applied.events, { type: 'forge:made' }]
}

/** `forge:open`·`forge:make` 핸들러 팩토리 — 한 팩토리가 `type`으로 가른다. */
export function createForgeHandler(deps: ForgeHandlerDeps): CommandHandler {
  const logError = safeLogError(deps.logger)
  return (command: ClientCommand, actor: ActorContext): HandlerResult | undefined => {
    // 라우터는 두 forge 타입에만 이 핸들러를 연결한다 — 형제 핸들러와 같은 방어선.
    switch (command.type) {
      case 'forge:open':
        return runOpen(deps, command, actor.characterId)
      case 'forge:make':
        return runMake(deps, logError, command, actor.characterId)
      default:
        return undefined
    }
  }
}
