import type { CreatureInstance, RoomNode, ServerEvent } from 'shared'
import { F_ISSET, MINVIS, MPERMT } from '../world/hexFlags.js'
import { detectsInvisible, type ResolveActorFlags } from '../world/occupantVisibility.js'
import type { OnCreatureWandered } from '../world/wanderNoticeBinding.js'
import { safeLogError, type IsolateLogger } from './isolate.js'
import { readRoomId } from './readRoomId.js'
import type { SendToRoom } from './roomBroadcast.js'

/**
 * 배회 통지기 — 배회 몬스터가 방에 나타나거나(randomSpawn) 떠났다는(creatureTick의 wander-out)
 * `onCreatureWandered` 통지를 받아, 그 방 점유자에게 `world:wandered`를 보낸다. 로그 문장만 내는 이벤트이고, 방
 * 목록은 뒤따르는 `world:room`(`roomChangedNotifier.ts`)이 바꾼다.
 *
 * ## 누구에게 보내나
 * - 투명(MINVIS) 몬스터의 등장은 아무에게도 보내지 않는다(원본 `room.c` `add_crt_rom`). 투명체 감지(PDINVI)가
 *   있는 사람은 `world:room`의 목록에서 본다.
 * - 투명 몬스터의 퇴장은 투명체 감지가 있는 사람에게만 보낸다. 원본 `update.c` `update_active`는 투명을 보지 않고
 *   모두에게 보내지만, 그러면 감지하지 못하는 사람에게 투명 몬스터가 있었다는 것이 드러난다.
 * - 상주(MPERMT) 몬스터의 등장은 보내지 않는다(`add_crt_rom`의 조건). 지금 데이터의 배회 후보에는 없다.
 * - 은신(MHIDDN) 몬스터는 등장과 퇴장을 모두에게 보낸다. 원본이 두 곳에서 은신을 보지 않는다.
 * - 받는 사람의 실명과 방의 어둠은 보지 않는다. 원본 `io.c` `broadcast_rom`이 시야를 보지 않는다.
 *
 * ## 예외 계약 — 절대 던지지 않는다
 * creatureTick·randomSpawn 순회 한가운데서 불리고 지연 바인딩 슬롯은 예외를 막지 않으므로
 * (`wanderNoticeBinding.ts`), 여기서 던지면 같은 tick의 나머지 방과 몬스터 처리가 끊긴다. 수신자별 전송 실패는 방
 * 송신기가 그 수신자만 건너뛰며 로그로 남긴다. 그 밖의 예외는 `{ err, roomId, step: 'onCreatureWandered' }` 로그
 * 1건으로 삼키고, 로깅 자체의 실패도 삼킨다.
 */

interface WanderNoticeNotifierDeps {
  /** 방 송신기 — presence 방송기·방 변화 통지기와 **같은 인스턴스**. */
  readonly sendToRoom: SendToRoom
  /** 합성 P-flag 리졸버 — 방 뷰 생산자와 **같은 인스턴스**. 투명 몬스터의 퇴장에서만 부른다. */
  readonly resolveActorFlags: ResolveActorFlags
  readonly logger: IsolateLogger
}

/** 배회 통지기를 만든다. 반환 함수는 배회 통지 슬롯에 꽂으며 절대 던지지 않는다. */
export function createWanderNoticeNotifier(deps: WanderNoticeNotifierDeps): OnCreatureWandered {
  const logError = safeLogError(deps.logger)

  return (room, creature, change) => {
    try {
      const invisible = F_ISSET(creature.flags, MINVIS)
      if (change.change === 'arrived' && (invisible || F_ISSET(creature.flags, MPERMT))) return
      const event = wanderedEvent(room, creature, change)
      if (!invisible) {
        deps.sendToRoom(room, event)
        return
      }
      deps.sendToRoom(room, (recipientId) =>
        detectsInvisible(deps.resolveActorFlags(recipientId)) ? event : undefined,
      )
    } catch (err) {
      logError(
        { err, roomId: readRoomId(room), step: 'onCreatureWandered' },
        '배회 알림 전송 실패 — 건너뛴다',
      )
    }
  }
}

function wanderedEvent(
  room: RoomNode,
  creature: CreatureInstance,
  change: Parameters<OnCreatureWandered>[2],
): ServerEvent {
  return { type: 'world:wandered', roomId: room.roomId, name: creature.name, change }
}
