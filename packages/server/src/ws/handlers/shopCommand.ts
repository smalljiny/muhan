import {
  buyPrice,
  canCarry,
  effectiveStatsAt,
  repairCost,
  StatIndex,
  sellPrice,
  type ClientCommand,
  type ItemInstance,
  type ObjectInstance,
  type RoomNode,
  type ServerEvent,
} from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import * as shopService from '../../economy/shopService.js'
import { ShopRejectError, type RepairItem } from '../../economy/shopService.js'
import { itemKind } from '../../info/appraise.js'
import { buyInvCount, carryState, toWeightNode } from '../../items/carryState.js'
import { OENCHA, ONEWEV } from '../../items/flags.js'
import { hasFlag } from '../../world/door.js'
import { F_ISSET } from '../../world/hexFlags.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { RPAWNS } from '../../world/roomFlags.js'
import type { ActorContext } from '../actorContext.js'
import { safeLogError } from '../isolate.js'
import { makeErrorEvent } from '../serverEvent.js'
import type { ShopHandlerDeps } from '../shopDeps.js'
import {
  checkShopGates,
  SHOP_MESSAGES,
  shopRejectMessage,
  type ShopGateInput,
  type ShopResolution,
  type ShopRuleAction,
} from '../shopGates.js'
import { resolveLiveScope, type HandlerResult } from './itemHandlerCommon.js'
import { ruleRejected } from './itemUseCommon.js'
import { notifyShopObservers } from './shopObservers.js'
import { applyBuy, applyRepair, applyRepairBroken, applySell, prepareRepair } from './shopTrade.js'

/**
 * item:shop 핸들러 — 방 상점 명령 5종 품목(list, command7.c:139)·사(buy, :169)·팔아(sell, :227)·
 * 가치/가격(value, :294)·수리(repair, command8.c:202)를 잇는다(스펙 §3.2·§3.3·§3.4).
 *
 * ## 단계(첫 거부에서 멈추고, 은신 해제 전 거부는 부수효과가 없다)
 *   1. 시각 1회(`deps.now`) → 라이브·방 해석(없으면 `error{internal}`) → P-flag 1회 합성. 창고 방(`roomId + 1`,
 *      `deps.resolveRoomById`)은 품목·사만 찾는다(팔아·가치·수리는 쓰지 않는다).
 *   2. 판정 전 단계(`checkShopGates('pre')`). 사는 이어서 금화·개수(`shopService.buy`) → 무게를 본다.
 *   3. 은신 해제(`deps.releaseStealth(id) ?? live`, 플랜 P4) — 사: 모든 판정 뒤(c7:211), 팔아·가치: 대상 인자
 *      검사 뒤·해석 전(c7:244·:312), 수리: 해석 뒤·ONOFIX 전(c8:232), 품목: 없음. 이후 단계는 반환 엔트리를 쓴다 —
 *      옛 `live`로 되쓰면 hidden이 되살아난다.
 *   4. 판정 후 단계(`checkShopGates('post', …, pre.resolution)`) — 팔아·가치는 해제된 엔트리의 소지품으로 해석하고,
 *      수리는 전 단계에서 해석한 물건을 판정한다.
 *      팔아·가치·수리는 대상을 이름·서수나 소지품의 id(`objectId`)로 받는다. 해석 규칙은 `shopGates.ts`에 있다.
 *   5. 규칙 함수(`shopService.sell`·`repair`) → 상태 변경(`shopTrade.ts`) → 관찰 통지(`shop:observed`) → 본인
 *      `[...상태 이벤트, shop:result]`(반환). 수리는 오라클처럼 건넴 통지(handover)가 굴림보다 먼저다(c8:262).
 *
 * ## 거부 표현
 * 판정 거부와 규칙 함수 거부(`ShopRejectError`)는 `error{rule_rejected, SHOP_MESSAGES 원문}`이다. 원문이 없는
 * 사유(`invalid-input` 등)는 데이터 오류라 로그를 남기고 `error{internal}`로 답한다. 수리 파손은 거부가 아니라
 * `shop:result{repair, broken: true}`다(D9).
 *
 * 라우터 모듈을 import하지 않는다(순환 방지, 문 명령 선례) — 반환은 `HandlerResult`이고 시그니처는 라우터
 * `CommandHandler`와 구조적으로 맞는다.
 */

export type ShopCommand = Extract<ClientCommand, { type: 'item:shop' }>

/** 규칙 함수 거부를 옮길 수 없을 때(원문 없는 사유) 본인에게 보내는 내부 오류 문구. */
const SHOP_INTERNAL_MESSAGE = '상점 거래를 처리할 수 없습니다'

