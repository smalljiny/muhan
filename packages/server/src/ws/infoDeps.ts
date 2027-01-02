import type { RoomNode } from 'shared'
import type { RecordExploredRoom } from '../exploration/explorationRecorder.js'
import type { FamilyDirectory } from '../family/familyDirectory.js'
import type { FamilyWar } from '../family/familyWar.js'
import type { BoardHandlerDeps } from './boardDeps.js'
import type { CastHandlerDeps } from './handlers/combatHandlerDeps.js'

/**
 * 정보 명령(비교·상태·시간·봐) 의존 묶음 — 시전 deps의 부분집합에 게임 시각·방 번호 해석·벽시계를 더한다
 * (`merchantDeps.ts` 선례).
 *
 * - 라이브 조회·방 해석·방 몬스터 리졸버·시계·로거는 시전 deps 인스턴스다. 네 명령 모두 상태를 바꾸지 않아
 *   마킹·rng를 싣지 않는다. 대상 없는 봐가 지금 방을 가 본 방으로 적는 일은 `recordExploredRoom`이 맡는다.
 * - `combatRegistry`는 건강 최면 표지 판정용 전투상태 레지스트리다(시전 deps 같은 인스턴스, 읽기만 한다).
 * - 봐(look)는 방 사람 리졸버·이름 리졸버·flags 리졸버(방 뷰·투명 판정)와 방 송신기(`info:observed`)를 시전 deps
 *   인스턴스 그대로 쓴다.
 * - `resolveRoomById`는 출구 엿보기의 대상 방 해석이다(`wiring.resolveRoomById`, `assembleShopDeps` 선례). 시전
 *   deps의 `resolveRoom`은 characterId로 현재 방을 찾는 함수라 쓰지 않는다.
 * - `currentHour`는 이동 deps의 게임 시각(`tryMoveDeps.currentHour`, 도망 핸들러와 같은 참조)이다. 시간 명령과
 *   봐 ①·③ 방 뷰(`RoomViewSources.currentHour`, 시야 게이트의 RDARKN 판정)가 같이 읽는다. wiring에서
 *   `tryMoveDeps.currentHour`·방 뷰 입력 묶음(`createRoomViewSources`)·시전 deps의 `currentHour`는 모두
 *   `bundle.currentHour` 한 참조라, 봐 방 뷰도 다른 방 뷰 생산자와 같은 시각을 본다.
 * - `wallClockMs`는 실제 시간 epoch ms seam이다(계획 P8). 시전 deps의 `now`는 월드 틱이고 `wallClockSec`는 초
 *   단위 내림이라 epoch ms를 줄 수 없다.
 *
 * 라우터 모듈을 import하지 않는다(순환 방지, `doorDeps.ts` 선례).
 */
export type InfoHandlerDeps = Pick<
  CastHandlerDeps,
  | 'liveRegistry'
  | 'combatRegistry'
  | 'resolveRoom'
  | 'resolveRoomCreature'
  | 'resolveRoomPlayer'
  | 'resolveCharacterName'
  | 'resolveActorFlags'
  | 'resolveSightTraits'
  | 'resolveKnownRoom'
  | 'sendToRoom'
  | 'now'
  | 'logger'
> & {
  readonly resolveRoomById: (roomId: number) => RoomNode | undefined
  readonly currentHour: () => number
  readonly wallClockMs: () => number
  /** 봐 게시판 분기의 게시판 묶음 — 명령 경로와 같은 레인 인스턴스다. 없으면 일반 묘사(room-bulletin-boards D8). */
  readonly board?: BoardHandlerDeps
  /** 누구 목록의 패거리 이름을 찾는 표 캐시(family-guild-membership 스펙 §3.3). 없으면 이름이 모두 null이다. */
  readonly familyDirectory?: Pick<FamilyDirectory, 'get'>
  /** 누구 목록 끝에 싣는 전쟁 상태(family-war 스펙 §3.4). 없으면 전쟁이 없다. */
  readonly familyWar?: Pick<FamilyWar, 'current'>
  /** 대상 없는 봐가 부르는 가 본 방 기록기(던지지 않는다). 지역 배치가 없으면 없다. */
  readonly recordExploredRoom?: RecordExploredRoom
}

/** 프로덕션 벽시계 — 실제 시간 epoch ms. */
export const systemWallClockMs = (): number => Date.now()

/**
 * 정보 명령 묶음을 조립한다 — 받은 인스턴스를 참조 그대로 싣는다(재생성 없음, `assembleMerchantDeps` 선례).
 */
export function assembleInfoDeps(
  castDeps: CastHandlerDeps,
  currentHour: () => number,
  resolveRoomById: (roomId: number) => RoomNode | undefined,
  wallClockMs: () => number = systemWallClockMs,
  board?: BoardHandlerDeps,
  familyDirectory?: Pick<FamilyDirectory, 'get'>,
  familyWar?: Pick<FamilyWar, 'current'>,
  recordExploredRoom?: RecordExploredRoom,
): InfoHandlerDeps {
  return {
    liveRegistry: castDeps.liveRegistry,
    combatRegistry: castDeps.combatRegistry,
    resolveRoom: castDeps.resolveRoom,
    resolveRoomCreature: castDeps.resolveRoomCreature,
    resolveRoomPlayer: castDeps.resolveRoomPlayer,
    resolveCharacterName: castDeps.resolveCharacterName,
    resolveActorFlags: castDeps.resolveActorFlags,
    resolveSightTraits: castDeps.resolveSightTraits,
    resolveKnownRoom: castDeps.resolveKnownRoom,
    sendToRoom: castDeps.sendToRoom,
    resolveRoomById,
    now: castDeps.now,
    logger: castDeps.logger,
    currentHour,
    wallClockMs,
    ...(board === undefined ? {} : { board }),
    ...(familyDirectory === undefined ? {} : { familyDirectory }),
    ...(familyWar === undefined ? {} : { familyWar }),
    ...(recordExploredRoom === undefined ? {} : { recordExploredRoom }),
  }
}
