import { normalizeChatText, type ClientCommand } from 'shared'
import type { CommandHandler } from '../router.js'
import type { ActorContext } from '../actorContext.js'
import type { ChannelDeliveryContext, ChannelPort } from '../channelPort.js'
import type { ResolveCharacterName } from '../../world/roomTargetResolvers.js'
import { noReleaseStealth, type ReleaseStealth } from '../stealthRelease.js'

/**
 * 자유채팅 핸들러 팩토리 — 검증된 채팅 명령을 ChannelPort로 핸드오프한다.
 *
 * `channelPort`를 클로저로 받아 반환 핸들러가 `(command, actor)` 2-param CommandHandler 계약을 유지한다.
 * 라우터가 chat:message·chat:emote type에만 이 핸들러를 연결하므로, 그 외 갈래는 구조적으로 도달 불가한
 * 방어선이다. fire-and-forget이라 항상 undefined를 반환한다(응답 이벤트 없음).
 *
 * 게이트 메타(CHANNEL_METADATA.*.gate)를 참조하지 않고 무조건 deliver한다 — E3는 채널 게이트를 선언만
 * 하고 강제하지 않는다(강제는 E4/E5/E7 어댑터의 책임).
 *
 * 화자 이름: 전달 **전에** `resolveSpeakerName(actor.characterId)`로 발화 시점의 표시 이름을 해석해
 * 컨텍스트의 `speakerName`에 싣는다(송신 seam이 `chat:said.speakerName`으로 옮긴다). 이름이 `undefined`나
 * 빈 문자열이면 발화를 전달하지 않는다 — `combat:observed`의 "이름 미해석이면 생략" 선례와 같은 규칙이다.
 * 이름 출처는 world:room·combat:observed와 같은 라이브 월드 이름 리졸버 인스턴스다(liveWorldWiring 불변식 #3).
 *
 * 은신 해제(#247, 스펙 §3.3): say·yell(`command2.c:672`·`command6.c:50`)과 소셜(`action.c:58`)은 전달 **전에**
 * `releaseStealth(actor.characterId)`로 PHIDDN을 푼다. 포트 chat에는 침묵 검사가 없어 진입 직후(이름 해석 앞)에
 * 부르므로 이름이 미해석이어도 해제는 일어난다. `broadcast` 채널은 원본 잡담(`broadsend`, command4.c:493)이고
 * 원본이 풀지 않아 부르지 않는다(원본 환호 `broadsend2`도 PHIDDN을 풀지 않는다).
 * 해제가 관찰자 방송보다 먼저라 관찰자는 `revealed`(world:presence)를 `chat:said`보다 먼저 받는다.
 *
 * 본문 정규화(화자 위조 방어): 전달 전에 본문(chat:message.text·chat:emote.emote)을 `normalizeChatText`로 한 줄로
 * 정규화한다. 정규화 뒤 빈 문자열이면 화자 이름 미해석과 같은 규칙으로 전달하지 않는다(은신 해제는 그 앞이라 그대로 일어난다).
 * 감정표현 대상(chat:emote.target)도 같은 함수로 정규화한다. 정규화 뒤 빈 대상은 발화를 막지 않고 target 키만 뺀다.
 *
 * 매핑(text는 정규화된 본문, target은 정규화된 대상):
 * - chat:message → { speaker, speakerName, channel: command.channel, text: command.text }
 * - chat:emote → { speaker, speakerName, channel: 'emote', text: command.emote, target: normalize(command.target)? }
 *   별칭(emote)이 주 콘텐츠라 text에 command.emote를 싣는다. 선택적 부가 command.text는 E3에서 드롭한다
 *   (별칭 해석은 E7로 보류). target은 정규화 뒤 비어 있지 않을 때만 키를 실어 undefined 키를 금지한다(errorEvent 관례 미러).
 */
export function createChatHandler(
  channelPort: ChannelPort,
  resolveSpeakerName: ResolveCharacterName,
  releaseStealth: ReleaseStealth = noReleaseStealth,
): CommandHandler {
  return (command: ClientCommand, actor): undefined => {
    if (releasesStealth(command)) releaseStealth(actor.characterId)
    const ctx = toDeliveryContext(command, actor, resolveSpeakerName)
    if (ctx !== undefined) channelPort.deliver(ctx)
    return undefined
  }
}

/** 은신을 푸는 채팅 명령인가 — 소셜과 say·yell. 잡담(broadcast, 원본 broadsend)은 원본이 풀지 않는다. */
function releasesStealth(command: ClientCommand): boolean {
  return (
    command.type === 'chat:emote' ||
    (command.type === 'chat:message' && command.channel !== 'broadcast')
  )
}

/**
 * 채팅 명령을 전달 컨텍스트로 바꾼다. chat이 아니거나 화자 이름이 미해석(`undefined`·`''`)이거나
 * 정규화 뒤 본문이 비면 `undefined`.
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
