import { createBankLane, type BankLane } from '../bank/bankLane.js'
import type { FingerStore } from '../finger/fingerStore.js'
import type { CastHandlerDeps } from './handlers/combatHandlerDeps.js'

/**
 * 사용자정보 명령 의존 묶음(user-finger-lookup 스펙 §3.5, D16).
 *
 * - 라이브 registry·송신기·로거는 시전 deps 인스턴스다(#3). 비동기 결과는 `sendToCharacter`로 보낸다.
 * - `store`는 라이브 월드 묶음의 `fingerStore` 그대로다.
 * - `lane`은 조립 때 한 번 만든 사용자정보 전용 직렬 레인이다 — 연타가 DB 조회를 무한히 쌓지 않게 한다.
 *
 * 라우터 모듈을 import하지 않는다(순환 방지, `memoDeps.ts` 선례).
 */
type FingerCastDeps = Pick<CastHandlerDeps, 'liveRegistry' | 'sendToCharacter' | 'logger'>

export type FingerHandlerDeps = FingerCastDeps & {
  readonly store: FingerStore
  readonly lane: BankLane
}

/** 사용자정보 명령 묶음을 조립한다. 저장소가 없으면 `undefined`(명령 미등록). */
export function assembleFingerDeps(
  castDeps: FingerCastDeps,
  store: FingerStore | undefined,
): FingerHandlerDeps | undefined {
  if (store === undefined) return undefined
  const { liveRegistry, sendToCharacter, logger } = castDeps
  // 작업 하나의 throw·reject는 레인을 멈추지 않는다 — 행위자 id만 남긴다(조회 이름은 싣지 않는다).
  const lane = createBankLane({
    onTaskError: (err, characterId) => {
      logger.error({ err, characterId }, 'finger lane: 사용자정보 작업이 예상 밖 오류로 끝났다')
    },
  })
  return { liveRegistry, sendToCharacter, logger, store, lane }
}
