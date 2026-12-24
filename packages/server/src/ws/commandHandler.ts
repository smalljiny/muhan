import type { ClientCommand, ServerEvent } from 'shared'
import type { ActorContext } from './actorContext.js'

/**
 * 검증된 명령을 소비해 응답 이벤트(들)를 계산하는 핸들러.
 *
 * 핸들러는 `clientCommandSchema`로 이미 검증된 `ClientCommand`만 받는다(payload 재검증 불필요).
 * `actor`는 이 명령을 실행하는 행위자 컨텍스트다. 권한 판정은 dispatch의 `PermissionPort` 레이어가
 * 핸들러 진입 전에 끝내므로(Story 3), 핸들러는 통과한 명령의 게임 규칙 판정(자원 소모·상태 전이 등)에만
 * actor를 쓴다. 무권한 핸들러(echo)는 actor를 받되 무시한다.
 *
 * 반환은 세 형태를 허용한다: 응답 없음(fire-and-forget)은 `undefined`, 단일 이벤트는 `ServerEvent`,
 * 다중 이벤트는 `readonly ServerEvent[]`다. `dispatch`가 이 세 형태를 `DispatchResult.events` 배열로
 * 정규화하므로 기존 단일 이벤트/undefined 핸들러는 반환값을 바꾸지 않고도 새 타입에 그대로 들어맞는다.
 */
export type CommandHandler = (
  command: ClientCommand,
  actor: ActorContext,
) => ServerEvent | readonly ServerEvent[] | undefined

/** type 리터럴 → 핸들러 레지스트리. 반드시 실제 `Map`이라 prototype-chain 키에도 안전하다. */
export type HandlerRegistry = Map<string, CommandHandler>
