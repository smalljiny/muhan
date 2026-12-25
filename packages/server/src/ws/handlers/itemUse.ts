import type { ClientCommand, ObjectInstance } from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import type { DropSelector } from '../../items/drop.js'
import { resolveUnwornObject, resolveUnwornObjectById } from '../../items/carriedTargetResolver.js'
import { ARMOR, isWeapon, KEY, LIGHTSOURCE, POTION, SCROLL, WAND } from '../../items/taxonomy.js'
import type { ActorContext } from '../actorContext.js'
import { safeLogError } from '../isolate.js'
import type { ItemUseDeps } from '../itemUseDeps.js'
import { makeErrorEvent } from '../serverEvent.js'
import { runUnlock, type DoorUnlockRequest } from './doorCommand.js'
import { resolveLiveScope, toDropSelector, type HandlerResult } from './itemHandlerCommon.js'
import { ruleRejected } from './itemUseCommon.js'
import { createDrinkHandler } from './itemUseDrink.js'
import { createReadHandler } from './itemUseRead.js'
import { createZapHandler } from './itemUseZap.js'

/**
 * item:use 핸들러 — 원본 `use()`(command9.c:482-552)대로 소지품(미착용)만 탐색하고, 은신을 푼 뒤 아이템 타입별로
 * 무장·착용·쥐기·마셔·읽어·zap 핸들러에 위임하고, 열쇠는 문 풀기 실행기(`runUnlock`)에 넘긴다(스펙 §3.2 끝 단락, G5·
 * #272 스펙 §3.6 G6).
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
 * 위임 대상이 `undefined`를 돌려줄 때의 규칙은 `EMPTY_RESPONSE_ALLOWED`에 있다.
 *
 * 원본은 위임 대상이 이름(`cmnd->str[1]`)을 다시 해석한다. 마셔·읽어·zap은 소지품 → 착용 슬롯 순으로 찾으므로
 * 이름을 그대로 넘기면 서수·가시성 차이로 이 핸들러가 찾은 것과 다른 인스턴스(같은 이름의 착용품 등)를 집을 수
 * 있다. 포트는 찾은 그 인스턴스를 `objectId`로 넘겨 이 차이를 막는다.
 *
 * 열쇠는 예외 — 라우터 위임이 아니라 `runUnlock`을 직접 부르고 원문 인자를 그대로 넘겨 출구·열쇠를 다시 해석한다
 * (아래 "원본과 다른 점").
 *
 * ## 원본과 다른 점
 * - `사용 <물약> <대상>`은 원본에서 drink → 주문 함수의 "자신에게만" 분기로 거부(소비 없음)되지만, 물약 명령은 대상
 *   필드가 없으므로(스펙 §3.3) 대상을 버리고 `item:drink{objectId}`로 넘긴다(Story 7 리뷰 이월).
 * - 열쇠(:544-545 `unlock`)는 같은 인자로 풀기에 위임한다(as-shipped — 첫 인자가 출구 이름으로 해석된다, #272 D7).
 *   오라클은 `cmnd`를 그대로 넘기므로 `사용 <열쇠> [<둘째>]`의 열쇠 이름이 출구 이름(`str[1]`), 둘째 인자가 열쇠 이름
 *   (`str[2]`)이 된다. 맞는 출구가 없으면 "무엇을 풀고 싶으세요?", 잠긴 출구가 있는데 둘째 인자가 없으면 "뭘 가지고
 *   열려구요?"다. 입력 형태별 매핑은 `unlockRequestOf`(스펙 §3.6 표)다. 풀기의 은신 해제(command6.c:530)는 :516 해제
 *   뒤라 중복 호출이고 무해하다.
 * - SP_WAR 분기(:518-521)와 바닥 OUSEFL 막대(:537-541)는 범위 밖이다(스펙 §5).
 *
 * ## 착용 계열은 주입받는다
 * 무장·착용·쥐기 핸들러는 아이템 명령 묶음(`ItemCommandDeps` — `newObjectId`·`markObjectDirtyRelocating` 등)을
 * 받는데, 그 묶음이 `ItemUseDeps`에 없다. 그래서 라우터가 `deps.item`으로 만든(등록한 것과 같은) 핸들러를 `equip`으로
 * 넘겨받는다. 마셔·읽어·zap은 같은 `deps`로 만든다. itemUse* 파일은 라우터 모듈을 참조하지 않는다는 규칙(플랜 구현
 * 공통 규칙)도 지킨다.
 */

/** 원본 거부 문구 — print 인자에서 앞뒤 `\n`만 뺀 원문(command9.c 줄 번호). */
const USE_MESSAGES = {
  /** :494·:507 — 인자 없음과 소지품에 없음이 같은 문구다. */
  noArgument: '무엇을 사용하시려구요?',
  /** :549 */
  unusable: '그것을 어떻게 사용하시려구요?',
} as const

