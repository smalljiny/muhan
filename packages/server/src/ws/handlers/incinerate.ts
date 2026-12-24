import type { Character, ClientCommand, ObjectInstance, RoomNode, ServerEvent } from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { resolveUnwornTarget } from '../../items/drop.js'
import {
  applyIncinerateReward,
  INCINERATE_TEXT,
  judgeIncinerate,
  rollJackpot,
  type IncinerateOutcome,
} from '../../items/incinerate.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import type { ActorContext } from '../actorContext.js'
import { pleaseWaitMessage } from '../castGates.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import type { IncinerateHandlerDeps } from '../incinerateDeps.js'
import { isolateCall, safeLogError } from '../isolate.js'
import { actorObservedFor } from '../observerBroadcast.js'
import type { CommandHandler } from '../commandHandler.js'
import { makeErrorEvent } from '../serverEvent.js'
import { resolveLiveScope, withoutObject, type HandlerResult } from './itemHandlerCommon.js'

/**
 * `item:incinerate{target, ordinal?, id?}` — 미착용 소지품 하나를 태워 없애고 금화·경험치를 받는다(오라클 `burn`,
 * `legacy/muhan/src/command2.c:1692-1754`, item-burn-appraise 스펙 §3.3).
 *
 * ## 처리 순서(스펙 §3.3 표 0~9)
 * 0. narrow → `now` → `resolveLiveScope`(라이브·방 없으면 `error{internal}`).
 * 1. 대기가 남았으면 `pleaseWaitMessage(남은 초)`(:1707-1711). 은신은 그대로다.
 * 2. `releaseStealth` — 이후 단계는 해제된 엔트리를 쓴다. 물건이 없어도 풀린다(:1714).
 * 3. `resolveUnwornTarget` 없음 → "당신은 그런것을 갖고 있지 않습니다."(:1717-1723)
 * 4. `judgeIncinerate` — ONOBUN → 임무 → 이벤트(:1724-1736).
 * 5. 행운 굴림 — 성공 경로에서만 1회(:1745).
 * 6. 보상 가산과 스탯 이벤트(상태 변경 전에 만든다, :1742-1750).
 * 7. 한 동기 블록: register → markCharacterDirty(보상 문서) → markObjectDeleted(_id) → 대기 2초 기록
 *    (:1737·:1741·:1751, D6). 내용물은 소유 문서에 내장돼 툼스톤 한 건으로 함께 지운다.
 * 8. 관찰자 `item:incinerateObserved` — 본인 제외, 투명 행위자를 못 보는 관찰자는 건너뜀(:1739-1740·:1747, D13).
 * 9. 본인 반환 `[inventory:removed{ids}, item:incinerated, character:stats]`(:1738·:1744·:1746).
 *
 * 거부는 원문 `error{rule_rejected}` 1개이고 2단계(은신 해제) 밖의 상태를 바꾸지 않는다. 대기는 성공 때만 쓴다.
 */

type IncinerateCommand = Extract<ClientCommand, { type: 'item:incinerate' }>
type IncinerateReject = Exclude<IncinerateOutcome['kind'], 'incinerate'>

/** 판정 거부 → 원문 문구. `Record`가 outcome 누락을 컴파일에서 막는다. */
const REJECT_MESSAGES: Record<IncinerateReject, string> = {
  'no-burn': INCINERATE_TEXT.noBurn,
  quest: INCINERATE_TEXT.quest,
  event: INCINERATE_TEXT.event,
}

/** 성공 대기(초) — `ply_burn_time[fd] = t + 2`(:1751). */
const INCINERATE_WAIT_SEC = 2

/** 게이트를 모두 통과한 태우기 — 성공 처리 입력. */
interface IncineratePlan {
  readonly actorId: string
  /** 은신 해제 뒤 라이브 엔트리. */
  readonly current: LiveCharacter
  readonly room: RoomNode
  readonly object: ObjectInstance
  readonly now: number
}

/** 성공 처리 결과 — 보상 반영 스탯 이벤트와 행운 여부. */
interface IncinerateResult {
  readonly stats: ServerEvent
  readonly jackpot: boolean
}

type Judged =
  | { readonly ok: false; readonly error: ServerEvent }
  | { readonly ok: true; readonly plan: IncineratePlan }

const ruleRejected = (message: string, command: IncinerateCommand): Judged => ({
  ok: false,
  error: makeErrorEvent('rule_rejected', message, command.id),
})

