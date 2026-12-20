import { canCarry, mobBuyPrice, type ClientCommand, type RoomNode } from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { purchase, ShopRejectError } from '../../economy/shopService.js'
import { carryState, purchaseInvCount, toWeightNode } from '../../items/carryState.js'
import { purchaseTransition } from '../../items/flagTransitions.js'
import { instantiateObjectTemplate, type ObjectTemplate } from '../../items/objectTemplate.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import type { ActorContext } from '../actorContext.js'
import { safeLogError } from '../isolate.js'
import type { MerchantHandlerDeps } from '../merchantDeps.js'
import {
  checkMerchantGates,
  MERCHANT_MESSAGES,
  merchantRejectMessage,
  type MerchantResolution,
} from '../merchantGates.js'
import { makeErrorEvent } from '../serverEvent.js'
import { resolveLiveScope, type HandlerResult } from './itemHandlerCommon.js'
import { ruleRejected } from './itemUseCommon.js'
import { notifyMerchantObservers } from './merchantObservers.js'
import { applyBuy } from './shopTrade.js'

/**
 * item:merchant 핸들러 — 몬스터 상점 명령 2종 선택(list, command10.c:597)·구입(buy, :492)을 잇는다
 * (스펙 §3.2·§3.3·§3.5).
 *
 * ## 단계(첫 거부에서 멈추고, 거부는 부수효과가 없다)
 *   1. 시각 1회(`deps.now`) → 라이브·방 해석(없으면 `error{internal}`) → P-flag 1회 합성.
 *   2. 판정 표(`checkMerchantGates`) — 몬스터 지목·MPURIT·판매 항목·물건 해석.
 *   3. 선택: 판매 항목을 슬롯 순서로 `merchant:list`에 싣는다(해석 실패 칸 `null`, 가격 `mobBuyPrice`). 끝.
 *   4. 구입: 템플릿으로 새 물건 인스턴스(`instantiateObjectTemplate`, 인챈트·값 변동 없음) → 개수·무게
 *      (`canCarry(…, 'purchase')`, c10:564) → 금화(`shopService.purchase`, :576) → 상태 변경(`applyBuy`, 항등
 *      `purchaseTransition`) → 관찰 통지(`merchant:observed`) → 본인 `[inventory:added, character:stats,
 *      merchant:result]`(반환).
 *
 * 은신 해제는 없다 — 원본 두 함수 모두 PHIDDN을 건드리지 않는다(스펙 §3.2).
 *
 * ## 거부 표현
 * 판정 거부와 규칙 함수 거부(`ShopRejectError`)는 `error{rule_rejected, MERCHANT_MESSAGES 원문}`이다(금화 부족도
 * 몬스터 대사 원문으로 보낸다, D5). 원문이 없는 사유(`invalid-input` 등)는 데이터 오류라 로그를 남기고
 * `error{internal}`로 답한다.
 *
 * 라우터 모듈을 import하지 않는다(순환 방지) — 반환은 `HandlerResult`이고 시그니처는 라우터 `CommandHandler`와
 * 구조적으로 맞는다.
 */

export type MerchantCommand = Extract<ClientCommand, { type: 'item:merchant' }>

/** 규칙 함수 거부를 옮길 수 없을 때(원문 없는 사유) 본인에게 보내는 내부 오류 문구. */
const MERCHANT_INTERNAL_MESSAGE = '몬스터 상점 거래를 처리할 수 없습니다'

/** 판정 통과 뒤 단계들이 함께 쓰는 명령 장면. */
interface MerchantScene {
  readonly deps: MerchantHandlerDeps
  readonly command: MerchantCommand
  readonly characterId: string
  readonly live: LiveCharacter
  readonly room: RoomNode
  readonly now: number
  /** 명령 시작 시 1회 합성한 행위자 P-flag. */
  readonly flags: string
}

/** 판정 통과가 실어야 할 해석 결과가 없을 때 — 판정 표 조립 오류(도달하지 않는 방어선). */
function internalError(scene: MerchantScene): HandlerResult {
  return makeErrorEvent('internal', MERCHANT_INTERNAL_MESSAGE, scene.command.id)
}

type Step<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly result: HandlerResult }

/** 판정 표 — 거부면 `error{rule_rejected, 원문}`, 통과면 해석 결과. */
function gate(scene: MerchantScene): Step<MerchantResolution> {
  const { command } = scene
  const result = checkMerchantGates({
    action: command.action,
    room: scene.room,
    merchant: command.merchant,
    merchantOrdinal: command.merchantOrdinal,
    target: command.target,
    ordinal: command.ordinal,
    actorFlags: scene.flags,
    templates: scene.deps.objectTemplates,
  })
  if (!result.ok) return { ok: false, result: ruleRejected(result.message, command.id) }
  return { ok: true, value: result.resolution }
}

// ── 선택 ─────────────────────────────────────────────────────────────────────

