import type { ClientCommand, ObjectInstance } from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import type { DropSelector } from '../../items/drop.js'
import { resolveUnwornObject, resolveUnwornObjectById } from '../../items/carriedTargetResolver.js'
import { ARMOR, isWeapon, LIGHTSOURCE, POTION, SCROLL, WAND } from '../../items/taxonomy.js'
import type { ActorContext } from '../actorContext.js'
import type { ItemUseDeps } from '../itemUseDeps.js'
import { makeErrorEvent } from '../serverEvent.js'
import { resolveLiveScope, toDropSelector, type HandlerResult } from './itemHandlerCommon.js'
import { ruleRejected } from './itemUseCommon.js'
import { createDrinkHandler } from './itemUseDrink.js'
import { createReadHandler } from './itemUseRead.js'
import { createZapHandler } from './itemUseZap.js'

/**
 * item:use 핸들러 — 원본 `use()`(command9.c:482-552)대로 소지품(미착용)만 탐색하고, 은신을 푼 뒤 아이템 타입별로
 * 무장·착용·쥐기·마셔·읽어·zap 핸들러에 위임한다(스펙 §3.2 끝 단락, G5).
 *
 * ## 단계
 * 지목 없음(:494) → `모두`면 모두 착용 위임(:497-498, 착용 핸들러가 은신을 푼다) → 소지품만 탐색(:500-514, 착용 슬롯
 * 제외 — 원본 `find_obj(first_obj)`. 바닥 OUSEFL 탐색은 범위 밖이라 :507 문구로 거부) → 은신 해제(:516) → 타입별
 * 위임(:522-550). 은신 해제는 `use()` 자체의 부수효과라 위임받은 명령이 거부해도(기본 문구 거부 포함) 풀린 채다.
 * 해제의 `revealed` 방송은 위임 실행 전에 나가므로 관찰자는 원본 순서(해제 → 위임 결과)대로 받는다.
 *
 * ## 위임
 * 위임받은 명령은 1단계부터 다시 탄다(원본도 `drink(ply_ptr, cmnd)` 등을 그대로 부른다). 그래서 위임 대상의 사전
 * 게이트 거부(예: 목탁 비불제자)는 아이템을 소비하지 않는다. 위임 대상 결과 이벤트를 그대로 돌려준다.
 *
 * 원본은 위임 대상이 이름(`cmnd->str[1]`)을 다시 해석한다. 마셔·읽어·zap은 소지품 → 착용 슬롯 순으로 찾으므로
 * 이름을 그대로 넘기면 서수·가시성 차이로 이 핸들러가 찾은 것과 다른 인스턴스(같은 이름의 착용품 등)를 집을 수
 * 있다. 포트는 찾은 그 인스턴스를 `objectId`로 넘겨 이 차이를 막는다.
 *
 * ## 원본과 다른 점
 * - `사용 <물약> <대상>`은 원본에서 drink → 주문 함수의 "자신에게만" 분기로 거부(소비 없음)되지만, 물약 명령은 대상
 *   필드가 없으므로(스펙 §3.3) 대상을 버리고 `item:drink{objectId}`로 넘긴다(Story 7 리뷰 이월).
 * - 열쇠(:544-545 `unlock`)는 문 명령(#206) 범위라 기본 문구(:549)로 거부한다.
 * - SP_WAR 분기(:518-521)와 바닥 OUSEFL 막대(:537-541)는 범위 밖이다(스펙 §5).
 *
 * ## 착용 계열은 주입받는다
 * 무장·착용·쥐기 핸들러는 아이템 명령 묶음(`ItemCommandDeps` — `newObjectId`·`markObjectDirtyRelocating` 등)을
 * 받는데, 그 묶음이 `ItemUseDeps`에 없다. 그래서 라우터가 `deps.item`으로 만든(등록한 것과 같은) 핸들러를 `equip`으로
 * 넘겨받는다. 마셔·읽어·zap은 같은 `deps`로 만든다. itemUse* 파일은 라우터 모듈을 참조하지 않는다는 규칙(플랜 구현
 * 공통 규칙)도 지킨다 — 착용 계열 모듈의 라우터 import는 type-only라 런타임 순환은 아니다.
 */

/** 원본 거부 문구 — print 인자에서 앞뒤 `\n`만 뺀 원문(command9.c 줄 번호). */
export const USE_MESSAGES = {
  /** :494·:507 — 인자 없음과 소지품에 없음이 같은 문구다. */
  noArgument: '무엇을 사용하시려구요?',
  /** :549 */
  unusable: '그것을 어떻게 사용하시려구요?',
} as const

/**
 * 위임 대상 핸들러 — 라우터 `CommandHandler`와 구조적으로 같다. itemUse* 파일의 라우터 미참조 규칙 때문에 로컬로 둔다.
 */
export type ItemCommandHandler = (
  command: ClientCommand,
  actor: ActorContext,
) => HandlerResult | undefined

