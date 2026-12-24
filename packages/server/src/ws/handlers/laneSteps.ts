import type { ClientCommand, ServerEvent } from 'shared'
import { BankLaneFullError, type BankLane, type BankLaneTask } from '../../bank/bankLane.js'
import { safeLogError, type IsolateLogger } from '../isolate.js'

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

interface SettleDeps {
  readonly logger: IsolateLogger
  readonly sendToCharacter: (characterId: string, event: ServerEvent) => void
}

/** 명령 전체가 아니라 `type`만 받는다 — 명령의 내용(본문·이름)이 로그에 들어갈 길을 막는다. */
interface SettleTurn {
  readonly characterId: string
  readonly type: ClientCommand['type']
  /** `run`이 오류로 끝났을 때의 로그 문구. */
  readonly failureLog: string
  /** `run`이 오류로 끝났을 때 본인에게 보낼 이벤트를 만든다. */
  readonly failureEvent: () => ServerEvent
}

/**
 * 레인 차례에 저장소 단계를 돌려 나온 이벤트를 본인에게 보낸다. `undefined`면 보내지 않는다. `run`이 던지거나
 * 거부하면 기록하고 오류 이벤트를 보낸다. 보내기는 try 밖이다 — 송신 오류는 저장소 오류로 다루지 않고 레인으로
 * 나간다.
 */
export async function settleToSelf(
  deps: SettleDeps,
  turn: SettleTurn,
  run: () => Promise<ServerEvent | undefined>,
): Promise<void> {
  const { characterId, type } = turn
  let event: ServerEvent | undefined
  try {
    event = await run()
  } catch (err) {
    safeLogError(deps.logger)({ err, characterId, type }, turn.failureLog)
    event = turn.failureEvent()
  }
  if (event !== undefined) deps.sendToCharacter(characterId, event)
}