/** 판정 통과 뒤 단계들이 함께 쓰는 명령 장면. */
interface ShopScene {
  readonly deps: ShopHandlerDeps
  readonly command: ShopCommand
  readonly characterId: string
  readonly live: LiveCharacter
  readonly room: RoomNode
  readonly now: number
  /** 명령 시작 시 1회 합성한 행위자 P-flag. */
  readonly flags: string
}

type Step<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly result: HandlerResult }

/** 판정 입력 — 소지품은 단계마다 다른 엔트리(해제 전·후)에서 읽는다. */
function gateInput(
  scene: ShopScene,
  inventory: readonly ObjectInstance[],
  stockRoom: RoomNode | undefined,
): ShopGateInput {
  return {
    action: scene.command.action,
    roomFlags: scene.room.flags,
    target: scene.command.target,
    ordinal: scene.command.ordinal,
    objectId: scene.command.objectId,
    stockRoom,
    actorFlags: scene.flags,
    inventory,
  }
}

/** 판정 한 단계 — 거부면 `error{rule_rejected, 원문}`. */
function gate(
  scene: ShopScene,
  phase: 'pre' | 'post',
  input: ShopGateInput,
  prior?: ShopResolution,
): Step<ShopResolution> {
  const result = checkShopGates(phase, input, prior)
  if (!result.ok) return { ok: false, result: ruleRejected(result.message, scene.command.id) }
  return { ok: true, value: result.resolution }
}

/**
 * 규칙 함수 호출 — `ShopRejectError`는 원문 거부로, 원문이 없는 사유는 로그 + `error{internal}`로 옮긴다.
 * 그 밖의 예외는 조립 오류라 그대로 던진다(라우터가 격리한다).
 */
function runRule<T>(scene: ShopScene, action: ShopRuleAction, rule: () => T): Step<T> {
  try {
    return { ok: true, value: rule() }
  } catch (err) {
    if (!(err instanceof ShopRejectError)) throw err
    const message = shopRejectMessage(action, err.reason)
    if (message !== undefined) return { ok: false, result: ruleRejected(message, scene.command.id) }
    safeLogError(scene.deps.logger)(
      { err, actorId: scene.characterId, action, reason: err.reason },
      '상점 규칙 함수 입력 오류',
    )
    return {
      ok: false,
      result: makeErrorEvent('internal', SHOP_INTERNAL_MESSAGE, scene.command.id),
    }
  }
}

/** 판정 통과가 실어야 할 해석 결과가 없을 때 — 판정 표 조립 오류(도달하지 않는 방어선). */
function missingResolution(scene: ShopScene): HandlerResult {
  return makeErrorEvent('internal', SHOP_INTERNAL_MESSAGE, scene.command.id)
}

/** 은신 해제 — 해제된 엔트리를 돌려준다. 미연결 등으로 `undefined`면 조회한 엔트리로 폴백한다. */
function releaseStealth(scene: ShopScene): LiveCharacter {
  return scene.deps.releaseStealth(scene.characterId) ?? scene.live
}

// ── 품목 ─────────────────────────────────────────────────────────────────────

/** 품목 — 판정 → 창고 바닥 물건 목록(방 순서, 가격 `buyPrice`, 종류 `itemKind`). 은신 해제·관찰 통지 없음. */
function runList(scene: ShopScene, stockRoom: RoomNode | undefined): HandlerResult {
  const pre = gate(scene, 'pre', gateInput(scene, scene.live.inventory, stockRoom))
  if (!pre.ok) return pre.result
  const room = pre.value.stockRoom
  if (room === undefined) return missingResolution(scene)
  return {
    type: 'shop:list',
    items: room.items.map((item) => ({
      name: item.name,
      price: buyPrice(item.value),
      kind: itemKind(item.type),
    })),
  }
}

// ── 사 ───────────────────────────────────────────────────────────────────────

/** 무게 초과 — `weight_ply + weight_obj(복제본) > max_weight`(c7:203). 복제본은 내용물이 없다(D5). */
function exceedsWeight(scene: ShopScene, stockItem: ItemInstance): boolean {
  // 개수는 shopService.buy가 먼저 봤으므로 개수 항을 0으로 두고 무게 상한만 본다(take.ts canTake 선례).
  const carrier = { ...carryState(scene.live, scene.flags), invCount: 0 }
  return !canCarry(carrier, toWeightNode({ ...stockItem, contains: [] }), 'buy')
}

