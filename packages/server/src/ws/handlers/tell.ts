import { normalizeChatText, type ClientCommand, type ServerEvent } from 'shared'
import type { CommandHandler } from '../router.js'
import type { ActorContext } from '../actorContext.js'
import type { SocialChatDeps } from '../chatChannelDeps.js'
import type { ConnectionContext } from '../connection.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { makeErrorEvent } from '../serverEvent.js'
import { liveMissingError } from '../writeBackCaster.js'
import { DM } from '../../combat/constants.js'
import { TELL_MESSAGES } from '../../chat/chatMessages.js'
import { isIgnored } from '../../chat/ignoreList.js'
import { isSilenced } from '../../chat/silence.js'
import { findTellTarget } from '../../chat/tellTarget.js'
import { findWhoTarget } from '../../info/whoList.js'
import { F_ISSET, PDINVI, PDMINV, PINVIS } from '../../world/hexFlags.js'
import { isInvisibleTo } from '../../world/occupantVisibility.js'

/**
 * 이야기(`chat:tell`)·대답(`chat:reply`) 핸들러 — 원본 `sendman`(command4.c:393-480)·`resend`(command12.c:500-558).
 *
 * ## 이야기 (스펙 §3.5)
 *   1. 후보 = 라이브 엔트리 중 세션 연결이 live인 캐릭터(원본 `fd == -1` 제외, OQ2). `findTellTarget`(완전 일치 우선,
 *      마지막 접두 일치, class < DM에게서 PDMINV 제외)으로 찾는다. 없으면 "누구에게 말을 전하시려구요?".
 *   2~7. `deliver`(대답과 공통).
 *
 * ## 대답
 *   발신자 연결의 `replyTo`(이름)를 `findWhoTarget`(완전 일치, live 후보)으로 찾는다. 연결·기록·대상이 없으면
 *   "누구에게…". PDMINV 검사가 없다(c12:511). 그 뒤 `deliver`.
 *
 * ## 공통 `deliver` (이야기 2~7 = 대답 2~7)
 *   2. class < DM이고 대상 PINVIS이고 발신자 PDINVI가 없으면 "누구에게…"(원본은 본인 예외가 없다).
 *   3. 대상 `noTells`(PIGNOR)이고 class < DM이면 "<대상>님은 이야기 듣기 거부 상태입니다.".
 *   4. 대상 연결의 듣기거부 목록에 발신자 이름이 있으면 "<대상>님은 이야기 거부중입니다."(D17 — 원본 이야기의 영문
 *      문구 대신 대답의 한글 원문).
 *   5. 본문 정규화 → 빈 본문이면 "무슨 말을 전하시려구요?".
 *   6. 발신자 PSILNC면 "당신은 말을 할 수 없습니다.".
 *   7. 대상에게 `chat:told{speakerName, text}`를 보낸다. 발신자가 대상에게 투명(`isInvisibleTo`)이면 이름을 null로
 *      가린다(OQ4·D8). 대상 연결의 `replyTo` = 발신자 이름. 발신자에게 `[chat:tellSent{targetName, text}]`를 돌려준다.
 *
 * 에코는 반향 설정(PLECHO)을 켠 원문 형태로 고정한다(D18 — 포트는 반향 설정을 이식하지 않는다). 운영자 도청(원본 순서
 * 10)은 수신자가 없는 방송이라 이식하지 않는다(D10). 이야기·대답은 은신을 풀지 않는다. 자기 자신에게도 보낼 수 있다.
 */

const SPEAKER_NAME_MISSING = '화자 이름을 해석할 수 없습니다'

/** 이야기·대답 후보 — 라이브 엔트리와 그 live 연결. */
export interface TellCandidate {
  readonly live: LiveCharacter
  readonly connection: ConnectionContext
}

/** 라이브 엔트리 중 live 연결이 있는 캐릭터만 등록 순서대로 모은다(OQ1·OQ2). 듣기거부 대상 찾기도 쓴다. */
export function liveCandidates(deps: SocialChatDeps): TellCandidate[] {
  const candidates: TellCandidate[] = []
  for (const live of deps.liveRegistry.list()) {
    const connection = deps.resolveConnection(live.character._id)
    if (connection !== undefined) candidates.push({ live, connection })
  }
  return candidates
}

