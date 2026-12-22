import { createBankLane, type BankLane } from '../bank/bankLane.js'
import type { MemoStore } from '../memo/memoStore.js'
import type { CastHandlerDeps } from './handlers/combatHandlerDeps.js'

/**
 * 메모 명령 의존 묶음(offline-memo-notes 스펙 §3.1, D14·D18).
 *
 * - 라이브 registry·송신기·로거는 시전 deps 인스턴스다(#3). 비동기 결과는 `sendToCharacter`로 보낸다.
 * - `store`는 라이브 월드 묶음의 `memoStore` 그대로다.
 * - `lane`은 조립 때 한 번 만든 메모 전용 직렬 레인이다 — `createBankLane`을 재사용하되 인스턴스는 따로 둬
 *   우편 대기열이 차도 메모가 막히지 않는다.
 * - `nowDate`는 메모를 남긴 시각이다.
 *
 * 라우터 모듈을 import하지 않는다(순환 방지, `mailDeps.ts` 선례).
 */
export type MemoHandlerDeps = Pick<
  CastHandlerDeps,
  'liveRegistry' | 'sendToCharacter' | 'logger'
> & {
  readonly store: MemoStore
  readonly lane: BankLane
  readonly nowDate: () => Date
}

/** 메모 명령 묶음을 조립한다. 저장소가 없으면 `undefined`(메모 명령 미등록). */
export function assembleMemoDeps(
  castDeps: CastHandlerDeps,
  store: MemoStore | undefined,
): MemoHandlerDeps | undefined {
  if (store === undefined) return undefined
  const { logger } = castDeps
  // 작업 하나의 throw·reject는 레인을 멈추지 않는다 — 행위자 id만 남긴다(본문은 싣지 않는다).
  const lane = createBankLane({
    onTaskError: (err, characterId) => {
      logger.error({ err, characterId }, 'memo lane: 메모 작업이 예상 밖 오류로 끝났다')
    },
  })
  return {
    liveRegistry: castDeps.liveRegistry,
    sendToCharacter: castDeps.sendToCharacter,
    logger,
    store,
    lane,
    nowDate: () => new Date(),
  }
}
