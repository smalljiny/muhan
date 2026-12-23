import { createBankLane, type BankLane } from '../bank/bankLane.js'
import type { MailStore } from '../mail/mailStore.js'
import { createKeyedSerial, type KeyedSerial } from '../util/keyedSerial.js'
import type { CastHandlerDeps } from './handlers/combatHandlerDeps.js'

/**
 * 우편 명령 의존 묶음(post-office-mail 계획 Story 5, 스펙과 다르게 정한 점 1).
 *
 * - 라이브 registry·방 리졸버·송신기·로거는 시전 deps 인스턴스다(#3). 비동기 결과는 `sendToCharacter`로 보낸다.
 * - `store`는 라이브 월드 묶음의 `mailStore` 그대로다(D8).
 * - `lane`은 조립 때 한 번 만든 우편 전용 직렬 레인이다 — 은행 레인(`createBankLane`)을 재사용하되 인스턴스는
 *   따로 둔다. 대기 상한은 은행과 같다(진행 1 + 대기 `BANK_LANE_MAX_QUEUED`).
 * - `perRecipient`는 조립 때 한 번 만든 받는 사람별 차례다. 편지 확정의 개수 조회와 저장을 묶어 우편함 상한을
 *   정확히 지킨다. `lane`은 보낸이로 나뉘어 서로 다른 보낸이를 막지 못하므로 따로 둔다(inbox-cap-exact 스펙 §3.2).
 * - `nowDate`는 편지 보낸 시각이다.
 *
 * 라우터 모듈을 import하지 않는다(순환 방지, `bankDeps.ts` 선례).
 */
export type MailHandlerDeps = Pick<
  CastHandlerDeps,
  'liveRegistry' | 'resolveRoom' | 'sendToCharacter' | 'logger'
> & {
  readonly store: MailStore
  readonly lane: BankLane
  readonly perRecipient: KeyedSerial
  readonly nowDate: () => Date
}

/** 우편 명령 묶음을 조립한다. 저장소가 없으면 `undefined`(우편 명령 미등록). */
export function assembleMailDeps(
  castDeps: CastHandlerDeps,
  store: MailStore | undefined,
): MailHandlerDeps | undefined {
  if (store === undefined) return undefined
  const { logger } = castDeps
  // 작업 하나의 throw·reject는 레인을 멈추지 않는다 — 흔적만 남긴다(본문은 싣지 않는다).
  const lane = createBankLane({
    onTaskError: (err, characterId) => {
      logger.error({ err, characterId }, 'mail lane: 우편 작업이 예상 밖 오류로 끝났다')
    },
  })
  return {
    liveRegistry: castDeps.liveRegistry,
    resolveRoom: castDeps.resolveRoom,
    sendToCharacter: castDeps.sendToCharacter,
    logger,
    store,
    lane,
    perRecipient: createKeyedSerial(),
    nowDate: () => new Date(),
  }
}
