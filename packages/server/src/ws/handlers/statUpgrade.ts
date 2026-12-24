import { STAT_UPGRADE_TEXT, type ClientCommand, type ServerEvent } from 'shared'
import type { CommandHandler } from '../commandHandler.js'
import type { ActorContext } from '../actorContext.js'
import { applyVitals } from '../../combat/applyVitals.js'
import {
  applyStatUpgrade,
  judgeStatUpgrade,
  type StatUpgradeJudgement,
} from '../../progression/statUpgrade.js'
import type { WorldMrand } from '../../world/worldRng.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { commitRefreshedCharacter } from '../commitRefreshedCharacter.js'
import { makeErrorEvent } from '../serverEvent.js'
import type { ChatNoticeEvent } from '../worldNotice.js'
import type { TrainHandlerDeps } from './train.js'

/**
 * 향상 핸들러 의존성(stat-upgrade-purchase 스펙 §3.5, D13).
 *
 * 수련 deps를 참조 그대로 싣고 굴림 seam만 더한다. `resolveRoom`은 원본에 방 판정이 없어 쓰지 않는다.
 *
 * - `mrand` — 원본 굴림. 체력·도력은 `mrand(0,3)` units회, 능력치는 `mrand(0,1)` 1회다.
 * - `announce` — 다른 접속자 공지 송신기. 수신자 단위로 격리돼 확정한 결과로 예외가 새지 않는다.
 */
export interface StatUpgradeHandlerDeps extends TrainHandlerDeps {
  readonly mrand: WorldMrand
}

/** 판정 거부 사유 → 원문. 사유 전부를 빠짐없이 사상한다(Record로 강제). */
const REJECT_MESSAGES: Record<Extract<StatUpgradeJudgement, { ok: false }>['reason'], string> = {
  'not-caretaker': STAT_UPGRADE_TEXT.notCaretaker,
  'missing-target': STAT_UPGRADE_TEXT.missingTarget,
  'insufficient-exp': STAT_UPGRADE_TEXT.insufficientExp,
  'insufficient-gold': STAT_UPGRADE_TEXT.insufficientGold,
  'hp-capped': STAT_UPGRADE_TEXT.hpCapped,
  'mp-capped': STAT_UPGRADE_TEXT.mpCapped,
  'stat-insufficient-exp': STAT_UPGRADE_TEXT.statInsufficientExp,
  'stat-capped': STAT_UPGRADE_TEXT.statCapped,
  'unknown-target': STAT_UPGRADE_TEXT.unknownTarget,
}

/**
 * `progress:statUpgrade{target?, id?}`를 처리하는 핸들러 팩토리(원본 `buy_states`, command11.c:942-1105).
 *
 * 입력은 등록 전투상태가 있으면 그 hp·mp를 얹은 문서, 없으면 라이브 문서다(세션 중 hp·mp의 진실은
 * 전투상태). 거부는 `error{rule_rejected, 원문}` 1건이고 굴림·상태·마킹이 없다. 통과하면
 * `commitRefreshedCharacter`(재조립 → register → 마킹 1회)로 확정한 뒤 공지한다. 재조립이 던지면 그대로
 * 전파해 라우터가 `error{internal}`로 격리하고 문서는 그대로다.
 *
 * 원본 `broadcast_all`은 본인을 포함한다. 여기서는 본인을 빼고 공지하고, 본인 응답 첫 이벤트로 같은 공지를
 * 실어 공지 → 축하 순서를 지킨다(D16). 은신은 풀지 않고 방 관찰자 통지는 없다(원본에 없다).
 */
export function createStatUpgradeHandler(deps: StatUpgradeHandlerDeps): CommandHandler {
  return (
    command: ClientCommand,
    actor: ActorContext,
  ): ServerEvent | readonly ServerEvent[] | undefined => {
    // 방어적 narrow — 라우터는 이 타입에만 이 핸들러를 연결한다.
    if (command.type !== 'progress:statUpgrade') return undefined

    // 명령당 시각 1회 — 판정·적용·재조립·스탯 통지가 같은 값을 쓴다.
    const now = deps.now()

    const live = deps.liveRegistry.get(actor.characterId)
    if (live === undefined) {
      return makeErrorEvent('internal', '캐릭터 라이브 상태를 찾을 수 없습니다', command.id)
    }

    const registered = deps.combatRegistry.get(actor.characterId)
    const input =
      registered === undefined ? live.character : applyVitals(live.character, registered)

    const verdict = judgeStatUpgrade(input, command.target, now)
    if (!verdict.ok) {
      return makeErrorEvent('rule_rejected', REJECT_MESSAGES[verdict.reason], command.id)
    }

    const result = applyStatUpgrade(input, verdict, deps.mrand, now)
    commitRefreshedCharacter(deps, live, result, now)

    // command11.c:1103-1104 — 전 서버 공지 뒤 본인 축하
    const notice: ChatNoticeEvent = {
      type: 'chat:notice',
      notice: { kind: 'statUpgrade', name: result.name },
    }
    deps.announce?.(notice, actor.characterId)
    return [notice, { type: 'progress:statUpgraded' }, characterStatsEvent(result, now)]
  }
}
