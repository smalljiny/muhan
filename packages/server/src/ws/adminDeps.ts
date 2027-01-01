import type { AdminStore } from '../admin/adminStore.js'
import type { BankLane } from '../bank/bankLane.js'
import type { CastHandlerDeps } from './handlers/combatHandlerDeps.js'
import { createLoggedLane } from './loggedLane.js'

/**
 * 관리 명령 의존 묶음(essential-admin-commands 스펙 §3.2).
 *
 * - 라이브 registry·송신기·로거는 시전 deps 인스턴스다(#3). 비동기 결과는 `sendToCharacter`로 보낸다.
 * - `store`는 라이브 월드 묶음의 `adminStore` 그대로다.
 * - `lane`은 조립 때 한 번 만든 관리 명령 전용 직렬 레인이다. 열쇠는 친 사람의 캐릭터 id다.
 *
 * 라우터 모듈을 import하지 않는다(순환 방지, `fingerDeps.ts` 선례).
 */
type AdminCastDeps = Pick<CastHandlerDeps, 'liveRegistry' | 'sendToCharacter' | 'logger'>

export type AdminHandlerDeps = AdminCastDeps & {
  readonly store: AdminStore
  readonly lane: BankLane
}

/** 관리 명령 묶음을 조립한다. 저장소가 없으면 `undefined`(명령 미등록). */
export function assembleAdminDeps(
  castDeps: AdminCastDeps,
  store: AdminStore | undefined,
): AdminHandlerDeps | undefined {
  if (store === undefined) return undefined
  const { liveRegistry, sendToCharacter, logger } = castDeps
  const lane = createLoggedLane(logger, 'admin lane: 관리 명령이 예상 밖 오류로 끝났다')
  return { liveRegistry, sendToCharacter, logger, store, lane }
}