/** 위임 대상이 응답을 잃었을 때의 internal 문구 — 원본에 없는 포트 문구다. */
const USE_INTERNAL_MESSAGE = '물건 사용을 처리할 수 없습니다'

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
): HandlerResult | undefined {
  const correlationId = command.id
  const scope = resolveLiveScope(deps, actor.characterId, correlationId)
  if (!scope.ok) return scope.error

  // :497-498 — `모두`는 착용 `모두`다. 은신 해제는 착용 핸들러가 한다(command3.c:38).
  if (command.all === true) {
    return delegateTo(deps, delegates, { type: 'item:wear', all: true, id: correlationId }, actor)
  }

  // :493-494 → :500-507 — 지목 없음과 소지품에 없음은 같은 문구다.
  const selector = toDropSelector(command)
  if (selector === undefined) return ruleRejected(USE_MESSAGES.noArgument, correlationId)
  const flags = composeCharacterFlags(scope.live.character, deps.now())
  const object = resolveCarried(scope.live.inventory, selector, flags)
  if (object === undefined) return ruleRejected(USE_MESSAGES.noArgument, correlationId)

  // :516 — 위임 전에 은신을 푼다. 이후 단계는 위임 대상이 라이브 레지스트리에서 다시 읽는다.
  deps.releaseStealth(actor.characterId)

  // :544-545 — 열쇠는 같은 인자로 풀기에 넘긴다. `ItemUseDeps`가 풀기 묶음(`DoorUnlockDeps`)을 구조적으로 만족한다.
  if (object.type === KEY) {
    return runUnlock(deps, unlockRequestOf(command, object), actor, correlationId)
  }

  const delegated = delegatedCommand(command, object)
  if (delegated === undefined) return ruleRejected(USE_MESSAGES.unusable, correlationId)
  return delegateTo(deps, delegates, delegated, actor)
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

/**
 * 타입별 위임 표(:522-550) — 찾은 인스턴스를 `objectId`로 지목한다. 열쇠(:544-545)는 `useItem`이 먼저 가른다.
 * 기본 문구 거부 타입이면 undefined.
 */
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
 * 열쇠 위임 인자(스펙 §3.6 표) — 오라클 `str[1]`(출구)·`str[2]`(열쇠).
 * - `target`(+`ordinal`) 텍스트: 출구 = `target`/`ordinal`, 열쇠 = `castTarget`/`castOrdinal`(없으면 없음).
 * - `objectId`(UI 클릭): 출구 = 찾은 열쇠의 이름, 서수 1(생략). 열쇠 인자 없음 — objectId 지목이면 castTarget이
 *   있어도 열쇠 인자로 넘기지 않는다(텍스트 둘째 인자가 아니다).
 * - `instanceId`·`characterId`는 텍스트 둘째 인자가 아니라 열쇠 인자로 넘기지 않는다.
 */
function unlockRequestOf(command: UseCommand, object: ObjectInstance): DoorUnlockRequest {
  if (command.target === undefined) return { exit: object.name }
  // castOrdinal은 castTarget이 있을 때만 싣는다(서수만 남는 열쇠 인자를 만들지 않는다).
  const hasKey = command.castTarget !== undefined
  return {
    exit: command.target,
    exitOrdinal: command.ordinal,
    key: command.castTarget,
    keyOrdinal: hasKey ? command.castOrdinal : undefined,
  }
}

/**
 * 위임 대상의 `undefined`가 정상 결과인가 — 읽어·zap은 공격 주문으로 사람을 처치하면 응답을 이미 push하고
 * `undefined`를 돌려준다(pvp-spell-debuff-opening D11 — 오류로 바꾸면 처치 결과 뒤에 가짜 internal이 간다). 나머지는
 * 늘 응답을 돌려주므로 `undefined`가 결함이다.
 */
const EMPTY_RESPONSE_ALLOWED: Readonly<Record<DelegatedClientCommand['type'], boolean>> = {
  'item:wield': false,
  'item:wear': false,
  'item:hold': false,
  'item:drink': false,
  'item:read': true,
  'item:zap': true,
}

/**
 * 위임 실행 — 명령 type으로 위임 대상을 고르고 결과를 그대로 돌려준다. 허용되지 않은 `undefined`면 로그를 남기고
 * `error{internal}`로 답한다. 로그가 실패해도 응답은 나간다.
 */
function delegateTo(
  deps: ItemUseDeps,
  delegates: UseDelegates,
  command: DelegatedClientCommand,
  actor: ActorContext,
): HandlerResult | undefined {
  const result = delegates[command.type](command, actor)
  if (result !== undefined || EMPTY_RESPONSE_ALLOWED[command.type]) return result
  safeLogError(deps.logger)(
    { characterId: actor.characterId, type: command.type },
    '사용 명령의 위임 대상이 응답을 돌려주지 않았다',
  )
  return makeErrorEvent('internal', USE_INTERNAL_MESSAGE, command.id)
}
