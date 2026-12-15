import type { ClientCommand, ObjectInstance, RoomNode, ServerEvent } from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { POTION } from '../../items/taxonomy.js'
import { hasFlag } from '../../world/door.js'
import { F_ISSET, OSPECI } from '../../world/hexFlags.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { RSUVIV } from '../../world/moveGates.js'
import { RNOPOT } from '../../world/roomFlags.js'
import type { ActorContext } from '../actorContext.js'
import type { ItemUseDeps } from '../itemUseDeps.js'
import { makeErrorEvent } from '../serverEvent.js'
import { resolveLiveScope, toDropSelector, type HandlerResult } from './itemHandlerCommon.js'
import { sendItemObservers } from './itemObservers.js'
import {
  bounceUsedItem,
  destroyUsedItem,
  isAlignmentBounced,
  isClassForbidden,
  prepareItemSpell,
  resolveUsedItem,
  spendItemCharge,
} from './itemUseCommon.js'
import { executeItemSpell } from './itemUseExecute.js'
import { applySpecialPotion } from './itemUseSpecialPotion.js'

/**
 * item:drink 핸들러 — 원본 `drink()`(magic1.c:496-664)의 게이트 순서·문구·소비 규칙(스펙 §3.2 마셔 열, G2·D3~D6·
 * D10~D13). `먹어`도 같은 명령이다(클라이언트 별칭).
 *
 * ## 단계(첫 실패에서 거부, 1~8단계와 대상·사전 게이트 거부는 부수효과가 없다)
 * 1 지목 없음(:511) → 3 소지품 → 착용 슬롯 해석(:532) → 4 POTION 아님(:537) → 5 OSPECI 특수 물약(:540, 이하 생략 —
 * `itemUseSpecialPotion.ts`) → 6 충전 0 또는 주문 없음(:603) → 7 RNOPOT(:608)·RSUVIV(:612) → 8 미이식 거부(D5) →
 * 대상 해석(물약은 대상 없음 — 디버프는 D12 거부)·아이템 사전 게이트(전회복 물약, D11) → 9 성향 튕김(:616-621,
 * 부수효과) → 10 OCLSEL(:626-630) → 13 은신 해제(:632) → 16 실행(potion) → 17 성공이면 소비·통지(:646-659).
 *
 * 명령 단계 spell_fail과 대기시간은 없다(D10, 스펙 §3.2 12·14·15행). 주문 안쪽 spell_fail은 실행 코어가 굴린다
 * (회복·해독·원기회복 물약은 면제).
 *
 * ## 원본과 다른 점
 * - `use_output`은 포트 객체 스키마(`objectPropertiesSchema`)에 없어 출력하지 않는다.
 * - 8단계(분류)와 대상 해석·사전 게이트를 첫 부수효과(9단계) 앞에 둔다(D4·D13·D13 확장).
 * - 본인 소비 문구는 `item:consumed{drink}`, 방 문구("%M이 %1i을 먹었습니다.")는 관찰자 `item:observed{drink}`다.
 * - 성향 튕김 기준은 원본대로 ±100이다(착용 게이트 `alignmentAllowed`의 ±50과 다르다). OCLSEL은 CARETAKER 기준이다.
 * - 성향 튕김에는 원본 방 문구가 없어 관찰자는 방 뷰만 받는다.
 *
 * 특수 물약의 OQ2(약병 상한 플래그)·OQ3(초인의 돌 이동 수단) 결정은 `itemUseSpecialPotion.ts` 머리말에 있다.
 *
 * ## 소비 규칙(이 모듈 소유)
 * 공용 모듈은 원시 조각(`spendItemCharge`·`destroyUsedItem`)만 둔다. 일반 물약은 `--shotscur < 1`이면 파괴, 아니면
 * 충전 감소(:654-658). 특수 물약은 pdice 5만 같은 충전 규칙이고 나머지는 충전과 무관하게 즉시 파괴한다(:592-598).
 *
 * 라우터 모듈을 import하지 않는다 — 반환은 `HandlerResult`이고 시그니처는 라우터 `CommandHandler`와 구조적으로
 * 맞는다.
 */

