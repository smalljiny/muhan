import { CLASS_CHANGE_TEXT, type ClientCommand, type RoomNode, type ServerEvent } from 'shared'
import type { CommandHandler } from '../commandHandler.js'
import type { ActorContext } from '../actorContext.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { applyVitals } from '../../combat/applyVitals.js'
import {
  applyClassChange,
  judgeClassChange,
  type ClassChangeJudgement,
} from '../../progression/classChange.js'
import type { LiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../../world/markCharacterDirty.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { commitRefreshedCharacter } from '../commitRefreshedCharacter.js'
import type { RefreshCombatStateDeps } from '../refreshCombatState.js'
import { makeErrorEvent } from '../serverEvent.js'

/**
 * 직업전환 핸들러 의존성(class-change-command 스펙 §3.4, D10).
 *
 * 연마 핸들러 deps(`TrainHandlerDeps`)에서 전 서버 공지 송신기만 뺀 모양이라 부팅 조립의 연마 deps를 참조
 * 그대로 싣는다. 난수·은신 해제·방 송신·대기 저장소는 없다 — 원본 `change_class`·`chg_class_main`은
 * 무작위 판정도, 방 통지도 하지 않는다.
 *
 * - `liveRegistry` — 라이브 캐릭터 조회와 결과 문서로의 교체.
 * - `resolveRoom` — 발화자 현재 방(by-character). 수련장 판정과 새 직업 계산의 입력이다.
 * - `combatRegistry` — 등록 전투상태 조회(입력 hp·mp)와 결과 문서 재조립.
 * - `markCharacterDirty` — 확정 때 1회 소비하는 write-behind 마킹 seam.
 * - `now` — 명령 첫머리에서 1회 읽는 현재 절대 틱.
 */
export interface ClassChangeHandlerDeps extends RefreshCombatStateDeps {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get' | 'register'>
  readonly resolveRoom: (characterId: string) => RoomNode | undefined
  readonly markCharacterDirty: MarkCharacterDirty
  readonly now: () => number
}

/** 판정 거부 사유 → 원문. 다섯 사유 전부를 빠짐없이 사상한다(Record로 강제). */
const REJECT_MESSAGES: Record<Extract<ClassChangeJudgement, { ok: false }>['reason'], string> = {
  // command7.c:1119-1124
  blind: CLASS_CHANGE_TEXT.blind,
  // command7.c:1125-1128
  'not-training-room': CLASS_CHANGE_TEXT.notTrainingRoom,
  // command7.c:1134-1137
  'class-locked': CLASS_CHANGE_TEXT.classLocked,
  // command7.c:1138-1141
  'same-class': CLASS_CHANGE_TEXT.sameClass,
  // command7.c:1142-1145
  'insufficient-exp': CLASS_CHANGE_TEXT.insufficientExp,
}

/**
 * `progress:classChangeOpen`·`progress:classChange` 두 명령을 한 인스턴스로 처리하는 핸들러 팩토리.
 *
 * ## 열기 (스펙 §3.4)
 * `now` 1회 → 라이브·방 조회 → 입력 조립 → `judgeClassChange`. 거부면 `error{rule_rejected, 원문}` 1건,
 * 통과면 본인에게 `progress:classChangeComposing` 1건만 보낸다(command7.c:1146·:1181-1187). 상태·마킹은
 * 바꾸지 않는다 — 확인 줄은 클라이언트 composer가 받는다.
 *
 * ## 확정 (스펙 §3.5)
 * 서버는 대화 상태를 갖지 않는다(D7). 열기를 거쳤는지 보지 않고, 지금 방·지금 문서로 같은 게이트를 다시
 * 탄다 — 새 직업도 확정 시점 방에서 다시 계산한다(command7.c:1158-1162). 통과하면 `applyClassChange`
 * (command7.c:1163-1167)의 결과를 `commitRefreshedCharacter`로 확정한다(재조립 → register →
 * `markCharacterDirty` 1회). 재조립이 던지면 그대로 전파해 라우터가 `error{internal}`로 격리한다.
 * 응답은 `[progress:classChanged, character:stats]`다(command7.c:1168). 은신은 풀지 않고 방·관찰자·
 * 전 서버 통지는 보내지 않는다(원본에 없다).
 *
 * ## 입력
 * 등록 전투상태가 있으면 `applyVitals(live.character, 등록 상태)`, 없으면 라이브 문서다(세션 중 hp·mp의
 * 진실은 전투상태). 같은 `now`로 그 입력에서 플래그를 합성해 실명 판정에 넘긴다.
 *
 * 라이브 미등록·방 미해석은 `error{internal}`이다(게임 규칙 거부와 구분).
 */
export function createClassChangeHandler(deps: ClassChangeHandlerDeps): CommandHandler {
  return (
    command: ClientCommand,
    actor: ActorContext,
  ): ServerEvent | readonly ServerEvent[] | undefined => {
    // 방어적 narrow — 라우터는 두 타입에만 이 핸들러를 연결한다.
    if (command.type !== 'progress:classChangeOpen' && command.type !== 'progress:classChange') {
      return undefined
    }

    // 명령당 시각 1회 — 플래그 합성·적용·스탯 통지가 같은 값을 쓴다.
    const now = deps.now()

    const live = deps.liveRegistry.get(actor.characterId)
    if (live === undefined) {
      return makeErrorEvent('internal', '캐릭터 라이브 상태를 찾을 수 없습니다', command.id)
    }
    const room = deps.resolveRoom(actor.characterId)
    if (room === undefined) {
      return makeErrorEvent('internal', '현재 방을 찾을 수 없습니다', command.id)
    }

    const registered = deps.combatRegistry.get(actor.characterId)
    const input =
      registered === undefined ? live.character : applyVitals(live.character, registered)

    // command7.c:1119-1145 — 진입 판정(확정 때는 지금 방·지금 문서로 다시 본다)
    const verdict = judgeClassChange(input, room, composeCharacterFlags(input, now))
    if (!verdict.ok) {
      return makeErrorEvent('rule_rejected', REJECT_MESSAGES[verdict.reason], command.id)
    }

    // command7.c:1146 — 열기는 확인 질문(:1181-1187)만 허락한다
    if (command.type === 'progress:classChangeOpen') {
      return { type: 'progress:classChangeComposing' }
    }

    // command7.c:1163-1167 — 직업·경험치·레벨 적용 후 확정
    const result = applyClassChange(input, verdict.newClass, now)
    commitRefreshedCharacter(deps, live, result, now)
    // command7.c:1168 — 결과 통지 뒤 확정한 문서의 스탯
    return [{ type: 'progress:classChanged' }, characterStatsEvent(result, now)]
  }
}
