import { normalizeChatText, type ClientCommand, type ServerEvent } from 'shared'
import type { CommandHandler } from '../router.js'
import type { ActorContext } from '../actorContext.js'
import type { ChannelDeliveryContext, ChannelPort } from '../channelPort.js'
import type { ResolveCharacterName } from '../../world/roomTargetResolvers.js'
import { noReleaseStealth, type ReleaseStealth } from '../stealthRelease.js'
import type { ResolveActorFlags } from '../../world/occupantVisibility.js'
import { F_ISSET, PSILNC } from '../../world/hexFlags.js'
import { makeErrorEvent } from '../serverEvent.js'
import { ROOM_CHAT_MESSAGES } from '../../chat/chatMessages.js'

/**
 * 자유채팅 핸들러 팩토리 — 검증된 채팅 명령을 ChannelPort로 핸드오프한다.
 *
 * `channelPort`를 클로저로 받아 반환 핸들러가 `(command, actor)` 2-param CommandHandler 계약을 유지한다.
 * 라우터가 chat:message·chat:emote type에만 이 핸들러를 연결하므로, 그 외 갈래는 구조적으로 도달 불가한
 * 방어선이다. 전달은 fire-and-forget이라 응답 이벤트가 없고(undefined), 빈 본문·침묵 거부만
 * `error{rule_rejected, 원문}`(id 반향) 하나를 돌려준다.
 *
 * 게이트 메타(CHANNEL_METADATA.*.gate)를 참조하지 않고 무조건 deliver한다 — E3는 채널 게이트를 선언만
 * 하고 강제하지 않는다(강제는 E4/E5/E7 어댑터의 책임).
 *
 * 화자 이름: 전달 **전에** `resolveSpeakerName(actor.characterId)`로 발화 시점의 표시 이름을 해석해
 * 컨텍스트의 `speakerName`에 싣는다(송신 seam이 `chat:said.speakerName`으로 옮긴다). 이름이 `undefined`나
 * 빈 문자열이면 발화를 전달하지 않는다 — `combat:observed`의 "이름 미해석이면 생략" 선례와 같은 규칙이다.
 * 이름 출처는 world:room·combat:observed와 같은 라이브 월드 이름 리졸버 인스턴스다(liveWorldWiring 불변식 #3).
 *
 * 판정 순서(스펙 §3.3 1, §1.1.1, D19) — 원본 명령별 순서를 그대로 둔다. 클래스 예외는 없다.
 * - say·yell·pose(`command2.c:663-672`·`command6.c:33-50`·`command11.c:40-60`): 본문 정규화 → 빈 본문이면
 *   채널별 원문 거부 → PSILNC면 채널별 침묵 원문 거부 → 은신 해제 → 이름 해석 → 전달. 거부면 은신을 풀지 않는다.
 * - chat:emote(`action.c:58-63`): 은신 해제 → PSILNC면 "한마디도 할수 없습니다!" → 정규화·이름 해석 → 전달.
 *   빈 별칭은 거부 문구 없이 조용히 버린다(감정표현 동사 해석은 뒤 토픽).
 * PSILNC는 `resolveActorFlags(characterId)`(시전 deps와 같은 합성 플래그 참조)로 읽는다. 미주입이면
 * `noActorFlags`(플래그 없음)라 침묵 판정을 건너뛴다.
 *
 * 은신 해제(#247): 판정을 통과한 발화는 이름 해석 **앞에서** `releaseStealth(actor.characterId)`로 PHIDDN을 풀므로
 * 이름이 미해석이어도 해제는 일어난다(표현은 말과 같다, D7). 해제가 관찰자 방송보다 먼저라 관찰자는
 * `revealed`(world:presence)를 `chat:said`보다 먼저 받는다.
 *
 * 본문 정규화(화자 위조 방어): 전달 전에 본문(chat:message.text·chat:emote.emote)을 `normalizeChatText`로 한 줄로
 * 정규화한다. 정규화 뒤 빈 chat:emote 별칭은 화자 이름 미해석과 같은 규칙으로 전달하지 않는다.
 * 감정표현 대상(chat:emote.target)도 같은 함수로 정규화한다. 정규화 뒤 빈 대상은 발화를 막지 않고 target 키만 뺀다.
 *
 * 매핑(text는 정규화된 본문, target은 정규화된 대상):
 * - chat:message → { speaker, speakerName, channel: command.channel(say·yell·pose), text: command.text }
 * - chat:emote → { speaker, speakerName, channel: 'emote', text: command.emote, target: normalize(command.target)? }
 *   별칭(emote)이 주 콘텐츠라 text에 command.emote를 싣는다. 선택적 부가 command.text는 E3에서 드롭한다
 *   (별칭 해석은 E7로 보류). target은 정규화 뒤 비어 있지 않을 때만 키를 실어 undefined 키를 금지한다(errorEvent 관례 미러).
 */