/** 원본 거부 문구 — print 인자에서 앞뒤 `\n`만 뺀 원문(magic1.c 줄 번호). */
export const DRINK_MESSAGES = {
  /** :511 */
  noArgument: '무엇을 먹습니까?',
  /** :532 */
  notFound: '그런것은 존재하지 않습니다.',
  /** :537 */
  notPotion: '이것은 먹는 물건이 아닙니다.',
  /** :603 */
  empty: '아무것도 들어있지 않습니다.',
  /** :608 — 가운데 줄바꿈과 끝 공백까지 원문이다. */
  noPotionRoom: '그것을 먹기전에 인조가 나타나 훔쳐가 버렸습니다.\n 잘먹겠다... 낄낄낄... ',
  /** :612 */
  arena: '대련장에서는 아무 것도 먹을 수 없습니다.',
  /** :628 */
  classForbidden: '당신직업상 그 물건을 금하고 있기 때문에 먹을 수 없습니다.',
} as const

/** `item:drink{objectId | target(+ordinal)}` 명령 핸들러 팩토리. */
export function createDrinkHandler(
  deps: ItemUseDeps,
): (command: ClientCommand, actor: ActorContext) => HandlerResult | undefined {
  return (command, actor) => {
    if (command.type !== 'item:drink') return undefined
    const correlationId = command.id
    const rejected = (message: string): ServerEvent =>
      makeErrorEvent('rule_rejected', message, correlationId)

    const scope = resolveLiveScope(deps, actor.characterId, correlationId)
    if (!scope.ok) return scope.error
    const { live, room } = scope

    // 1. 지목 없음 — 스키마가 둘 다 실린 지목을 막으므로 undefined는 "지목 없음"이다.
    const selector = toDropSelector(command)
    if (selector === undefined) return rejected(DRINK_MESSAGES.noArgument)

    // 3·4. 해석(소지품 → 착용 슬롯) → 물약 여부.
    const now = deps.now()
    const flags = composeCharacterFlags(live.character, now)
    const object = resolveUsedItem(live.inventory, selector, flags)
    if (object === undefined) return rejected(DRINK_MESSAGES.notFound)
    if (object.type !== POTION) return rejected(DRINK_MESSAGES.notPotion)

    // 5. 특수 물약 — 효과·통지·소비 후 끝난다(6~17단계를 타지 않는다).
    if (F_ISSET(object.flags, OSPECI)) {
      const effect = applySpecialPotion(deps, { live, room, now, object })
      const current = deps.liveRegistry.get(actor.characterId) ?? live
      const finished = finishDrink(
        deps,
        current,
        effect.room,
        object,
        correlationId,
        consumeSpecial,
      )
      return [...effect.events, ...finished]
    }

    return drinkSpellPotion(deps, { live, room, now, flags, object, correlationId })
  }
}

/** 6~17단계 입력 — 핸들러가 명령당 1회 읽은 값. */
interface SpellPotionInput {
  readonly live: LiveCharacter
  readonly room: RoomNode
  readonly now: number
  readonly flags: string
  readonly object: ObjectInstance
  readonly correlationId: string | undefined
}

