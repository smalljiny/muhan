import { createBankLane, type BankLane } from '../bank/bankLane.js'
import type { IsolateLogger } from './isolate.js'

/** 레인의 키가 무엇인지 로그에 적는 필드 이름 */
export type LaneIdField = 'characterId' | 'familyId' | 'houseId'

/**
 * 작업의 오류를 로그로 남기는 직렬 레인을 만든다(mailbox-shared-code 스펙 §3.2).
 *
 * - 부를 때마다 새 레인이다. 기능마다 따로 만들어 한 기능의 대기열이 차도 다른 기능이 막히지 않는다.
 * - 작업의 동기 예외와 거부마다 오류와 레인의 키만 한 번 기록한다. 작업의 내용은 싣지 않는다.
 * - 로거가 던진 예외는 레인이 삼키므로(`bankLane.ts`의 `reportError`) 여기서 감싸지 않는다.
 */
export function createLoggedLane(
  logger: IsolateLogger,
  message: string,
  idField: LaneIdField = 'characterId',
): BankLane {
  return createBankLane({
    onTaskError: (err, id) => {
      logger.error({ err, [idField]: id }, message)
    },
  })
}