/** 단계 0~4 — 거부·조립 오류면 응답할 error 이벤트, 통과면 성공 처리 입력. 은신 해제 외 부수 효과 없음. */
function judge(deps: IncinerateHandlerDeps, command: IncinerateCommand, actorId: string): Judged {
  const now = deps.now()
  const scope = resolveLiveScope(deps, actorId, command.id)
  if (!scope.ok) return { ok: false, error: scope.error }

  const wait = deps.cooldowns.remaining(actorId, now)
  if (wait > 0) return ruleRejected(pleaseWaitMessage(wait), command)

  const current = deps.releaseStealth(actorId) ?? scope.live
  const flags = composeCharacterFlags(current.character, now)
  const query =
    command.ordinal === undefined
      ? { kind: 'name' as const, query: command.target }
      : { kind: 'name' as const, query: command.target, ordinal: command.ordinal }
  const object = resolveUnwornTarget(current.inventory, query, flags)
  if (object === undefined) return ruleRejected(INCINERATE_TEXT.notCarried, command)

  const outcome = judgeIncinerate({ object, actorClass: current.character.class })
  if (outcome.kind !== 'incinerate') return ruleRejected(REJECT_MESSAGES[outcome.kind], command)
  return { ok: true, plan: { actorId, current, room: scope.room, object, now } }
}

/**
 * 단계 5~7 — 행운 굴림, 보상 가산과 스탯 이벤트(상태 변경 전), 한 동기 블록의 등록·마킹·대기 기록. 마킹 순서는
 * 캐릭터 먼저, 툼스톤 나중(D6).
 */
function commit(deps: IncinerateHandlerDeps, plan: IncineratePlan): IncinerateResult {
  const { actorId, current, object, now } = plan
  const jackpot = rollJackpot(deps.wallClockSec(), deps.rng)
  const character: Character = applyIncinerateReward(current.character, jackpot)
  const stats = characterStatsEvent(character, now)

  deps.liveRegistry.register({
    ...current,
    character,
    inventory: withoutObject(current.inventory, object),
  })
  deps.markCharacterDirty(character._id, character)
  deps.markObjectDeleted(object._id)
  deps.cooldowns.consume(actorId, now, INCINERATE_WAIT_SEC)
  return { stats, jackpot }
}

/** 단계 8 — 본인을 뺀 관찰자 통지(격리). 행위자 이름이 해석되지 않으면 생략한다(presence 방송기 관례). */
function notifyObservers(
  deps: IncinerateHandlerDeps,
  plan: IncineratePlan,
  jackpot: boolean,
): void {
  const { actorId, room, object } = plan
  const logError = safeLogError(deps.logger)
  const fields = { actorId, roomId: room.roomId, step: 'incinerateObserved' }
  isolateCall(logError, fields, '태워 관찰자 통지 전송 실패 — 건너뛴다', () => {
    const name = deps.resolveCharacterName(actorId)
    if (name === undefined || name === '') return
    const observed: ServerEvent = {
      type: 'item:incinerateObserved',
      actor: { characterId: actorId, name },
      itemName: object.name,
      jackpot,
    }
    // 투명 행위자는 감지 못하는 관찰자에게 보내지 않는다(#259 D1).
    deps.sendToRoom(
      room,
      actorObservedFor(deps.resolveActorFlags, observed, actorId),
      new Set([actorId]),
    )
  })
}

/** `item:incinerate` 핸들러 팩토리 — 판정은 `judge`, 성공 처리는 `commit`·`notifyObservers`가 맡는다. */
export function createIncinerateHandler(deps: IncinerateHandlerDeps): CommandHandler {
  return (command: ClientCommand, actor: ActorContext): HandlerResult | undefined => {
    // 라우터는 item:incinerate에만 이 핸들러를 연결한다 — 형제 핸들러와 같은 방어선.
    if (command.type !== 'item:incinerate') return undefined
    const judged = judge(deps, command, actor.characterId)
    if (!judged.ok) return judged.error
    const { plan } = judged
    const { stats, jackpot } = commit(deps, plan)
    notifyObservers(deps, plan, jackpot)
    return [
      { type: 'inventory:removed', ids: [plan.object._id] },
      { type: 'item:incinerated', itemName: plan.object.name, jackpot },
      stats,
    ]
  }
}
