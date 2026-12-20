import type { ClientCommand, ServerEvent } from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { assemblePlayerCombatState } from '../../combat/assemblePlayerCombatState.js'
import type { PlayerCombatState } from '../../combat/playerState.js'
import { WAND } from '../../items/taxonomy.js'
import { F_ISSET, PBLIND } from '../../world/hexFlags.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import type { ActorContext } from '../actorContext.js'
import { castWaitMessage } from '../castGates.js'
import type { ItemUseDeps } from '../itemUseDeps.js'
import { resolveLiveScope, toDropSelector, type HandlerResult } from './itemHandlerCommon.js'
import {
  checkItemCastSideGates,
  prepareItemCastFor,
  resolveUsedItem,
  ruleRejected,
  spendItemCharge,
} from './itemUseCommon.js'
import { castWithCommandSpellFail, type ItemConsumption } from './itemUseExecute.js'

/**
 * item:zap 핸들러 — 원본 `zap()`·`zap_obj()`(magic1.c:673-811)의 게이트 순서·문구·소비 규칙(스펙 §3.2 zap 열, G4·
 * D10·D11·D13·D13 확장).
 *
 * ## 단계(첫 실패에서 거부, 1~8단계와 대상·사전 게이트 거부는 부수효과가 없다)
 * 1 지목 없음(:684) → 2 실명(:689) → 3 소지품 → 착용 슬롯 해석(:711) → 4 WAND 아님(:716) → 5 `shotscur < 1`(:721)
 * → 8 미이식 거부(D5) → 대상 해석(D12·D13)·아이템 사전 게이트(D13 확장) → 9 성향 튕김(:724-730, 부수효과) →
 * 10 OCLSEL(:734-740) → 11 RNOMAG 또는 `magicpower < 1`(:743-746) → 12 시전 대기(:748-754, CAST와 공유) → 13 은신
 * 해제(:756) → 14 대기 3초 기록(:758-759, 직업 무관) → 15 명령 단계 spell_fail 실패면 충전 1 소모(:761-764) →
 * 16 실행(wand) → 17 성공이면 충전 1 소모(:802-807).
 *
 * ## 시전 대기 저장소 — CAST와 공유하는 전투상태 `nextCastAt`
 * 원본은 CAST와 같은 `lasttime[LT_SPELL]`을 본다. 그래서 CAST 직후 zap, zap 직후 CAST가 서로 대기로 막힌다. 판정은
 * CAST ⑤와 같다(`now < nextCastAt`이면 거부, 남은 초는 올림). zap은 실행 전(14단계)에 대기를 쓰므로 등록 상태가
 * 없으면 조립·등록한 뒤 쓴다. 실행기의 재조립(`refreshCombatState`·실행기 등록)은 `toCarry`로 값을 잇는다.
 *
 * ## 원본과 다른 점
 * - 8단계(분류)와 대상 해석·사전 게이트를 첫 부수효과(9단계) 앞에 둔다(D4·D13·D13 확장). 원본은 대상을 효과 함수
 *   안에서 찾으므로 대상 오타도 대기·spell_fail 뒤에 거부되고 15단계에서 충전을 잃을 수 있었다.
 * - 목탁(전회복) 비불제자는 원본 `return(PROMPT)`(성공 처리로 충전 소모)를 소비 없는 거부로 바꾼다(D13 확장).
 * - 원본 `zap_obj`는 ODDICE 막대에만 아이템을 넘긴다(:796-799). ODDICE 막대가 데이터에 없어 포트는 언제나 막대
 *   주사위를 넘긴다(D11 — 백치술 손실량).
 * - `use_output`(:803-804)은 객체 스키마에는 있으나 이 명령의 `use_output` 출력은 #272 범위 밖(열쇠만)이라
 *   출력하지 않는다. 원본 zap 소비에는 그 밖의 문구가 없으므로 `item:consumed`를 보내지 않고
 *   `inventory:updated`만 보낸다.
 * - 명령 단계 spell_fail 실패 문구("당신의 주문이 실패했습니다.", magic8.c spell_fail)는 본인 `magic:cast{failed,
 *   delivery:'wand'}`로 보낸다. 방 문구는 없다.
 * - 성향 튕김 문구(:727, 수증기처럼 증발)는 와이어 `item:bounced{zap}`이 나른다 — 원본도 아이템을 방으로 옮긴다.
 *
 * ## 소비 규칙(이 모듈 소유)
 * 15단계 실패와 17단계 성공 모두 충전 1만 쓴다(`spendItemCharge`). 0이 되어도 파괴하지 않는다 — 다음 zap이 5단계
 * "모두 써버렸습니다."로 거부한다.
 *
 * 라우터 모듈을 import하지 않는다 — 반환은 `HandlerResult`이고 시그니처는 라우터 `CommandHandler`와 구조적으로
 * 맞는다.
 */

/** 원본 거부 문구 — print 인자에서 앞뒤 `\n`만 뺀 원문(magic1.c 줄 번호). */
export const ZAP_MESSAGES = {
  /** :684 */
  noArgument: '무엇을 사용합니까?',
  /** :689 */
  blind: '아무 것도 보이지 않습니다!',
  /** :711 — 읽어 :401과 달리 앞 공백이 없다. */
  notFound: '그런것이 존재하지 않습니다.',
  /** :716 */
  notWand: '막대나 지팡이가 아닙니다.',
  /** :721 */
  usedUp: '모두 써버렸습니다.',
  /** :738 */
  classForbidden: '당신직업세계에서 금하는 물건이기에 사용할 수 없습니다.',
  /** :744 — 읽어 :439("않았습니다")와 어미가 다르다. */
  nothingHappens: '아무런 일도 일어나지 않습니다.',
} as const

