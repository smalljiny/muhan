import type { ClientCommand, ServerEvent } from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { SCROLL } from '../../items/taxonomy.js'
import { F_ISSET, PBLIND } from '../../world/hexFlags.js'
import type { ActorContext } from '../actorContext.js'
import { pleaseWaitMessage } from '../castGates.js'
import type { ItemUseDeps } from '../itemUseDeps.js'
import { READ_COOLDOWN_SECONDS } from '../readCooldowns.js'
import { resolveLiveScope, toDropSelector, type HandlerResult } from './itemHandlerCommon.js'
import {
  checkItemCastSideGates,
  destroyUsedItem,
  prepareItemCastFor,
  resolveUsedItem,
  ruleRejected,
} from './itemUseCommon.js'
import { castWithCommandSpellFail, type ItemConsumption } from './itemUseExecute.js'

/**
 * item:read 핸들러 — 원본 `readscroll()`(magic1.c:352-487)의 게이트 순서·문구·소비 규칙(스펙 §3.2 읽어 열, G3·D8·
 * D10·D13·D13 확장).
 *
 * ## 단계(첫 실패에서 거부, 1~8단계와 대상·사전 게이트 거부는 부수효과가 없다)
 * 1 지목 없음(:375) → 2 실명(:380) → 3 소지품 → 착용 슬롯 해석(:401) → 4 SCROLL 아님(:411) → 5 습득 레벨
 * `ndice > level`(:417) → 8 미이식 거부(D5) → 대상 해석(D12·D13)·아이템 사전 게이트(D13 확장) → 9 성향 튕김
 * (:420-426, 부수효과) → 10 OCLSEL(:430-436) → 11 RNOMAG 또는 주문 없음(:438-441) → 12 읽기 대기(:443-449) →
 * 13 은신 해제(:451) → 14 대기 3초 기록(:453-454) → 15 명령 단계 spell_fail 실패면 파괴(:456-460) → 16 실행(scroll)
 * → 17 성공이면 파괴(:476-483).
 *
 * ## 원본과 다른 점
 * - 게시판 읽기(지목 없음 + 게시판 분기, :364-373)와 특수 두루마리(`special`, :404-407)는 범위 밖이다(스펙 §5·§3.2).
 * - 8단계(분류)와 대상 해석·사전 게이트를 첫 부수효과(9단계) 앞에 둔다(D4·D13·D13 확장). 원본은 대상을 효과 함수
 *   안에서 찾으므로 대상 오타도 대기·spell_fail 뒤에 거부되고 15단계에서 두루마리를 잃을 수 있었다.
 * - 전회복지 비불제자는 원본 `return(PROMPT)`(성공 처리로 파괴)를 소비 없는 거부로 바꾼다(D13 확장).
 * - `use_output`은 객체 스키마에는 있으나 이 명령의 `use_output` 출력은 #272 범위 밖(열쇠만)이라 출력하지 않는다.
 * - 명령 단계 spell_fail 실패 문구("당신의 주문이 실패했습니다.", magic8.c spell_fail)는 본인 `magic:cast{failed,
 *   delivery}`로, 파괴 문구(:457·480)는 `item:consumed{read}`로 보낸다. 원본 읽기에는 방 문구가 없다.
 * - spell_fail의 default 직업(굴림표 밖)은 굴림을 소비하지 않는다(`spellFail` 주석의 known-divergence).
 *
 * ## 소비 규칙(이 모듈 소유)
 * 두루마리는 충전을 보지 않는다(원본에 shotscur 검사가 없다). 15단계 실패와 17단계 성공 모두 파괴한다.
 *
 * 라우터 모듈을 import하지 않는다 — 반환은 `HandlerResult`이고 시그니처는 라우터 `CommandHandler`와 구조적으로
 * 맞는다.
 */

/** 원본 거부 문구 — print 인자에서 앞뒤 `\n`만 뺀 원문(magic1.c 줄 번호). */
export const READ_MESSAGES = {
  /** :375 */
  noArgument: '무엇을 읽습니까?',
  /** :380 */
  blind: '당신은 그것을 읽을 수 있는 능력이 없습니다.',
  /** :401 — 앞 공백까지 원문이다(마셔 :532와 다르다). */
  notFound: ' 그런것이 존재하지 않습니다.',
  /** :411 */
  notScroll: '이것은 문서구가 아닙니다.',
  /** :434 */
  classForbidden: '이것은 당신의 직업에서 금하는 금서이기 때문에 내용을 읽을 수 없습니다.',
  /** :439 */
  nothingHappens: '아무런 일도 일어나지 않았습니다.',
} as const

