import type { ClientCommand, ServerEvent } from 'shared'
import { buildActorContext, type ActorContext } from './actorContext.js'
import type { GroupHandlerDeps } from './groupDeps.js'
import { isolateCall, safeLogError } from './isolate.js'
import type { CommandHandler } from './commandHandler.js'

/**
 * 따르는 사람 이동(follow-group-commands 스펙 §3.6, D3~D6) — `world:move`·`world:go` 핸들러를 감싸, 대장이 방을
 * 바꾸면 출발 방에 남은 따르는 사람마다 같은 명령을 그 사람의 행위로 다시 실행한다. 원본 `move`
 * (command2.c:573-584)·`go`(command6.c:308-319)가 `first_fol` 순서로 자신을 재귀 호출하는 부분이다. 게이트·낙상·은신
 * 굴림은 사람마다 다시 탄다.
 *
 * - "이동함"은 결과에 `world:room`이 있고 라이브 `currentRoom`이 출발 방과 다른 것이다. 거부, 같은 방에 남는 등반
 *   부상, 낙상 사망(부활 방으로 옮겨지지만 `undefined`를 돌려준다)에는 따라가지 않는다.
 * - 이동하지 않았거나 함께 움직일 사람이 없으면 안쪽 결과를 그대로 돌려준다. 함께 움직일 사람은 아직 처리하지
 *   않았고, 출발 방에 있고, 연결이 있는 사람이다. 앞사람이 움직이는 사이 달라질 수 있어 차례마다 다시 확인한다.
 * - 데려갈 때는 대장 이벤트를 먼저 보내고 `undefined`를 돌려준다. 반환 이벤트는 핸들러가 끝난 뒤에 나가므로,
 *   돌려주면 따르는 사람의 도착 presence가 대장의 새 방 화면보다 먼저 간다.
 * - 따르는 사람이 거부되면 그 사람만 거부를 받는다. 관계는 남고 대장에게 알리지 않는다.
 * - link-dead 유예 중이라 연결이 없는 사람은 데려가지 않는다(D6).
 * - 명령 권한(`PermissionPort`)은 대장만 거친다. 실제 권한 구현이 붙으면 따르는 사람도 여기서 판정해야 한다.
 * - 종료: 이동한 사람은 출발 방을 떠나 다시 뽑히지 않는다. 처리 표시 집합은 순환 추종에서 누가 연쇄 도중 출발
 *   방으로 되돌아와도 두 번 움직이지 않게 막는다.
 */
export function withFollowers(
  inner: CommandHandler,
  deps: Pick<
    GroupHandlerDeps,
    'followRegistry' | 'liveRegistry' | 'resolveConnection' | 'sendToCharacter' | 'logger'
  >,
): CommandHandler {
  const logError = safeLogError(deps.logger)
  const roomIdOf = (id: string) => deps.liveRegistry.get(id)?.character.currentRoom

  /** `handled`는 명령 한 번에 하나이고 재귀가 공유한다. */
  const lead = (
    command: ClientCommand,
    actor: ActorContext,
    handled: Set<string>,
  ): ReturnType<CommandHandler> => {
    const leaderId = actor.characterId
    handled.add(leaderId)
    // 엔트리의 `currentRoom`은 제자리에서 바뀌므로 번호를 먼저 읽어 둔다.
    const origin = roomIdOf(leaderId)
    const result = inner(command, actor)
    const events = eventsOf(result)
    if (!events.some((e) => e.type === 'world:room') || roomIdOf(leaderId) === origin) return result
    const followerIds = deps.followRegistry.followersOf(leaderId)
    /** 지금 함께 움직일 수 있으면 그 사람의 연결, 아니면 undefined. */
    const companionConnection = (id: string) =>
      handled.has(id) || roomIdOf(id) !== origin ? undefined : deps.resolveConnection(id)
    if (!followerIds.some((id) => companionConnection(id) !== undefined)) return result

    for (const event of events) {
      isolateCall(logError, { leaderId, type: event.type }, '대장 이동 응답 송신 실패', () =>
        deps.sendToCharacter(leaderId, event),
      )
    }
    for (const followerId of followerIds) {
      const connection = companionConnection(followerId)
      if (connection === undefined) continue
      isolateCall(logError, { leaderId, followerId }, '따르는 사람 이동 실패', () => {
        const followed = lead(withoutId(command), buildActorContext(connection), handled)
        for (const event of eventsOf(followed)) deps.sendToCharacter(followerId, event)
      })
    }
    return undefined
  }

  return (command, actor) => lead(command, actor, new Set())
}

/** 상관 id는 대장 요청의 것이라 따르는 사람의 응답에 실리면 안 된다. */
function withoutId(command: ClientCommand): ClientCommand {
  if (!('id' in command)) return command
  const { id: _id, ...rest } = command
  return rest
}

/**
 * 핸들러 결과를 배열로 편다. 라우터의 `normalizeHandlerEvents`를 값으로 가져오면 순환 import가 된다. 배열은 `type`을
 * 갖지 않는다 — `Array.isArray`는 readonly 배열을 좁히지 못해 `in`으로 가른다(`invisibilityRelease.ts` 선례).
 */
function eventsOf(result: ReturnType<CommandHandler>): readonly ServerEvent[] {
  if (result === undefined) return []
  return 'type' in result ? [result] : result
}
