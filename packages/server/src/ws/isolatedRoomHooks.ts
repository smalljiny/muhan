import type { TryMoveDeps } from '../world/tryMove.js'
import { isolateCall, safeLogError, type IsolateLogger } from './isolate.js'

/** 방에 들어가고 나올 때 부르는 월드 훅 둘. */
export type RoomHooks = Pick<TryMoveDeps, 'onRoomEntered' | 'onRoomLeft'>

/**
 * 방 훅을 감싸 던지지 않게 한다. 훅이 던지면 훅 이름·방 번호·캐릭터 id를 오류 로그로 남기고 돌아와, 이동과
 * 접속·해제가 점유와 `currentRoom`을 끝까지 맞춘다.
 *
 * 던진 훅이 하던 일(방 활성화·리스폰·출구 재설정)은 되돌리거나 다시 하지 않는다. 다음 입장이 다시 부른다.
 */
export function isolateRoomHooks(hooks: RoomHooks, logger: IsolateLogger): RoomHooks {
  const logError = safeLogError(logger)
  const isolate =
    (hook: keyof RoomHooks): RoomHooks[keyof RoomHooks] =>
    (room, actor) => {
      const fields = { hook, roomId: room.roomId, characterId: actor.characterId }
      isolateCall(logError, fields, '방 훅 실패 — 이동·접속은 계속한다', () =>
        hooks[hook](room, actor),
      )
    }
  return { onRoomEntered: isolate('onRoomEntered'), onRoomLeft: isolate('onRoomLeft') }
}