/** 착용 계열 위임 대상 — 라우터가 `deps.item`으로 만든 핸들러다. */
export interface UseEquipHandlers {
  readonly wield: ItemCommandHandler
  readonly wear: ItemCommandHandler
  readonly hold: ItemCommandHandler
}

type UseCommand = Extract<ClientCommand, { type: 'item:use' }>

/** 위임 명령 — 모두 상관 키(`id`)를 싣는다. */
type DelegatedClientCommand = Extract<
  ClientCommand,
  { type: 'item:wield' | 'item:wear' | 'item:hold' | 'item:drink' | 'item:read' | 'item:zap' }
>

/** `item:use{objectId | target(+ordinal) | all, castTarget(+castOrdinal) | instanceId | characterId}` 핸들러 팩토리. */
export function createUseHandler(deps: ItemUseDeps, equip: UseEquipHandlers): ItemCommandHandler {
  const delegates: UseDelegates = {
    'item:wield': equip.wield,
    'item:wear': equip.wear,
    'item:hold': equip.hold,
    'item:drink': createDrinkHandler(deps),
    'item:read': createReadHandler(deps),
    'item:zap': createZapHandler(deps),
  }
  return (command, actor) => {
    if (command.type !== 'item:use') return undefined
    return useItem(deps, delegates, command, actor)
  }
}

/** 위임 명령 type → 위임 대상 핸들러. */
type UseDelegates = Readonly<Record<DelegatedClientCommand['type'], ItemCommandHandler>>

function useItem(
  deps: ItemUseDeps,
  delegates: UseDelegates,
  command: UseCommand,
  actor: ActorContext,
): HandlerResult {
  const correlationId = command.id
  const scope = resolveLiveScope(deps, actor.characterId, correlationId)
  if (!scope.ok) return scope.error

  // :497-498 — `모두`는 착용 `모두`다. 은신 해제는 착용 핸들러가 한다(command3.c:38).
  if (command.all === true) {
    return delegateTo(delegates, { type: 'item:wear', all: true, id: correlationId }, actor)
  }

  // :493-494 → :500-507 — 지목 없음과 소지품에 없음은 같은 문구다.
  const selector = toDropSelector(command)
  if (selector === undefined) return ruleRejected(USE_MESSAGES.noArgument, correlationId)
  const flags = composeCharacterFlags(scope.live.character, deps.now())
  const object = resolveCarried(scope.live.inventory, selector, flags)
  if (object === undefined) return ruleRejected(USE_MESSAGES.noArgument, correlationId)

  // :516 — 위임 전에 은신을 푼다. 이후 단계는 위임 대상이 라이브 레지스트리에서 다시 읽는다.
  deps.releaseStealth(actor.characterId)

  const delegated = delegatedCommand(command, object)
  if (delegated === undefined) return ruleRejected(USE_MESSAGES.unusable, correlationId)
  return delegateTo(delegates, delegated, actor)
}

/** 소지품(미착용)만 탐색한다 — 원본 `find_obj(ply_ptr->first_obj)`(:500-501). id 지목은 가시성 게이트가 없다. */
function resolveCarried(
  inventory: readonly ObjectInstance[],
  selector: DropSelector,
  flags: string,
): ObjectInstance | undefined {
  const pair =
    selector.kind === 'object'
      ? resolveUnwornObjectById(inventory, selector.objectId)
      : resolveUnwornObject(inventory, selector.query, flags, selector.ordinal)
  return pair?.instance
}

/** 타입별 위임 표(:522-550) — 찾은 인스턴스를 `objectId`로 지목한다. 기본 문구 거부 타입이면 undefined. */
function delegatedCommand(
  command: UseCommand,
  object: ObjectInstance,
): DelegatedClientCommand | undefined {
  const base = { objectId: object._id, id: command.id }
  // 주문 대상 필드는 읽어·zap만 받는다. 물약은 대상을 버린다(머리말 "원본과 다른 점").
  const castTarget = {
    castTarget: command.castTarget,
    castOrdinal: command.castOrdinal,
    instanceId: command.instanceId,
    characterId: command.characterId,
  }
  if (isWeapon(object.type)) return { type: 'item:wield', ...base }
  switch (object.type) {
    case ARMOR:
      return { type: 'item:wear', ...base }
    case POTION:
      return { type: 'item:drink', ...base }
    case SCROLL:
      return { type: 'item:read', ...base, ...castTarget }
    case WAND:
      return { type: 'item:zap', ...base, ...castTarget }
    case LIGHTSOURCE:
      return { type: 'item:hold', ...base }
    default:
      return undefined
  }
}

/**
 * 위임 실행 — 명령 type으로 위임 대상을 고른다. 위임 대상은 자기 type만 처리하므로 undefined는 도달하지 않는
 * 방어선이다.
 */
function delegateTo(
  delegates: UseDelegates,
  command: DelegatedClientCommand,
  actor: ActorContext,
): HandlerResult {
  return (
    delegates[command.type](command, actor) ??
    makeErrorEvent('internal', '사용 명령 위임 대상이 명령을 처리하지 않았습니다', command.id)
  )
}