export function createChatHandler(
  channelPort: ChannelPort,
  resolveSpeakerName: ResolveCharacterName,
  releaseStealth: ReleaseStealth = noReleaseStealth,
  resolveActorFlags: ResolveActorFlags = noActorFlags,
): CommandHandler {
  return (command: ClientCommand, actor): ServerEvent | undefined => {
    if (command.type === 'chat:message') {
      const messages = CHANNEL_REJECTIONS[command.channel]
      if (normalizeChatText(command.text) === '')
        return makeErrorEvent('rule_rejected', messages.empty, command.id)
      if (isSilenced(resolveActorFlags, actor))
        return makeErrorEvent('rule_rejected', messages.silenced, command.id)
      releaseStealth(actor.characterId)
    } else if (command.type === 'chat:emote') {
      // 감정표현은 원본처럼 은신을 먼저 풀고(action.c:58) 침묵을 본다(:60-63).
      releaseStealth(actor.characterId)
      if (isSilenced(resolveActorFlags, actor)) {
        return makeErrorEvent('rule_rejected', ROOM_CHAT_MESSAGES.emoteSilenced, command.id)
      }
    } else {
      return undefined
    }
    const ctx = toDeliveryContext(command, actor, resolveSpeakerName)
    if (ctx !== undefined) channelPort.deliver(ctx)
    return undefined
  }
}

/** 플래그 출처가 없는 조립의 폴백 — 항상 플래그 없음이라 침묵이 아니다(`noReleaseStealth` 선례). */
export const noActorFlags: ResolveActorFlags = () => ''

/** chat:message 채널별 빈 본문·침묵 원문(스펙 §1.1.1). */
const CHANNEL_REJECTIONS = {
  say: { empty: ROOM_CHAT_MESSAGES.sayEmpty, silenced: ROOM_CHAT_MESSAGES.saySilenced },
  yell: { empty: ROOM_CHAT_MESSAGES.yellEmpty, silenced: ROOM_CHAT_MESSAGES.yellSilenced },
  pose: { empty: ROOM_CHAT_MESSAGES.poseEmpty, silenced: ROOM_CHAT_MESSAGES.poseSilenced },
} as const

/** 화자의 합성 플래그에 PSILNC가 있는가 — 클래스 예외 없음(스펙 §3.3 2). */
function isSilenced(resolveActorFlags: ResolveActorFlags, actor: ActorContext): boolean {
  return F_ISSET(resolveActorFlags(actor.characterId), PSILNC)
}

/**
 * 판정을 통과한 채팅 명령을 전달 컨텍스트로 바꾼다. 화자 이름이 미해석(`undefined`·`''`)이거나
 * 정규화 뒤 감정표현 별칭이 비면 `undefined`(chat:message 빈 본문은 핸들러가 먼저 거부한다).
 */
function toDeliveryContext(
  command: ClientCommand,
  actor: ActorContext,
  resolveSpeakerName: ResolveCharacterName,
): ChannelDeliveryContext | undefined {
  if (command.type !== 'chat:message' && command.type !== 'chat:emote') return undefined
  const speakerName = resolveSpeakerName(actor.characterId)
  if (speakerName === undefined || speakerName === '') return undefined
  const text = normalizeChatText(command.type === 'chat:message' ? command.text : command.emote)
  if (text === '') return undefined
  if (command.type === 'chat:message') {
    return { speaker: actor, speakerName, channel: command.channel, text }
  }
  const target = normalizeChatText(command.target ?? '')
  return target !== ''
    ? { speaker: actor, speakerName, channel: 'emote', text, target }
    : { speaker: actor, speakerName, channel: 'emote', text }
}
