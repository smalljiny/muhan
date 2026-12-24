import type { ServerEvent } from 'shared'
import { BankLaneFullError, type BankLane, type BankLaneTask } from '../../bank/bankLane.js'

/**
 * 직렬 레인을 쓰는 명령 핸들러들의 공통 단계(#404). 판정과 문구는 각 핸들러가 정한다.
 *
 * 라우터 모듈을 import하지 않는다(순환 방지).
 */

/**
 * 레인에 넣고 `undefined`를 돌려준다. 대기열이 찼을 때만 `busy`를 불러 그 이벤트를 돌려준다. 그 밖의 오류는 조립
 * 오류라 그대로 던진다. `laneKey`는 캐릭터 id가 아닐 수 있다(집 번호 등).
 */
export function submitOrReject(
  lane: Pick<BankLane, 'submit'>,
  laneKey: string,
  task: BankLaneTask,
  busy: () => ServerEvent,
): ServerEvent | undefined {
  try {
    lane.submit(laneKey, task)
    return undefined
  } catch (err) {
    if (err instanceof BankLaneFullError) return busy()
    throw err
  }
}
