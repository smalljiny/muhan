import type { RoomNode } from 'shared'

/**
 * 방 표시 변화 seam — 틱 처리(creatureTick의 wander-out·scavenge, randomSpawn의 배회 진입)로 방의 표시
 * 내용(몬스터·바닥 아이템)이 바뀐 뒤 그 방에 대해 1회 호출된다. 플레이어 이동 없이 방이 바뀌는 경로라,
 * 같은 방에 머무는 플레이어에게 새 방 뷰를 보낼 계기가 이 통지뿐이다.
 */
export type OnRoomChanged = (room: RoomNode) => void

/**
 * 방 표시 변화 지연 바인딩 슬롯 — world 레이어가 전송 레이어(ws 디렉토리)를 import하지 않고도
 * 나중에 조립된 핸들러(방 점유자에게 `world:room` 재전송)로 `onRoomChanged`를 위임하게 한다.
 *
 * ## 왜 슬롯인가
 * 방 뷰를 보내려면 방 송신기(`sendToRoom`)와 점유자 이름 리졸버가 필요한데, 둘 다 연결 계층
 * (`ws/liveWorldWiring.ts`)이 전송 함수가 생긴 뒤에야 만든다. creatureTick·randomSpawn이 그것을 직접 부르면
 * world 레이어가 ws 레이어를 import하게 된다. 그래서 두 슬롯은 이 모듈이 소유한 `OnRoomChanged` 타입의 훅만
 * 부르고, 연결 계층이 presence 방송기·라운드 통지기와 **같은** 방 송신기·이름 리졸버로 만든 핸들러를 이 슬롯에
 * 꽂는다. `createWorldRuntime`은 boot 시점에 만들어지고 핸들러는 `registerWebsocket` 조립 단계에서야
 * 만들어지므로, 슬롯의 `onRoomChanged`를 먼저 넘기고 나중에 `bind`한다(`creatureRemovedBinding.ts` 선례).
 *
 * ## 바인딩 전 no-op이 안전한 근거
 * 바인딩 전 구간은 boot부터 `registerWebsocket`까지다. 이 구간에는 플레이어 세션이 없어 활성 방이 없고
 * (creatureTick·randomSpawn은 활성 방만 돈다) 받을 점유자도 없다. 버려진 호출은 나중에 바인딩된 핸들러로
 * 소급 전달하지 않는다 — 플레이어는 방에 들어올 때 그 시점의 방 뷰를 따로 받는다.
 *
 * ## 2회 바인딩 금지 근거
 * 슬롯은 프로세스당 1회 만들고 1회 꽂는다. 두 번째 `bind`는 조립 경로가 중복됐다는 뜻이고, 조용히
 * 덮어쓰면 어느 송신기의 핸들러가 살아 있는지 알 수 없게 된다. 그래서 즉시 throw해 조립 오류를 드러내고
 * 첫 핸들러를 유지한다.
 *
 * ## 참조 안정성
 * `onRoomChanged`는 바인딩 전후로 같은 함수 참조다. creatureTick·randomSpawn은 생성 시점에 이 참조를
 * 캡처하므로, 참조가 바뀌면 바인딩이 반영되지 않는다.
 *
 * 예외 격리는 슬롯이 하지 않는다 — 바인딩된 핸들러가 스스로 삼키고 로그를 남긴다(`ws/roomChangedNotifier.ts`).
 */
export interface RoomChangedBinding {
  /** creatureTick·randomSpawn deps에 넘길 통지. 바인딩 전 no-op, 바인딩 후 핸들러에 그대로 위임한다. */
  readonly onRoomChanged: OnRoomChanged
  /** 실 핸들러를 꽂는다. 두 번째 호출은 조립 오류로 throw한다. */
  bind(handler: OnRoomChanged): void
}

export function createRoomChangedBinding(): RoomChangedBinding {
  let bound: OnRoomChanged | null = null

  return {
    onRoomChanged(room): void {
      bound?.(room)
    },
    bind(handler: OnRoomChanged): void {
      if (bound !== null) {
        throw new Error('조립 오류: 방 표시 변화 핸들러가 이미 바인딩됐다(bind는 1회만 허용)')
      }
      bound = handler
    },
  }
}
