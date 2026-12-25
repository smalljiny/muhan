import { SOCIAL_ACTION_GROUP, normalizeChatText, type ClientCommand, type RoomNode } from 'shared'
import type { CommandHandler } from '../commandHandler.js'
import type { CastHandlerDeps } from './combatHandlerDeps.js'
import { makeErrorEvent } from '../serverEvent.js'
import { safeLogError } from '../isolate.js'
import { isSilenced } from '../../chat/silence.js'
import { ROOM_CHAT_MESSAGES } from '../../chat/chatMessages.js'
import {
  buildActedEvent,
  isTargetedBranch,
  resolveModifier,
  type ActedInput,
  type ActedTarget,
} from '../../chat/socialAction.js'

/**
 * 감정표현 명령(`chat:action`) 의존 묶음 — 시전 deps의 부분집합이다(계획 "스펙과 다르게 정한 점" 1).
 *
 * 방·몬스터·플레이어 리졸버, 이름·flags 리졸버, 방 송신기, 은신 해제, 로거 모두 시전 deps 인스턴스라 방 뷰·
 * 전투 통지와 같은 이름·가시성 규칙을 쓴다(liveWorldWiring 불변식 #3). 소셜 채팅 묶음(`SocialChatDeps`)은
 * 은신 해제 헬퍼를 싣지 않으므로 넓히지 않는다.
 */
export type SocialActionDeps = Pick<
  CastHandlerDeps,
  | 'resolveRoom'
  | 'resolveRoomCreature'
  | 'resolveRoomPlayer'
  | 'resolveActorFlags'
  | 'resolveCharacterName'
  | 'sendToRoom'
  | 'releaseStealth'
  | 'logger'
>

type ChatActionCommand = Extract<ClientCommand, { type: 'chat:action' }>

/**
 * 감정표현 핸들러 팩토리(스펙 §3.3 1~8, 원본 `action` action.c:58-103).
 *
 * 1. 은신 해제 — 거부보다 먼저(원본 :58).
 * 2. 침묵(PSILNC)이면 `error{rule_rejected, "한마디도 할수 없습니다!"}`.
 * 3. 행위자 방·이름을 해석한다. 하나라도 없으면 아무것도 보내지 않는다(방 채팅의 "이름 미해석이면 미전달").
 * 4. 대상 질의가 있으면 방 몬스터 → 방 플레이어 순으로 행위자 시야·서수로 해석한다(D4). 자기 자신은 대상 없음.
 * 5~6. 부사와 대상 갈래 여부를 정한다(`chat/socialAction.ts`).
 * 7. 방 점유자 전원에게 수신자별 `chat:acted`를 보낸다 — 시야·은신·듣기거부를 보지 않는다(D20). 몬스터는
 *    점유자가 아니라 받지 않는다. `ChannelPort`를 거치지 않는다(D6).
 * 8. 반환 없음. 대상 해석 실패는 거부가 아니다(D8).
 */
export function createSocialActionHandler(deps: SocialActionDeps): CommandHandler {
  const logError = safeLogError(deps.logger)
  return (command, actor) => {
    if (command.type !== 'chat:action') return undefined
    const actorId = actor.characterId
    deps.releaseStealth(actorId)
    if (isSilenced(deps.resolveActorFlags, actorId))
      return makeErrorEvent('rule_rejected', ROOM_CHAT_MESSAGES.emoteSilenced, command.id)
    const room = deps.resolveRoom(actorId)
    const actorName = deps.resolveCharacterName(actorId)
    if (room === undefined || actorName === undefined || actorName === '') return undefined

    // 행위자 flags는 발화 1건당 1회 읽는다 — 몬스터 지목 시야와 이름 가림이 같은 값을 쓴다.
    const actorFlags = deps.resolveActorFlags(actorId)
    const group = SOCIAL_ACTION_GROUP[command.action]
    const target = resolveTarget(deps, room, command, { characterId: actorId, flags: actorFlags })
    const targetResolved = target !== undefined
    const modifier = resolveModifier({ text: command.text, targetResolved, group })
    const input: ActedInput = {
      action: command.action,
      group,
      actor: { characterId: actorId, name: actorName, flags: actorFlags },
      ...(target === undefined ? {} : { target }),
      ...(modifier === undefined ? {} : { modifier }),
      targeted: isTargetedBranch(group, targetResolved),
    }
    const maskDeps = { resolveActorFlags: deps.resolveActorFlags, logError }
    deps.sendToRoom(room, (recipientId) => buildActedEvent(input, recipientId, maskDeps))
    return undefined
  }
}

/**
 * 대상 질의를 방 몬스터 → 방 플레이어 순으로 해석한다. 질의가 비었거나, 찾지 못했거나, 행위자 자신이거나,
 * 플레이어 이름이 해석되지 않으면 대상 없음(undefined)이다 — 질의 문자열은 부사 원문으로만 남는다(D3).
 */
function resolveTarget(
  deps: SocialActionDeps,
  room: RoomNode,
  command: ChatActionCommand,
  observer: { readonly characterId: string; readonly flags: string },
): ActedTarget | undefined {
  if (command.target === undefined) return undefined
  const query = normalizeChatText(command.target)
  if (query === '') return undefined
  const creature = deps.resolveRoomCreature(room, query, observer.flags, command.ordinal)
  if (creature !== undefined) return { kind: 'creature', name: creature.name }
  const playerId = deps.resolveRoomPlayer(room, query, observer, command.ordinal)
  if (playerId === undefined || playerId === observer.characterId) return undefined
  const name = deps.resolveCharacterName(playerId)
  if (name === undefined || name === '') return undefined
  return {
    kind: 'player',
    characterId: playerId,
    name,
    flags: deps.resolveActorFlags(playerId),
  }
}