/** zap 시전 대기 간격(초) — 직업과 무관하게 3초다(magic1.c:759). CAST 간격(`spellCooldownSeconds`)과 다르다. */
export const ZAP_COOLDOWN_SECONDS = 3

type ZapCommand = Extract<ClientCommand, { type: 'item:zap' }>

/** `item:zap{objectId | target(+ordinal), castTarget(+castOrdinal) | instanceId | characterId}` 핸들러 팩토리. */
export function createZapHandler(
  deps: ItemUseDeps,
): (command: ClientCommand, actor: ActorContext) => HandlerResult | undefined {
  return (command, actor) => {
    if (command.type !== 'item:zap') return undefined
    return zapWand(deps, command, actor.characterId)
  }
}

/** 처치(공격 주문 사람 대상)면 결과·소비를 이미 push했으므로 undefined다(`castWithCommandSpellFail`, D11). */
function zapWand(
  deps: ItemUseDeps,
  command: ZapCommand,
  casterId: string,
): HandlerResult | undefined {
  const correlationId = command.id
  const rejected = (message: string): ServerEvent => ruleRejected(message, correlationId)

  const scope = resolveLiveScope(deps, casterId, correlationId)
  if (!scope.ok) return scope.error
  const { live, room } = scope

  // 1. 지목 없음 — 스키마가 둘 다 실린 지목을 막으므로 undefined는 "지목 없음"이다.
  const selector = toDropSelector(command)
  if (selector === undefined) return rejected(ZAP_MESSAGES.noArgument)

  // 2. 실명 — 아이템 해석보다 앞이다.
  const now = deps.now()
  const flags = composeCharacterFlags(live.character, now)
  if (F_ISSET(flags, PBLIND)) return rejected(ZAP_MESSAGES.blind)

  // 3·4·5. 해석(소지품 → 착용 슬롯) → 막대 여부 → 충전.
  const object = resolveUsedItem(live.inventory, selector, flags)
  if (object === undefined) return rejected(ZAP_MESSAGES.notFound)
  if (object.type !== WAND) return rejected(ZAP_MESSAGES.notWand)
  if (object.shotscur < 1) return rejected(ZAP_MESSAGES.usedUp)

  // 8단계와 그 직후 — 분류·대상 해석·아이템 사전 게이트(부수효과 없음).
  const request = { live, flags, room, now, delivery: 'wand', object } as const
  const preparation = prepareItemCastFor(deps, command, request)
  if (!preparation.ok) return preparation.error
  const { scene } = preparation

  // 9~12. 성향 튕김(부수효과) → OCLSEL → 주문 금지 방·주문 없음 → 시전 대기(CAST와 공유).
  const sideGate = checkItemCastSideGates(
    deps,
    { live, room, object, prepared: preparation.prepared, correlationId },
    {
      action: 'zap',
      messages: ZAP_MESSAGES,
      waitMessage: (characterId) =>
        castWaitMessage(now, deps.combatRegistry.get(characterId)?.nextCastAt ?? 0),
    },
  )
  if (!sideGate.ok) return sideGate.result

  // 13. 은신 해제 → 14. 대기 기록. 이후 단계는 해제된 엔트리와 대기를 쓴 등록 상태를 쓴다.
  const current = deps.releaseStealth(casterId) ?? live
  const registered = stampZapCooldown(deps, current, now)

  // 15~17. 명령 단계 spell_fail → 실행(wand) → 성공이면 충전 1. 실패도 충전 1이다.
  const execution = { ...scene, live: current, registered, object, correlationId }
  return castWithCommandSpellFail(deps, sideGate.prepared, execution, spendWandCharge)
}

/**
 * 14단계 — 등록 전투상태에 `nextCastAt = now + 3`을 쓰고 그 상태를 돌려준다(magic1.c:758-759). 등록 상태 직접
 * 쓰기는 combat carve-out이다(레지스트리가 참조를 보유한다, `stampSpellCooldown`과 같다).
 *
 * 미등록이면 은신 해제 뒤 엔트리로 조립해 대기를 실은 새 상태를 등록한다. `refreshCombatState`의 "미등록이면 새로
 * 만들지 않는다" 원칙의 예외다 — 운영 경로는 입장(`entry.place`)에서 이미 등록하므로 이 갈래는 예외 상황이고,
 * 등록은 Map 삽입뿐이라 전투를 시작하지 않으며, 세션 종결(`entry.release`)이 `combatRegistry.remove`로 지운다.
 */
function stampZapCooldown(deps: ItemUseDeps, live: LiveCharacter, now: number): PlayerCombatState {
  const nextCastAt = now + ZAP_COOLDOWN_SECONDS
  const registered = deps.combatRegistry.get(live.character._id)
  if (registered !== undefined) {
    registered.nextCastAt = nextCastAt
    return registered
  }
  const flags = composeCharacterFlags(live.character, now)
  const state: PlayerCombatState = { ...assemblePlayerCombatState(live, flags), nextCastAt }
  deps.combatRegistry.register(state)
  return state
}

/** 소비 규칙(15·17단계, :762·806) — 충전 1만 쓴다. 0이 되어도 파괴하지 않는다. 소비 문구는 없다. */
const spendWandCharge: ItemConsumption = (deps, casterId, object, correlationId) =>
  spendItemCharge(deps, casterId, object._id, correlationId)
