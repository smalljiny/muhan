import type { CastHandlerDeps } from './handlers/combatHandlerDeps.js'

/**
 * 정보 명령(비교·상태·시간) 의존 묶음 — 시전 deps의 부분집합에 게임 시각과 벽시계를 더한다(`merchantDeps.ts` 선례).
 *
 * - 라이브 조회·방 해석·방 몬스터 리졸버·시계·로거는 시전 deps 인스턴스다. 세 명령 모두 조회만 해 송신기·마킹·rng를
 *   싣지 않는다.
 * - `currentHour`는 이동 deps의 게임 시각(`tryMoveDeps.currentHour`, 도망 핸들러와 같은 참조)이다.
 * - `wallClockMs`는 실제 시간 epoch ms seam이다(계획 P8). 시전 deps의 `now`는 월드 틱이고 `wallClockSec`는 초
 *   단위 내림이라 epoch ms를 줄 수 없다.
 *
 * 라우터 모듈을 import하지 않는다(순환 방지, `doorDeps.ts` 선례).
 */
export type InfoHandlerDeps = Pick<
  CastHandlerDeps,
  'liveRegistry' | 'resolveRoom' | 'resolveRoomCreature' | 'now' | 'logger'
> & {
  readonly currentHour: () => number
  readonly wallClockMs: () => number
}

/** 프로덕션 벽시계 — 실제 시간 epoch ms. */
export const systemWallClockMs = (): number => Date.now()

/**
 * 정보 명령 묶음을 조립한다 — 받은 인스턴스를 참조 그대로 싣는다(재생성 없음, `assembleMerchantDeps` 선례).
 */
export function assembleInfoDeps(
  castDeps: CastHandlerDeps,
  currentHour: () => number,
  wallClockMs: () => number = systemWallClockMs,
): InfoHandlerDeps {
  return {
    liveRegistry: castDeps.liveRegistry,
    resolveRoom: castDeps.resolveRoom,
    resolveRoomCreature: castDeps.resolveRoomCreature,
    now: castDeps.now,
    logger: castDeps.logger,
    currentHour,
    wallClockMs,
  }
}
