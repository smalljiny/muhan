import {
  NEVER_TARGET_GROUPS,
  NO_MODIFIER_GROUPS,
  TARGETED_GROUPS,
  normalizeChatText,
  type ServerEvent,
  type SocialActionGroup,
  type SocialActionVerb,
} from 'shared'
import { F_ISSET, PINVIS } from '../world/hexFlags.js'
import { isInvisibleTo, type ResolveActorFlags } from '../world/occupantVisibility.js'

/**
 * chat/socialAction — 감정표현 순수 판정(social-actions-and-world-notices 스펙 §1.1.1 5·6, §3.3 4~7).
 *
 * - 부사: 원본 `action.c:89-103`. 대상을 찾았고 갈래가 `생각`이 아니면 원문의 첫 단어(대상) 뒤를, 아니면 원문
 *   전체를 부사로 쓴다. 비면 부사 없음(클라이언트가 기본 부사를 쓴다). `감정표현`은 부사를 쓰지 않는다(D5).
 * - 시점: 행위자 본인 `actor`, 플레이어 대상 본인 `target`, 그 밖 `observer`. 몬스터 대상은 수신자가 아니다(D20).
 * - 이름 가림: 원본 `%M`(`crt_str`, misc.c:128-148)처럼 행위자·플레이어 대상 이름을 수신자 기준으로 가린다(D6).
 *   투명(PINVIS)이고 수신자에게 PDINVI가 없으면 null이다. 몬스터 이름은 가리지 않는다.
 *
 * 도메인 순수 모듈이라 ws 계층을 import하지 않는다. 핸들러(`ws/handlers/socialAction.ts`)가 방·대상을 해석해
 * `ActedInput`을 만들고 `sendToRoom` 빌더로 `buildActedEvent`를 수신자마다 부른다.
 */

/** 서버가 수신자마다 보내는 감정표현 결과 이벤트. */
export type ChatActedEvent = Extract<ServerEvent, { type: 'chat:acted' }>

/** 수신자 시점. */
export type ActedPerspective = ChatActedEvent['perspective']

/** 감정표현 대상 — 방에서 해석한 플레이어 또는 몬스터. 플레이어는 가림 판정용 합성 flags를 함께 싣는다. */
export type ActedTarget =
  | {
      readonly kind: 'player'
      readonly characterId: string
      readonly name: string
      readonly flags: string
    }
  | { readonly kind: 'creature'; readonly name: string }

/** 발화 1건의 판정 재료. 행위자·대상 flags는 발화 1건당 1회 읽어 넣는다(`createSpeakerMask` 선례). */
export interface ActedInput {
  readonly action: SocialActionVerb
  readonly group: SocialActionGroup
  readonly actor: { readonly characterId: string; readonly name: string; readonly flags: string }
  readonly target?: ActedTarget
  readonly modifier?: string
  /** 대상 갈래로 낼지 — `isTargetedBranch(group, 대상 찾음)` 결과. */
  readonly targeted: boolean
}

/** 가림 판정 예외 로그. ws `SafeLogError`와 같은 모양을 구조적으로 받는다(던지지 않는 로거). */
export type ActedLogError = (fields: Record<string, unknown>, msg: string) => void

/** 수신자 flags 조회 — 투명 행위자·대상이 있을 때만 수신자 flags를 읽는다. */
export interface ActedMaskDeps {
  readonly resolveActorFlags: ResolveActorFlags
  readonly logError?: ActedLogError
}

/** 부사 결정 입력. `text`는 클라이언트가 보낸 동사 앞 원문 전체다(D5). */
export interface ModifierInput {
  readonly text?: string
  readonly targetResolved: boolean
  readonly group: SocialActionGroup
}

/** 사용자 부사를 정한다. 부사가 없으면 undefined(클라이언트가 갈래의 기본 부사를 쓴다). */
export function resolveModifier({
  text,
  targetResolved,
  group,
}: ModifierInput): string | undefined {
  if (NO_MODIFIER_GROUPS.has(group) || text === undefined) return undefined
  const line = normalizeChatText(text)
  const skipTarget = targetResolved && !NEVER_TARGET_GROUPS.has(group)
  if (!skipTarget) return line === '' ? undefined : line
  // 첫 단어(대상) 뒤 공백부터 — 서수 숫자는 첫 단어 뒤에 있으므로 부사에 남는다.
  const gap = line.search(/\s/u)
  if (gap < 0) return undefined
  const rest = normalizeChatText(line.slice(gap + 1))
  return rest === '' ? undefined : rest
}