/** 선택 — 판정 → 판매 항목 목록(슬롯 순서, 해석 실패 칸 null). 상태 변경·관찰 통지 없음. */
function runList(scene: MerchantScene): HandlerResult {
  const gated = gate(scene)
  if (!gated.ok) return gated.result
  const { creature, stock } = gated.value
  if (creature === undefined || stock === undefined) return internalError(scene)
  return {
    type: 'merchant:list',
    merchant: creature.name,
    items: stock.map((template) =>
      template === null ? null : { name: template.name, price: mobBuyPrice(template.value) },
    ),
  }
}

// ── 구입 ─────────────────────────────────────────────────────────────────────

/**
 * 금화 — `shopService.purchase()`. `ShopRejectError`는 원문 거부로, 원문이 없는 사유는 로그 + `error{internal}`로
 * 옮긴다. 그 밖의 예외는 조립 오류라 그대로 던진다(라우터가 격리한다). 개수(`invCount`)와 가격(`amount`)은
 * 호출자가 한 번 계산해 넘긴다.
 */
function runPurchaseRule(
  scene: MerchantScene,
  merchantName: string,
  template: ObjectTemplate,
  invCount: number,
  amount: number,
): Step<number> {
  try {
    const { goldAfter } = purchase(
      { gold: scene.live.character.gold, invCount },
      { type: template.type, value: template.value, shotscur: template.shotscur },
    )
    return { ok: true, value: goldAfter }
  } catch (err) {
    if (!(err instanceof ShopRejectError)) throw err
    const message = merchantRejectMessage(err.reason, merchantName, amount)
    if (message !== undefined) return { ok: false, result: ruleRejected(message, scene.command.id) }
    safeLogError(scene.deps.logger)(
      { err, actorId: scene.characterId, objnum: template.objnum, reason: err.reason },
      '몬스터 상점 규칙 함수 입력 오류',
    )
    return { ok: false, result: internalError(scene) }
  }
}

/** 구입 — 판정 → 새 물건 → 개수·무게 → 금화 → applyBuy(항등 전이) → 관찰 → 본인 결과. */
function runBuy(scene: MerchantScene): HandlerResult {
  const { deps, live, command } = scene
  const gated = gate(scene)
  if (!gated.ok) return gated.result
  const { creature, template } = gated.value
  if (creature === undefined || template === undefined) return internalError(scene)

  // 인스턴스 id는 소유 문서 변환에서 새 `_id`로 바뀌므로 템플릿 번호만 담아 둔다(로그 식별용).
  const item = instantiateObjectTemplate(template, `merchant:${String(template.objnum)}`)
  // 개수·무게 — `weight_ply + weight_obj(새 물건) > max_weight || count_inv(-1) > 150`(c10:564-567).
  // 개수는 `purchaseInvCount`(미착용 수 + 내용물, 원본 `count_inv(-1)` — 착용품 제외)이고 상한은
  // `'purchase'` 모드의 150이다. 소지 상태는 한 번만 계산해 금화 단계(`purchase`의 invCount)에도 넘긴다.
  const carrier = { ...carryState(live, scene.flags), invCount: purchaseInvCount(live.inventory) }
  if (!canCarry(carrier, toWeightNode(item), 'purchase')) {
    return ruleRejected(MERCHANT_MESSAGES.cannotCarry, command.id)
  }
  const amount = mobBuyPrice(template.value)
  const ruled = runPurchaseRule(scene, creature.name, template, carrier.invCount, amount)
  if (!ruled.ok) return ruled.result
  const goldAfter = ruled.value

  const applied = applyBuy(
    deps,
    live,
    { stockItem: item, goldAfter },
    scene.now,
    command.id,
    { transition: purchaseTransition, source: 'merchant' },
  )
  if (!applied.ok) return applied.error
  notifyMerchantObservers(deps, scene.room, scene.characterId, {
    merchant: creature.name,
    item: item.name,
    amount,
  })
  return [
    ...applied.events,
    { type: 'merchant:result', merchant: creature.name, item: item.name, amount },
  ]
}

// ── 팩토리 ───────────────────────────────────────────────────────────────────

/** `item:merchant{action, merchant?, merchantOrdinal?, target?, ordinal?, id?}` 명령 핸들러 팩토리. */
export function createMerchantHandler(
  deps: MerchantHandlerDeps,
): (command: ClientCommand, actor: ActorContext) => HandlerResult | undefined {
  return (command, actor) => {
    // defensive narrow — 라우터는 item:merchant에만 이 핸들러를 연결한다.
    if (command.type !== 'item:merchant') return undefined
    const characterId = actor.characterId
    const now = deps.now()
    const scope = resolveLiveScope(deps, characterId, command.id)
    if (!scope.ok) return scope.error
    const { live, room } = scope
    const scene: MerchantScene = {
      deps,
      command,
      characterId,
      live,
      room,
      now,
      flags: composeCharacterFlags(live.character, now),
    }
    switch (command.action) {
      case 'list':
        return runList(scene)
      case 'buy':
        return runBuy(scene)
    }
  }
}