/** 사 — 판정 → 금화 → 개수 → 무게 → 은신 해제(c7:211) → applyBuy → 관찰 → 본인 결과. */
function runBuy(scene: ShopScene, stockRoom: RoomNode | undefined): HandlerResult {
  const { deps, live, command } = scene
  const pre = gate(scene, 'pre', gateInput(scene, live.inventory, stockRoom))
  if (!pre.ok) return pre.result
  const stockItem = pre.value.stockItem
  if (stockItem === undefined) return missingResolution(scene)
  const bought = runRule(scene, 'buy', () =>
    shopService.buy(
      { gold: live.character.gold, invCount: buyInvCount(live.inventory) },
      { type: stockItem.type, value: stockItem.value, shotscur: stockItem.shotscur },
    ),
  )
  if (!bought.ok) return bought.result
  if (exceedsWeight(scene, stockItem)) return ruleRejected(SHOP_MESSAGES.cannotCarry, command.id)

  const current = releaseStealth(scene)
  const applied = applyBuy(
    deps,
    current,
    { stockItem, goldAfter: bought.value.goldAfter },
    scene.now,
    command.id,
  )
  if (!applied.ok) return applied.error
  notifyShopObservers(deps, scene.room, scene.characterId, { action: 'buy', item: stockItem.name })
  return [
    ...applied.events,
    { type: 'shop:result', action: 'buy', item: stockItem.name, amount: buyPrice(stockItem.value) },
  ]
}

// ── 팔아·가치 ────────────────────────────────────────────────────────────────

/** 팔아·가치 공통 — 전 단계 → 은신 해제 → 해제된 엔트리 소지품으로 후 단계(해석). */
function releaseAndResolveCarried(
  scene: ShopScene,
): Step<{ readonly current: LiveCharacter; readonly object: ObjectInstance }> {
  const pre = gate(scene, 'pre', gateInput(scene, scene.live.inventory, undefined))
  if (!pre.ok) return pre
  const current = releaseStealth(scene)
  const post = gate(scene, 'post', gateInput(scene, current.inventory, undefined), pre.value)
  if (!post.ok) return post
  const object = post.value.object
  if (object === undefined) return { ok: false, result: missingResolution(scene) }
  return { ok: true, value: { current, object } }
}

/** 팔아 — 해석 → shopService.sell(거부 cascade·1/250 두 배) → applySell → 관찰 → 본인 결과. */
function runSell(scene: ShopScene): HandlerResult {
  const { deps } = scene
  const resolved = releaseAndResolveCarried(scene)
  if (!resolved.ok) return resolved.result
  const { current, object } = resolved.value
  const sold = runRule(scene, 'sell', () =>
    shopService.sell(
      { gold: current.character.gold },
      {
        value: object.value,
        type: object.type,
        shotscur: object.shotscur,
        shotsmax: object.shotsmax,
        onewev: F_ISSET(object.flags, ONEWEV),
        hasContents: object.contains.length > 0,
      },
      { rng: deps.rng },
    ),
  )
  if (!sold.ok) return sold.result
  const { goldAfter, payout, lucky } = sold.value
  const events = applySell(deps, current, { object, goldAfter }, scene.now)
  notifyShopObservers(deps, scene.room, scene.characterId, { action: 'sell', item: object.name })
  return [
    ...events,
    {
      type: 'shop:result',
      action: 'sell',
      item: object.name,
      amount: payout,
      ...(lucky ? { lucky: true } : {}),
    },
  ]
}

/** 가치 — 해석 → RPAWNS면 판매가(pawn), 아니면 수리비(repair) → 관찰 → 본인 결과. 상태는 바꾸지 않는다. */
function runValue(scene: ShopScene): HandlerResult {
  const resolved = releaseAndResolveCarried(scene)
  if (!resolved.ok) return resolved.result
  const { object } = resolved.value
  const pawn = hasFlag(scene.room.flags, RPAWNS)
  notifyShopObservers(scene.deps, scene.room, scene.characterId, {
    action: 'value',
    item: object.name,
  })
  return {
    type: 'shop:result',
    action: 'value',
    item: object.name,
    amount: pawn ? sellPrice(object.value) : repairCost(object.value),
    valueKind: pawn ? 'pawn' : 'repair',
    objectId: object._id,
  }
}

// ── 수리 ─────────────────────────────────────────────────────────────────────

/**
 * 수리 — 전 단계(대상 → RREPAI → 해석) → 은신 해제(c8:232) → 후 단계(ONOFIX → 종류 → 멀쩡) →
 * shopService.repair → finishRepair(파손이면 관찰 handover → 인벤 제거 → 관찰 broken, 아니면 갱신 문서 검증 →
 * 관찰 handover → 물건 갱신) → 본인 결과.
 */
