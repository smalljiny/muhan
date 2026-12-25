import { normalizeChatText, type ClientCommand, type ServerEvent } from 'shared'
import type { CommandHandler } from '../commandHandler.js'
import type { ActorContext } from '../actorContext.js'
import type { SocialChatDeps } from '../chatChannelDeps.js'
import { broadcastGlobalChat } from '../globalChatBroadcast.js'
import { applyVitals } from '../../combat/applyVitals.js'
import { CARETAKER, SUB_DM } from '../../combat/constants.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { commitRefreshedCharacter } from '../commitRefreshedCharacter.js'
import { makeErrorEvent } from '../serverEvent.js'
import { liveMissingError } from '../writeBackCaster.js'
import { GLOBAL_CHAT_MESSAGES } from '../../chat/chatMessages.js'
import { globalChatCost } from '../../chat/globalChatCost.js'
import { isSilenced } from '../../chat/silence.js'

/** 잡담·환호를 쓸 수 있는 최저 레벨(command4.c:530·593). */
const MIN_GLOBAL_CHAT_LEVEL = 20
/** 직전 전역 발화 기록이 없을 때 쓰는 경과 시간 — 범위(0~30) 밖이라 비용 2다(D5). */
const NO_PREVIOUS_GLOBAL_CHAT = 31
const SPEAKER_NAME_MISSING = '화자 이름을 해석할 수 없습니다'

/**
 * `chat:global{channel}`(잡담·환호) 핸들러 팩토리 — 원본 `broadsend`·`broadsend2`(command4.c:493-616)를 잇는다.
 *
 * ## 단계 (스펙 §3.4 1~9)
 *   1. `now`를 1회 읽고 라이브 엔트리·세션 연결을 해석한다. 라이브가 없으면 `error{internal}`. 연결이 없으면
 *      `lastGlobalAt`을 null로 본다.
 *   2. 본문 정규화 → 빈 본문이면 "무슨 말을 하시려구요?".
 *   3. PSILNC이고 class < SUB_DM이면 채널별 침묵 원문.
 *   4. level < 20이고 class < CARETAKER이면 채널별 레벨 원문.
 *   5. `t = floor(now − lastGlobalAt)`(null이면 31)로 `globalChatCost`를 구한다.
 *   6. hp는 등록된 전투상태 `hpCurrent`, 없으면 라이브 문서 값이다. class < SUB_DM이고 hp ≤ 비용이면 채널별 목숨 원문.
 *      화자 이름이 미해석이면 상태를 바꾸기 전에 `error{internal}`이다.
 *   7. class < SUB_DM이면 `applyVitals`(hp − 비용) 문서를 `commitRefreshedCharacter`로 확정한다(D3). 세션 중 hp의
 *      진실은 전투상태라 문서만 고치면 다음 되쓰기가 덮으므로, commitRefreshedCharacter가 전투상태 hp도 맞춘다. 차감 뒤 hp ≥ 1이라 사망 경로가 없다. 연결 상태의
 *      `lastGlobalAt = now`는 클래스와 무관하게 기록한다.
 *   8. `broadcastGlobalChat`이 수신 필터를 통과한 라이브 접속자에게 가림 없는 `chat:said`를 보낸다(D2·D8).
 *   9. 반환: 비용을 뺐으면 `[character:stats]`(차감 뒤 문서), 아니면 없음.
 *
 * 거부는 `error{rule_rejected, 원문}`이 id를 반향하고 `lastGlobalAt`을 바꾸지 않는다. 잡담·환호는 은신을 풀지 않는다.
 * 일일 횟수 제한은 판정하지 않는다(D4 — 원본 한도 플래그를 켜는 게임 경로가 없다).
 */
export function createGlobalChatHandler(deps: SocialChatDeps): CommandHandler {
  return (command: ClientCommand, actor: ActorContext): ServerEvent | undefined => {
    // defensive narrow — 라우터는 chat:global에만 이 핸들러를 연결한다.
    if (command.type !== 'chat:global') return undefined
    const { characterId } = actor
    const messages = GLOBAL_CHAT_MESSAGES[command.channel]
    const reject = (message: string) => makeErrorEvent('rule_rejected', message, command.id)

    // (1) 시각 1회 → 라이브 엔트리 → 세션 연결.
    const now = deps.now()
    const live = deps.liveRegistry.get(characterId)
    if (live === undefined) return liveMissingError(command.id)
    const connection = deps.resolveConnection(characterId)
    const lastGlobalAt =
      connection === undefined ? null : deps.chatSessions.get(connection).lastGlobalAt
    const { character } = live
    const exempt = character.class >= SUB_DM

    // (2)~(4) 빈 본문 → 침묵 → 레벨.
    const text = normalizeChatText(command.text)
    if (text === '') return reject(GLOBAL_CHAT_MESSAGES.empty)
    if (!exempt && isSilenced(deps.resolveActorFlags, characterId)) return reject(messages.silenced)
    if (character.level < MIN_GLOBAL_CHAT_LEVEL && character.class < CARETAKER) {
      return reject(messages.lowLevel)
    }

    // (5)~(6) 비용 → 목숨.
    const secondsSinceLast =
      lastGlobalAt === null ? NO_PREVIOUS_GLOBAL_CHAT : Math.floor(now - lastGlobalAt)
    const cost = globalChatCost({
      secondsSinceLast,
      level: character.level,
      classId: character.class,
    })
    const state = deps.combatRegistry.get(characterId)
    const hp = state?.hpCurrent ?? character.hpCurrent
    if (!exempt && hp <= cost) return reject(messages.lowHp)
    const speakerName = deps.resolveCharacterName(characterId)
    if (speakerName === undefined || speakerName === '') {
      return makeErrorEvent('internal', SPEAKER_NAME_MISSING, command.id)
    }

    // (7) 차감 확정 → 기준 시각 기록.
    let charged: typeof character | undefined
    if (!exempt) {
      charged = applyVitals(character, {
        hpCurrent: hp - cost,
        mpCurrent: state?.mpCurrent ?? character.mpCurrent,
      })
      commitRefreshedCharacter(deps, live, charged, now)
    }
    if (connection !== undefined) deps.chatSessions.update(connection, { lastGlobalAt: now })

    // (8) fan-out.
    broadcastGlobalChat(deps, {
      type: 'chat:said',
      channel: command.channel,
      speakerCharacterId: characterId,
      speakerName,
      text,
    })

    // (9) 응답.
    return charged === undefined ? undefined : characterStatsEvent(charged, now)
  }
}