/** :417 — `%i`는 아이템 이름이다. */
export function tooHardMessage(itemName: string): string {
  return `당신의 능력으로는 ${itemName}의 내용을 파악하지 못해 연마할 수 없습니다.`
}

type ReadCommand = Extract<ClientCommand, { type: 'item:read' }>

/** `item:read{objectId | target(+ordinal), castTarget(+castOrdinal) | instanceId | characterId}` 핸들러 팩토리. */
export function createReadHandler(
  deps: ItemUseDeps,
): (command: ClientCommand, actor: ActorContext) => HandlerResult | undefined {
  return (command, actor) => {
    if (command.type !== 'item:read') return undefined
    return readScroll(deps, command, actor.characterId)
  }
}

/** 처치(공격 주문 사람 대상)면 결과·소비를 이미 push했으므로 undefined다(`castWithCommandSpellFail`, D11). */
function readScroll(
  deps: ItemUseDeps,
  command: ReadCommand,
  casterId: string,
): HandlerResult | undefined {
  const correlationId = command.id
  const rejected = (message: string): ServerEvent => ruleRejected(message, correlationId)

  const scope = resolveLiveScope(deps, casterId, correlationId)
  if (!scope.ok) return scope.error
  const { live, room } = scope

  // 1. 지목 없음 — 스키마가 둘 다 실린 지목을 막으므로 undefined는 "지목 없음"이다.
  const selector = toDropSelector(command)
  if (selector === undefined) return rejected(READ_MESSAGES.noArgument)

  // 2. 실명 — 아이템 해석보다 앞이다.
  const now = deps.now()
  const flags = composeCharacterFlags(live.character, now)
  if (F_ISSET(flags, PBLIND)) return rejected(READ_MESSAGES.blind)

  // 3·4·5. 해석(소지품 → 착용 슬롯) → 두루마리 여부 → 습득 레벨.
  const object = resolveUsedItem(live.inventory, selector, flags)
  if (object === undefined) return rejected(READ_MESSAGES.notFound)
  if (object.type !== SCROLL) return rejected(READ_MESSAGES.notScroll)
  if (object.ndice > live.character.level) return rejected(tooHardMessage(object.name))

  // 8단계와 그 직후 — 분류·대상 해석·아이템 사전 게이트(부수효과 없음).
  const request = { live, flags, room, now, delivery: 'scroll', object } as const
  const preparation = prepareItemCastFor(deps, command, request)
  if (!preparation.ok) return preparation.error
  const { scene } = preparation

  // 9~12. 성향 튕김(부수효과) → OCLSEL → 주문 금지 방·주문 없음 → 읽기 대기(원본 `i > t`만 거부, 올림).
  const sideGate = checkItemCastSideGates(
    deps,
    { live, room, object, prepared: preparation.prepared, correlationId },
    {
      action: 'read',
      messages: READ_MESSAGES,
      waitMessage: (characterId) => readWaitMessage(deps, characterId, now),
    },
  )
  if (!sideGate.ok) return sideGate.result

  // 13. 은신 해제 → 14. 대기 기록. 이후 단계는 해제된 엔트리를 쓴다.
  const current = deps.releaseStealth(casterId) ?? live
  deps.readCooldowns.consume(casterId, now, READ_COOLDOWN_SECONDS)

  // 15~17. 명령 단계 spell_fail → 실행(scroll) → 성공이면 파괴. 실패도 파괴한다.
  const execution = { ...scene, live: current, object, correlationId }
  return castWithCommandSpellFail(deps, sideGate.prepared, execution, consumeScroll)
}

/** 12단계 읽기 대기(:443-449) — 원본 `i > t`만 거부하고 남은 시간은 올림한 정수 초. 대기 중이 아니면 undefined. */
function readWaitMessage(deps: ItemUseDeps, characterId: string, now: number): string | undefined {
  const wait = deps.readCooldowns.remaining(characterId, now)
  return wait > 0 ? pleaseWaitMessage(Math.ceil(wait)) : undefined
}

/** 소비 규칙(15·17단계) — 본인 `item:consumed{read}`(:457·480) → 파괴 `inventory:removed`. 방 문구는 없다. */
const consumeScroll: ItemConsumption = (deps, casterId, object, correlationId) => {
  const consumed: ServerEvent = { type: 'item:consumed', action: 'read', itemName: object.name }
  return [consumed, ...destroyUsedItem(deps, casterId, object._id, correlationId)]
}