function runRepair(scene: ShopScene): HandlerResult {
  const { deps } = scene
  const resolved = releaseAndResolveCarried(scene)
  if (!resolved.ok) return resolved.result
  const { current } = resolved.value
  // 수리는 전 단계(해제 전 인벤)에서 해석하므로, 상태 변경이 같은 스냅샷을 쓰도록 해제 뒤 인벤에서 `_id`로 다시
  // 찾는다. 없으면(도달하지 않는 경로) 은신은 이미 풀린 상태(c8:232)로 internal 응답한다.
  const object = current.inventory.find((instance) => instance._id === resolved.value.object._id)
  if (object === undefined) return missingResolution(scene)
  // 신앙심은 유효값(`effectiveStatsAt`, 신원법 가산)을 읽는다.
  const piety = effectiveStatsAt(current.character, scene.now)[StatIndex.piety]
  const repaired = runRule(scene, 'repair', () =>
    shopService.repair({ gold: current.character.gold, piety }, toRepairItem(object), {
      rng: deps.rng,
    }),
  )
  if (!repaired.ok) return repaired.result
  return finishRepair(scene, current, object, repaired.value)
}

/** 소유 문서를 수리 규칙 입력으로 좁힌다 — 인챈트 여부는 OENCHA 비트다. */
function toRepairItem(object: ObjectInstance): RepairItem {
  return {
    value: object.value,
    shotscur: object.shotscur,
    shotsmax: object.shotsmax,
    type: object.type,
    wearflag: object.wearflag,
    armor: object.armor,
    pdice: object.pdice,
    adjustment: object.adjustment,
    enchanted: F_ISSET(object.flags, OENCHA),
  }
}

/**
 * 수리 굴림 뒤 — 파손이면 관찰 handover → 인벤 제거 → 관찰 broken, 아니면 갱신 문서 검증 → 관찰 handover → 물건
 * 갱신 → 본인 결과. 검증 실패는 통지 없이 error{internal}이다.
 */
function finishRepair(
  scene: ShopScene,
  current: LiveCharacter,
  object: ObjectInstance,
  outcome: ReturnType<typeof shopService.repair>,
): HandlerResult {
  const { deps } = scene
  const amount = repairCost(object.value)
  const observe = (phase: 'handover' | 'broken'): void => {
    notifyShopObservers(deps, scene.room, scene.characterId, {
      action: 'repair',
      item: object.name,
      phase,
    })
  }

  if (outcome.item === null) {
    observe('handover')
    const events = applyRepairBroken(deps, current, object)
    observe('broken')
    return [
      ...events,
      { type: 'shop:result', action: 'repair', item: object.name, amount, broken: true },
    ]
  }
  const { goldAfter, downgraded, item } = outcome
  // 저장할 수 없는 수리는 건넴 통지 전에 막는다 — 관찰자가 본인 internal 오류와 어긋난 통지를 받지 않게 한다.
  const checked = prepareRepair(
    deps.logger,
    current,
    { object, goldAfter, downgraded, item },
    scene.command.id,
  )
  if (!checked.ok) return checked.error
  observe('handover')
  const events = applyRepair(deps, current, checked.prepared, scene.now)
  const result: ServerEvent = {
    type: 'shop:result',
    action: 'repair',
    item: object.name,
    amount,
    ...(downgraded ? { downgraded: true } : {}),
  }
  return [...events, result]
}

// ── 팩토리 ───────────────────────────────────────────────────────────────────

/** 창고 방이 필요한 명령 — 품목·사만 창고 방(`roomId + 1`)을 찾는다. */
function needsStockRoom(action: ShopCommand['action']): boolean {
  return action === 'list' || action === 'buy'
}

/** `item:shop{action, target?, ordinal?, objectId?, id?}` 명령 핸들러 팩토리. */
export function createShopHandler(
  deps: ShopHandlerDeps,
): (command: ClientCommand, actor: ActorContext) => HandlerResult | undefined {
  return (command, actor) => {
    // defensive narrow — 라우터는 item:shop에만 이 핸들러를 연결한다.
    if (command.type !== 'item:shop') return undefined
    const characterId = actor.characterId
    const now = deps.now()
    const scope = resolveLiveScope(deps, characterId, command.id)
    if (!scope.ok) return scope.error
    const { live, room } = scope
    const scene: ShopScene = {
      deps,
      command,
      characterId,
      live,
      room,
      now,
      flags: composeCharacterFlags(live.character, now),
    }
    const stockRoom = needsStockRoom(command.action)
      ? deps.resolveRoomById(room.roomId + 1)
      : undefined
    switch (command.action) {
      case 'list':
        return runList(scene, stockRoom)
      case 'buy':
        return runBuy(scene, stockRoom)
      case 'sell':
        return runSell(scene)
      case 'value':
        return runValue(scene)
      case 'repair':
        return runRepair(scene)
    }
  }
}
