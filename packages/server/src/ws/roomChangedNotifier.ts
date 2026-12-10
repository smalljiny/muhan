import type { RoomNode } from 'shared'
import type { OnRoomChanged } from '../world/roomChangedBinding.js'
import type { ResolveCharacterName } from '../world/roomTargetResolvers.js'
import { createRoomViewProjector } from '../world/roomView.js'
import type { ResolveActorFlags } from '../world/occupantVisibility.js'
import { safeLogError, type IsolateLogger } from './isolate.js'
import type { SendToRoom } from './roomBroadcast.js'

/**
 * 방 표시 변화 통지기 — 틱 처리(creatureTick의 wander-out·scavenge, randomSpawn의 배회 진입)로 방이 바뀌었다는
 * `onRoomChanged` 통지를 받아, 그 방 점유자 전원에게 현재 방 뷰를 `world:room`으로 보낸다.
 *
 * 클라이언트는 `world:room` 스냅샷을 받아야 방 목록을 교체한다(같은 방 스냅샷도 통째로 교체). 플레이어 이동
 * 없이 몬스터가 들어오고 나가는 경로라, 이 통지가 없으면 같은 방에 머무는 플레이어 화면이 낡는다.
 * 플레이어 조작의 결과가 아니므로 `refresh: true`를 실어, 클라이언트가 방 목록만 교체하고 직전 조작의 일시
 * 오류 배너(예: 이동 거부)는 남기게 한다.
 *
 * 뷰 생성·전송은 라운드 통지기 4단계(`combatRoundNotifier.ts` `sendRoomViews`)와 같다 — 같은 방 송신기·이름
 * 리졸버·flags 리졸버 인스턴스를 받아야 한다(liveWorldWiring 불변식 #3). 수신자는 `sendToRoom` 호출 시점의 점유자
 * 스냅샷이고, 점유자가 없으면 아무에게도 가지 않는다. 뷰는 수신자별 빌더로 투영해 관찰자마다 숨은(PHIDDN)
 * 점유자와 관찰자가 감지하지 못하는 투명(PINVIS) 점유자를 뺀다(본인은 남긴다, #247·#229).
 *
 * ## 예외 계약 — 절대 던지지 않는다
 * 이 함수는 creatureTick·randomSpawn 순회 한가운데서 불린다. 지연 바인딩 슬롯은 예외를 격리하지 않으므로
 * (`roomChangedBinding.ts`) 여기서 던지면 같은 tick의 나머지 방 처리가 끊긴다. 수신자별 뷰 생성·전송 실패는
 * 방 송신기가 그 수신자만 건너뛰며 로그로 남긴다. 그 밖의 예외는 `{ err, roomId, step: 'onRoomChanged' }`
 * 로그 1건으로 삼키고, 로깅 자체의 실패도 최후 방어선에서 삼킨다.
 */

export interface RoomChangedNotifierDeps {
  /** 방 송신기 — presence 방송기·라운드 통지기와 **같은 인스턴스**. */
  readonly sendToRoom: SendToRoom
  /** 방 뷰 점유자 이름 — 진입·이동 경로와 **같은 인스턴스**. */
  readonly resolveCharacterName: ResolveCharacterName
  /** 방 뷰 점유자 은신·투명 판정용 캐릭터 flags 리졸버(PHIDDN·PINVIS·관찰자 PDINVI) — 다른 world:room 생산자와 **같은 인스턴스**. */
  readonly resolveActorFlags: ResolveActorFlags
  readonly logger: IsolateLogger
}

/** 방 표시 변화 통지기를 만든다. 반환 함수는 방 변화 슬롯에 꽂으며 절대 던지지 않는다. */
export function createRoomChangedNotifier(deps: RoomChangedNotifierDeps): OnRoomChanged {
  const logError = safeLogError(deps.logger)

  return (room: RoomNode) => {
    try {
      // 투영기는 전송 1회에 하나 — 점유자 은신 판정·이름을 관찰자끼리 재사용한다.
      const project = createRoomViewProjector(
        room,
        deps.resolveCharacterName,
        deps.resolveActorFlags,
      )
      deps.sendToRoom(room, (observerId) => ({
        type: 'world:room',
        ...project(observerId),
        refresh: true,
      }))
    } catch (err) {
      logError(
        { err, roomId: readRoomId(room), step: 'onRoomChanged' },
        '방 변화 뷰 전송 실패 — 건너뛴다',
      )
    }
  }
}

/** 로그 필드용 방 번호 — 읽기 자체가 던져도 로그를 남길 수 있게 격리한다. */
function readRoomId(room: RoomNode): number | undefined {
  try {
    return room.roomId
  } catch {
    return undefined
  }
}