/** 발신자 — 라이브 엔트리·합성 flags·표시 이름. */
interface Sender {
  readonly id: string
  readonly live: LiveCharacter
  readonly flags: string
  readonly name: string
}

/** 발신자를 해석한다. 라이브 미등록·이름 미해석이면 `error{internal}`을 돌려준다. */
function resolveSender(
  deps: SocialChatDeps,
  actor: ActorContext,
  id: string | undefined,
): Sender | ServerEvent {
  const live = deps.liveRegistry.get(actor.characterId)
  if (live === undefined) return liveMissingError(id)
  const name = deps.resolveCharacterName(actor.characterId)
  if (name === undefined || name === '') return makeErrorEvent('internal', SPEAKER_NAME_MISSING, id)
  return { id: actor.characterId, live, flags: deps.resolveActorFlags(actor.characterId), name }
}

/** 이야기·대답 공통 2~7단계. */
function deliver(
  deps: SocialChatDeps,
  sender: Sender,
  target: TellCandidate,
  rawText: string,
  id: string | undefined,
): ServerEvent | readonly ServerEvent[] {
  const reject = (message: string) => makeErrorEvent('rule_rejected', message, id)
  const targetId = target.live.character._id
  const targetName = target.live.character.name
  const targetFlags = deps.resolveActorFlags(targetId)
  const privileged = sender.live.character.class >= DM

  if (!privileged && F_ISSET(targetFlags, PINVIS) && !F_ISSET(sender.flags, PDINVI)) {
    return reject(TELL_MESSAGES.noTarget)
  }
  if (!privileged && target.live.character.noTells === true) {
    return reject(TELL_MESSAGES.refusing(targetName))
  }
  if (isIgnored(deps.chatSessions.get(target.connection).ignored, sender.name)) {
    return reject(TELL_MESSAGES.ignoring(targetName))
  }
  const text = normalizeChatText(rawText)
  if (text === '') return reject(TELL_MESSAGES.empty)
  if (isSilenced(deps.resolveActorFlags, sender.id)) return reject(TELL_MESSAGES.silenced)

  const hidden = isInvisibleTo(sender.flags, targetFlags, sender.id, targetId)
  deps.sendToCharacter(targetId, {
    type: 'chat:told',
    speakerName: hidden ? null : sender.name,
    text,
  })
  deps.chatSessions.update(target.connection, { replyTo: sender.name })
  return [{ type: 'chat:tellSent', targetName, text }]
}

/** `chat:tell`(얘기·이야기) 핸들러 팩토리. */
export function createTellHandler(deps: SocialChatDeps): CommandHandler {
  return (command: ClientCommand, actor: ActorContext) => {
    // defensive narrow — 라우터는 chat:tell에만 이 핸들러를 연결한다.
    if (command.type !== 'chat:tell') return undefined
    const sender = resolveSender(deps, actor, command.id)
    if ('type' in sender) return sender
    const target = findTellTarget(
      liveCandidates(deps),
      command.target.trim(),
      sender.live.character.class,
      (c) => ({
        name: c.live.character.name,
        dmInvisible: F_ISSET(deps.resolveActorFlags(c.live.character._id), PDMINV),
      }),
    )
    if (target === undefined) {
      return makeErrorEvent('rule_rejected', TELL_MESSAGES.noTarget, command.id)
    }
    return deliver(deps, sender, target, command.text, command.id)
  }
}

/** `chat:reply`(대답) 핸들러 팩토리. */
export function createReplyHandler(deps: SocialChatDeps): CommandHandler {
  return (command: ClientCommand, actor: ActorContext) => {
    // defensive narrow — 라우터는 chat:reply에만 이 핸들러를 연결한다.
    if (command.type !== 'chat:reply') return undefined
    const sender = resolveSender(deps, actor, command.id)
    if ('type' in sender) return sender
    const connection = deps.resolveConnection(sender.id)
    const replyTo = connection === undefined ? null : deps.chatSessions.get(connection).replyTo
    const target =
      replyTo === null
        ? undefined
        : findWhoTarget(liveCandidates(deps), replyTo, (c) => c.live.character.name)
    if (target === undefined) {
      return makeErrorEvent('rule_rejected', TELL_MESSAGES.noTarget, command.id)
    }
    return deliver(deps, sender, target, command.text, command.id)
  }
}