/** 대상을 찾았고 갈래에 대상 문구가 있으면 대상 갈래다. `부끄러`는 대상을 찾아도 무대상이다. */
export function isTargetedBranch(group: SocialActionGroup, targetResolved: boolean): boolean {
  return targetResolved && TARGETED_GROUPS.has(group)
}

/** 수신자 시점을 정한다. 몬스터 대상이면 행위자 외 전원 observer다. */
export function perspectiveOf(
  recipientId: string,
  actorId: string,
  target: ActedTarget | undefined,
): ActedPerspective {
  if (recipientId === actorId) return 'actor'
  if (target?.kind === 'player' && target.characterId === recipientId) return 'target'
  return 'observer'
}

/**
 * 수신자 한 명의 `chat:acted`를 만든다.
 *
 * 무대상 갈래면 `target`을 싣지 않고 대상 본인도 observer로 본다(원본 `broadcast_rom` — 행위자 외 방 전원).
 * 행위자 이름은 행위자 본인에게, 플레이어 대상 이름은 행위자(지목에 성공했다)·대상 본인에게 늘 보인다.
 */
export function buildActedEvent(
  input: ActedInput,
  recipientId: string,
  deps: ActedMaskDeps,
): ChatActedEvent {
  const target =
    input.targeted && input.target !== undefined && TARGETED_GROUPS.has(input.group)
      ? input.target
      : undefined
  const mask = resolveMasks(input, target, recipientId, deps)
  return {
    type: 'chat:acted',
    action: input.action,
    perspective: perspectiveOf(recipientId, input.actor.characterId, target),
    actorCharacterId: mask.actor ? null : input.actor.characterId,
    actorName: mask.actor ? null : input.actor.name,
    ...(target === undefined
      ? {}
      : {
          target:
            target.kind === 'player'
              ? { kind: 'player' as const, name: mask.target ? null : target.name }
              : { kind: 'creature' as const, name: target.name },
        }),
    ...(input.modifier === undefined ? {} : { modifier: input.modifier }),
  }
}

interface Masks {
  readonly actor: boolean
  readonly target: boolean
}

/**
 * 수신자에게 행위자·플레이어 대상 이름을 가릴지 정한다. 가릴 후보(투명이고 수신자 본인이 아님)가 없으면 수신자
 * flags를 읽지 않는다. 수신자 flags 조회가 던지면 후보를 모두 가린다(fail-closed, `maskOrFailClosed` 선례).
 */
function resolveMasks(
  input: ActedInput,
  target: ActedTarget | undefined,
  recipientId: string,
  deps: ActedMaskDeps,
): Masks {
  const actor = input.actor
  const actorCandidate = recipientId !== actor.characterId && F_ISSET(actor.flags, PINVIS)
  const targetCandidate =
    target?.kind === 'player' &&
    recipientId !== actor.characterId &&
    recipientId !== target.characterId &&
    F_ISSET(target.flags, PINVIS)
  if (!actorCandidate && !targetCandidate) return { actor: false, target: false }
  let recipientFlags: string
  try {
    recipientFlags = deps.resolveActorFlags(recipientId)
  } catch (err) {
    logSafely(deps.logError, {
      err,
      characterId: recipientId,
      actorId: actor.characterId,
      action: input.action,
    })
    return { actor: actorCandidate, target: targetCandidate }
  }
  return {
    actor:
      actorCandidate && isInvisibleTo(actor.flags, recipientFlags, actor.characterId, recipientId),
    target:
      targetCandidate &&
      target.kind === 'player' &&
      isInvisibleTo(target.flags, recipientFlags, target.characterId, recipientId),
  }
}

/** 로거 실패도 호출자로 새지 않게 삼킨다 — 빌더는 sendToRoom fan-out 안에서 불린다. */
function logSafely(logError: ActedLogError | undefined, fields: Record<string, unknown>): void {
  try {
    logError?.(fields, '감정표현 이름 가림 판정 실패 — 그 수신자에게 이름을 가린다')
  } catch {
    // 의도적으로 무시 — 가림 결과는 이미 정해졌다.
  }
}