/** 6~17단계 — 주문이 담긴 물약(특수 물약이 아닌 것). */
function drinkSpellPotion(deps: ItemUseDeps, input: SpellPotionInput): HandlerResult {
  const { live, room, now, flags, object, correlationId } = input
  const casterId = live.character._id
  const rejected = (message: string): ServerEvent =>
    makeErrorEvent('rule_rejected', message, correlationId)

  // 6·7. 충전·주문 없음 → 물약 금지 방 → 대련장.
  const roomGate = checkPotionGates(object, room)
  if (roomGate !== undefined) return rejected(roomGate)

  // 8단계와 그 직후 — 분류·대상 해석(물약은 대상 없음)·아이템 사전 게이트(부수효과 없음).
  const registered = deps.combatRegistry.get(casterId)
  const scene = { casterId, live, flags, room, now, registered, delivery: 'potion' as const }
  const preparation = prepareItemSpell(
    deps,
    { ...scene, selector: { kind: 'none' } },
    object.magicpower,
  )
  if (!preparation.ok) return makeErrorEvent(preparation.code, preparation.message, correlationId)
  const { prepared } = preparation
  // 6단계가 주문 없음을 이미 거부했다 — 이 갈래는 도달하지 않는 방어선이다.
  if (prepared.kind === 'none') return rejected(DRINK_MESSAGES.empty)

  // 9. 성향 튕김(부수효과 — 바닥 이동, 소비·은신 해제 없음).
  if (isAlignmentBounced(object.flags, live.character.alignment)) {
    return bounceUsedItem(deps, live, room, object, 'drink')
  }
  // 10. OCLSEL 직업 제한.
  if (isClassForbidden(object.flags, live.character.class)) {
    return rejected(DRINK_MESSAGES.classForbidden)
  }

  // 13. 은신 해제 → 16. 실행(potion). 이후 단계는 해제된 엔트리를 쓴다.
  const current = deps.releaseStealth(casterId) ?? live
  const result = executeItemSpell(deps, prepared, {
    ...scene,
    live: current,
    correlationId,
    itemDice: object,
  })
  // 원본은 반환 n이 0이면 소비하지 않는다. 효과가 적용됐는데 되쓰기(라이브 재조회) 실패로 succeeded=false인
  // 갈래도 소비하지 않는다 — 부분 반영 상태와 error{internal}만 남긴다(attack 선례).
  if (!result.succeeded) return result.events
  return [
    ...result.events,
    ...finishDrink(deps, current, room, object, correlationId, consumeByCharge),
  ]
}

/** 6·7단계 — 충전 0 또는 주문 없음(:600-604) → RNOPOT(:606-609) → RSUVIV(:610-613). 통과면 undefined. */
function checkPotionGates(object: ObjectInstance, room: RoomNode): string | undefined {
  if (object.shotscur < 1 || object.magicpower < 1) return DRINK_MESSAGES.empty
  if (hasFlag(room.flags, RNOPOT)) return DRINK_MESSAGES.noPotionRoom
  if (hasFlag(room.flags, RSUVIV)) return DRINK_MESSAGES.arena
  return undefined
}

/** 소비 규칙 — 효과 반영 뒤 아이템을 줄이거나 없앤다. 본인 `inventory:updated | inventory:removed`. */
type DrinkConsumption = (
  deps: ItemUseDeps,
  characterId: string,
  object: ObjectInstance,
  correlationId: string | undefined,
) => readonly ServerEvent[]

/** 충전 규칙 — `--shotscur < 1`이면 파괴, 아니면 충전만 줄인다(일반 물약 :654-658, 특수 물약 pdice 5 :592-597). */
const consumeByCharge: DrinkConsumption = (deps, characterId, object, correlationId) =>
  object.shotscur - 1 < 1
    ? destroyUsedItem(deps, characterId, object._id, correlationId)
    : spendItemCharge(deps, characterId, object._id, correlationId)

/** 특수 물약 규칙(:592-598) — pdice 5만 충전 규칙, 나머지는 충전과 무관하게 즉시 파괴한다. */
const consumeSpecial: DrinkConsumption = (deps, characterId, object, correlationId) =>
  object.pdice === 5
    ? consumeByCharge(deps, characterId, object, correlationId)
    : destroyUsedItem(deps, characterId, object._id, correlationId)

/**
 * 17단계 — 본인 `item:consumed{drink}`(:651) → 관찰자 `item:observed{drink}`(:652, 방 뷰 없음) → 소비 규칙
 * (`consume`). 본인 반환 `[item:consumed, inventory:updated | inventory:removed]`.
 */
function finishDrink(
  deps: ItemUseDeps,
  current: LiveCharacter,
  room: RoomNode,
  object: ObjectInstance,
  correlationId: string | undefined,
  consume: DrinkConsumption,
): readonly ServerEvent[] {
  const actorId = current.character._id
  const consumed: ServerEvent = { type: 'item:consumed', action: 'drink', itemName: object.name }
  sendItemObservers(
    deps,
    room,
    actorId,
    {
      action: 'drink',
      itemNames: [object.name],
      containerName: null,
      amount: null,
      wearflag: null,
    },
    { roomView: false },
  )
  return [consumed, ...consume(deps, actorId, object, correlationId)]
}
